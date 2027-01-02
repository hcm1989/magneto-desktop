use serde::Serialize;
use std::env;
use std::sync::OnceLock;
use std::time::Duration;

#[derive(Serialize)]
pub struct HealthOk {
    pub status: String,
    /// Present when MAGNETO_LINK_GRACE_S > 0 (api v0.54). Absent → strip shows grey "n/a".
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mqtt: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mqtt_down_for_s: Option<i64>,
}

#[derive(Serialize)]
pub struct StatusOk {
    pub status: String,
}

#[derive(Serialize)]
pub struct DhtOk {
    pub temperature_c: f64,
    pub humidity_pct: f64,
}


/// Parse API kWh number (v0.79 tenths are JSON floats; whole kWh may be ints).
fn json_kwh_number(v: &serde_json::Value) -> Option<f64> {
    // serde_json exposes JSON numbers (int or float) via as_f64()
    v.as_f64().filter(|x| x.is_finite())
}

#[derive(Serialize)]
pub struct EnergyTodayOk {
    pub tz: String,
    pub day_start: String,
    pub today_kwh: f64,
    pub partial: bool,
    pub since: Option<String>,
    pub yesterday_kwh: Option<f64>,
    pub yesterday_partial: Option<bool>,
    pub as_of: String,
}

fn load_env() {
    let _ = dotenvy::dotenv();
}

fn base_url() -> String {
    env::var("MAGNETO_API_BASE_URL")
        .unwrap_or_else(|_| "http://192.168.68.109:8000".to_string())
        .trim_end_matches('/')
        .to_string()
}

fn token() -> Result<String, String> {
    env::var("MAGNETO_API_TOKEN")
        .map(|s| s.trim().to_string())
        .map_err(|_| "MAGNETO_API_TOKEN is not set".to_string())
        .and_then(|t| {
            if t.is_empty() {
                Err("MAGNETO_API_TOKEN is not set".to_string())
            } else {
                Ok(t)
            }
        })
}

// v0.47: one shared client with bounded timeouts (LAN-only API).
const CONNECT_TIMEOUT: Duration = Duration::from_secs(3);
const TOTAL_TIMEOUT: Duration = Duration::from_secs(5);
// Below uvicorn's default 5 s keep-alive, so a pooled connection is never reused after the server closed it.
const POOL_IDLE_TIMEOUT: Duration = Duration::from_secs(4);

/// v1.18 (tests only): the e2e tests point the process-wide MAGNETO_API_BASE_URL / MAGNETO_API_TOKEN at
/// their own fake server, so they must not overlap. Each env-touching test holds this for its whole run.
#[cfg(test)]
pub(crate) fn env_lock() -> std::sync::MutexGuard<'static, ()> {
    static ENV_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner()) // poison-safe: a failed test must not fail the others
}

static CLIENT: OnceLock<Result<reqwest::Client, String>> = OnceLock::new();

fn http() -> Result<&'static reqwest::Client, String> {
    CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .connect_timeout(CONNECT_TIMEOUT)
                .timeout(TOTAL_TIMEOUT)
                .pool_idle_timeout(POOL_IDLE_TIMEOUT)
                .build()
                .map_err(|_| "http client unavailable".to_string())
        })
        .as_ref()
        .map_err(Clone::clone)
}

// v1.48: the only texts a transport or body failure may produce. The reqwest error is never formatted, so no URL,
// reqwest or serde text reaches a card (wording = v1.46 link-health: link-health.js E_TIMEOUT / E_BAD / E_UNREACH).
fn friendly_net(label: &str, timeout: bool, decode: bool) -> String {
    if timeout {
        format!("{label} timeout")
    } else if decode {
        format!("{label} unavailable (bad payload)")
    } else {
        format!("{label} unreachable")
    }
}

/// v1.48: non-2xx text. 401 = the v1.46 UNAUTH text; any other code = "<label> unavailable (HTTP n)".
fn http_text(label: &str, code: u16) -> String {
    if code == 401 {
        "unauthorized (check MAGNETO_API_TOKEN)".to_string()
    } else {
        format!("{label} unavailable (HTTP {code})")
    }
}

fn net_err(label: &str, _stage: &str, e: reqwest::Error) -> String {
    friendly_net(label, e.is_timeout(), e.is_decode())
}

// v0.51: magneto-api v0.50 (0d6f48d) answers 504 {"detail":"<leaf> stale: ..."} on the 6 periodic routes.
// Show that detail verbatim only if it has the expected leaf prefix and a sane length; else a fixed fallback.
const STALE_DETAIL_MAX: usize = 160;

async fn stale_text(res: reqwest::Response, leaf: &str) -> String {
    let prefix = format!("{leaf} stale: ");
    res.json::<serde_json::Value>()
        .await
        .ok()
        .and_then(|b| b.get("detail").and_then(|v| v.as_str()).map(str::to_string))
        .filter(|d| d.starts_with(&prefix) && d.chars().count() <= STALE_DETAIL_MAX)
        .unwrap_or_else(|| format!("{leaf} stale (HTTP 504)"))
}

#[tauri::command]
async fn fetch_health() -> Result<HealthOk, String> {
    load_env();
    let url = format!("{}/health", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .send()
        .await
        .map_err(|e| net_err("health", "fetch failed", e))?;
    if !res.status().is_success() {
        return Err(http_text("health", res.status().as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("health", "JSON", e))?;
    let status = body
        .get("status")
        .and_then(|v| v.as_str())
        .unwrap_or("ok")
        .to_string();
    // v0.56: keep mqtt / mqtt_down_for_s for the mission strip (api omits them when grace <= 0).
    let mqtt = body
        .get("mqtt")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "up" || *s == "down")
        .map(|s| s.to_string());
    let mqtt_down_for_s = body.get("mqtt_down_for_s").and_then(|v| {
        v.as_i64()
            .or_else(|| v.as_f64().map(|f| f.round() as i64))
    });
    Ok(HealthOk {
        status,
        mqtt,
        mqtt_down_for_s,
    })
}


#[derive(Serialize)]
pub struct PowerHistoryOk {
    window_s: f64,
    samples: Vec<[f64; 2]>,
    min_w: f64,
    max_w: f64,
    /// v0.72.1: null until first LIVE power_w after API process start
    now_w: Option<f64>,
}


#[derive(Serialize)]
pub struct EventRow {
    t: f64,
    key: String,
    state: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    dur_s: Option<i64>,
}

#[derive(Serialize)]
pub struct EventsOk {
    boot_t: f64,
    events: Vec<EventRow>,
}

#[tauri::command]
async fn fetch_events() -> Result<EventsOk, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/events", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("events", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no events yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(http_text("events", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("events", "JSON", e))?;
    let boot_t = body
        .get("boot_t")
        .and_then(|v| v.as_f64())
        .ok_or_else(|| "invalid events payload".to_string())?;
    let arr = body
        .get("events")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "invalid events payload".to_string())?;
    let mut events: Vec<EventRow> = Vec::with_capacity(arr.len());
    for item in arr {
        let t = item
            .get("t")
            .and_then(|v| v.as_f64())
            .ok_or_else(|| "invalid events row".to_string())?;
        let key = item
            .get("key")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "invalid events row".to_string())?
            .to_string();
        let state = item
            .get("state")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "invalid events row".to_string())?
            .to_string();
        let dur_s = item.get("dur_s").and_then(|v| v.as_i64());
        events.push(EventRow {
            t,
            key,
            state,
            dur_s,
        });
    }
    Ok(EventsOk { boot_t, events })
}

#[tauri::command]
async fn fetch_mystique_power_history() -> Result<PowerHistoryOk, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/mystique/power/history", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("power history", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no power_w history yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(http_text("power history", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("power history", "JSON", e))?;
    let window_s = body
        .get("window_s")
        .and_then(|v| v.as_f64())
        .ok_or_else(|| "invalid power history payload".to_string())?;
    let min_w = body
        .get("min_w")
        .and_then(|v| v.as_f64())
        .ok_or_else(|| "invalid power history payload".to_string())?;
    let max_w = body
        .get("max_w")
        .and_then(|v| v.as_f64())
        .ok_or_else(|| "invalid power history payload".to_string())?;
    let now_w = match body.get("now_w") {
        None => return Err("invalid power history payload".to_string()),
        Some(v) if v.is_null() => None,
        Some(v) => Some(
            v.as_f64()
                .ok_or_else(|| "invalid power history payload".to_string())?,
        ),
    };
    let arr = body
        .get("samples")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "invalid power history payload".to_string())?;
    let mut samples: Vec<[f64; 2]> = Vec::with_capacity(arr.len());
    for item in arr {
        let pair = item
            .as_array()
            .ok_or_else(|| "invalid power history sample".to_string())?;
        if pair.len() != 2 {
            return Err("invalid power history sample".to_string());
        }
        let t = pair[0]
            .as_f64()
            .ok_or_else(|| "invalid power history sample".to_string())?;
        let w = pair[1]
            .as_f64()
            .ok_or_else(|| "invalid power history sample".to_string())?;
        samples.push([t, w]);
    }
    Ok(PowerHistoryOk {
        window_s,
        samples,
        min_w,
        max_w,
        now_w,
    })
}

#[tauri::command]
async fn fetch_sabretooth_dht() -> Result<DhtOk, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/dht", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("dht", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no dht yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if status.as_u16() == 504 {
        return Err(stale_text(res, "dht").await);
    }
    if !status.is_success() {
        return Err(http_text("dht", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("dht", "JSON", e))?;
    let temperature_c = body
        .get("temperature_c")
        .and_then(|v| v.as_f64())
        .ok_or_else(|| "invalid dht payload".to_string())?;
    let humidity_pct = body
        .get("humidity_pct")
        .and_then(|v| v.as_f64())
        .ok_or_else(|| "invalid dht payload".to_string())?;
    Ok(DhtOk {
        temperature_c,
        humidity_pct,
    })
}

#[tauri::command]
async fn fetch_apocalypse_status() -> Result<StatusOk, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/apocalypse/status", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("apocalypse status", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no apocalypse status yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(http_text("apocalypse status", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("apocalypse status", "JSON", e))?;
    let st = body
        .get("status")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "online" || *s == "offline")
        .ok_or_else(|| "invalid apocalypse status payload".to_string())?
        .to_string();
    Ok(StatusOk { status: st })
}





#[tauri::command]
async fn fetch_mystique_energy_today() -> Result<EnergyTodayOk, String> {
    load_env();
    let tok = token()?;
    let base = base_url();
    let res = http()?
        .get(format!("{base}/telemetry/mystique/energy/today"))
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("mystique energy today", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        let detail = res
            .json::<serde_json::Value>()
            .await
            .ok()
            .and_then(|v| v.get("detail").and_then(|d| d.as_str()).map(|s| s.to_string()))
            .unwrap_or_else(|| "no energy today yet".to_string());
        return Err(format!("{detail} (FastAPI 503)"));
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if status.as_u16() == 504 {
        return Err(stale_text(res, "energy_wh").await);
    }
    if !status.is_success() {
        return Err(http_text("mystique energy today", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("mystique energy today", "JSON", e))?;
    parse_energy_today_body(&body)
}

/// Parse /energy/today JSON body (v1.20: shared with fetch_mystique_energy_snapshot's parts.today).
pub fn parse_energy_today_body(body: &serde_json::Value) -> Result<EnergyTodayOk, String> {
    let tz = body
        .get("tz")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "invalid mystique energy today payload".to_string())?
        .to_string();
    let day_start = body
        .get("day_start")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "invalid mystique energy today payload".to_string())?
        .to_string();
    let today_kwh = body
        .get("today_kwh")
        .and_then(json_kwh_number)
        .ok_or_else(|| "invalid mystique energy today payload".to_string())?;
    let partial = body
        .get("partial")
        .and_then(|v| v.as_bool())
        .ok_or_else(|| "invalid mystique energy today payload".to_string())?;
    let since = body.get("since").and_then(|v| {
        if v.is_null() {
            None
        } else {
            v.as_str().map(|s| s.to_string())
        }
    });
    let yesterday_kwh = body.get("yesterday_kwh").and_then(|v| {
        if v.is_null() {
            None
        } else {
            json_kwh_number(v)
        }
    });
    let yesterday_partial = body.get("yesterday_partial").and_then(|v| {
        if v.is_null() {
            None
        } else {
            v.as_bool()
        }
    });
    let as_of = body
        .get("as_of")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "invalid mystique energy today payload".to_string())?
        .to_string();
    Ok(EnergyTodayOk {
        tz,
        day_start,
        today_kwh,
        partial,
        since,
        yesterday_kwh,
        yesterday_partial,
        as_of,
    })
}



#[derive(Serialize)]
pub struct EnergyHoursBucket {
    pub start: String,
    pub kwh: f64,
    pub wh: i64,
    pub partial: bool,
    pub in_progress: bool,
}

#[derive(Serialize)]
pub struct EnergyHoursDay {
    pub day: String,
    pub day_start: String,
    pub total: f64,
    pub partial: bool,
    pub since: Option<String>,
    pub buckets: Vec<EnergyHoursBucket>,
}

#[derive(Serialize)]
pub struct EnergyHoursOk {
    pub tz: String,
    pub as_of: String,
    pub today: EnergyHoursDay,
    pub yesterday: Option<EnergyHoursDay>,
}

fn parse_hours_day(v: &serde_json::Value, label: &str) -> Result<EnergyHoursDay, String> {
    let day = v
        .get("day")
        .and_then(|x| x.as_str())
        .ok_or_else(|| format!("invalid mystique energy hours {label}"))?
        .to_string();
    let day_start = v
        .get("day_start")
        .and_then(|x| x.as_str())
        .ok_or_else(|| format!("invalid mystique energy hours {label}"))?
        .to_string();
    let total = v
        .get("total")
        .and_then(json_kwh_number)
        .ok_or_else(|| format!("invalid mystique energy hours {label} total"))?;
    let partial = v
        .get("partial")
        .and_then(|x| x.as_bool())
        .ok_or_else(|| format!("invalid mystique energy hours {label} partial"))?;
    let since = v.get("since").and_then(|x| {
        if x.is_null() {
            None
        } else {
            x.as_str().map(|s| s.to_string())
        }
    });
    let arr = v
        .get("buckets")
        .and_then(|x| x.as_array())
        .ok_or_else(|| format!("invalid mystique energy hours {label} buckets"))?;
    let mut buckets = Vec::with_capacity(arr.len());
    for item in arr {
        let start = item
            .get("start")
            .and_then(|x| x.as_str())
            .ok_or_else(|| format!("invalid mystique energy hours {label} bucket"))?
            .to_string();
        let kwh_raw = item
            .get("kwh")
            .and_then(json_kwh_number)
            .ok_or_else(|| format!("invalid mystique energy hours {label} kwh"))?;
        // Clamp negatives at the boundary (display strip never shows < 0).
        let kwh = if kwh_raw < 0.0 { 0.0 } else { kwh_raw };
        let wh = item
            .get("wh")
            .and_then(|x| x.as_i64().or_else(|| x.as_f64().filter(|f| f.is_finite()).map(|f| f.round() as i64)))
            .ok_or_else(|| format!("invalid mystique energy hours {label} wh"))?;
        if wh < 0 {
            return Err(format!("invalid mystique energy hours {label} wh"));
        }
        let b_partial = item
            .get("partial")
            .and_then(|x| x.as_bool())
            .ok_or_else(|| format!("invalid mystique energy hours {label} partial"))?;
        let in_progress = item
            .get("in_progress")
            .and_then(|x| x.as_bool())
            .ok_or_else(|| format!("invalid mystique energy hours {label} in_progress"))?;
        buckets.push(EnergyHoursBucket {
            start,
            kwh,
            wh,
            partial: b_partial,
            in_progress,
        });
    }
    Ok(EnergyHoursDay {
        day,
        day_start,
        total,
        partial,
        since,
        buckets,
    })
}

/// Parse /energy/hours JSON body (unit-tested).
pub fn parse_energy_hours_body(body: &serde_json::Value) -> Result<EnergyHoursOk, String> {
    let tz = body
        .get("tz")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "invalid mystique energy hours payload".to_string())?
        .to_string();
    let as_of = body
        .get("as_of")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "invalid mystique energy hours payload".to_string())?
        .to_string();
    let today_v = body
        .get("today")
        .ok_or_else(|| "invalid mystique energy hours payload".to_string())?;
    let today = parse_hours_day(today_v, "today")?;
    // Strip ignores yesterday; tolerate malformed yesterday without failing today.
    let yesterday = match body.get("yesterday") {
        None | Some(serde_json::Value::Null) => None,
        Some(y) => match parse_hours_day(y, "yesterday") {
            Ok(d) => Some(d),
            Err(_) => None,
        },
    };
    Ok(EnergyHoursOk {
        tz,
        as_of,
        today,
        yesterday,
    })
}

#[tauri::command]
async fn fetch_mystique_energy_hours() -> Result<EnergyHoursOk, String> {
    load_env();
    let tok = token()?;
    let base = base_url();
    let res = http()?
        .get(format!("{base}/telemetry/mystique/energy/hours"))
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("mystique energy hours", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        let detail = res
            .json::<serde_json::Value>()
            .await
            .ok()
            .and_then(|v| v.get("detail").and_then(|d| d.as_str()).map(|s| s.to_string()))
            .unwrap_or_else(|| "no energy hours yet".to_string());
        return Err(format!("{detail} (FastAPI 503)"));
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if status.as_u16() == 504 {
        return Err(stale_text(res, "energy_wh").await);
    }
    if !status.is_success() {
        return Err(http_text("mystique energy hours", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("mystique energy hours", "JSON", e))?;
    parse_energy_hours_body(&body)
}


#[derive(Serialize)]
pub struct EnergyDayRow {
    pub day: String,
    pub day_start: String,
    pub wh: Option<i64>,
    pub kwh: Option<f64>,
    pub partial: bool,
    pub dst_hours: i64,
    pub today: bool,
    pub in_progress: bool,
}

#[derive(Serialize)]
pub struct EnergyDaysOk {
    pub tz: String,
    pub as_of: String,
    pub days_requested: i64,
    pub days: Vec<EnergyDayRow>,
}

/// Parse GET /telemetry/mystique/energy/days — numbers via as_f64().
pub fn parse_energy_days_body(body: &serde_json::Value) -> Result<EnergyDaysOk, String> {
    let tz = body
        .get("tz")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "invalid mystique energy days payload".to_string())?
        .to_string();
    let as_of = body
        .get("as_of")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "invalid mystique energy days payload".to_string())?
        .to_string();
    let days_requested = body
        .get("days_requested")
        .and_then(|v| v.as_i64().or_else(|| v.as_f64().filter(|f| f.is_finite()).map(|f| f.round() as i64)))
        .ok_or_else(|| "invalid mystique energy days payload".to_string())?;
    let arr = body
        .get("days")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "invalid mystique energy days payload".to_string())?;
    let mut days = Vec::with_capacity(arr.len());
    for item in arr {
        let day = item
            .get("day")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "invalid mystique energy days row".to_string())?
            .to_string();
        let day_start = item
            .get("day_start")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "invalid mystique energy days row".to_string())?
            .to_string();
        let wh = match item.get("wh") {
            None | Some(serde_json::Value::Null) => None,
            Some(v) => Some(
                v.as_i64()
                    .or_else(|| v.as_f64().filter(|f| f.is_finite()).map(|f| f.round() as i64))
                    .ok_or_else(|| "invalid mystique energy days wh".to_string())?,
            ),
        };
        let kwh = match item.get("kwh") {
            None | Some(serde_json::Value::Null) => None,
            Some(v) => {
                let raw = json_kwh_number(v)
                    .ok_or_else(|| "invalid mystique energy days kwh".to_string())?;
                Some(if raw < 0.0 { 0.0 } else { raw })
            }
        };
        let partial = item
            .get("partial")
            .and_then(|v| v.as_bool())
            .ok_or_else(|| "invalid mystique energy days partial".to_string())?;
        let dst_hours = item
            .get("dst_hours")
            .and_then(|v| v.as_i64().or_else(|| v.as_f64().filter(|f| f.is_finite()).map(|f| f.round() as i64)))
            .ok_or_else(|| "invalid mystique energy days dst_hours".to_string())?;
        let today = item
            .get("today")
            .and_then(|v| v.as_bool())
            .ok_or_else(|| "invalid mystique energy days today".to_string())?;
        let in_progress = item
            .get("in_progress")
            .and_then(|v| v.as_bool())
            .ok_or_else(|| "invalid mystique energy days in_progress".to_string())?;
        days.push(EnergyDayRow {
            day,
            day_start,
            wh,
            kwh,
            partial,
            dst_hours,
            today,
            in_progress,
        });
    }
    Ok(EnergyDaysOk {
        tz,
        as_of,
        days_requested,
        days,
    })
}

/// v1.40: allowlist for the days strip. Only 7 (also the no-arg default) and 31 are ever requested;
/// the value is never formatted into the URL. Anything else fails before a token or client is touched.
fn energy_days_path(days: Option<i64>) -> Result<&'static str, String> {
    match days {
        None | Some(7) => Ok("/telemetry/mystique/energy/days?days=7"),
        Some(31) => Ok("/telemetry/mystique/energy/days?days=31"),
        Some(_) => Err("days unavailable".to_string()),
    }
}

#[tauri::command]
async fn fetch_mystique_energy_days(days: Option<i64>) -> Result<EnergyDaysOk, String> {
    let path = energy_days_path(days)?;
    load_env();
    let tok = token()?;
    let base = base_url();
    let res = http()?
        .get(format!("{base}{path}"))
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("mystique energy days", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        let detail = res
            .json::<serde_json::Value>()
            .await
            .ok()
            .and_then(|v| v.get("detail").and_then(|d| d.as_str()).map(|s| s.to_string()))
            .unwrap_or_else(|| "no energy days yet".to_string());
        return Err(format!("{detail} (FastAPI 503)"));
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if status.as_u16() == 504 {
        return Err(stale_text(res, "energy_wh").await);
    }
    if !status.is_success() {
        return Err(http_text("mystique energy days", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("mystique energy days", "JSON", e))?;
    parse_energy_days_body(&body)
}

#[derive(Serialize)]
pub struct IngestHealthOk {
    pub boot_t: f64,
    pub uptime_s: f64,
    pub fine_seen: bool,
    pub nonfinite_rejects: serde_json::Map<String, serde_json::Value>,
    pub coarse_hold_messages: i64,
    pub coarse_hold_episodes: i64,
    pub coarse_hold_last_t: Option<f64>,
    pub rebaseline_count: i64,
    pub live_age_energy_wh: Option<f64>,
    /// Original body for the UI line (numbers already validated via as_f64).
    pub raw: serde_json::Value,
}

fn json_finite_f64(v: &serde_json::Value) -> Option<f64> {
    // serde_json exposes JSON numbers (int or float) via as_f64()
    v.as_f64().filter(|x| x.is_finite())
}

/// Parse GET /telemetry/mystique/ingest — every number via as_f64().
pub fn parse_ingest_health_body(body: &serde_json::Value) -> Result<IngestHealthOk, String> {
    let boot_t = body
        .get("boot_t")
        .and_then(json_finite_f64)
        .ok_or_else(|| "invalid ingest boot_t".to_string())?;
    let uptime_s = body
        .get("uptime_s")
        .and_then(json_finite_f64)
        .ok_or_else(|| "invalid ingest uptime_s".to_string())?;
    let fine_seen = body
        .get("fine_seen")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    let rejects_v = body
        .get("nonfinite_rejects")
        .and_then(|v| v.as_object())
        .ok_or_else(|| "invalid ingest nonfinite_rejects".to_string())?;
    let mut nonfinite_rejects = serde_json::Map::new();
    for (k, v) in rejects_v {
        let n = json_finite_f64(v).ok_or_else(|| format!("invalid ingest reject {k}"))?;
        nonfinite_rejects.insert(k.clone(), serde_json::json!(n));
    }

    let coarse = body
        .get("coarse_hold")
        .and_then(|v| v.as_object())
        .ok_or_else(|| "invalid ingest coarse_hold".to_string())?;
    let coarse_hold_messages = coarse
        .get("messages")
        .and_then(json_finite_f64)
        .map(|n| n as i64)
        .ok_or_else(|| "invalid ingest coarse_hold.messages".to_string())?;
    let coarse_hold_episodes = coarse
        .get("episodes")
        .and_then(json_finite_f64)
        .map(|n| n as i64)
        .ok_or_else(|| "invalid ingest coarse_hold.episodes".to_string())?;
    let coarse_hold_last_t = coarse.get("last_t").and_then(json_finite_f64);

    let reb = body
        .get("rebaseline")
        .and_then(|v| v.as_object())
        .ok_or_else(|| "invalid ingest rebaseline".to_string())?;
    let rebaseline_count = reb
        .get("count")
        .and_then(json_finite_f64)
        .map(|n| n as i64)
        .ok_or_else(|| "invalid ingest rebaseline.count".to_string())?;

    let ages = body
        .get("live_age_s")
        .and_then(|v| v.as_object())
        .ok_or_else(|| "invalid ingest live_age_s".to_string())?;
    let live_age_energy_wh = ages.get("energy_wh").and_then(|v| {
        if v.is_null() {
            None
        } else {
            json_finite_f64(v)
        }
    });

    Ok(IngestHealthOk {
        boot_t,
        uptime_s,
        fine_seen,
        nonfinite_rejects,
        coarse_hold_messages,
        coarse_hold_episodes,
        coarse_hold_last_t,
        rebaseline_count,
        live_age_energy_wh,
        raw: body.clone(),
    })
}

/// v0.91: today's peak from /telemetry/mystique/power/peak. peak_w via as_f64() + finite
/// (JSON ints too); hhmm must be HH:MM; day / peak_at strings. Anything else → error.
#[derive(Serialize, Debug, PartialEq)]
pub struct PowerPeakOk {
    pub peak_w: f64,
    pub hhmm: String,
    pub day: String,
    pub peak_at: String,
}

pub fn parse_power_peak(body: &serde_json::Value) -> Result<PowerPeakOk, String> {
    let bad = || "peak unavailable (invalid payload)".to_string();
    let peak_w = body
        .get("peak_w")
        .and_then(|v| v.as_f64())
        .filter(|x| x.is_finite() && *x >= 0.0)
        .ok_or_else(bad)?;
    let hhmm = body.get("hhmm").and_then(|v| v.as_str()).ok_or_else(bad)?;
    let b = hhmm.as_bytes();
    if !(b.len() == 5 && b[2] == b':' && [0, 1, 3, 4].iter().all(|&i| b[i].is_ascii_digit())) {
        return Err(bad());
    }
    let day = body.get("day").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let peak_at = body.get("peak_at").and_then(|v| v.as_str()).unwrap_or("").to_string();
    Ok(PowerPeakOk { peak_w, hhmm: hhmm.to_string(), day, peak_at })
}

#[tauri::command]
async fn fetch_mystique_power_peak() -> Result<PowerPeakOk, String> {
    load_env();
    let tok = token()?;
    let base = base_url();
    let res = http()?
        .get(format!("{base}/telemetry/mystique/power/peak"))
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("power peak", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no peak yet".to_string());
    }
    if status.as_u16() == 401 {
        return Err("peak unavailable (unauthorized)".to_string());
    }
    if !status.is_success() {
        return Err(format!("peak unavailable (HTTP {})", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("power peak", "JSON", e))?;
    parse_power_peak(&body)
}

// v0.93: read-only Sentinel inputs (K1–K9 + manual/auto) for the 5 s line. Existing routes only:
// GET /telemetry/sabretooth/status + /telemetry/sabretooth/sentinel/{k1..k9,manual,auto}.
// Payloads are strings → exact "ON"/"OFF" (and "online"/"offline") via as_str; anything else → None.
// 401 / network error → Err ("inputs unavailable"); 503 → None; 504 → named in link_down.
// GET only — never relay/{nn}, never /set, never a write.
const INPUT_LEAVES: [&str; 11] = ["k1", "k2", "k3", "k4", "k5", "k6", "k7", "k8", "k9", "manual", "auto"];

#[derive(Serialize)]
pub struct SentinelInputsOk {
    pub status: Option<String>,
    pub status_link_down: bool,
    pub leaves: std::collections::BTreeMap<String, Option<String>>,
    pub link_down: Vec<String>,
}

fn parse_input_leaf(body: &serde_json::Value, key: &str) -> Option<String> {
    body.get(key)
        .and_then(|v| v.as_str())
        .filter(|s| *s == "ON" || *s == "OFF")
        .map(|s| s.to_string())
}

fn parse_input_status(body: &serde_json::Value) -> Option<String> {
    body.get("status")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "online" || *s == "offline")
        .map(|s| s.to_string())
}

async fn get_input(path: String) -> Result<(u16, Option<serde_json::Value>), String> {
    let tok = token()?;
    let res = http()?
        .get(format!("{}{path}", base_url()))
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("sentinel inputs", "fetch failed", e))?;
    let code = res.status().as_u16();
    if code == 200 {
        let body: serde_json::Value = res
            .json()
            .await
            .map_err(|e| net_err("sentinel inputs", "JSON", e))?;
        return Ok((code, Some(body)));
    }
    Ok((code, None))
}

// v0.99: read-only load-shed DRY-RUN snapshot (existing GET /loadshed/dryrun, magneto-api v0.98a).
// Always Ok: {"ok":true,"body":…} or {"ok":false,"kind":"offline"|"unauthorized"|"token"|"waiting"}.
// GET only — no write, no command path.
pub fn loadshed_result(code: Option<u16>, body: Option<serde_json::Value>) -> serde_json::Value {
    match (code, body) {
        (Some(200), Some(b)) => serde_json::json!({ "ok": true, "body": b }),
        (Some(401), _) => serde_json::json!({ "ok": false, "kind": "unauthorized" }),
        (Some(500), _) => serde_json::json!({ "ok": false, "kind": "token" }),
        (Some(503), _) => serde_json::json!({ "ok": false, "kind": "waiting" }),
        _ => serde_json::json!({ "ok": false, "kind": "offline" }),
    }
}

#[tauri::command]
async fn fetch_loadshed_dryrun() -> Result<serde_json::Value, String> {
    load_env();
    let tok = match token() {
        Ok(t) => t,
        Err(_) => return Ok(serde_json::json!({ "ok": false, "kind": "token" })),
    };
    let client = match http() {
        Ok(c) => c,
        Err(_) => return Ok(loadshed_result(None, None)),
    };
    let res = match client
        .get(format!("{}/loadshed/dryrun", base_url()))
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
    {
        Ok(r) => r,
        Err(_) => return Ok(loadshed_result(None, None)),
    };
    let code = res.status().as_u16();
    let body = if code == 200 { res.json::<serde_json::Value>().await.ok() } else { None };
    Ok(loadshed_result(Some(code), body))
}

// v1.07: one GET /telemetry/sabretooth/sentinel/inputs per tick (magneto-api 0.102.0 / v1.06) instead of 12.
// v1.08: no 12-call fallback, no 404 memo — 401 / 404 → Err (inputs unavailable), always 1 request;
// any other code X → exactly what 12 answers of X give (504 → all link_down + status_link_down);
// network / bad JSON → Err. GET only.
const INPUTS_BATCH_PATH: &str = "/telemetry/sabretooth/sentinel/inputs";

pub fn inputs_from_batch(code: u16, body: Option<&serde_json::Value>) -> Result<SentinelInputsOk, String> {
    if code == 401 || code == 404 {
        return Err("inputs unavailable".to_string());
    }
    let mut leaves = std::collections::BTreeMap::new();
    let mut link_down = Vec::new();
    if code != 200 {
        for n in INPUT_LEAVES {
            leaves.insert(n.to_string(), None);
            if code == 504 {
                link_down.push(n.to_string());
            }
        }
        return Ok(SentinelInputsOk { status: None, status_link_down: code == 504, leaves, link_down });
    }
    let empty = serde_json::json!({});
    let b = body.unwrap_or(&empty);
    let src = b.get("leaves").filter(|v| v.is_object()).unwrap_or(&empty);
    let ld: Vec<&str> = b
        .get("link_down")
        .and_then(|v| v.as_array())
        .map(|a| a.iter().filter_map(|x| x.as_str()).collect())
        .unwrap_or_default();
    for n in INPUT_LEAVES {
        leaves.insert(n.to_string(), parse_input_leaf(src, n));
        if ld.contains(&n) {
            link_down.push(n.to_string());
        }
    }
    Ok(SentinelInputsOk {
        status: parse_input_status(b),
        status_link_down: b.get("status_link_down").and_then(|v| v.as_bool()) == Some(true),
        leaves,
        link_down,
    })
}

#[tauri::command]
async fn fetch_sentinel_inputs() -> Result<SentinelInputsOk, String> {
    load_env();
    token()?;
    let (code, body) = get_input(INPUTS_BATCH_PATH.to_string()).await.map_err(|_| "inputs unavailable".to_string())?;
    inputs_from_batch(code, body.as_ref())
}

// v1.01: read-only load-shed dry-run SUMMARY (existing GET /loadshed/dryrun/summary, magneto-api v0.100).
// Same mapping as loadshed_result, plus 404 -> "notfound" (API older than v0.100). GET only.
pub fn summary_result(code: Option<u16>, body: Option<serde_json::Value>) -> serde_json::Value {
    if code == Some(404) {
        return serde_json::json!({ "ok": false, "kind": "notfound" });
    }
    loadshed_result(code, body)
}

#[tauri::command]
async fn fetch_loadshed_summary() -> Result<serde_json::Value, String> {
    load_env();
    let tok = match token() {
        Ok(t) => t,
        Err(_) => return Ok(serde_json::json!({ "ok": false, "kind": "token" })),
    };
    let client = match http() {
        Ok(c) => c,
        Err(_) => return Ok(summary_result(None, None)),
    };
    let res = match client
        .get(format!("{}/loadshed/dryrun/summary", base_url()))
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
    {
        Ok(r) => r,
        Err(_) => return Ok(summary_result(None, None)),
    };
    let code = res.status().as_u16();
    let body = if code == 200 { res.json::<serde_json::Value>().await.ok() } else { None };
    Ok(summary_result(Some(code), body))
}

#[tauri::command]
async fn fetch_mystique_ingest() -> Result<serde_json::Value, String> {
    load_env();
    let tok = token()?;
    let base = base_url();
    let res = http()?
        .get(format!("{base}/telemetry/mystique/ingest"))
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("mystique ingest", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(http_text("mystique ingest", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("mystique ingest", "JSON", e))?;
    let parsed = parse_ingest_health_body(&body)?;
    Ok(parsed.raw)
}

/// v0.87 offline banner leaves (Mystique five + Sabretooth dht) read from ingest live_age_s.
pub const OFFLINE_AGE_LEAVES: [&str; 6] =
    ["power_w", "voltage_v", "current_a", "frequency_hz", "energy_wh", "dht"];

/// v0.87: build the banner input from existing route bodies. Every age via as_f64() with a
/// finite check (non-finite / missing / non-number → null). status None = Sabretooth 503.
pub fn parse_offline_status(
    ingest: &serde_json::Value,
    status: Option<&serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let ages = ingest
        .get("live_age_s")
        .and_then(|v| v.as_object())
        .ok_or_else(|| "invalid ingest live_age_s".to_string())?;
    let mut out = serde_json::Map::new();
    for leaf in OFFLINE_AGE_LEAVES {
        let age = ages
            .get(leaf)
            .and_then(|v| v.as_f64())
            .filter(|x| x.is_finite());
        out.insert(leaf.to_string(), serde_json::json!(age));
    }
    let sabretooth_status = match status {
        None => serde_json::Value::Null,
        Some(v) => match v.get("status").and_then(|s| s.as_str()) {
            Some("online") => serde_json::json!("online"),
            Some("offline") => serde_json::json!("offline"),
            _ => return Err("invalid sabretooth status payload".to_string()),
        },
    };
    Ok(serde_json::json!({
        "live_age_s": serde_json::Value::Object(out),
        "sabretooth_status": sabretooth_status,
    }))
}

/// v0.87: GET /telemetry/mystique/ingest + GET /telemetry/sabretooth/status (existing routes,
/// no API change). 401 / non-2xx → Err (banner shows "status unavailable", state frozen).
#[tauri::command]
async fn fetch_offline_status() -> Result<serde_json::Value, String> {
    load_env();
    let tok = token()?;
    let base = base_url();
    let client = http()?;
    let ing = client
        .get(format!("{base}/telemetry/mystique/ingest"))
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("offline ingest", "fetch failed", e))?;
    if ing.status().as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !ing.status().is_success() {
        return Err(format!("offline ingest HTTP {}", ing.status().as_u16()));
    }
    let ing_body: serde_json::Value = ing
        .json()
        .await
        .map_err(|e| net_err("offline ingest", "JSON", e))?;
    let st = client
        .get(format!("{base}/telemetry/sabretooth/status"))
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("offline status", "fetch failed", e))?;
    let code = st.status().as_u16();
    if code == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    let st_body: Option<serde_json::Value> = if code == 503 {
        None
    } else if !st.status().is_success() {
        return Err(format!("offline status HTTP {code}"));
    } else {
        Some(
            st.json()
                .await
                .map_err(|e| net_err("offline status", "JSON", e))?,
        )
    };
    parse_offline_status(&ing_body, st_body.as_ref())
}

#[tauri::command]
async fn fetch_mystique_bill_check() -> Result<serde_json::Value, String> {
    load_env();
    let tok = token()?;
    let base = base_url();
    let res = http()?
        .get(format!("{base}/telemetry/mystique/energy/bill-check"))
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("bill-check", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        let detail = res
            .json::<serde_json::Value>()
            .await
            .ok()
            .and_then(|v| v.get("detail").and_then(|d| d.as_str()).map(|s| s.to_string()))
            .unwrap_or_else(|| "no bills yet".to_string());
        return Err(format!("{detail} (FastAPI 503)"));
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(http_text("bill-check", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("bill-check", "JSON", e))?;
    let prices = body.get("prices").ok_or_else(|| "invalid bill-check payload".to_string())?;
    let pe_ok = prices
        .get("energy_eur_per_kwh")
        .and_then(|v| v.as_f64())
        .map(|n| n.is_finite())
        .unwrap_or(false);
    let pp_ok = prices
        .get("power_eur_per_day")
        .and_then(|v| v.as_f64())
        .map(|n| n.is_finite())
        .unwrap_or(false);
    if !pe_ok || !pp_ok || !body.get("bills").map(|b| b.is_array()).unwrap_or(false) {
        return Err("invalid bill-check payload".to_string());
    }
    Ok(body)
}

/// v1.56: allowlist for the Mystique energy-cost card. Only 7 (also the no-arg default) and 31
/// are ever requested; the value is never formatted into the URL. Anything else fails before a
/// token or client is touched. Mirror of energy_days_path.
fn energy_cost_path(days: Option<i64>) -> Result<&'static str, String> {
    match days {
        None | Some(7) => Ok("/telemetry/mystique/energy/cost?days=7"),
        Some(31) => Ok("/telemetry/mystique/energy/cost?days=31"),
        Some(_) => Err("days unavailable".to_string()),
    }
}

fn energy_cost_503(detail: Option<&str>) -> String {
    match detail {
        Some("no energy_wh yet") => "no energy_wh yet (FastAPI 503)".to_string(),
        Some("no energy days yet") => "no energy days yet (FastAPI 503)".to_string(),
        _ => http_text("energy cost", 503),
    }
}

/// schema_version 1 with finite totals and a days array. Anything else is a fixed string.
fn energy_cost_schema(body: &serde_json::Value) -> Result<(), String> {
    match body.get("schema_version").and_then(|v| v.as_i64()) {
        Some(1) => {}
        Some(_) => return Err("energy cost: unsupported schema".to_string()),
        None => return Err("energy cost unavailable (bad payload)".to_string()),
    }
    let totals = body
        .get("totals")
        .and_then(|v| v.as_object())
        .ok_or_else(|| "energy cost unavailable (bad payload)".to_string())?;
    for key in ["kwh", "energy_eur", "power_eur", "total_eur"] {
        let ok = totals
            .get(key)
            .and_then(|v| v.as_f64())
            .map(|n| n.is_finite())
            .unwrap_or(false);
        if !ok {
            return Err("energy cost unavailable (bad payload)".to_string());
        }
    }
    if !body.get("days").map(|d| d.is_array()).unwrap_or(false) {
        return Err("energy cost unavailable (bad payload)".to_string());
    }
    Ok(())
}

#[tauri::command]
async fn fetch_mystique_energy_cost(days: Option<i64>) -> Result<serde_json::Value, String> {
    let path = energy_cost_path(days)?;
    load_env();
    let tok = token()?;
    let base = base_url();
    let res = http()?
        .get(format!("{base}{path}"))
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("energy cost", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        let detail = res
            .json::<serde_json::Value>()
            .await
            .ok()
            .and_then(|v| v.get("detail").and_then(|d| d.as_str()).map(|s| s.to_string()));
        return Err(energy_cost_503(detail.as_deref()));
    }
    // 504 is http_text (red). The body is not read for a stale detail.
    if !status.is_success() {
        return Err(http_text("energy cost", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("energy cost", "JSON", e))?;
    energy_cost_schema(&body)?;
    Ok(body)
}

/// v1.60: Mystique power receive continuity. The window is a constant. No caller input.
const CONTINUITY_PATH: &str = "/telemetry/mystique/power/continuity?window_s=3600";

fn continuity_503(detail: Option<&str>) -> String {
    match detail {
        Some("no power_w history yet") => "no power_w history yet (FastAPI 503)".to_string(),
        _ => http_text("continuity", 503),
    }
}

/// schema_version 1 is ok. Any other number is the fixed unsupported-schema string.
/// A missing schema_version is a bad payload (the card shows no numbers either way).
fn continuity_schema(body: &serde_json::Value) -> Result<(), String> {
    match body.get("schema_version").and_then(|v| v.as_i64()) {
        Some(1) => Ok(()),
        Some(_) => Err("continuity: unsupported schema".to_string()),
        None => Err("continuity unavailable (bad payload)".to_string()),
    }
}

#[tauri::command]
async fn fetch_mystique_power_continuity() -> Result<serde_json::Value, String> {
    load_env();
    let tok = token()?;
    let base = base_url();
    let res = http()?
        .get(format!("{base}{CONTINUITY_PATH}"))
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("continuity", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        let detail = res
            .json::<serde_json::Value>()
            .await
            .ok()
            .and_then(|v| v.get("detail").and_then(|d| d.as_str()).map(|s| s.to_string()));
        return Err(continuity_503(detail.as_deref()));
    }
    // 504 is http_text (red). The body is not read for a stale detail.
    if !status.is_success() {
        return Err(http_text("continuity", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("continuity", "JSON", e))?;
    continuity_schema(&body)?;
    Ok(body)
}

/// v1.63: two constant paths. The window is never formatted into the URL.
const POWER_STATS_PATH_900: &str = "/telemetry/mystique/power/stats?window_s=900";
const POWER_STATS_PATH_3600: &str = "/telemetry/mystique/power/stats?window_s=3600";

fn power_stats_path(window_s: i64) -> Result<&'static str, String> {
    match window_s {
        900 => Ok(POWER_STATS_PATH_900),
        3600 => Ok(POWER_STATS_PATH_3600),
        _ => Err("power stats unavailable".to_string()),
    }
}

fn power_stats_503(detail: Option<&str>) -> String {
    match detail {
        Some("no power_w history yet") => "no power_w history yet (FastAPI 503)".to_string(),
        _ => "power stats unavailable (HTTP 503)".to_string(),
    }
}

/// schema_version 1 is ok. Any other number is the fixed unsupported-schema string.
/// A missing schema_version is a bad payload (the card shows no numbers either way).
fn power_stats_schema(body: &serde_json::Value) -> Result<(), String> {
    match body.get("schema_version").and_then(|v| v.as_i64()) {
        Some(1) => Ok(()),
        Some(_) => Err("power stats: unsupported schema".to_string()),
        None => Err("power stats unavailable (bad payload)".to_string()),
    }
}

/// Bearer header redacted from Debug. An invalid value is the fixed unavailable string.
fn power_stats_bearer(tok: &str) -> Result<reqwest::header::HeaderValue, String> {
    let mut value = reqwest::header::HeaderValue::from_str(&format!("Bearer {tok}"))
        .map_err(|_| "power stats unavailable".to_string())?;
    value.set_sensitive(true);
    Ok(value)
}

#[tauri::command]
async fn fetch_mystique_power_stats(window_s: i64) -> Result<serde_json::Value, String> {
    let path = power_stats_path(window_s)?;
    load_env();
    let tok = token()?;
    let auth = power_stats_bearer(&tok)?;
    let base = base_url();
    let res = http()?
        .get(format!("{base}{path}"))
        .header(reqwest::header::AUTHORIZATION, auth)
        .send()
        .await
        .map_err(|e| net_err("power stats", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        let detail = res
            .json::<serde_json::Value>()
            .await
            .ok()
            .and_then(|v| v.get("detail").and_then(|d| d.as_str()).map(|s| s.to_string()));
        return Err(power_stats_503(detail.as_deref()));
    }
    // 504 is http_text (red). The body is not read for a stale detail.
    if !status.is_success() {
        return Err(http_text("power stats", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("power stats", "JSON", e))?;
    power_stats_schema(&body)?;
    Ok(body)
}

/// v1.66: Mystique calendar-month energy. The 12 is a constant. No caller input.
const ENERGY_MONTHS_PATH: &str = "/telemetry/mystique/energy/months?months=12";

fn energy_months_503(detail: Option<&str>) -> String {
    match detail {
        Some("no energy snapshots yet") => "no energy snapshots yet (FastAPI 503)".to_string(),
        _ => "energy months unavailable (HTTP 503)".to_string(),
    }
}

/// schema_version 1 is ok. Any other number is the fixed unsupported-schema string.
/// A missing schema_version is a bad payload (the card shows no numbers either way).
fn energy_months_schema(body: &serde_json::Value) -> Result<(), String> {
    match body.get("schema_version").and_then(|v| v.as_i64()) {
        Some(1) => Ok(()),
        Some(_) => Err("energy months: unsupported schema".to_string()),
        None => Err("energy months unavailable (bad payload)".to_string()),
    }
}

/// Bearer header redacted from Debug. An invalid value is the fixed unavailable string.
fn energy_months_bearer(tok: &str) -> Result<reqwest::header::HeaderValue, String> {
    let mut value = reqwest::header::HeaderValue::from_str(&format!("Bearer {tok}"))
        .map_err(|_| "energy months unavailable".to_string())?;
    value.set_sensitive(true);
    Ok(value)
}

#[tauri::command]
async fn fetch_mystique_energy_months() -> Result<serde_json::Value, String> {
    load_env();
    let tok = token()?;
    let auth = energy_months_bearer(&tok)?;
    let base = base_url();
    let res = http()?
        .get(format!("{base}{ENERGY_MONTHS_PATH}"))
        .header(reqwest::header::AUTHORIZATION, auth)
        .send()
        .await
        .map_err(|e| net_err("energy months", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        let detail = res
            .json::<serde_json::Value>()
            .await
            .ok()
            .and_then(|v| v.get("detail").and_then(|d| d.as_str()).map(|s| s.to_string()));
        return Err(energy_months_503(detail.as_deref()));
    }
    // 504 is http_text (red). The body is not read for a stale detail.
    if !status.is_success() {
        return Err(http_text("energy months", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("energy months", "JSON", e))?;
    energy_months_schema(&body)?;
    Ok(body)
}

// v1.29 (R1-desktop): read-only relay state for the Relays card (GET /telemetry/sabretooth/relays,
// magneto-api 0.107.0). Always Ok: {"code": u16|null, "body": json|null, "timeout": bool}. All mapping and
// wording live in src/relays.js (pinned to magneto-web lib/relays.mjs by the shared golden). GET only —
// no write, no command path; the path is a constant (no caller-supplied route).
const RELAYS_PATH: &str = "/telemetry/sabretooth/relays";

pub fn relays_result(code: Option<u16>, body: Option<serde_json::Value>, timeout: bool) -> serde_json::Value {
    let body = if code == Some(200) { body } else { None };
    serde_json::json!({ "code": code, "body": body, "timeout": timeout && code.is_none() })
}

#[tauri::command]
async fn fetch_sabretooth_relays() -> Result<serde_json::Value, String> {
    load_env();
    let Ok(tok) = token() else { return Ok(relays_result(None, None, false)) };
    let Ok(client) = http() else { return Ok(relays_result(None, None, false)) };
    let res = match client
        .get(format!("{}{RELAYS_PATH}", base_url()))
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => return Ok(relays_result(None, None, e.is_timeout())),
    };
    let code = res.status().as_u16();
    if code != 200 {
        return Ok(relays_result(Some(code), None, false));
    }
    match res.json::<serde_json::Value>().await {
        Ok(b) => Ok(relays_result(Some(200), Some(b), false)),
        Err(_) => Ok(relays_result(Some(200), Some(serde_json::Value::Null), false)),
    }
}

// v1.46: read-only Sabretooth link health for the link-health card (GET /telemetry/sabretooth/link-health,
// magneto-api 0.111.0). Same contract as fetch_sabretooth_relays: always Ok({code, body, timeout}) via
// relays_result; all mapping and wording live in src/link-health.js (model copied from magneto-web
// lib/link-health.mjs). GET only — no write, no command path; the path is a constant. No error text leaves here.
const LINK_HEALTH_PATH: &str = "/telemetry/sabretooth/link-health";

#[tauri::command]
async fn fetch_sabretooth_link_health() -> Result<serde_json::Value, String> {
    load_env();
    let Ok(tok) = token() else { return Ok(relays_result(None, None, false)) };
    let Ok(client) = http() else { return Ok(relays_result(None, None, false)) };
    let res = match client
        .get(format!("{}{LINK_HEALTH_PATH}", base_url()))
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => return Ok(relays_result(None, None, e.is_timeout())),
    };
    let code = res.status().as_u16();
    if code != 200 {
        return Ok(relays_result(Some(code), None, false));
    }
    match res.json::<serde_json::Value>().await {
        Ok(b) => Ok(relays_result(Some(200), Some(b), false)),
        Err(_) => Ok(relays_result(Some(200), Some(serde_json::Value::Null), false)),
    }
}

// v1.52: read-only leaf ages (GET /telemetry/leaves/age) and Sabretooth DHT 1 h / 24 h stats
// (GET /telemetry/sabretooth/dht/stats), magneto-api 0.112.0. Same contract as fetch_sabretooth_link_health:
// always Ok({code, body, timeout}) via relays_result; all mapping and wording live in src/leaves-age.js and
// src/dht-stats.js (models copied from magneto-web lib/leaves-age.mjs and lib/dht-stats.mjs @ 9d76ccc6).
// GET only — no write, no command path; the paths are constants. No error text leaves here.
const LEAVES_AGE_PATH: &str = "/telemetry/leaves/age";
const DHT_STATS_PATH: &str = "/telemetry/sabretooth/dht/stats";

#[tauri::command]
async fn fetch_leaves_age() -> Result<serde_json::Value, String> {
    load_env();
    let Ok(tok) = token() else { return Ok(relays_result(None, None, false)) };
    let Ok(client) = http() else { return Ok(relays_result(None, None, false)) };
    let res = match client
        .get(format!("{}{LEAVES_AGE_PATH}", base_url()))
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => return Ok(relays_result(None, None, e.is_timeout())),
    };
    let code = res.status().as_u16();
    if code != 200 {
        return Ok(relays_result(Some(code), None, false));
    }
    match res.json::<serde_json::Value>().await {
        Ok(b) => Ok(relays_result(Some(200), Some(b), false)),
        Err(_) => Ok(relays_result(Some(200), Some(serde_json::Value::Null), false)),
    }
}

#[tauri::command]
async fn fetch_sabretooth_dht_stats() -> Result<serde_json::Value, String> {
    load_env();
    let Ok(tok) = token() else { return Ok(relays_result(None, None, false)) };
    let Ok(client) = http() else { return Ok(relays_result(None, None, false)) };
    let res = match client
        .get(format!("{}{DHT_STATS_PATH}", base_url()))
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => return Ok(relays_result(None, None, e.is_timeout())),
    };
    let code = res.status().as_u16();
    if code != 200 {
        return Ok(relays_result(Some(code), None, false));
    }
    match res.json::<serde_json::Value>().await {
        Ok(b) => Ok(relays_result(Some(200), Some(b), false)),
        Err(_) => Ok(relays_result(Some(200), Some(serde_json::Value::Null), false)),
    }
}

// v1.11: ONE GET /telemetry/sabretooth/sentinel/snapshot (magneto-api 0.103.0) feeds the 25 Sabretooth cards.
// Each card gets exactly the Ok / Err text the removed v1.11 single-route commands gave (v1.12: frozen golden
// scripts/fixtures/snapshot-results.json "singles", recorded by f0e7ef9's real commands).
// Only visible difference (accepted, pinned): a transport error names the snapshot URL.
const SNAPSHOT_LEAVES: [(&str, &str); 24] = [
    ("door", "door"), ("manual", "manual"), ("auto", "auto"), ("cmd-230v", "cmd_230v"),
    ("d1", "d1"), ("d2", "d2"), ("d3", "d3"), ("d4", "d4"), ("d5", "d5"), ("d6", "d6"), ("d7", "d7"),
    ("d8", "d8"), ("d9", "d9"), ("kb", "kb"), ("k1", "k1"), ("k2", "k2"), ("k3", "k3"), ("k4", "k4"),
    ("k5", "k5"), ("k6", "k6"), ("k7", "k7"), ("k8", "k8"), ("k9", "k9"), ("id1", "id1"),
];

fn snap_err(t: String) -> serde_json::Value {
    serde_json::json!({ "err": t })
}

/// Same error for every card, labelled per card (transport / JSON failure of the one request).
fn snapshot_fail(text: impl Fn(&str) -> String) -> serde_json::Value {
    let mut m = serde_json::Map::new();
    m.insert("status".into(), snap_err(text("status")));
    for (n, _) in SNAPSHOT_LEAVES {
        m.insert(n.into(), snap_err(text(n)));
    }
    serde_json::Value::Object(m)
}

/// Pure mapper: HTTP code + parsed body (2xx) → {"status": {ok|err}, "<route name>": {ok|err}, ...}.
fn snapshot_texts(code: u16, body: Option<&serde_json::Value>) -> serde_json::Value {
    if !(200..300).contains(&code) || body.is_none() {
        return snapshot_fail(|n| {
            if code == 503 {
                if n == "status" { "no status yet (FastAPI 503)".to_string() } else { format!("no sentinel {n} yet (FastAPI 503)") }
            } else if code == 401 {
                "unauthorized (check MAGNETO_API_TOKEN)".to_string()
            } else if code == 504 {
                format!("{n} HTTP 504") // same text as a link-down leaf in a 200 body (Q5: unchanged in v1.48)
            } else {
                http_text(n, code)
            }
        });
    }
    let b = body.unwrap();
    let mut m = serde_json::Map::new();
    let ld: Vec<&str> = b.get("link_down").and_then(|v| v.as_array())
        .map(|a| a.iter().filter_map(|x| x.as_str()).collect()).unwrap_or_default();
    let st = b.get("status");
    m.insert("status".into(), match st.and_then(|v| v.as_str()) {
        Some(s) if s == "online" || s == "offline" => serde_json::json!({ "ok": { "status": s } }),
        _ if st.map(|v| v.is_null()).unwrap_or(false) && b.get("status_link_down").and_then(|v| v.as_bool()) == Some(true) =>
            snap_err("status HTTP 504".into()),
        _ if st.map(|v| v.is_null()).unwrap_or(false) && b.get("status_link_down").map(|v| v.is_boolean()).unwrap_or(false) =>
            snap_err("no status yet (FastAPI 503)".into()),
        _ => snap_err("invalid status payload".into()),
    });
    let leaves = b.get("leaves").and_then(|v| v.as_object());
    for (n, key) in SNAPSHOT_LEAVES {
        let v = leaves.and_then(|l| l.get(n));
        let good = |s: &str| if n == "door" { s == "OPEN" || s == "CLOSED" } else { s == "ON" || s == "OFF" };
        let r = match v {
            Some(serde_json::Value::String(s)) if good(s) => serde_json::json!({ "ok": { key: s } }),
            Some(serde_json::Value::Null) if ld.contains(&n) => snap_err(format!("{n} HTTP 504")),
            Some(serde_json::Value::Null) => snap_err(format!("no sentinel {n} yet (FastAPI 503)")),
            _ => snap_err(format!("invalid {key} payload")),
        };
        m.insert(n.into(), r);
    }
    serde_json::Value::Object(m)
}

#[tauri::command]
async fn fetch_sentinel_snapshot() -> Result<serde_json::Value, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/sentinel/snapshot", base_url());
    let client = http()?;
    let res = match client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => {
            let (to, de) = (e.is_timeout(), e.is_decode());
            return Ok(snapshot_fail(|n| friendly_net(n, to, de)));
        }
    };
    let code = res.status().as_u16();
    if !(200..300).contains(&code) {
        return Ok(snapshot_texts(code, None));
    }
    match res.json::<serde_json::Value>().await {
        Ok(b) => Ok(snapshot_texts(code, Some(&b))),
        Err(e) => {
            let (to, de) = (e.is_timeout(), e.is_decode());
            Ok(snapshot_fail(|n| friendly_net(n, to, de)))
        }
    }
}

// v1.14: ONE GET /telemetry/mystique/snapshot (magneto-api 0.104.0) feeds the five Mystique cards of the 12 s render.
// Each card gets exactly the Ok / Err text the five single-route commands gave (removed in v1.15; their results
// are frozen in scripts/fixtures/mystique-results.json "singles"). Accepted changes:
// V1 the link-down text has no "(grace G s)" part (not in the snapshot); V2 a transport error names the snapshot URL.
const MYSTIQUE_SNAPSHOT_PATH: &str = "/telemetry/mystique/snapshot";
/// (card key, snapshot leaf, single-command label, invalid-payload text) in card order.
const MYSTIQUE_LEAVES: [(&str, &str, &str, &str); 5] = [
    ("power", "power_w", "power", "invalid power payload"),
    ("voltage", "voltage_v", "mystique voltage", "invalid mystique voltage payload"),
    ("current", "current_a", "mystique current", "invalid mystique current payload"),
    ("frequency", "frequency_hz", "mystique frequency", "invalid mystique frequency payload"),
    ("energy", "energy_wh", "mystique energy", "invalid mystique energy payload"),
];

/// Same error for the five cards, labelled per card (transport / JSON failure of the one request).
fn mystique_fail(text: impl Fn(&str, &str) -> String) -> serde_json::Value {
    let mut m = serde_json::Map::new();
    for (key, leaf, label, _) in MYSTIQUE_LEAVES {
        m.insert(key.into(), snap_err(text(leaf, label)));
    }
    serde_json::Value::Object(m)
}

/// stale_text's filter on an already-parsed detail.
fn mystique_stale(leaf: &str, d: Option<&str>) -> String {
    let prefix = format!("{leaf} stale: ");
    d.filter(|d| d.starts_with(&prefix) && d.chars().count() <= STALE_DETAIL_MAX)
        .map(str::to_string)
        .unwrap_or_else(|| format!("{leaf} stale (HTTP 504)"))
}

/// Pure mapper: HTTP code + parsed body (2xx) → {"power": {ok|err}, "voltage": …, "current", "frequency", "energy"}.
fn mystique_texts(code: u16, body: Option<&serde_json::Value>) -> serde_json::Value {
    if !(200..300).contains(&code) || body.is_none() {
        return mystique_fail(|leaf, label| match code {
            503 => format!("no {leaf} yet (FastAPI 503)"),
            401 => "unauthorized (check MAGNETO_API_TOKEN)".to_string(),
            504 => format!("{leaf} stale (HTTP 504)"),
            _ => http_text(label, code),
        });
    }
    let b = body.unwrap();
    let leaves = b.get("leaves").and_then(|v| v.as_object());
    let stale = b.get("stale").and_then(|v| v.as_object());
    let ld: Vec<&str> = b.get("link_down").and_then(|v| v.as_array())
        .map(|a| a.iter().filter_map(|x| x.as_str()).collect()).unwrap_or_default();
    let down = b.get("mqtt_down_for_s").and_then(|v| v.as_f64()).filter(|x| x.is_finite());
    let num = |k: &str| leaves.and_then(|l| l.get(k)).and_then(|v| v.as_f64());
    let mut m = serde_json::Map::new();
    for (key, leaf, _, invalid) in MYSTIQUE_LEAVES {
        let ok = match leaf {
            "power_w" => num(leaf).map(|v| serde_json::json!({ "power_w": v })),
            "energy_wh" => match (num("energy_kwh").filter(|x| x.is_finite()), num(leaf).filter(|x| x.is_finite())) {
                (Some(k), Some(w)) => Some(serde_json::json!({ "energy_kwh": k, "energy_wh": w })),
                _ => None,
            },
            _ => num(leaf).filter(|x| x.is_finite()).map(|v| serde_json::json!({ leaf: v })),
        };
        let is_null = leaves.and_then(|l| l.get(leaf)).map(|v| v.is_null()).unwrap_or(false);
        let r = if let Some(o) = ok {
            serde_json::json!({ "ok": o })
        } else if is_null && ld.contains(&leaf) {
            snap_err(match down {
                Some(n) => format!("{leaf} stale: mqtt link down {} s", n.round() as i64),
                None => format!("{leaf} stale (HTTP 504)"),
            })
        } else if is_null && stale.map(|s| s.contains_key(leaf)).unwrap_or(false) {
            snap_err(mystique_stale(leaf, stale.and_then(|s| s.get(leaf)).and_then(|v| v.as_str())))
        } else if is_null {
            snap_err(format!("no {leaf} yet (FastAPI 503)"))
        } else {
            snap_err(invalid.to_string())
        };
        m.insert(key.into(), r);
    }
    serde_json::Value::Object(m)
}

#[tauri::command]
async fn fetch_mystique_snapshot() -> Result<serde_json::Value, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}{MYSTIQUE_SNAPSHOT_PATH}", base_url());
    let client = http()?;
    let res = match client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => {
            let (to, de) = (e.is_timeout(), e.is_decode());
            return Ok(mystique_fail(|_, label| friendly_net(label, to, de)));
        }
    };
    let code = res.status().as_u16();
    if !(200..300).contains(&code) {
        return Ok(mystique_texts(code, None));
    }
    match res.json::<serde_json::Value>().await {
        Ok(b) => Ok(mystique_texts(code, Some(&b))),
        Err(e) => {
            let (to, de) = (e.is_timeout(), e.is_decode());
            Ok(mystique_fail(|_, label| friendly_net(label, to, de)))
        }
    }
}


// v1.20: Energy today card + hours strip from ONE GET /telemetry/mystique/energy/snapshot?days=1 (magneto-api 0.105.0).
// days=1 (Benje): the days part is unused in the render; the days strip keeps its own fetch_mystique_energy_days (300 s).
// Pure mapper onto exactly the Ok / Err the kept (uncalled) fetch_mystique_energy_today / _hours give (frozen in
// scripts/fixtures/energy-singles.json). Accepted: V1 link-down text without "(grace G s)"; V2 a transport error names the
// snapshot URL. No fallback to the single routes (also on 404).
const ENERGY_SNAPSHOT_PATH: &str = "/telemetry/mystique/energy/snapshot?days=1";
/// (part, single-command label, builder-None default detail, invalid-payload text)
const ENERGY_PARTS: [(&str, &str, &str, &str); 2] = [
    ("today", "mystique energy today", "no energy today yet", "invalid mystique energy today payload"),
    ("hours", "mystique energy hours", "no energy hours yet", "invalid mystique energy hours payload"),
];

fn energy_fail(text: impl Fn(&str) -> String) -> serde_json::Value {
    let mut m = serde_json::Map::new();
    for (part, label, _, _) in ENERGY_PARTS {
        m.insert(part.into(), snap_err(text(label)));
    }
    serde_json::Value::Object(m)
}

fn energy_ok<T: Serialize>(r: Result<T, String>) -> serde_json::Value {
    match r {
        Ok(v) => serde_json::json!({ "ok": v }),
        Err(e) => snap_err(e),
    }
}

/// Pure mapper: HTTP code + parsed body (None if not JSON) → {"today": {ok|err}, "hours": {ok|err}}.
fn energy_texts(code: u16, body: Option<&serde_json::Value>) -> serde_json::Value {
    let detail = body.and_then(|b| b.get("detail")).and_then(|v| v.as_str());
    if !(200..300).contains(&code) {
        let mut m = serde_json::Map::new();
        for (part, label, dflt, _) in ENERGY_PARTS {
            let t = match code {
                503 => format!("{} (FastAPI 503)", detail.unwrap_or(dflt)),
                401 => "unauthorized (check MAGNETO_API_TOKEN)".to_string(),
                504 => mystique_stale("energy_wh", detail),
                _ => http_text(label, code),
            };
            m.insert(part.into(), snap_err(t));
        }
        return serde_json::Value::Object(m);
    }
    let b = body.cloned().unwrap_or(serde_json::Value::Null);
    let parts = b.get("parts").and_then(|v| v.as_object());
    let un = b.get("unavailable").and_then(|v| v.as_object());
    let stale = b.get("stale").and_then(|v| v.as_object());
    let ld: Vec<&str> = b.get("link_down").and_then(|v| v.as_array())
        .map(|a| a.iter().filter_map(|x| x.as_str()).collect()).unwrap_or_default();
    let down = b.get("mqtt_down_for_s").and_then(|v| v.as_f64()).filter(|x| x.is_finite());
    let mut m = serde_json::Map::new();
    for (part, _, dflt, invalid) in ENERGY_PARTS {
        let pv = parts.and_then(|p| p.get(part)).filter(|v| v.is_object());
        let r = if let Some(v) = pv {
            if part == "today" { energy_ok(parse_energy_today_body(v)) } else { energy_ok(parse_energy_hours_body(v)) }
        } else if ld.contains(&part) {
            snap_err(match down {
                Some(n) => format!("energy_wh stale: mqtt link down {} s", n.round() as i64),
                None => "energy_wh stale (HTTP 504)".to_string(),
            })
        } else if stale.map(|s| s.contains_key(part)).unwrap_or(false) {
            snap_err(mystique_stale("energy_wh", stale.and_then(|s| s.get(part)).and_then(|v| v.as_str())))
        } else if un.map(|s| s.contains_key(part)).unwrap_or(false) {
            snap_err(format!("{} (FastAPI 503)", un.and_then(|s| s.get(part)).and_then(|v| v.as_str()).unwrap_or(dflt)))
        } else {
            snap_err(invalid.to_string())
        };
        m.insert(part.into(), r);
    }
    serde_json::Value::Object(m)
}

#[tauri::command]
async fn fetch_mystique_energy_snapshot() -> Result<serde_json::Value, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}{ENERGY_SNAPSHOT_PATH}", base_url());
    let client = http()?;
    let res = match client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => {
            let (to, de) = (e.is_timeout(), e.is_decode());
            return Ok(energy_fail(|label| friendly_net(label, to, de)));
        }
    };
    let code = res.status().as_u16();
    match res.json::<serde_json::Value>().await {
        Ok(b) => Ok(energy_texts(code, Some(&b))),
        Err(_) if !(200..300).contains(&code) => Ok(energy_texts(code, None)),
        Err(e) => {
            let (to, de) = (e.is_timeout(), e.is_decode());
            Ok(energy_fail(|label| friendly_net(label, to, de)))
        }
    }
}

// v1.73: read-only Mystique energy integrity (GET /telemetry/mystique/ingest).
// Always Ok({code, body, reason}). `reason` is null only for a 200 object whose uptime_s is a
// finite number; the body is that JSON, unparsed. Every other path sets one of the 8 closed
// reasons and no Err string. The strict parse_ingest_health_body parser is not used.
const INTEGRITY_PATH: &str = "/telemetry/mystique/ingest";

enum IntegrityOutcome {
    NoToken,
    ClientBuild,
    Send { timeout: bool },
    Status(u16),
    BodyRead { timeout: bool },
    Json(serde_json::Value),
}

fn integrity_pack(code: Option<u16>, body: Option<serde_json::Value>, reason: Option<&str>) -> serde_json::Value {
    serde_json::json!({ "code": code, "body": body, "reason": reason })
}

fn integrity_result(outcome: IntegrityOutcome) -> serde_json::Value {
    match outcome {
        IntegrityOutcome::NoToken => integrity_pack(None, None, Some("token_unset")),
        IntegrityOutcome::ClientBuild => integrity_pack(None, None, Some("unreachable")),
        IntegrityOutcome::Send { timeout: true } => integrity_pack(None, None, Some("timeout")),
        IntegrityOutcome::Send { timeout: false } => integrity_pack(None, None, Some("unreachable")),
        IntegrityOutcome::Status(401) => integrity_pack(Some(401), None, Some("unauthorized")),
        IntegrityOutcome::Status(404) => integrity_pack(Some(404), None, Some("not_found")),
        IntegrityOutcome::Status(code) => integrity_pack(Some(code), None, Some("http_error")),
        IntegrityOutcome::BodyRead { timeout: true } => integrity_pack(None, None, Some("timeout")),
        IntegrityOutcome::BodyRead { timeout: false } => integrity_pack(Some(200), None, Some("bad_json")),
        IntegrityOutcome::Json(body) => {
            let ok = body
                .as_object()
                .and_then(|o| o.get("uptime_s"))
                .and_then(serde_json::Value::as_f64)
                .is_some_and(|n| n.is_finite());
            if ok {
                integrity_pack(Some(200), Some(body), None)
            } else {
                integrity_pack(Some(200), None, Some("bad_payload"))
            }
        }
    }
}

#[tauri::command]
async fn fetch_mystique_integrity() -> Result<serde_json::Value, String> {
    load_env();
    let Ok(tok) = token() else {
        return Ok(integrity_result(IntegrityOutcome::NoToken));
    };
    let Ok(client) = http() else {
        return Ok(integrity_result(IntegrityOutcome::ClientBuild));
    };
    let res = match client
        .get(format!("{}{INTEGRITY_PATH}", base_url()))
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => return Ok(integrity_result(IntegrityOutcome::Send { timeout: e.is_timeout() })),
    };
    let code = res.status().as_u16();
    if code != 200 {
        return Ok(integrity_result(IntegrityOutcome::Status(code)));
    }
    match res.json::<serde_json::Value>().await {
        Ok(body) => Ok(integrity_result(IntegrityOutcome::Json(body))),
        Err(e) => Ok(integrity_result(IntegrityOutcome::BodyRead { timeout: e.is_timeout() })),
    }
}

// v1.82: read-only state saving (GET /state/persist).
// Always Ok({code, body, reason}). `reason` is null only for a 200 JSON object. The body is at most
// the 11 saver keys, and a missing key stays missing. `last_error` is replaced by its category id
// before the value can reach the WebView (null stays null; an id the card already knows passes
// through; any other string is "other"; a non-string is JSON false so the card shows a bad payload).
// No path, env value, token or API error text is returned. Send and body-read errors test
// is_timeout() before any decode classification: a stalled body is a timeout, not a bad payload.
const STATE_PERSIST_PATH: &str = "/state/persist";

const STATE_PERSIST_KEYS: [&str; 11] = [
    "enabled",
    "interval_s",
    "writes_ok",
    "writes_failed",
    "skipped_unchanged",
    "bytes_last",
    "bytes_total",
    "last_write_t",
    "last_write_age_s",
    "last_error",
    "last_error_t",
];

enum StatePersistOutcome {
    NoToken,
    ClientBuild,
    Send { timeout: bool },
    Status(u16),
    BodyRead { timeout: bool },
    Json(serde_json::Value),
}

fn state_persist_pack(code: Option<u16>, body: Option<serde_json::Value>, reason: Option<&str>) -> serde_json::Value {
    serde_json::json!({ "code": code, "body": body, "reason": reason })
}

fn state_persist_class_id(name: &str) -> Option<&'static str> {
    match name {
        "PermissionError" => Some("permission"),
        "FileNotFoundError" => Some("missing"),
        "NotADirectoryError" | "IsADirectoryError" => Some("notdir"),
        "OSError" => Some("os"),
        _ => None,
    }
}

/// Category for `last_error`. Same ids as web `classify`, except a non-string becomes JSON `false`
/// (web normalizes before it picks, so a non-string there is already a bad payload).
fn state_persist_last_error(v: &serde_json::Value) -> serde_json::Value {
    match v {
        serde_json::Value::Null => serde_json::Value::Null,
        serde_json::Value::String(s) => {
            let id = if let Some(known) = state_persist_class_id(s) {
                known
            } else {
                match s.as_str() {
                    "permission" | "missing" | "notdir" | "os" | "other" => s.as_str(),
                    _ => "other",
                }
            };
            serde_json::Value::String(id.to_string())
        }
        _ => serde_json::Value::Bool(false),
    }
}

fn state_persist_pick(obj: &serde_json::Map<String, serde_json::Value>) -> serde_json::Value {
    let mut out = serde_json::Map::new();
    for key in STATE_PERSIST_KEYS {
        if let Some(v) = obj.get(key) {
            let copied = if key == "last_error" {
                state_persist_last_error(v)
            } else {
                v.clone()
            };
            out.insert(key.to_string(), copied);
        }
    }
    serde_json::Value::Object(out)
}

fn state_persist_result(outcome: StatePersistOutcome) -> serde_json::Value {
    match outcome {
        StatePersistOutcome::NoToken => state_persist_pack(None, None, Some("token_unset")),
        StatePersistOutcome::ClientBuild => state_persist_pack(None, None, Some("unreachable")),
        StatePersistOutcome::Send { timeout: true } => state_persist_pack(None, None, Some("timeout")),
        StatePersistOutcome::Send { timeout: false } => state_persist_pack(None, None, Some("unreachable")),
        StatePersistOutcome::Status(401) => state_persist_pack(Some(401), None, Some("unauthorized")),
        StatePersistOutcome::Status(404) => state_persist_pack(Some(404), None, Some("not_found")),
        StatePersistOutcome::Status(code) => state_persist_pack(Some(code), None, Some("http_error")),
        StatePersistOutcome::BodyRead { timeout: true } => state_persist_pack(None, None, Some("timeout")),
        StatePersistOutcome::BodyRead { timeout: false } => state_persist_pack(Some(200), None, Some("bad_json")),
        StatePersistOutcome::Json(body) => match body.as_object() {
            Some(obj) => state_persist_pack(Some(200), Some(state_persist_pick(obj)), None),
            None => state_persist_pack(Some(200), None, Some("bad_payload")),
        },
    }
}

#[tauri::command]
async fn fetch_state_persist() -> Result<serde_json::Value, String> {
    load_env();
    let Ok(tok) = token() else {
        return Ok(state_persist_result(StatePersistOutcome::NoToken));
    };
    let Ok(client) = http() else {
        return Ok(state_persist_result(StatePersistOutcome::ClientBuild));
    };
    let res = match client
        .get(format!("{}{STATE_PERSIST_PATH}", base_url()))
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => return Ok(state_persist_result(StatePersistOutcome::Send { timeout: e.is_timeout() })),
    };
    let code = res.status().as_u16();
    if code != 200 {
        return Ok(state_persist_result(StatePersistOutcome::Status(code)));
    }
    match res.json::<serde_json::Value>().await {
        Ok(body) => Ok(state_persist_result(StatePersistOutcome::Json(body))),
        Err(e) => Ok(state_persist_result(StatePersistOutcome::BodyRead { timeout: e.is_timeout() })),
    }
}

// v1.85: GET /telemetry/mystique/energy/midnights?days=31 (magneto-api v1.83, main bff59196). One fixed path
// literal: nothing from the webview reaches the query. Returns only {code, body, reason}. body is the consumed
// keys (web lib/midnights.mjs pickMidnights :135-146): source, tz, as_of_t, stored.retention_days and any extra key
// are dropped before the value can reach the WebView. A 503 detail is compared for equality with the two fixed API
// strings (api:app/main.py:613-623) and becomes a reason id; no API text is ever returned. Send and body-read
// errors test is_timeout() before any decode classification: a stalled body is a timeout, not a bad payload.
const MIDNIGHTS_PATH: &str = "/telemetry/mystique/energy/midnights?days=31";
const MIDNIGHTS_TOP_KEYS: [&str; 4] = ["schema_version", "as_of", "today", "days_requested"];
const MIDNIGHTS_STORED_KEYS: [&str; 3] = ["count", "first_day", "last_day"];
const MIDNIGHTS_ROW_KEYS: [&str; 5] = ["date", "wh", "kwh", "t", "late"];
const MIDNIGHTS_TOTALS_KEYS: [&str; 3] = ["present", "missing", "late"];
const MIDNIGHTS_MAX_ROWS: usize = 400;

enum MidnightsOutcome {
    NoToken,
    ClientBuild,
    Send { timeout: bool },
    Status(u16),
    Unavailable(Option<serde_json::Value>),
    BodyRead { timeout: bool },
    Json(serde_json::Value),
}

fn midnights_pack(code: Option<u16>, body: Option<serde_json::Value>, reason: Option<&str>) -> serde_json::Value {
    serde_json::json!({ "code": code, "body": body, "reason": reason })
}

fn midnights_copy(src: &serde_json::Map<String, serde_json::Value>, keys: &[&str]) -> serde_json::Map<String, serde_json::Value> {
    let mut out = serde_json::Map::new();
    for key in keys {
        if let Some(v) = src.get(*key) {
            out.insert((*key).to_string(), v.clone());
        }
    }
    out
}

/// Consumed keys only. A missing key stays missing and a wrong scalar kind is copied as is (the card's
/// normalizeMidnights turns both into a bad payload). A non-object stored / totals / row, a non-array days or more
/// than 400 rows is None (bad_payload): then nothing of the body reaches the WebView.
fn midnights_pick(obj: &serde_json::Map<String, serde_json::Value>) -> Option<serde_json::Value> {
    let mut out = midnights_copy(obj, &MIDNIGHTS_TOP_KEYS);
    if let Some(v) = obj.get("stored") {
        out.insert("stored".into(), serde_json::Value::Object(midnights_copy(v.as_object()?, &MIDNIGHTS_STORED_KEYS)));
    }
    if let Some(v) = obj.get("days") {
        let rows = v.as_array()?;
        if rows.len() > MIDNIGHTS_MAX_ROWS {
            return None;
        }
        let mut picked = Vec::with_capacity(rows.len());
        for r in rows {
            picked.push(serde_json::Value::Object(midnights_copy(r.as_object()?, &MIDNIGHTS_ROW_KEYS)));
        }
        out.insert("days".into(), serde_json::Value::Array(picked));
    }
    if let Some(v) = obj.get("totals") {
        out.insert("totals".into(), serde_json::Value::Object(midnights_copy(v.as_object()?, &MIDNIGHTS_TOTALS_KEYS)));
    }
    Some(serde_json::Value::Object(out))
}

/// 503 reason: only the two fixed API details, by equality (web mapMidnightsHttp :80-82); anything else is http_error.
fn midnights_503(body: Option<&serde_json::Value>) -> &'static str {
    match body.and_then(|b| b.get("detail")).and_then(|d| d.as_str()) {
        Some("no energy snapshots yet") => "wait",
        Some("timezone unavailable") => "tz",
        _ => "http_error",
    }
}

fn midnights_result(outcome: MidnightsOutcome) -> serde_json::Value {
    match outcome {
        MidnightsOutcome::NoToken => midnights_pack(None, None, Some("token_unset")),
        MidnightsOutcome::ClientBuild => midnights_pack(None, None, Some("unreachable")),
        MidnightsOutcome::Send { timeout: true } => midnights_pack(None, None, Some("timeout")),
        MidnightsOutcome::Send { timeout: false } => midnights_pack(None, None, Some("unreachable")),
        MidnightsOutcome::Status(401) => midnights_pack(Some(401), None, Some("unauthorized")),
        MidnightsOutcome::Status(404) => midnights_pack(Some(404), None, Some("not_found")),
        MidnightsOutcome::Status(code) => midnights_pack(Some(code), None, Some("http_error")),
        MidnightsOutcome::Unavailable(body) => midnights_pack(Some(503), None, Some(midnights_503(body.as_ref()))),
        MidnightsOutcome::BodyRead { timeout: true } => midnights_pack(None, None, Some("timeout")),
        MidnightsOutcome::BodyRead { timeout: false } => midnights_pack(Some(200), None, Some("bad_json")),
        MidnightsOutcome::Json(body) => match body.as_object().and_then(midnights_pick) {
            Some(picked) => midnights_pack(Some(200), Some(picked), None),
            None => midnights_pack(Some(200), None, Some("bad_payload")),
        },
    }
}

#[tauri::command]
async fn fetch_midnights() -> Result<serde_json::Value, String> {
    load_env();
    let Ok(tok) = token() else {
        return Ok(midnights_result(MidnightsOutcome::NoToken));
    };
    let Ok(client) = http() else {
        return Ok(midnights_result(MidnightsOutcome::ClientBuild));
    };
    let res = match client
        .get(format!("{}{MIDNIGHTS_PATH}", base_url()))
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => return Ok(midnights_result(MidnightsOutcome::Send { timeout: e.is_timeout() })),
    };
    let code = res.status().as_u16();
    if code == 503 {
        // Web reads the 503 detail with .catch(() => ({})): any body error is the plain HTTP 503 text.
        return Ok(midnights_result(MidnightsOutcome::Unavailable(res.json::<serde_json::Value>().await.ok())));
    }
    if code != 200 {
        return Ok(midnights_result(MidnightsOutcome::Status(code)));
    }
    match res.json::<serde_json::Value>().await {
        Ok(body) => Ok(midnights_result(MidnightsOutcome::Json(body))),
        Err(e) => Ok(midnights_result(MidnightsOutcome::BodyRead { timeout: e.is_timeout() })),
    }
}

// v1.88: GET /telemetry/mystique/energy/months/cost?months=12 (magneto-api 0.121.0). One fixed path literal: nothing
// from the webview reaches the query. Returns only {code, body, reason}. body is the consumed keys (web
// lib/months-cost.mjs pickMonthsCost @ 77100494 :203-220): source, tz, as_of_t, prices.source / rounding,
// snapshots.retention_days and any extra key are dropped before the value can reach the WebView, and a row's reason
// is one of the two canonical texts on an unknown row, else null (web canonReason :110-113, M-2). A 503 detail is
// compared for equality with the two fixed API strings and becomes a reason id; no API text is ever returned. Send and
// body-read errors test is_timeout() before any decode classification. The card's normalizeMonthsCost validates.
const MONTHS_COST_PATH: &str = "/telemetry/mystique/energy/months/cost?months=12";
const MONTHS_COST_TOP_KEYS: [&str; 4] = ["schema_version", "as_of", "today", "months_requested"];
const MONTHS_COST_PRICE_KEYS: [&str; 3] = ["energy_eur_per_kwh", "power_eur_per_day", "vat_included"];
const MONTHS_COST_SNAP_KEYS: [&str; 3] = ["count", "first_day", "last_day"];
const MONTHS_COST_ROW_KEYS: [&str; 11] = [
    "month", "start_day", "end_day", "days_in_month", "days_covered", "status", "wh", "kwh", "energy_eur", "power_eur", "total_eur",
];
const MONTHS_COST_TOTAL_KEYS: [&str; 11] = [
    "months_ok", "months_partial", "months_in_progress", "months_pending", "months_unknown", "months_priced", "months_unpriced",
    "kwh", "energy_eur", "power_eur", "total_eur",
];
const MONTHS_COST_MAX_ROWS: usize = 24;

enum MonthsCostOutcome {
    NoToken,
    ClientBuild,
    Send { timeout: bool },
    Status(u16),
    Unavailable(Option<serde_json::Value>),
    BodyRead { timeout: bool },
    Json(serde_json::Value),
}

fn months_cost_pack(code: Option<u16>, body: Option<serde_json::Value>, reason: Option<&str>) -> serde_json::Value {
    serde_json::json!({ "code": code, "body": body, "reason": reason })
}

/// The two reason texts the API sends, by equality, on an unknown row only; anything else is null.
fn months_cost_reason(row: &serde_json::Map<String, serde_json::Value>) -> serde_json::Value {
    if row.get("status").and_then(|s| s.as_str()) != Some("unknown") {
        return serde_json::Value::Null;
    }
    match row.get("reason").and_then(|r| r.as_str()) {
        Some("missing snapshot") => serde_json::Value::from("missing snapshot"),
        Some("counter decreased") => serde_json::Value::from("counter decreased"),
        _ => serde_json::Value::Null,
    }
}

/// Consumed keys only. A missing key stays missing and a wrong scalar kind is copied as is (the card's
/// normalizeMonthsCost turns both into a bad payload). A non-object prices / snapshots / totals / row, a non-array
/// months or more than 24 rows is None (bad_payload): then nothing of the body reaches the WebView.
fn months_cost_pick(obj: &serde_json::Map<String, serde_json::Value>) -> Option<serde_json::Value> {
    let mut out = midnights_copy(obj, &MONTHS_COST_TOP_KEYS);
    if let Some(v) = obj.get("prices") {
        out.insert("prices".into(), serde_json::Value::Object(midnights_copy(v.as_object()?, &MONTHS_COST_PRICE_KEYS)));
    }
    if let Some(v) = obj.get("snapshots") {
        out.insert("snapshots".into(), serde_json::Value::Object(midnights_copy(v.as_object()?, &MONTHS_COST_SNAP_KEYS)));
    }
    if let Some(v) = obj.get("months") {
        let rows = v.as_array()?;
        if rows.len() > MONTHS_COST_MAX_ROWS {
            return None;
        }
        let mut picked = Vec::with_capacity(rows.len());
        for r in rows {
            let r = r.as_object()?;
            let mut o = midnights_copy(r, &MONTHS_COST_ROW_KEYS);
            o.insert("reason".into(), months_cost_reason(r));
            picked.push(serde_json::Value::Object(o));
        }
        out.insert("months".into(), serde_json::Value::Array(picked));
    }
    if let Some(v) = obj.get("totals") {
        out.insert("totals".into(), serde_json::Value::Object(midnights_copy(v.as_object()?, &MONTHS_COST_TOTAL_KEYS)));
    }
    Some(serde_json::Value::Object(out))
}

fn months_cost_result(outcome: MonthsCostOutcome) -> serde_json::Value {
    match outcome {
        MonthsCostOutcome::NoToken => months_cost_pack(None, None, Some("token_unset")),
        MonthsCostOutcome::ClientBuild => months_cost_pack(None, None, Some("unreachable")),
        MonthsCostOutcome::Send { timeout: true } => months_cost_pack(None, None, Some("timeout")),
        MonthsCostOutcome::Send { timeout: false } => months_cost_pack(None, None, Some("unreachable")),
        MonthsCostOutcome::Status(401) => months_cost_pack(Some(401), None, Some("unauthorized")),
        MonthsCostOutcome::Status(404) => months_cost_pack(Some(404), None, Some("not_found")),
        MonthsCostOutcome::Status(code) => months_cost_pack(Some(code), None, Some("http_error")),
        MonthsCostOutcome::Unavailable(body) => months_cost_pack(Some(503), None, Some(midnights_503(body.as_ref()))),
        MonthsCostOutcome::BodyRead { timeout: true } => months_cost_pack(None, None, Some("timeout")),
        MonthsCostOutcome::BodyRead { timeout: false } => months_cost_pack(Some(200), None, Some("bad_json")),
        MonthsCostOutcome::Json(body) => match body.as_object().and_then(months_cost_pick) {
            Some(picked) => months_cost_pack(Some(200), Some(picked), None),
            None => months_cost_pack(Some(200), None, Some("bad_payload")),
        },
    }
}

#[tauri::command]
async fn fetch_months_cost() -> Result<serde_json::Value, String> {
    load_env();
    let Ok(tok) = token() else {
        return Ok(months_cost_result(MonthsCostOutcome::NoToken));
    };
    let Ok(client) = http() else {
        return Ok(months_cost_result(MonthsCostOutcome::ClientBuild));
    };
    let res = match client
        .get(format!("{}{MONTHS_COST_PATH}", base_url()))
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => return Ok(months_cost_result(MonthsCostOutcome::Send { timeout: e.is_timeout() })),
    };
    let code = res.status().as_u16();
    if code == 503 {
        // Web reads the 503 detail with .catch(() => ({})): any body error is the plain HTTP 503 text.
        return Ok(months_cost_result(MonthsCostOutcome::Unavailable(res.json::<serde_json::Value>().await.ok())));
    }
    if code != 200 {
        return Ok(months_cost_result(MonthsCostOutcome::Status(code)));
    }
    match res.json::<serde_json::Value>().await {
        Ok(body) => Ok(months_cost_result(MonthsCostOutcome::Json(body))),
        Err(e) => Ok(months_cost_result(MonthsCostOutcome::BodyRead { timeout: e.is_timeout() })),
    }
}

// v1.91: GET /telemetry/mystique/energy/window?start=&end= (magneto-api 0.122.0). The webview is untrusted:
// the two strings are re-validated before any request, and seq only orders this one slot. A newer seq aborts the
// older request in both the header phase and the body phase (the send and the body read run inside the spawned
// task). The slot clears inflight from inside that task (N-135), so a dropped command future cannot wedge it.
const ENERGY_WINDOW_PATH: &str = "/telemetry/mystique/energy/window";

struct EwSlot {
    seq: u64,
    gen: u64,
    inflight: bool,
    abort: Option<tokio::task::AbortHandle>,
}

static EW_SLOT: std::sync::Mutex<EwSlot> = std::sync::Mutex::new(EwSlot { seq: 0, gen: 0, inflight: false, abort: None });

fn ew_lock() -> std::sync::MutexGuard<'static, EwSlot> {
    EW_SLOT.lock().unwrap_or_else(|e| e.into_inner())
}

struct EwClear {
    gen: u64,
}

impl Drop for EwClear {
    fn drop(&mut self) {
        let mut slot = ew_lock();
        if slot.gen == self.gen {
            slot.inflight = false;
            slot.abort = None;
        }
    }
}

fn ew_leap(y: i32) -> bool {
    (y % 4 == 0 && y % 100 != 0) || y % 400 == 0
}

fn ew_dim(y: i32, m: u32) -> u32 {
    match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if ew_leap(y) {
                29
            } else {
                28
            }
        }
        _ => 0,
    }
}

/// Howard Hinnant's civil-from-days inverse. 1970-01-01 is day 0.
fn ew_days(y: i32, m: u32, d: u32) -> i32 {
    let y = y - if m <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u32;
    let mp = if m > 2 { m - 3 } else { m + 9 };
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe as i32 - 719468
}

fn ew_date(s: &str) -> Option<(i32, u32, u32)> {
    let b = s.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' {
        return None;
    }
    if !b.iter().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit()) {
        return None;
    }
    let y: i32 = s[0..4].parse().ok()?;
    let m: u32 = s[5..7].parse().ok()?;
    let d: u32 = s[8..10].parse().ok()?;
    if y < 1 || !(1..=12).contains(&m) || d < 1 || d > ew_dim(y, m) {
        return None;
    }
    Some((y, m, d))
}

fn ew_inclusive(start: &str, end: &str) -> Option<i32> {
    let (y1, m1, d1) = ew_date(start)?;
    let (y2, m2, d2) = ew_date(end)?;
    Some(ew_days(y2, m2, d2) - ew_days(y1, m1, d1) + 1)
}

/// Same four reasons, same order, as the API parse_window.
fn ew_validate(start: &str, end: &str) -> Result<(), &'static str> {
    if ew_date(start).is_none() || ew_date(end).is_none() {
        return Err("bad date");
    }
    if start < "2020-01-01" || end > "2100-12-31" || start > "2100-12-31" || end < "2020-01-01" {
        return Err("date out of bounds");
    }
    if end < start {
        return Err("end before start");
    }
    match ew_inclusive(start, end) {
        Some(days) if days <= 400 => Ok(()),
        _ => Err("period too long"),
    }
}

fn ew_pack(code: Option<u16>, body: Option<serde_json::Value>, reason: Option<&str>) -> serde_json::Value {
    serde_json::json!({ "code": code, "body": body, "reason": reason })
}

fn ew_canon(status: &str, reason: Option<&serde_json::Value>) -> serde_json::Value {
    if status != "unknown" {
        return serde_json::Value::Null;
    }
    match reason.and_then(|r| r.as_str()) {
        Some("missing snapshot") => serde_json::Value::from("missing snapshot"),
        Some("counter decreased") => serde_json::Value::from("counter decreased"),
        _ => serde_json::Value::Null,
    }
}

fn ew_snap(v: &serde_json::Value) -> Option<serde_json::Value> {
    if v.is_null() {
        return Some(serde_json::Value::Null);
    }
    let o = v.as_object()?;
    Some(serde_json::json!({
        "wh": o.get("wh").cloned().unwrap_or(serde_json::Value::Null),
        "t": o.get("t").cloned().unwrap_or(serde_json::Value::Null),
        "late": o.get("late").cloned().unwrap_or(serde_json::Value::Null),
        "date": o.get("date").cloned().unwrap_or(serde_json::Value::Null),
    }))
}

fn ew_pick(v: &serde_json::Value) -> Option<serde_json::Value> {
    let obj = v.as_object()?;
    let sn = obj.get("snapshots")?.as_object()?;
    let status = obj.get("status").and_then(|s| s.as_str()).unwrap_or("");
    Some(serde_json::json!({
        "schema_version": obj.get("schema_version").cloned().unwrap_or(serde_json::Value::Null),
        "source": "",
        "tz": if obj.get("tz").and_then(|t| t.as_str()) == Some("Europe/Lisbon") { "Europe/Lisbon" } else { "" },
        "as_of": obj.get("as_of").cloned().unwrap_or(serde_json::Value::Null),
        "as_of_t": obj.get("as_of_t").cloned().unwrap_or(serde_json::Value::Null),
        "today": obj.get("today").cloned().unwrap_or(serde_json::Value::Null),
        "start": obj.get("start").cloned().unwrap_or(serde_json::Value::Null),
        "end": obj.get("end").cloned().unwrap_or(serde_json::Value::Null),
        "days": obj.get("days").cloned().unwrap_or(serde_json::Value::Null),
        "status": obj.get("status").cloned().unwrap_or(serde_json::Value::Null),
        "reason": ew_canon(status, obj.get("reason")),
        "snap_start": ew_snap(obj.get("snap_start")?)?,
        "snap_end": ew_snap(obj.get("snap_end")?)?,
        "late": obj.get("late").cloned().unwrap_or(serde_json::Value::Null),
        "wh": obj.get("wh").cloned().unwrap_or(serde_json::Value::Null),
        "kwh": obj.get("kwh").cloned().unwrap_or(serde_json::Value::Null),
        "snapshots": {
            "count": sn.get("count").cloned().unwrap_or(serde_json::Value::Null),
            "first_day": sn.get("first_day").cloned().unwrap_or(serde_json::Value::Null),
            "last_day": sn.get("last_day").cloned().unwrap_or(serde_json::Value::Null),
            "retention_days": sn.get("retention_days").cloned().unwrap_or(serde_json::Value::Null),
        },
    }))
}

enum EwOutcome {
    ClientBuild,
    Send { timeout: bool },
    Status(u16),
    Unavailable(Option<serde_json::Value>),
    BodyRead { timeout: bool },
    Json(serde_json::Value),
}

fn ew_result(outcome: EwOutcome) -> serde_json::Value {
    match outcome {
        EwOutcome::ClientBuild => ew_pack(None, None, Some("unreachable")),
        EwOutcome::Send { timeout: true } => ew_pack(None, None, Some("timeout")),
        EwOutcome::Send { timeout: false } => ew_pack(None, None, Some("unreachable")),
        EwOutcome::Status(401) => ew_pack(Some(401), None, Some("unauthorized")),
        EwOutcome::Status(404) => ew_pack(Some(404), None, Some("not_found")),
        EwOutcome::Status(code) => ew_pack(Some(code), None, Some("http_error")),
        EwOutcome::Unavailable(body) => ew_pack(Some(503), None, Some(midnights_503(body.as_ref()))),
        EwOutcome::BodyRead { timeout: true } => ew_pack(None, None, Some("timeout")),
        EwOutcome::BodyRead { timeout: false } => ew_pack(Some(200), None, Some("bad_json")),
        EwOutcome::Json(body) => match ew_pick(&body) {
            Some(picked) => ew_pack(Some(200), Some(picked), None),
            None => ew_pack(Some(200), None, Some("bad_payload")),
        },
    }
}

async fn ew_perform(start: String, end: String, tok: String, gen: u64) -> serde_json::Value {
    let _guard = EwClear { gen };
    let Ok(client) = http() else {
        return ew_result(EwOutcome::ClientBuild);
    };
    let url = format!("{}{ENERGY_WINDOW_PATH}?start={start}&end={end}", base_url());
    let res = match client.get(url).header("Authorization", format!("Bearer {tok}")).send().await {
        Ok(r) => r,
        Err(e) => return ew_result(EwOutcome::Send { timeout: e.is_timeout() }),
    };
    let code = res.status().as_u16();
    if code == 503 {
        return ew_result(EwOutcome::Unavailable(res.json::<serde_json::Value>().await.ok()));
    }
    if code != 200 {
        return ew_result(EwOutcome::Status(code));
    }
    match res.json::<serde_json::Value>().await {
        Ok(body) => ew_result(EwOutcome::Json(body)),
        Err(e) => ew_result(EwOutcome::BodyRead { timeout: e.is_timeout() }),
    }
}

#[tauri::command]
async fn fetch_energy_window(start: String, end: String, seq: u64) -> Result<serde_json::Value, String> {
    load_env();
    let Ok(tok) = token() else {
        return Ok(ew_pack(None, None, Some("token_unset")));
    };
    if ew_validate(&start, &end).is_err() {
        return Ok(ew_pack(None, None, Some("invalid_range")));
    }
    let (old, gen) = {
        let mut slot = ew_lock();
        if slot.inflight && seq <= slot.seq {
            return Ok(ew_pack(None, None, Some("superseded")));
        }
        let old = slot.abort.take();
        slot.seq = seq;
        slot.gen = slot.gen.wrapping_add(1);
        slot.inflight = true;
        (old, slot.gen)
    };
    if let Some(handle) = old {
        handle.abort();
    }
    let join = tokio::spawn(ew_perform(start, end, tok, gen));
    let abort = join.abort_handle();
    {
        let mut slot = ew_lock();
        if slot.gen == gen {
            slot.abort = Some(abort);
        } else {
            abort.abort();
        }
    }
    match join.await {
        Ok(value) => {
            if ew_lock().gen != gen {
                Ok(ew_pack(None, None, Some("superseded")))
            } else {
                Ok(value)
            }
        }
        Err(_) => {
            if ew_lock().gen != gen {
                Ok(ew_pack(None, None, Some("superseded")))
            } else {
                Ok(ew_pack(None, None, Some("unreachable")))
            }
        }
    }
}

// v1.97: GET /telemetry/mystique/energy/weeks?weeks=N (magneto-api 0.123.0). The webview is untrusted:
// only the four chip values are ever requested, and the path is one of four static strings. seq orders this
// one slot. A newer seq aborts the older request in both the header phase and the body phase.
fn energy_weeks_path(weeks: i64) -> Option<&'static str> {
    match weeks {
        8 => Some("/telemetry/mystique/energy/weeks?weeks=8"),
        13 => Some("/telemetry/mystique/energy/weeks?weeks=13"),
        26 => Some("/telemetry/mystique/energy/weeks?weeks=26"),
        57 => Some("/telemetry/mystique/energy/weeks?weeks=57"),
        _ => None,
    }
}

fn weeks_bearer(tok: &str) -> Result<reqwest::header::HeaderValue, ()> {
    let mut value = reqwest::header::HeaderValue::from_str(&format!("Bearer {tok}")).map_err(|_| ())?;
    value.set_sensitive(true);
    Ok(value)
}

fn weeks_pack(code: Option<u16>, body: Option<serde_json::Value>, reason: Option<&str>) -> serde_json::Value {
    serde_json::json!({ "code": code, "body": body, "reason": reason })
}

fn weeks_copy(obj: &serde_json::Map<String, serde_json::Value>, keys: &[&str]) -> serde_json::Map<String, serde_json::Value> {
    let mut out = serde_json::Map::new();
    for key in keys {
        if let Some(v) = obj.get(*key) {
            out.insert((*key).to_string(), v.clone());
        }
    }
    out
}

fn weeks_snap(v: &serde_json::Value) -> serde_json::Value {
    if v.is_null() {
        return serde_json::Value::Null;
    }
    match v.as_object() {
        Some(o) => serde_json::Value::Object(weeks_copy(o, &["wh", "t", "late", "date"])),
        None => serde_json::Value::Null,
    }
}

fn weeks_row(v: &serde_json::Value) -> serde_json::Value {
    let Some(o) = v.as_object() else {
        return serde_json::Value::Null;
    };
    let mut out = weeks_copy(o, &["week", "start_day", "end_day", "days_in_week", "days_covered", "status", "reason", "wh", "kwh"]);
    if let Some(snap) = o.get("snap_start") {
        out.insert("snap_start".into(), weeks_snap(snap));
    }
    if let Some(snap) = o.get("snap_end") {
        out.insert("snap_end".into(), weeks_snap(snap));
    }
    serde_json::Value::Object(out)
}

/// Known keys only. An unknown key, including one planted in a row or a snapshot, is not copied.
fn weeks_pick(v: &serde_json::Value) -> Option<serde_json::Value> {
    let obj = v.as_object()?;
    let weeks = obj.get("weeks")?.as_array()?;
    let snaps = obj.get("snapshots")?.as_object()?;
    let mut out = weeks_copy(obj, &["schema_version", "source", "tz", "as_of", "as_of_t", "today", "weeks_requested"]);
    out.insert(
        "snapshots".into(),
        serde_json::Value::Object(weeks_copy(snaps, &["count", "first_day", "last_day", "retention_days"])),
    );
    out.insert("weeks".into(), serde_json::Value::Array(weeks.iter().map(weeks_row).collect()));
    if let Some(totals) = obj.get("totals").and_then(|t| t.as_object()) {
        out.insert(
            "totals".into(),
            serde_json::Value::Object(weeks_copy(
                totals,
                &["weeks_ok", "weeks_partial", "weeks_unknown", "weeks_pending", "weeks_in_progress"],
            )),
        );
    }
    Some(serde_json::Value::Object(out))
}

enum WeeksOutcome {
    ClientBuild,
    Send { timeout: bool },
    Status(u16),
    Unavailable(Option<serde_json::Value>),
    BodyRead { timeout: bool },
    Json(serde_json::Value),
}

fn weeks_result(outcome: WeeksOutcome) -> serde_json::Value {
    match outcome {
        WeeksOutcome::ClientBuild => weeks_pack(None, None, Some("unreachable")),
        WeeksOutcome::Send { timeout: true } => weeks_pack(None, None, Some("timeout")),
        WeeksOutcome::Send { timeout: false } => weeks_pack(None, None, Some("unreachable")),
        WeeksOutcome::Status(401) => weeks_pack(Some(401), None, Some("unauthorized")),
        WeeksOutcome::Status(404) => weeks_pack(Some(404), None, Some("not_found")),
        WeeksOutcome::Status(code) => weeks_pack(Some(code), None, Some("http_error")),
        WeeksOutcome::Unavailable(body) => weeks_pack(Some(503), None, Some(midnights_503(body.as_ref()))),
        WeeksOutcome::BodyRead { timeout: true } => weeks_pack(None, None, Some("timeout")),
        WeeksOutcome::BodyRead { timeout: false } => weeks_pack(Some(200), None, Some("bad_json")),
        WeeksOutcome::Json(body) => match weeks_pick(&body) {
            Some(picked) => weeks_pack(Some(200), Some(picked), None),
            None => weeks_pack(Some(200), None, Some("bad_payload")),
        },
    }
}

struct WeeksSlot {
    seq: u64,
    gen: u64,
    inflight: bool,
    abort: Option<tokio::task::AbortHandle>,
}

static WEEKS_SLOT: std::sync::Mutex<WeeksSlot> = std::sync::Mutex::new(WeeksSlot { seq: 0, gen: 0, inflight: false, abort: None });

fn weeks_lock() -> std::sync::MutexGuard<'static, WeeksSlot> {
    WEEKS_SLOT.lock().unwrap_or_else(|e| e.into_inner())
}

struct WeeksClear {
    gen: u64,
}

impl Drop for WeeksClear {
    fn drop(&mut self) {
        let mut slot = weeks_lock();
        if slot.gen == self.gen {
            slot.inflight = false;
            slot.abort = None;
        }
    }
}

async fn weeks_perform(path: &'static str, tok: String, gen: u64) -> serde_json::Value {
    let _guard = WeeksClear { gen };
    let Ok(client) = http() else {
        return weeks_result(WeeksOutcome::ClientBuild);
    };
    let Ok(auth) = weeks_bearer(&tok) else {
        return weeks_result(WeeksOutcome::ClientBuild);
    };
    let url = format!("{}{path}", base_url());
    let res = match client.get(url).header(reqwest::header::AUTHORIZATION, auth).send().await {
        Ok(r) => r,
        Err(e) => return weeks_result(WeeksOutcome::Send { timeout: e.is_timeout() }),
    };
    let code = res.status().as_u16();
    if code == 503 {
        return weeks_result(WeeksOutcome::Unavailable(res.json::<serde_json::Value>().await.ok()));
    }
    if code != 200 {
        return weeks_result(WeeksOutcome::Status(code));
    }
    match res.json::<serde_json::Value>().await {
        Ok(body) => weeks_result(WeeksOutcome::Json(body)),
        Err(e) => weeks_result(WeeksOutcome::BodyRead { timeout: e.is_timeout() }),
    }
}

#[tauri::command]
async fn fetch_energy_weeks(weeks: i64, seq: u64) -> Result<serde_json::Value, String> {
    load_env();
    let Ok(tok) = token() else {
        return Ok(weeks_pack(None, None, Some("token_unset")));
    };
    let Some(path) = energy_weeks_path(weeks) else {
        return Ok(weeks_pack(None, None, Some("invalid_weeks")));
    };
    let (old, gen) = {
        let mut slot = weeks_lock();
        if slot.inflight && seq <= slot.seq {
            return Ok(weeks_pack(None, None, Some("superseded")));
        }
        let old = slot.abort.take();
        slot.seq = seq;
        slot.gen = slot.gen.wrapping_add(1);
        slot.inflight = true;
        (old, slot.gen)
    };
    if let Some(handle) = old {
        handle.abort();
    }
    let join = tokio::spawn(weeks_perform(path, tok, gen));
    let abort = join.abort_handle();
    {
        let mut slot = weeks_lock();
        if slot.gen == gen {
            slot.abort = Some(abort);
        } else {
            abort.abort();
        }
    }
    match join.await {
        Ok(value) => {
            if weeks_lock().gen != gen {
                Ok(weeks_pack(None, None, Some("superseded")))
            } else {
                Ok(value)
            }
        }
        Err(_) => {
            if weeks_lock().gen != gen {
                Ok(weeks_pack(None, None, Some("superseded")))
            } else {
                Ok(weeks_pack(None, None, Some("unreachable")))
            }
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    load_env();
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            fetch_health,
            fetch_mystique_snapshot,
            fetch_mystique_power_history,
            fetch_events,
            fetch_sabretooth_dht,
            fetch_apocalypse_status,
            fetch_mystique_energy_today,
            fetch_mystique_energy_hours,
            fetch_mystique_energy_snapshot,
            fetch_mystique_energy_days,
            fetch_mystique_ingest,
            fetch_mystique_power_peak,
            fetch_offline_status,
            fetch_sentinel_inputs,
            fetch_loadshed_dryrun,
            fetch_loadshed_summary,
            fetch_mystique_bill_check,
            fetch_mystique_energy_cost,
            fetch_mystique_power_continuity,
            fetch_mystique_power_stats,
            fetch_mystique_energy_months,
            fetch_sentinel_snapshot,
            fetch_sabretooth_relays,
            fetch_sabretooth_link_health,
            fetch_leaves_age,
            fetch_sabretooth_dht_stats,
            fetch_mystique_integrity,
            fetch_state_persist,
            fetch_midnights,
            fetch_months_cost,
            fetch_energy_window,
            fetch_energy_weeks,
            fetch_energy_weeks_cost,
            fetch_energy_window_cost,
            fetch_energy_daily,
            fetch_energy_daily_cost,
            fetch_sabretooth_dht_history,
            fetch_sabretooth_led_mode,
            fetch_sabretooth_link_health_transitions,
            fetch_mystique_power_continuity_gaps,
            fetch_sabretooth_dht_continuity,
            fetch_mystique_energy_hours_cost,
            fetch_loadshed_dryrun_table,
            fetch_mystique_energy_pending,
            fetch_loadshed_dryrun_active,
            fetch_sabretooth_link_health_sessions,
            fetch_loadshed_dryrun_trigger
        ])
        .run(tauri::generate_context!())
        .expect("error while running Magneto Desktop");
}

// v1.100: GET /telemetry/mystique/energy/weeks/cost?weeks=N (magneto-api 0.124.0). The webview is untrusted:
// only the four chip values are ever requested, and the path is one of four static strings. seq orders this
// one slot. A newer seq aborts the older request in both the header phase and the body phase.
fn weeks_cost_path(weeks: i64) -> Option<&'static str> {
    match weeks {
        8 => Some("/telemetry/mystique/energy/weeks/cost?weeks=8"),
        13 => Some("/telemetry/mystique/energy/weeks/cost?weeks=13"),
        26 => Some("/telemetry/mystique/energy/weeks/cost?weeks=26"),
        57 => Some("/telemetry/mystique/energy/weeks/cost?weeks=57"),
        _ => None,
    }
}

fn weeks_cost_pack(code: Option<u16>, body: Option<serde_json::Value>, reason: Option<&str>) -> serde_json::Value {
    serde_json::json!({ "code": code, "body": body, "reason": reason })
}

fn weeks_cost_reason(row: &serde_json::Map<String, serde_json::Value>) -> serde_json::Value {
    if row.get("status").and_then(|s| s.as_str()) != Some("unknown") {
        return serde_json::Value::Null;
    }
    match row.get("reason").and_then(|r| r.as_str()) {
        Some("missing snapshot") => serde_json::Value::from("missing snapshot"),
        Some("counter decreased") => serde_json::Value::from("counter decreased"),
        _ => serde_json::Value::Null,
    }
}

const WEEKS_COST_TOP_KEYS: [&str; 7] = ["schema_version", "source", "tz", "as_of", "as_of_t", "today", "weeks_requested"];
const WEEKS_COST_PRICE_KEYS: [&str; 5] = ["energy_eur_per_kwh", "power_eur_per_day", "source", "vat_included", "rounding"];
const WEEKS_COST_SNAP_KEYS: [&str; 4] = ["count", "first_day", "last_day", "retention_days"];
const WEEKS_COST_ROW_KEYS: [&str; 11] = [
    "week", "start_day", "end_day", "days_in_week", "days_covered", "status", "wh", "kwh", "energy_eur", "power_eur", "total_eur",
];
const WEEKS_COST_TOTAL_KEYS: [&str; 11] = [
    "weeks_ok", "weeks_partial", "weeks_in_progress", "weeks_pending", "weeks_unknown", "weeks_priced", "weeks_unpriced",
    "kwh", "energy_eur", "power_eur", "total_eur",
];
const WEEKS_COST_MAX_ROWS: usize = 57;

/// Known keys only. An unknown key, including one planted in a row, is not copied. snap_start / snap_end are dropped.
fn weeks_cost_pick(v: &serde_json::Value) -> Option<serde_json::Value> {
    let obj = v.as_object()?;
    let mut out = weeks_copy(obj, &WEEKS_COST_TOP_KEYS);
    if let Some(p) = obj.get("prices") {
        out.insert("prices".into(), serde_json::Value::Object(weeks_copy(p.as_object()?, &WEEKS_COST_PRICE_KEYS)));
    }
    if let Some(s) = obj.get("snapshots") {
        out.insert("snapshots".into(), serde_json::Value::Object(weeks_copy(s.as_object()?, &WEEKS_COST_SNAP_KEYS)));
    }
    if let Some(w) = obj.get("weeks") {
        let rows = w.as_array()?;
        if rows.len() > WEEKS_COST_MAX_ROWS {
            return None;
        }
        let mut picked = Vec::with_capacity(rows.len());
        for r in rows {
            let r = r.as_object()?;
            let mut o = weeks_copy(r, &WEEKS_COST_ROW_KEYS);
            o.insert("reason".into(), weeks_cost_reason(r));
            picked.push(serde_json::Value::Object(o));
        }
        out.insert("weeks".into(), serde_json::Value::Array(picked));
    }
    if let Some(t) = obj.get("totals") {
        out.insert("totals".into(), serde_json::Value::Object(weeks_copy(t.as_object()?, &WEEKS_COST_TOTAL_KEYS)));
    }
    Some(serde_json::Value::Object(out))
}

enum WeeksCostOutcome {
    ClientBuild,
    Send { timeout: bool },
    Status(u16),
    Unavailable(Option<serde_json::Value>),
    BodyRead { timeout: bool },
    Json(serde_json::Value),
}

fn weeks_cost_result(outcome: WeeksCostOutcome) -> serde_json::Value {
    match outcome {
        WeeksCostOutcome::ClientBuild => weeks_cost_pack(None, None, Some("unreachable")),
        WeeksCostOutcome::Send { timeout: true } => weeks_cost_pack(None, None, Some("timeout")),
        WeeksCostOutcome::Send { timeout: false } => weeks_cost_pack(None, None, Some("unreachable")),
        WeeksCostOutcome::Status(401) => weeks_cost_pack(Some(401), None, Some("unauthorized")),
        WeeksCostOutcome::Status(404) => weeks_cost_pack(Some(404), None, Some("not_found")),
        WeeksCostOutcome::Status(code) => weeks_cost_pack(Some(code), None, Some("http_error")),
        WeeksCostOutcome::Unavailable(body) => weeks_cost_pack(Some(503), None, Some(midnights_503(body.as_ref()))),
        WeeksCostOutcome::BodyRead { timeout: true } => weeks_cost_pack(None, None, Some("timeout")),
        WeeksCostOutcome::BodyRead { timeout: false } => weeks_cost_pack(Some(200), None, Some("bad_json")),
        WeeksCostOutcome::Json(body) => match weeks_cost_pick(&body) {
            Some(picked) => weeks_cost_pack(Some(200), Some(picked), None),
            None => weeks_cost_pack(Some(200), None, Some("bad_payload")),
        },
    }
}

struct WeeksCostSlot {
    seq: u64,
    gen: u64,
    inflight: bool,
    abort: Option<tokio::task::AbortHandle>,
}

static WEEKS_COST_SLOT: std::sync::Mutex<WeeksCostSlot> =
    std::sync::Mutex::new(WeeksCostSlot { seq: 0, gen: 0, inflight: false, abort: None });

fn weeks_cost_lock() -> std::sync::MutexGuard<'static, WeeksCostSlot> {
    WEEKS_COST_SLOT.lock().unwrap_or_else(|e| e.into_inner())
}

struct WeeksCostClear {
    gen: u64,
}

impl Drop for WeeksCostClear {
    fn drop(&mut self) {
        let mut slot = weeks_cost_lock();
        if slot.gen == self.gen {
            slot.inflight = false;
            slot.abort = None;
        }
    }
}

async fn weeks_cost_perform(path: &'static str, tok: String, gen: u64) -> serde_json::Value {
    let _guard = WeeksCostClear { gen };
    let Ok(client) = http() else {
        return weeks_cost_result(WeeksCostOutcome::ClientBuild);
    };
    let Ok(auth) = weeks_bearer(&tok) else {
        return weeks_cost_result(WeeksCostOutcome::ClientBuild);
    };
    let url = format!("{}{path}", base_url());
    let res = match client.get(url).header(reqwest::header::AUTHORIZATION, auth).send().await {
        Ok(r) => r,
        Err(e) => return weeks_cost_result(WeeksCostOutcome::Send { timeout: e.is_timeout() }),
    };
    let code = res.status().as_u16();
    if code == 503 {
        return weeks_cost_result(WeeksCostOutcome::Unavailable(res.json::<serde_json::Value>().await.ok()));
    }
    if code != 200 {
        return weeks_cost_result(WeeksCostOutcome::Status(code));
    }
    match res.json::<serde_json::Value>().await {
        Ok(body) => weeks_cost_result(WeeksCostOutcome::Json(body)),
        Err(e) => weeks_cost_result(WeeksCostOutcome::BodyRead { timeout: e.is_timeout() }),
    }
}

#[tauri::command]
async fn fetch_energy_weeks_cost(weeks: i64, seq: u64) -> Result<serde_json::Value, String> {
    load_env();
    let Ok(tok) = token() else {
        return Ok(weeks_cost_pack(None, None, Some("token_unset")));
    };
    let Some(path) = weeks_cost_path(weeks) else {
        return Ok(weeks_cost_pack(None, None, Some("invalid_weeks")));
    };
    let (old, gen) = {
        let mut slot = weeks_cost_lock();
        if slot.inflight && seq <= slot.seq {
            return Ok(weeks_cost_pack(None, None, Some("superseded")));
        }
        let old = slot.abort.take();
        slot.seq = seq;
        slot.gen = slot.gen.wrapping_add(1);
        slot.inflight = true;
        (old, slot.gen)
    };
    if let Some(handle) = old {
        handle.abort();
    }
    let join = tokio::spawn(weeks_cost_perform(path, tok, gen));
    let abort = join.abort_handle();
    {
        let mut slot = weeks_cost_lock();
        if slot.gen == gen {
            slot.abort = Some(abort);
        } else {
            abort.abort();
        }
    }
    match join.await {
        Ok(value) => {
            if weeks_cost_lock().gen != gen {
                Ok(weeks_cost_pack(None, None, Some("superseded")))
            } else {
                Ok(value)
            }
        }
        Err(_) => {
            if weeks_cost_lock().gen != gen {
                Ok(weeks_cost_pack(None, None, Some("superseded")))
            } else {
                Ok(weeks_cost_pack(None, None, Some("unreachable")))
            }
        }
    }
}

// v1.103: GET /telemetry/mystique/energy/window/cost?start=&end= (magneto-api 0.125.0).
// Reuses ew_validate / ew_canon / ew_snap / midnights_503 / weeks_bearer. seq orders this one slot.
const ENERGY_WINDOW_COST_PATH: &str = "/telemetry/mystique/energy/window/cost";

fn window_cost_pack(code: Option<u16>, body: Option<serde_json::Value>, reason: Option<&str>) -> serde_json::Value {
    serde_json::json!({ "code": code, "body": body, "reason": reason })
}

const WINDOW_COST_TOP_KEYS: [&str; 17] = [
    "schema_version", "source", "tz", "as_of", "as_of_t", "today", "start", "end", "days", "status",
    "late", "priced", "wh", "kwh", "energy_eur", "power_eur", "total_eur",
];
const WINDOW_COST_PRICE_KEYS: [&str; 5] = ["energy_eur_per_kwh", "power_eur_per_day", "source", "vat_included", "rounding"];
const WINDOW_COST_SNAP_KEYS: [&str; 4] = ["count", "first_day", "last_day", "retention_days"];

/// Allowlist the 22 contract keys. Missing or non-object prices / snapshots is a bad payload.
fn window_cost_pick(v: &serde_json::Value) -> Option<serde_json::Value> {
    let obj = v.as_object()?;
    let prices = obj.get("prices")?.as_object()?;
    let snapshots = obj.get("snapshots")?.as_object()?;
    let status = obj.get("status").and_then(|s| s.as_str()).unwrap_or("");
    let mut out = weeks_copy(obj, &WINDOW_COST_TOP_KEYS);
    if !out.contains_key("source") {
        out.insert("source".into(), serde_json::Value::from(""));
    }
    out.insert("reason".into(), ew_canon(status, obj.get("reason")));
    out.insert("prices".into(), serde_json::Value::Object(weeks_copy(prices, &WINDOW_COST_PRICE_KEYS)));
    out.insert("snap_start".into(), ew_snap(obj.get("snap_start")?)?);
    out.insert("snap_end".into(), ew_snap(obj.get("snap_end")?)?);
    out.insert(
        "snapshots".into(),
        serde_json::Value::Object(weeks_copy(snapshots, &WINDOW_COST_SNAP_KEYS)),
    );
    Some(serde_json::Value::Object(out))
}

enum WindowCostOutcome {
    ClientBuild,
    Send { timeout: bool },
    Status(u16),
    Unavailable(Option<serde_json::Value>),
    BodyRead { timeout: bool },
    Json(serde_json::Value),
}

fn window_cost_result(outcome: WindowCostOutcome) -> serde_json::Value {
    match outcome {
        WindowCostOutcome::ClientBuild => window_cost_pack(None, None, Some("unreachable")),
        WindowCostOutcome::Send { timeout: true } => window_cost_pack(None, None, Some("timeout")),
        WindowCostOutcome::Send { timeout: false } => window_cost_pack(None, None, Some("unreachable")),
        WindowCostOutcome::Status(401) => window_cost_pack(Some(401), None, Some("unauthorized")),
        WindowCostOutcome::Status(404) => window_cost_pack(Some(404), None, Some("not_found")),
        WindowCostOutcome::Status(code) => window_cost_pack(Some(code), None, Some("http_error")),
        WindowCostOutcome::Unavailable(body) => window_cost_pack(Some(503), None, Some(midnights_503(body.as_ref()))),
        WindowCostOutcome::BodyRead { timeout: true } => window_cost_pack(None, None, Some("timeout")),
        WindowCostOutcome::BodyRead { timeout: false } => window_cost_pack(Some(200), None, Some("bad_json")),
        WindowCostOutcome::Json(body) => match window_cost_pick(&body) {
            Some(picked) => window_cost_pack(Some(200), Some(picked), None),
            None => window_cost_pack(Some(200), None, Some("bad_payload")),
        },
    }
}

struct WindowCostSlot {
    seq: u64,
    gen: u64,
    inflight: bool,
    abort: Option<tokio::task::AbortHandle>,
}

static WINDOW_COST_SLOT: std::sync::Mutex<WindowCostSlot> =
    std::sync::Mutex::new(WindowCostSlot { seq: 0, gen: 0, inflight: false, abort: None });

fn window_cost_lock() -> std::sync::MutexGuard<'static, WindowCostSlot> {
    WINDOW_COST_SLOT.lock().unwrap_or_else(|e| e.into_inner())
}

struct WindowCostClear {
    gen: u64,
}

impl Drop for WindowCostClear {
    fn drop(&mut self) {
        let mut slot = window_cost_lock();
        if slot.gen == self.gen {
            slot.inflight = false;
            slot.abort = None;
        }
    }
}

async fn window_cost_perform(start: String, end: String, tok: String, gen: u64) -> serde_json::Value {
    let _guard = WindowCostClear { gen };
    let Ok(client) = http() else {
        return window_cost_result(WindowCostOutcome::ClientBuild);
    };
    let Ok(auth) = weeks_bearer(&tok) else {
        return window_cost_result(WindowCostOutcome::ClientBuild);
    };
    let url = format!("{}{ENERGY_WINDOW_COST_PATH}?start={start}&end={end}", base_url());
    let res = match client.get(url).header(reqwest::header::AUTHORIZATION, auth).send().await {
        Ok(r) => r,
        Err(e) => return window_cost_result(WindowCostOutcome::Send { timeout: e.is_timeout() }),
    };
    let code = res.status().as_u16();
    if code == 503 {
        return window_cost_result(WindowCostOutcome::Unavailable(res.json::<serde_json::Value>().await.ok()));
    }
    if code != 200 {
        return window_cost_result(WindowCostOutcome::Status(code));
    }
    match res.json::<serde_json::Value>().await {
        Ok(body) => window_cost_result(WindowCostOutcome::Json(body)),
        Err(e) => window_cost_result(WindowCostOutcome::BodyRead { timeout: e.is_timeout() }),
    }
}

#[tauri::command]
async fn fetch_energy_window_cost(start: String, end: String, seq: u64) -> Result<serde_json::Value, String> {
    load_env();
    let Ok(tok) = token() else {
        return Ok(window_cost_pack(None, None, Some("token_unset")));
    };
    if ew_validate(&start, &end).is_err() {
        return Ok(window_cost_pack(None, None, Some("invalid_range")));
    }
    let (old, gen) = {
        let mut slot = window_cost_lock();
        if slot.inflight && seq <= slot.seq {
            return Ok(window_cost_pack(None, None, Some("superseded")));
        }
        let old = slot.abort.take();
        slot.seq = seq;
        slot.gen = slot.gen.wrapping_add(1);
        slot.inflight = true;
        (old, slot.gen)
    };
    if let Some(handle) = old {
        handle.abort();
    }
    let join = tokio::spawn(window_cost_perform(start, end, tok, gen));
    let abort = join.abort_handle();
    {
        let mut slot = window_cost_lock();
        if slot.gen == gen {
            slot.abort = Some(abort);
        } else {
            abort.abort();
        }
    }
    match join.await {
        Ok(value) => {
            if window_cost_lock().gen != gen {
                Ok(window_cost_pack(None, None, Some("superseded")))
            } else {
                Ok(value)
            }
        }
        Err(_) => {
            if window_cost_lock().gen != gen {
                Ok(window_cost_pack(None, None, Some("superseded")))
            } else {
                Ok(window_cost_pack(None, None, Some("unreachable")))
            }
        }
    }
}

// v1.106: GET /telemetry/mystique/energy/daily?days=N (magneto-api 0.126.0).
// seq orders this one slot. A newer seq aborts the older request. Fail-closed pick:
// exact key counts at every nesting level, and source must equal the contract literal (N-3).
const ENERGY_DAILY_PATH: &str = "/telemetry/mystique/energy/daily";
const ENERGY_DAILY_SOURCE: &str = "magneto-api Lisbon-midnight energy_wh snapshots";
const ENERGY_DAILY_TOP_KEYS: [&str; 10] = [
    "schema_version", "source", "tz", "as_of", "as_of_t", "today", "days_requested", "snapshots", "days", "totals",
];
const ENERGY_DAILY_SNAP_KEYS: [&str; 4] = ["count", "first_day", "last_day", "retention_days"];
const ENERGY_DAILY_ROW_KEYS: [&str; 6] = ["day", "status", "reason", "late", "wh", "kwh"];
const ENERGY_DAILY_TOTAL_KEYS: [&str; 4] = ["days_ok", "days_partial", "days_unknown", "days_pending"];

fn energy_daily_pack(code: Option<u16>, body: Option<serde_json::Value>, reason: Option<&str>) -> serde_json::Value {
    serde_json::json!({ "code": code, "body": body, "reason": reason })
}

fn energy_daily_exact_keys(obj: &serde_json::Map<String, serde_json::Value>, keys: &[&str]) -> bool {
    if obj.len() != keys.len() {
        return false;
    }
    keys.iter().all(|k| obj.contains_key(*k))
}

/// Fail-closed seal: exact 10 / 4 / 6 / 4 keys, source is the contract literal. Extra or EUR keys reject.
fn energy_daily_pick(v: &serde_json::Value) -> Option<serde_json::Value> {
    let obj = v.as_object()?;
    if !energy_daily_exact_keys(obj, &ENERGY_DAILY_TOP_KEYS) {
        return None;
    }
    let source = obj.get("source")?.as_str()?;
    if source != ENERGY_DAILY_SOURCE {
        return None;
    }
    let snapshots = obj.get("snapshots")?.as_object()?;
    if !energy_daily_exact_keys(snapshots, &ENERGY_DAILY_SNAP_KEYS) {
        return None;
    }
    let totals = obj.get("totals")?.as_object()?;
    if !energy_daily_exact_keys(totals, &ENERGY_DAILY_TOTAL_KEYS) {
        return None;
    }
    let days = obj.get("days")?.as_array()?;
    let mut sealed_days = Vec::with_capacity(days.len());
    for row in days {
        let row_obj = row.as_object()?;
        if !energy_daily_exact_keys(row_obj, &ENERGY_DAILY_ROW_KEYS) {
            return None;
        }
        sealed_days.push(serde_json::Value::Object(weeks_copy(row_obj, &ENERGY_DAILY_ROW_KEYS)));
    }
    let mut out = weeks_copy(obj, &ENERGY_DAILY_TOP_KEYS);
    out.insert("snapshots".into(), serde_json::Value::Object(weeks_copy(snapshots, &ENERGY_DAILY_SNAP_KEYS)));
    out.insert("days".into(), serde_json::Value::Array(sealed_days));
    out.insert("totals".into(), serde_json::Value::Object(weeks_copy(totals, &ENERGY_DAILY_TOTAL_KEYS)));
    Some(serde_json::Value::Object(out))
}

fn energy_daily_days_ok(days: i64) -> bool {
    days >= 1 && days <= 399
}

enum EnergyDailyOutcome {
    ClientBuild,
    Send { timeout: bool },
    Status(u16),
    Unavailable(Option<serde_json::Value>),
    BodyRead { timeout: bool },
    Json(serde_json::Value),
}

fn energy_daily_result(outcome: EnergyDailyOutcome) -> serde_json::Value {
    match outcome {
        EnergyDailyOutcome::ClientBuild => energy_daily_pack(None, None, Some("unreachable")),
        EnergyDailyOutcome::Send { timeout: true } => energy_daily_pack(None, None, Some("timeout")),
        EnergyDailyOutcome::Send { timeout: false } => energy_daily_pack(None, None, Some("unreachable")),
        EnergyDailyOutcome::Status(401) => energy_daily_pack(Some(401), None, Some("unauthorized")),
        EnergyDailyOutcome::Status(404) => energy_daily_pack(Some(404), None, Some("not_found")),
        EnergyDailyOutcome::Status(code) => energy_daily_pack(Some(code), None, Some("http_error")),
        EnergyDailyOutcome::Unavailable(body) => energy_daily_pack(Some(503), None, Some(midnights_503(body.as_ref()))),
        EnergyDailyOutcome::BodyRead { timeout: true } => energy_daily_pack(None, None, Some("timeout")),
        EnergyDailyOutcome::BodyRead { timeout: false } => energy_daily_pack(Some(200), None, Some("bad_json")),
        EnergyDailyOutcome::Json(body) => match energy_daily_pick(&body) {
            Some(picked) => energy_daily_pack(Some(200), Some(picked), None),
            None => energy_daily_pack(Some(200), None, Some("bad_payload")),
        },
    }
}

struct EnergyDailySlot {
    seq: u64,
    gen: u64,
    inflight: bool,
    abort: Option<tokio::task::AbortHandle>,
}

static ENERGY_DAILY_SLOT: std::sync::Mutex<EnergyDailySlot> =
    std::sync::Mutex::new(EnergyDailySlot { seq: 0, gen: 0, inflight: false, abort: None });

fn energy_daily_lock() -> std::sync::MutexGuard<'static, EnergyDailySlot> {
    ENERGY_DAILY_SLOT.lock().unwrap_or_else(|e| e.into_inner())
}

struct EnergyDailyClear {
    gen: u64,
}

impl Drop for EnergyDailyClear {
    fn drop(&mut self) {
        let mut slot = energy_daily_lock();
        if slot.gen == self.gen {
            slot.inflight = false;
            slot.abort = None;
        }
    }
}

async fn energy_daily_perform(days: i64, tok: String, gen: u64) -> serde_json::Value {
    let _guard = EnergyDailyClear { gen };
    let Ok(client) = http() else {
        return energy_daily_result(EnergyDailyOutcome::ClientBuild);
    };
    let Ok(auth) = weeks_bearer(&tok) else {
        return energy_daily_result(EnergyDailyOutcome::ClientBuild);
    };
    let url = base_url() + ENERGY_DAILY_PATH + "?days=" + &days.to_string();
    let res = match client.get(url).header(reqwest::header::AUTHORIZATION, auth).send().await {
        Ok(r) => r,
        Err(e) => return energy_daily_result(EnergyDailyOutcome::Send { timeout: e.is_timeout() }),
    };
    let code = res.status().as_u16();
    if code == 503 {
        return energy_daily_result(EnergyDailyOutcome::Unavailable(res.json::<serde_json::Value>().await.ok()));
    }
    if code != 200 {
        return energy_daily_result(EnergyDailyOutcome::Status(code));
    }
    match res.json::<serde_json::Value>().await {
        Ok(body) => energy_daily_result(EnergyDailyOutcome::Json(body)),
        Err(e) => energy_daily_result(EnergyDailyOutcome::BodyRead { timeout: e.is_timeout() }),
    }
}

#[tauri::command]
async fn fetch_energy_daily(days: i64, seq: u64) -> Result<serde_json::Value, String> {
    load_env();
    let Ok(tok) = token() else {
        return Ok(energy_daily_pack(None, None, Some("token_unset")));
    };
    if !energy_daily_days_ok(days) {
        return Ok(energy_daily_pack(None, None, Some("invalid_days")));
    }
    let (old, gen) = {
        let mut slot = energy_daily_lock();
        if slot.inflight && seq <= slot.seq {
            return Ok(energy_daily_pack(None, None, Some("superseded")));
        }
        let old = slot.abort.take();
        slot.seq = seq;
        slot.gen = slot.gen.wrapping_add(1);
        slot.inflight = true;
        (old, slot.gen)
    };
    if let Some(handle) = old {
        handle.abort();
    }
    let join = tokio::spawn(energy_daily_perform(days, tok, gen));
    let abort = join.abort_handle();
    {
        let mut slot = energy_daily_lock();
        if slot.gen == gen {
            slot.abort = Some(abort);
        } else {
            abort.abort();
        }
    }
    match join.await {
        Ok(value) => {
            if energy_daily_lock().gen != gen {
                Ok(energy_daily_pack(None, None, Some("superseded")))
            } else {
                Ok(value)
            }
        }
        Err(_) => {
            if energy_daily_lock().gen != gen {
                Ok(energy_daily_pack(None, None, Some("superseded")))
            } else {
                Ok(energy_daily_pack(None, None, Some("unreachable")))
            }
        }
    }
}

// v1.109: GET /telemetry/mystique/energy/daily/cost?days=N (magneto-api 0.127.0).
// seq orders this one slot. A newer seq aborts the older request. Fail-closed pick:
// exact key counts at every nesting level, and source must equal the contract literal.
// N-3: schema_version is sealed and passed through; JS normalizeDailyCost emits E_SCHEMA
// when schema_version != 1. WindowCostSlot lives at lib.rs:3252 on 8d147442.
const DAILY_COST_PATH: &str = "/telemetry/mystique/energy/daily/cost";
const DAILY_COST_SOURCE: &str = "magneto-api Lisbon-midnight energy_wh snapshots";
const DAILY_COST_TOP_KEYS: [&str; 11] = [
    "schema_version", "source", "tz", "as_of", "as_of_t", "today", "days_requested", "prices", "snapshots", "days", "totals",
];
const DAILY_COST_PRICE_KEYS: [&str; 5] = ["energy_eur_per_kwh", "power_eur_per_day", "source", "vat_included", "rounding"];
const DAILY_COST_SNAP_KEYS: [&str; 4] = ["count", "first_day", "last_day", "retention_days"];
const DAILY_COST_ROW_KEYS: [&str; 9] = ["day", "status", "reason", "late", "wh", "kwh", "energy_eur", "power_eur", "total_eur"];
const DAILY_COST_TOTAL_KEYS: [&str; 10] = [
    "days_ok", "days_partial", "days_pending", "days_unknown", "days_priced", "days_unpriced", "kwh", "energy_eur", "power_eur", "total_eur",
];

fn daily_cost_pack(code: Option<u16>, body: Option<serde_json::Value>, reason: Option<&str>) -> serde_json::Value {
    serde_json::json!({ "code": code, "body": body, "reason": reason })
}

/// Fail-closed seal: exact 11 / 5 / 4 / 9 / 10 keys, source is the contract literal.
/// schema_version is copied as-is (N-3); this pick does not reject schema_version != 1.
fn daily_cost_pick(v: &serde_json::Value) -> Option<serde_json::Value> {
    let obj = v.as_object()?;
    if !energy_daily_exact_keys(obj, &DAILY_COST_TOP_KEYS) {
        return None;
    }
    let source = obj.get("source")?.as_str()?;
    if source != DAILY_COST_SOURCE {
        return None;
    }
    let prices = obj.get("prices")?.as_object()?;
    if !energy_daily_exact_keys(prices, &DAILY_COST_PRICE_KEYS) {
        return None;
    }
    let snapshots = obj.get("snapshots")?.as_object()?;
    if !energy_daily_exact_keys(snapshots, &DAILY_COST_SNAP_KEYS) {
        return None;
    }
    let totals = obj.get("totals")?.as_object()?;
    if !energy_daily_exact_keys(totals, &DAILY_COST_TOTAL_KEYS) {
        return None;
    }
    let days = obj.get("days")?.as_array()?;
    let mut sealed_days = Vec::with_capacity(days.len());
    for row in days {
        let row_obj = row.as_object()?;
        if !energy_daily_exact_keys(row_obj, &DAILY_COST_ROW_KEYS) {
            return None;
        }
        sealed_days.push(serde_json::Value::Object(weeks_copy(row_obj, &DAILY_COST_ROW_KEYS)));
    }
    let mut out = weeks_copy(obj, &DAILY_COST_TOP_KEYS);
    out.insert("prices".into(), serde_json::Value::Object(weeks_copy(prices, &DAILY_COST_PRICE_KEYS)));
    out.insert("snapshots".into(), serde_json::Value::Object(weeks_copy(snapshots, &DAILY_COST_SNAP_KEYS)));
    out.insert("days".into(), serde_json::Value::Array(sealed_days));
    out.insert("totals".into(), serde_json::Value::Object(weeks_copy(totals, &DAILY_COST_TOTAL_KEYS)));
    Some(serde_json::Value::Object(out))
}

fn daily_cost_days_ok(days: i64) -> bool {
    days >= 1 && days <= 399
}

enum DailyCostOutcome {
    ClientBuild,
    Send { timeout: bool },
    Status(u16),
    Unavailable(Option<serde_json::Value>),
    BodyRead { timeout: bool },
    Json(serde_json::Value),
}

fn daily_cost_result(outcome: DailyCostOutcome) -> serde_json::Value {
    match outcome {
        DailyCostOutcome::ClientBuild => daily_cost_pack(None, None, Some("unreachable")),
        DailyCostOutcome::Send { timeout: true } => daily_cost_pack(None, None, Some("timeout")),
        DailyCostOutcome::Send { timeout: false } => daily_cost_pack(None, None, Some("unreachable")),
        DailyCostOutcome::Status(401) => daily_cost_pack(Some(401), None, Some("unauthorized")),
        DailyCostOutcome::Status(404) => daily_cost_pack(Some(404), None, Some("not_found")),
        DailyCostOutcome::Status(code) => daily_cost_pack(Some(code), None, Some("http_error")),
        DailyCostOutcome::Unavailable(body) => daily_cost_pack(Some(503), None, Some(midnights_503(body.as_ref()))),
        DailyCostOutcome::BodyRead { timeout: true } => daily_cost_pack(None, None, Some("timeout")),
        DailyCostOutcome::BodyRead { timeout: false } => daily_cost_pack(Some(200), None, Some("bad_json")),
        DailyCostOutcome::Json(body) => match daily_cost_pick(&body) {
            Some(picked) => daily_cost_pack(Some(200), Some(picked), None),
            None => daily_cost_pack(Some(200), None, Some("bad_payload")),
        },
    }
}

struct DailyCostSlot {
    seq: u64,
    gen: u64,
    inflight: bool,
    abort: Option<tokio::task::AbortHandle>,
}

static DAILY_COST_SLOT: std::sync::Mutex<DailyCostSlot> =
    std::sync::Mutex::new(DailyCostSlot { seq: 0, gen: 0, inflight: false, abort: None });

fn daily_cost_lock() -> std::sync::MutexGuard<'static, DailyCostSlot> {
    DAILY_COST_SLOT.lock().unwrap_or_else(|e| e.into_inner())
}

struct DailyCostClear {
    gen: u64,
}

impl Drop for DailyCostClear {
    fn drop(&mut self) {
        let mut slot = daily_cost_lock();
        if slot.gen == self.gen {
            slot.inflight = false;
            slot.abort = None;
        }
    }
}

async fn daily_cost_perform(days: i64, tok: String, gen: u64) -> serde_json::Value {
    let _guard = DailyCostClear { gen };
    let Ok(client) = http() else {
        return daily_cost_result(DailyCostOutcome::ClientBuild);
    };
    let Ok(auth) = weeks_bearer(&tok) else {
        return daily_cost_result(DailyCostOutcome::ClientBuild);
    };
    let url = base_url() + DAILY_COST_PATH + "?days=" + &days.to_string();
    let res = match client.get(url).header(reqwest::header::AUTHORIZATION, auth).send().await {
        Ok(r) => r,
        Err(e) => return daily_cost_result(DailyCostOutcome::Send { timeout: e.is_timeout() }),
    };
    let code = res.status().as_u16();
    if code == 503 {
        return daily_cost_result(DailyCostOutcome::Unavailable(res.json::<serde_json::Value>().await.ok()));
    }
    if code != 200 {
        return daily_cost_result(DailyCostOutcome::Status(code));
    }
    match res.json::<serde_json::Value>().await {
        Ok(body) => daily_cost_result(DailyCostOutcome::Json(body)),
        Err(e) => daily_cost_result(DailyCostOutcome::BodyRead { timeout: e.is_timeout() }),
    }
}

#[tauri::command]
async fn fetch_energy_daily_cost(days: i64, seq: u64) -> Result<serde_json::Value, String> {
    load_env();
    let Ok(tok) = token() else {
        return Ok(daily_cost_pack(None, None, Some("token_unset")));
    };
    if !daily_cost_days_ok(days) {
        return Ok(daily_cost_pack(None, None, Some("invalid_days")));
    }
    let (old, gen) = {
        let mut slot = daily_cost_lock();
        if slot.inflight && seq <= slot.seq {
            return Ok(daily_cost_pack(None, None, Some("superseded")));
        }
        let old = slot.abort.take();
        slot.seq = seq;
        slot.gen = slot.gen.wrapping_add(1);
        slot.inflight = true;
        (old, slot.gen)
    };
    if let Some(handle) = old {
        handle.abort();
    }
    let join = tokio::spawn(daily_cost_perform(days, tok, gen));
    let abort = join.abort_handle();
    {
        let mut slot = daily_cost_lock();
        if slot.gen == gen {
            slot.abort = Some(abort);
        } else {
            abort.abort();
        }
    }
    match join.await {
        Ok(value) => {
            if daily_cost_lock().gen != gen {
                Ok(daily_cost_pack(None, None, Some("superseded")))
            } else {
                Ok(value)
            }
        }
        Err(_) => {
            if daily_cost_lock().gen != gen {
                Ok(daily_cost_pack(None, None, Some("superseded")))
            } else {
                Ok(daily_cost_pack(None, None, Some("unreachable")))
            }
        }
    }
}

// v1.112: GET /telemetry/sabretooth/dht/history?window_s=N (magneto-api 0.128.0).
// seq orders this one slot. A newer seq aborts the older request. Fail-closed pick:
// exact key sets at all 7 object levels, and source must equal the contract literal.
// schema_version is sealed and passed through; JS normalizeDhtHistory emits E_SCHEMA
// when schema_version != 1. Token presence is checked before the 60..=86400 range.
const DHT_HISTORY_PATH: &str = "/telemetry/sabretooth/dht/history";
const DHT_HISTORY_SOURCE: &str = "dht_stats_ring";
const DHT_HISTORY_TOP_KEYS: [&str; 14] = [
    "schema_version", "source", "as_of", "as_of_t", "window_s", "covered_s", "complete", "truncated",
    "counter", "api_mqtt", "last", "temperature_c", "humidity_pct", "ring",
];
const DHT_HISTORY_COUNTER_KEYS: [&str; 5] = ["boot_t", "start", "uptime_s", "memory_only", "reset_on_restart"];
const DHT_HISTORY_MQTT_KEYS: [&str; 3] = ["link", "down_for_s", "grace_s"];
const DHT_HISTORY_LAST_KEYS: [&str; 5] = ["temperature_c", "humidity_pct", "last_live_at", "last_live_at_t", "age_s"];
const DHT_HISTORY_FIELD_KEYS: [&str; 5] = ["count", "min", "max", "last", "samples"];
const DHT_HISTORY_RING_KEYS: [&str; 4] = ["cap", "kept_temperature_c", "kept_humidity_pct", "truncated_24h"];

fn dht_history_pack(code: Option<u16>, body: Option<serde_json::Value>, reason: Option<&str>) -> serde_json::Value {
    serde_json::json!({ "code": code, "body": body, "reason": reason })
}

fn dht_history_copy_samples(v: &serde_json::Value) -> Option<serde_json::Value> {
    let rows = v.as_array()?;
    let mut out = Vec::with_capacity(rows.len());
    for row in rows {
        let pair = row.as_array()?;
        if pair.len() != 2 {
            return None;
        }
        out.push(serde_json::Value::Array(vec![pair[0].clone(), pair[1].clone()]));
    }
    Some(serde_json::Value::Array(out))
}

fn dht_history_pick_field(v: &serde_json::Value) -> Option<serde_json::Value> {
    let obj = v.as_object()?;
    if !energy_daily_exact_keys(obj, &DHT_HISTORY_FIELD_KEYS) {
        return None;
    }
    let mut out = weeks_copy(obj, &DHT_HISTORY_FIELD_KEYS);
    out.insert("samples".into(), dht_history_copy_samples(obj.get("samples")?)?);
    Some(serde_json::Value::Object(out))
}

/// Fail-closed seal: exact 14 / 5 / 3 / 5 / 5 / 5 / 4 keys, source is the contract literal.
/// schema_version is copied as-is; this pick does not reject schema_version != 1.
fn dht_history_pick(v: &serde_json::Value) -> Option<serde_json::Value> {
    let obj = v.as_object()?;
    if !energy_daily_exact_keys(obj, &DHT_HISTORY_TOP_KEYS) {
        return None;
    }
    let source = obj.get("source")?.as_str()?;
    if source != DHT_HISTORY_SOURCE {
        return None;
    }
    let counter = obj.get("counter")?.as_object()?;
    if !energy_daily_exact_keys(counter, &DHT_HISTORY_COUNTER_KEYS) {
        return None;
    }
    let mqtt = obj.get("api_mqtt")?.as_object()?;
    if !energy_daily_exact_keys(mqtt, &DHT_HISTORY_MQTT_KEYS) {
        return None;
    }
    let last = obj.get("last")?.as_object()?;
    if !energy_daily_exact_keys(last, &DHT_HISTORY_LAST_KEYS) {
        return None;
    }
    let ring = obj.get("ring")?.as_object()?;
    if !energy_daily_exact_keys(ring, &DHT_HISTORY_RING_KEYS) {
        return None;
    }
    let temperature = dht_history_pick_field(obj.get("temperature_c")?)?;
    let humidity = dht_history_pick_field(obj.get("humidity_pct")?)?;
    let mut out = weeks_copy(obj, &DHT_HISTORY_TOP_KEYS);
    out.insert("counter".into(), serde_json::Value::Object(weeks_copy(counter, &DHT_HISTORY_COUNTER_KEYS)));
    out.insert("api_mqtt".into(), serde_json::Value::Object(weeks_copy(mqtt, &DHT_HISTORY_MQTT_KEYS)));
    out.insert("last".into(), serde_json::Value::Object(weeks_copy(last, &DHT_HISTORY_LAST_KEYS)));
    out.insert("temperature_c".into(), temperature);
    out.insert("humidity_pct".into(), humidity);
    out.insert("ring".into(), serde_json::Value::Object(weeks_copy(ring, &DHT_HISTORY_RING_KEYS)));
    Some(serde_json::Value::Object(out))
}

fn dht_history_window_ok(window_s: i64) -> bool {
    window_s >= 60 && window_s <= 86400
}

fn dht_history_503(body: Option<&serde_json::Value>) -> &'static str {
    match body.and_then(|b| b.get("detail")).and_then(|d| d.as_str()) {
        Some("no live dht samples yet") => "wait",
        _ => "http_error",
    }
}

enum DhtHistoryOutcome {
    ClientBuild,
    Send { timeout: bool },
    Status(u16),
    Unavailable(Option<serde_json::Value>),
    BodyRead { timeout: bool },
    Json(serde_json::Value),
}

fn dht_history_result(outcome: DhtHistoryOutcome) -> serde_json::Value {
    match outcome {
        DhtHistoryOutcome::ClientBuild => dht_history_pack(None, None, Some("unreachable")),
        DhtHistoryOutcome::Send { timeout: true } => dht_history_pack(None, None, Some("timeout")),
        DhtHistoryOutcome::Send { timeout: false } => dht_history_pack(None, None, Some("unreachable")),
        DhtHistoryOutcome::Status(401) | DhtHistoryOutcome::Status(403) => {
            dht_history_pack(Some(401), None, Some("unauthorized"))
        }
        DhtHistoryOutcome::Status(404) => dht_history_pack(Some(404), None, Some("not_found")),
        DhtHistoryOutcome::Status(code) => dht_history_pack(Some(code), None, Some("http_error")),
        DhtHistoryOutcome::Unavailable(body) => dht_history_pack(Some(503), None, Some(dht_history_503(body.as_ref()))),
        DhtHistoryOutcome::BodyRead { timeout: true } => dht_history_pack(None, None, Some("timeout")),
        DhtHistoryOutcome::BodyRead { timeout: false } => dht_history_pack(Some(200), None, Some("bad_json")),
        DhtHistoryOutcome::Json(body) => match dht_history_pick(&body) {
            Some(picked) => dht_history_pack(Some(200), Some(picked), None),
            None => dht_history_pack(Some(200), None, Some("bad_payload")),
        },
    }
}

struct DhtHistorySlot {
    seq: u64,
    gen: u64,
    inflight: bool,
    abort: Option<tokio::task::AbortHandle>,
}

static DHT_HISTORY_SLOT: std::sync::Mutex<DhtHistorySlot> =
    std::sync::Mutex::new(DhtHistorySlot { seq: 0, gen: 0, inflight: false, abort: None });

fn dht_history_lock() -> std::sync::MutexGuard<'static, DhtHistorySlot> {
    DHT_HISTORY_SLOT.lock().unwrap_or_else(|e| e.into_inner())
}

struct DhtHistoryClear {
    gen: u64,
}

impl Drop for DhtHistoryClear {
    fn drop(&mut self) {
        let mut slot = dht_history_lock();
        if slot.gen == self.gen {
            slot.inflight = false;
            slot.abort = None;
        }
    }
}

async fn dht_history_perform(window_s: i64, tok: String, gen: u64) -> serde_json::Value {
    let _guard = DhtHistoryClear { gen };
    let Ok(client) = http() else {
        return dht_history_result(DhtHistoryOutcome::ClientBuild);
    };
    let Ok(auth) = weeks_bearer(&tok) else {
        return dht_history_result(DhtHistoryOutcome::ClientBuild);
    };
    let url = base_url() + DHT_HISTORY_PATH + "?window_s=" + &window_s.to_string();
    let res = match client.get(url).header(reqwest::header::AUTHORIZATION, auth).send().await {
        Ok(r) => r,
        Err(e) => return dht_history_result(DhtHistoryOutcome::Send { timeout: e.is_timeout() }),
    };
    let code = res.status().as_u16();
    if code == 503 {
        return dht_history_result(DhtHistoryOutcome::Unavailable(res.json::<serde_json::Value>().await.ok()));
    }
    if code != 200 {
        return dht_history_result(DhtHistoryOutcome::Status(code));
    }
    match res.json::<serde_json::Value>().await {
        Ok(body) => dht_history_result(DhtHistoryOutcome::Json(body)),
        Err(e) => dht_history_result(DhtHistoryOutcome::BodyRead { timeout: e.is_timeout() }),
    }
}

#[tauri::command]
async fn fetch_sabretooth_dht_history(window_s: i64, seq: u64) -> Result<serde_json::Value, String> {
    load_env();
    let Ok(tok) = token() else {
        return Ok(dht_history_pack(None, None, Some("token_unset")));
    };
    if !dht_history_window_ok(window_s) {
        return Ok(dht_history_pack(None, None, Some("invalid_window")));
    }
    let (old, gen) = {
        let mut slot = dht_history_lock();
        if slot.inflight && seq <= slot.seq {
            return Ok(dht_history_pack(None, None, Some("superseded")));
        }
        let old = slot.abort.take();
        slot.seq = seq;
        slot.gen = slot.gen.wrapping_add(1);
        slot.inflight = true;
        (old, slot.gen)
    };
    if let Some(handle) = old {
        handle.abort();
    }
    let join = tokio::spawn(dht_history_perform(window_s, tok, gen));
    let abort = join.abort_handle();
    {
        let mut slot = dht_history_lock();
        if slot.gen == gen {
            slot.abort = Some(abort);
        } else {
            abort.abort();
        }
    }
    match join.await {
        Ok(value) => {
            if dht_history_lock().gen != gen {
                Ok(dht_history_pack(None, None, Some("superseded")))
            } else {
                Ok(value)
            }
        }
        Err(_) => {
            if dht_history_lock().gen != gen {
                Ok(dht_history_pack(None, None, Some("superseded")))
            } else {
                Ok(dht_history_pack(None, None, Some("unreachable")))
            }
        }
    }
}

// v1.118: GET /telemetry/sabretooth/led/mode (magneto-api 0.129.0). Zero arguments.
// Closed {code, body, reason} envelope. Rust is transport + status mapper; the JSON
// body is passed through. Strict schema validation lives in src/led-mode.js.
const LED_MODE_PATH: &str = "/telemetry/sabretooth/led/mode";

fn led_mode_pack(code: Option<u16>, body: Option<serde_json::Value>, reason: Option<&str>) -> serde_json::Value {
    serde_json::json!({ "code": code, "body": body, "reason": reason })
}

enum LedModeOutcome {
    ClientBuild,
    Send { timeout: bool },
    Status(u16),
    BodyRead { timeout: bool },
    Json(serde_json::Value),
}

fn led_mode_result(outcome: LedModeOutcome) -> serde_json::Value {
    match outcome {
        LedModeOutcome::ClientBuild => led_mode_pack(None, None, Some("unreachable")),
        LedModeOutcome::Send { timeout: true } => led_mode_pack(None, None, Some("timeout")),
        LedModeOutcome::Send { timeout: false } => led_mode_pack(None, None, Some("unreachable")),
        LedModeOutcome::Status(401) | LedModeOutcome::Status(403) => {
            led_mode_pack(Some(401), None, Some("unauthorized"))
        }
        LedModeOutcome::Status(404) => led_mode_pack(Some(404), None, Some("not_found")),
        LedModeOutcome::Status(code) => led_mode_pack(Some(code), None, Some("http_error")),
        LedModeOutcome::BodyRead { timeout: true } => led_mode_pack(None, None, Some("timeout")),
        LedModeOutcome::BodyRead { timeout: false } => led_mode_pack(Some(200), None, Some("bad_json")),
        LedModeOutcome::Json(body) => led_mode_pack(Some(200), Some(body), None),
    }
}

#[tauri::command]
async fn fetch_sabretooth_led_mode() -> Result<serde_json::Value, String> {
    load_env();
    let Ok(tok) = token() else {
        return Ok(led_mode_pack(None, None, Some("token_unset")));
    };
    let Ok(client) = http() else {
        return Ok(led_mode_result(LedModeOutcome::ClientBuild));
    };
    let Ok(auth) = weeks_bearer(&tok) else {
        return Ok(led_mode_result(LedModeOutcome::ClientBuild));
    };
    let res = match client
        .get(base_url() + LED_MODE_PATH)
        .header(reqwest::header::AUTHORIZATION, auth)
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => return Ok(led_mode_result(LedModeOutcome::Send { timeout: e.is_timeout() })),
    };
    let code = res.status().as_u16();
    if code != 200 {
        return Ok(led_mode_result(LedModeOutcome::Status(code)));
    }
    match res.json::<serde_json::Value>().await {
        Ok(body) => Ok(led_mode_result(LedModeOutcome::Json(body))),
        Err(e) => Ok(led_mode_result(LedModeOutcome::BodyRead { timeout: e.is_timeout() })),
    }
}

// v1.121: GET /telemetry/sabretooth/link-health/transitions?window_s=N&limit=M
// (magneto-api 0.130.0). Two arguments. Closed {code, body, reason} envelope.
// Rust is transport + status mapper; the JSON body is passed through. Strict
// schema validation lives in src/link-health-transitions.js. token() is checked
// before the 60..=86400 / 1..=500 range. GET only.
const LINK_HEALTH_TRANSITIONS_PATH: &str = "/telemetry/sabretooth/link-health/transitions";

fn transitions_window_ok(window_s: i64) -> bool {
    window_s >= 60 && window_s <= 86400
}

fn transitions_limit_ok(limit: i64) -> bool {
    limit >= 1 && limit <= 500
}

fn link_health_transitions_pack(code: Option<u16>, body: Option<serde_json::Value>, reason: Option<&str>) -> serde_json::Value {
    serde_json::json!({ "code": code, "body": body, "reason": reason })
}

enum LinkHealthTransitionsOutcome {
    ClientBuild,
    Send { timeout: bool },
    Status(u16),
    BodyRead { timeout: bool },
    Json(serde_json::Value),
}

fn link_health_transitions_result(outcome: LinkHealthTransitionsOutcome) -> serde_json::Value {
    match outcome {
        LinkHealthTransitionsOutcome::ClientBuild => link_health_transitions_pack(None, None, Some("unreachable")),
        LinkHealthTransitionsOutcome::Send { timeout: true } => link_health_transitions_pack(None, None, Some("timeout")),
        LinkHealthTransitionsOutcome::Send { timeout: false } => link_health_transitions_pack(None, None, Some("unreachable")),
        LinkHealthTransitionsOutcome::Status(401) | LinkHealthTransitionsOutcome::Status(403) => {
            link_health_transitions_pack(Some(401), None, Some("unauthorized"))
        }
        LinkHealthTransitionsOutcome::Status(404) => link_health_transitions_pack(Some(404), None, Some("not_found")),
        LinkHealthTransitionsOutcome::Status(code) => link_health_transitions_pack(Some(code), None, Some("http_error")),
        LinkHealthTransitionsOutcome::BodyRead { timeout: true } => link_health_transitions_pack(None, None, Some("timeout")),
        LinkHealthTransitionsOutcome::BodyRead { timeout: false } => link_health_transitions_pack(Some(200), None, Some("bad_json")),
        LinkHealthTransitionsOutcome::Json(body) => link_health_transitions_pack(Some(200), Some(body), None),
    }
}

#[tauri::command]
async fn fetch_sabretooth_link_health_transitions(window_s: i64, limit: i64) -> Result<serde_json::Value, String> {
    load_env();
    let Ok(tok) = token() else {
        return Ok(link_health_transitions_pack(None, None, Some("token_unset")));
    };
    if !transitions_window_ok(window_s) {
        return Ok(link_health_transitions_pack(None, None, Some("invalid_window")));
    }
    if !transitions_limit_ok(limit) {
        return Ok(link_health_transitions_pack(None, None, Some("invalid_limit")));
    }
    let Ok(client) = http() else {
        return Ok(link_health_transitions_result(LinkHealthTransitionsOutcome::ClientBuild));
    };
    let Ok(auth) = weeks_bearer(&tok) else {
        return Ok(link_health_transitions_result(LinkHealthTransitionsOutcome::ClientBuild));
    };
    let url = base_url() + LINK_HEALTH_TRANSITIONS_PATH + "?window_s=" + &window_s.to_string() + "&limit=" + &limit.to_string();
    let res = match client.get(url).header(reqwest::header::AUTHORIZATION, auth).send().await {
        Ok(r) => r,
        Err(e) => return Ok(link_health_transitions_result(LinkHealthTransitionsOutcome::Send { timeout: e.is_timeout() })),
    };
    let code = res.status().as_u16();
    if code != 200 {
        return Ok(link_health_transitions_result(LinkHealthTransitionsOutcome::Status(code)));
    }
    match res.json::<serde_json::Value>().await {
        Ok(body) => Ok(link_health_transitions_result(LinkHealthTransitionsOutcome::Json(body))),
        Err(e) => Ok(link_health_transitions_result(LinkHealthTransitionsOutcome::BodyRead { timeout: e.is_timeout() })),
    }
}

// v1.124: GET /telemetry/mystique/power/continuity/gaps?window_s=N&limit=M
// (magneto-api 0.131.0). Two arguments. Closed {code, body, reason} envelope.
// Rust is transport + status mapper; the JSON body is passed through. Strict
// schema validation lives in src/power-continuity-gaps.js. token() is checked
// before the 60..=3600 / 1..=500 range. GET only.
const CONTINUITY_GAPS_PATH: &str = "/telemetry/mystique/power/continuity/gaps";

fn continuity_gaps_window_ok(window_s: i64) -> bool {
    (60..=3600).contains(&window_s)
}

fn continuity_gaps_limit_ok(limit: i64) -> bool {
    (1..=500).contains(&limit)
}

fn continuity_gaps_pack(code: Option<u16>, body: Option<serde_json::Value>, reason: Option<&str>) -> serde_json::Value {
    serde_json::json!({ "code": code, "body": body, "reason": reason })
}

enum ContinuityGapsOutcome {
    ClientBuild,
    Send { timeout: bool },
    Status(u16),
    Unavailable(Option<serde_json::Value>),
    BodyRead { timeout: bool },
    Json(serde_json::Value),
}

fn continuity_gaps_503(body: Option<&serde_json::Value>) -> &'static str {
    match body.and_then(|b| b.get("detail")).and_then(|d| d.as_str()) {
        Some("no power_w history yet") => "waiting",
        _ => "http_error",
    }
}

fn continuity_gaps_result(outcome: ContinuityGapsOutcome) -> serde_json::Value {
    match outcome {
        ContinuityGapsOutcome::ClientBuild => continuity_gaps_pack(None, None, Some("unreachable")),
        ContinuityGapsOutcome::Send { timeout: true } => continuity_gaps_pack(None, None, Some("timeout")),
        ContinuityGapsOutcome::Send { timeout: false } => continuity_gaps_pack(None, None, Some("unreachable")),
        ContinuityGapsOutcome::Status(401) | ContinuityGapsOutcome::Status(403) => {
            continuity_gaps_pack(Some(401), None, Some("unauthorized"))
        }
        ContinuityGapsOutcome::Status(404) => continuity_gaps_pack(Some(404), None, Some("not_found")),
        ContinuityGapsOutcome::Status(code) => continuity_gaps_pack(Some(code), None, Some("http_error")),
        ContinuityGapsOutcome::Unavailable(body) => continuity_gaps_pack(Some(503), None, Some(continuity_gaps_503(body.as_ref()))),
        ContinuityGapsOutcome::BodyRead { timeout: true } => continuity_gaps_pack(None, None, Some("timeout")),
        ContinuityGapsOutcome::BodyRead { timeout: false } => continuity_gaps_pack(Some(200), None, Some("bad_json")),
        ContinuityGapsOutcome::Json(body) => continuity_gaps_pack(Some(200), Some(body), None),
    }
}

#[tauri::command]
async fn fetch_mystique_power_continuity_gaps(window_s: i64, limit: i64) -> Result<serde_json::Value, String> {
    load_env();
    let Ok(tok) = token() else {
        return Ok(continuity_gaps_pack(None, None, Some("token_unset")));
    };
    if !continuity_gaps_window_ok(window_s) {
        return Ok(continuity_gaps_pack(None, None, Some("invalid_window")));
    }
    if !continuity_gaps_limit_ok(limit) {
        return Ok(continuity_gaps_pack(None, None, Some("invalid_limit")));
    }
    let Ok(client) = http() else {
        return Ok(continuity_gaps_result(ContinuityGapsOutcome::ClientBuild));
    };
    let Ok(auth) = weeks_bearer(&tok) else {
        return Ok(continuity_gaps_result(ContinuityGapsOutcome::ClientBuild));
    };
    let url = base_url() + CONTINUITY_GAPS_PATH + "?window_s=" + &window_s.to_string() + "&limit=" + &limit.to_string();
    let res = match client.get(url).header(reqwest::header::AUTHORIZATION, auth).send().await {
        Ok(r) => r,
        Err(e) => return Ok(continuity_gaps_result(ContinuityGapsOutcome::Send { timeout: e.is_timeout() })),
    };
    let code = res.status().as_u16();
    if code == 503 {
        return Ok(continuity_gaps_result(ContinuityGapsOutcome::Unavailable(res.json::<serde_json::Value>().await.ok())));
    }
    if code != 200 {
        return Ok(continuity_gaps_result(ContinuityGapsOutcome::Status(code)));
    }
    match res.json::<serde_json::Value>().await {
        Ok(body) => Ok(continuity_gaps_result(ContinuityGapsOutcome::Json(body))),
        Err(e) => Ok(continuity_gaps_result(ContinuityGapsOutcome::BodyRead { timeout: e.is_timeout() })),
    }
}

// v1.127: GET /telemetry/sabretooth/dht/continuity?window_s=N&limit=M
// (magneto-api 0.132.0). Two arguments. Closed {code, body, reason} envelope.
// Rust is transport + status mapper; the JSON body is passed through. Strict
// schema validation lives in src/dht-continuity.js. token() is checked
// before the 60..=86400 / 1..=500 range. GET only.
const DHT_CONTINUITY_PATH: &str = "/telemetry/sabretooth/dht/continuity";

fn dht_continuity_window_ok(window_s: i64) -> bool {
    (60..=86400).contains(&window_s)
}

fn dht_continuity_limit_ok(limit: i64) -> bool {
    (1..=500).contains(&limit)
}

fn dht_continuity_pack(code: Option<u16>, body: Option<serde_json::Value>, reason: Option<&str>) -> serde_json::Value {
    serde_json::json!({ "code": code, "body": body, "reason": reason })
}

enum DhtContinuityOutcome {
    ClientBuild,
    Send { timeout: bool },
    Status(u16),
    Unavailable(Option<serde_json::Value>),
    BodyRead { timeout: bool },
    Json(serde_json::Value),
}

fn dht_continuity_503(body: Option<&serde_json::Value>) -> &'static str {
    match body.and_then(|b| b.get("detail")).and_then(|d| d.as_str()) {
        Some("no live dht samples yet") => "waiting",
        _ => "http_error",
    }
}

fn dht_continuity_result(outcome: DhtContinuityOutcome) -> serde_json::Value {
    match outcome {
        DhtContinuityOutcome::ClientBuild => dht_continuity_pack(None, None, Some("unreachable")),
        DhtContinuityOutcome::Send { timeout: true } => dht_continuity_pack(None, None, Some("timeout")),
        DhtContinuityOutcome::Send { timeout: false } => dht_continuity_pack(None, None, Some("unreachable")),
        DhtContinuityOutcome::Status(401) | DhtContinuityOutcome::Status(403) => {
            dht_continuity_pack(Some(401), None, Some("unauthorized"))
        }
        DhtContinuityOutcome::Status(404) => dht_continuity_pack(Some(404), None, Some("not_found")),
        DhtContinuityOutcome::Status(code) => dht_continuity_pack(Some(code), None, Some("http_error")),
        DhtContinuityOutcome::Unavailable(body) => dht_continuity_pack(Some(503), None, Some(dht_continuity_503(body.as_ref()))),
        DhtContinuityOutcome::BodyRead { timeout: true } => dht_continuity_pack(None, None, Some("timeout")),
        DhtContinuityOutcome::BodyRead { timeout: false } => dht_continuity_pack(Some(200), None, Some("bad_json")),
        DhtContinuityOutcome::Json(body) => dht_continuity_pack(Some(200), Some(body), None),
    }
}

#[tauri::command]
async fn fetch_sabretooth_dht_continuity(window_s: i64, limit: i64) -> Result<serde_json::Value, String> {
    load_env();
    let Ok(tok) = token() else {
        return Ok(dht_continuity_pack(None, None, Some("token_unset")));
    };
    if !dht_continuity_window_ok(window_s) {
        return Ok(dht_continuity_pack(None, None, Some("invalid_window")));
    }
    if !dht_continuity_limit_ok(limit) {
        return Ok(dht_continuity_pack(None, None, Some("invalid_limit")));
    }
    let Ok(client) = http() else {
        return Ok(dht_continuity_result(DhtContinuityOutcome::ClientBuild));
    };
    let Ok(auth) = weeks_bearer(&tok) else {
        return Ok(dht_continuity_result(DhtContinuityOutcome::ClientBuild));
    };
    let url = base_url() + DHT_CONTINUITY_PATH + "?window_s=" + &window_s.to_string() + "&limit=" + &limit.to_string();
    let res = match client.get(url).header(reqwest::header::AUTHORIZATION, auth).send().await {
        Ok(r) => r,
        Err(e) => return Ok(dht_continuity_result(DhtContinuityOutcome::Send { timeout: e.is_timeout() })),
    };
    let code = res.status().as_u16();
    if code == 503 {
        return Ok(dht_continuity_result(DhtContinuityOutcome::Unavailable(res.json::<serde_json::Value>().await.ok())));
    }
    if code != 200 {
        return Ok(dht_continuity_result(DhtContinuityOutcome::Status(code)));
    }
    match res.json::<serde_json::Value>().await {
        Ok(body) => Ok(dht_continuity_result(DhtContinuityOutcome::Json(body))),
        Err(e) => Ok(dht_continuity_result(DhtContinuityOutcome::BodyRead { timeout: e.is_timeout() })),
    }
}

#[cfg(test)]
mod energy_today_parse_tests {
    use super::json_kwh_number;
    use serde_json::json;

    #[test]
    fn accepts_tenth_kwh_float() {
        assert_eq!(json_kwh_number(&json!(0.1)), Some(0.1));
        assert_eq!(json_kwh_number(&json!(0.3)), Some(0.3));
    }

    #[test]
    fn accepts_whole_kwh_int() {
        assert_eq!(json_kwh_number(&json!(1)), Some(1.0));
        assert_eq!(json_kwh_number(&json!(0)), Some(0.0));
    }

    #[test]
    fn rejects_non_number() {
        assert_eq!(json_kwh_number(&json!("0.1")), None);
        assert_eq!(json_kwh_number(&json!(null)), None);
    }
}


#[cfg(test)]
mod energy_hours_parse_tests {
    use super::{json_kwh_number, parse_energy_hours_body};
    use serde_json::json;

    #[test]
    fn happy_path_and_tenth_kwh() {
        let body = json!({
            "tz": "Europe/Lisbon",
            "as_of": "2026-10-10T12:00:00+01:00",
            "today": {
                "day": "2026-10-10",
                "day_start": "2026-10-10T00:00:00+01:00",
                "total": 0.1,
                "partial": true,
                "since": "08:00",
                "buckets": [{
                    "start": "2026-10-10T08:00:00+01:00",
                    "kwh": 0.1,
                    "wh": 100,
                    "partial": false,
                    "in_progress": true
                }]
            },
            "yesterday": null
        });
        let ok = parse_energy_hours_body(&body).expect("parse");
        assert_eq!(ok.today.buckets[0].kwh, 0.1);
        assert!(ok.today.buckets[0].in_progress);
    }

    #[test]
    fn clamps_negative_kwh() {
        let body = json!({
            "tz": "Europe/Lisbon",
            "as_of": "2026-10-10T12:00:00+01:00",
            "today": {
                "day": "2026-10-10",
                "day_start": "2026-10-10T00:00:00+01:00",
                "total": 0.0,
                "partial": false,
                "since": null,
                "buckets": [{
                    "start": "2026-10-10T08:00:00+01:00",
                    "kwh": -0.5,
                    "wh": 0,
                    "partial": false,
                    "in_progress": true
                }]
            },
            "yesterday": null
        });
        let ok = parse_energy_hours_body(&body).expect("parse");
        assert_eq!(ok.today.buckets[0].kwh, 0.0);
    }

    #[test]
    fn tolerates_malformed_yesterday() {
        let body = json!({
            "tz": "Europe/Lisbon",
            "as_of": "2026-10-10T12:00:00+01:00",
            "today": {
                "day": "2026-10-10",
                "day_start": "2026-10-10T00:00:00+01:00",
                "total": 0.1,
                "partial": false,
                "since": null,
                "buckets": [{
                    "start": "2026-10-10T08:00:00+01:00",
                    "kwh": 0.1,
                    "wh": 100,
                    "partial": false,
                    "in_progress": true
                }]
            },
            "yesterday": { "bogus": true }
        });
        let ok = parse_energy_hours_body(&body).expect("today ok");
        assert!(ok.yesterday.is_none());
        assert_eq!(ok.today.buckets[0].kwh, 0.1);
    }

    #[test]
    fn rejects_infinity_and_nan_kwh() {
        // serde_json::Number cannot hold Inf/NaN (from_f64 → None).
        assert!(serde_json::Number::from_f64(f64::INFINITY).is_none());
        assert!(serde_json::Number::from_f64(f64::NAN).is_none());
        // json_kwh_number's is_finite gate rejects non-finite f64s.
        assert!(!f64::INFINITY.is_finite());
        assert!(!f64::NAN.is_finite());
        assert_eq!(json_kwh_number(&json!(null)), None);
        assert_eq!(json_kwh_number(&json!("Infinity")), None);
        let body = json!({
            "tz": "Europe/Lisbon",
            "as_of": "2026-10-10T12:00:00+01:00",
            "today": {
                "day": "2026-10-10",
                "day_start": "2026-10-10T00:00:00+01:00",
                "total": 0.0,
                "partial": false,
                "since": null,
                "buckets": [{
                    "start": "2026-10-10T08:00:00+01:00",
                    "kwh": null,
                    "wh": 0,
                    "partial": false,
                    "in_progress": false
                }]
            },
            "yesterday": null
        });
        assert!(parse_energy_hours_body(&body).is_err());
    }
}

#[cfg(test)]
mod ingest_health_parse_tests {
    use super::parse_ingest_health_body;
    use serde_json::json;

    #[test]
    fn happy_path_as_f64_int_and_float() {
        let body = json!({
            "boot_t": 1700000000,
            "uptime_s": 3661.5,
            "fine_seen": true,
            "nonfinite_rejects": {
                "power_w": 0,
                "voltage_v": 1,
                "current_a": 0,
                "frequency_hz": 0,
                "energy_wh": 0,
                "dht_temperature_c": 0,
                "dht_humidity_pct": 0
            },
            "last_absorb": null,
            "coarse_hold": { "messages": 5, "episodes": 1, "last_t": 1700000100.0 },
            "rebaseline": { "count": 0, "last": null },
            "live_age_s": {
                "power_w": 1.0,
                "voltage_v": 1.0,
                "current_a": 1.0,
                "frequency_hz": 1.0,
                "energy_wh": 3,
                "dht": null
            }
        });
        let ok = parse_ingest_health_body(&body).expect("parse");
        assert_eq!(ok.uptime_s, 3661.5);
        assert_eq!(ok.coarse_hold_episodes, 1);
        assert_eq!(ok.live_age_energy_wh, Some(3.0));
        assert_eq!(ok.nonfinite_rejects.get("voltage_v").and_then(|v| v.as_f64()), Some(1.0));
    }

    #[test]
    fn rejects_non_finite_uptime() {
        let body = json!({
            "boot_t": 1.0,
            "uptime_s": null,
            "fine_seen": false,
            "nonfinite_rejects": {},
            "coarse_hold": { "messages": 0, "episodes": 0, "last_t": null },
            "rebaseline": { "count": 0, "last": null },
            "live_age_s": { "energy_wh": null }
        });
        assert!(parse_ingest_health_body(&body).is_err());
    }

    #[test]
    fn rejects_nan_reject_count() {
        let body = json!({
            "boot_t": 1.0,
            "uptime_s": 1.0,
            "fine_seen": false,
            "nonfinite_rejects": { "power_w": "nan" },
            "coarse_hold": { "messages": 0, "episodes": 0, "last_t": null },
            "rebaseline": { "count": 0, "last": null },
            "live_age_s": { "energy_wh": null }
        });
        assert!(parse_ingest_health_body(&body).is_err());
    }
}


#[cfg(test)]
mod energy_days_range_tests {
    use super::*;
    use std::io::{Read, Write};
    use std::sync::{Arc, Mutex};

    #[test]
    fn days_range_allowlist() {
        assert_eq!(energy_days_path(None), Ok("/telemetry/mystique/energy/days?days=7"));
        assert_eq!(energy_days_path(Some(7)), Ok("/telemetry/mystique/energy/days?days=7"));
        assert_eq!(energy_days_path(Some(31)), Ok("/telemetry/mystique/energy/days?days=31"));
    }

    #[test]
    fn days_range_rejects() {
        for d in [0, 1, 6, 8, 30, 32, -1, i64::MIN, i64::MAX] {
            assert_eq!(energy_days_path(Some(d)), Err("days unavailable".to_string()), "days={d}");
        }
    }

    /// 30 completed days + today, the first 16 null (the real Pi shape on 23 Oct 2026).
    fn lead_null_body() -> String {
        let kwh = [10.4, 12.9, 8.7, 9.1, 10.6, 13.4, 14.2, 9.9, 8.8, 10.1, 11.7, 12.3, 9.4, 10.8, 3.1];
        let mut rows = Vec::new();
        for i in 0..31usize {
            let day = if i < 8 { format!("2026-09-{:02}", 23 + i) } else { format!("2026-10-{:02}", i - 7) };
            let today = i == 30;
            let (wh, kv, partial) = if i < 16 {
                ("null".to_string(), "null".to_string(), true)
            } else {
                let k: f64 = kwh[i - 16];
                (format!("{}", (k * 1000.0).round() as i64), format!("{k}"), today)
            };
            rows.push(format!(
                "{{\"day\":\"{day}\",\"day_start\":\"{day}T00:00:00+01:00\",\"wh\":{wh},\"kwh\":{kv},\"partial\":{partial},\"dst_hours\":24,\"today\":{today},\"in_progress\":{today}}}"
            ));
        }
        format!(
            "{{\"tz\":\"Europe/Lisbon\",\"as_of\":\"2026-10-23T15:00:00+01:00\",\"days_requested\":31,\"days\":[{}]}}",
            rows.join(",")
        )
    }

    fn serve(log: Arc<Mutex<Vec<String>>>) -> String {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let log = log.clone();
                std::thread::spawn(move || {
                    let mut buf = Vec::new();
                    let mut b = [0u8; 1024];
                    while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                        match s.read(&mut b) { Ok(0) | Err(_) => return, Ok(n) => buf.extend_from_slice(&b[..n]) }
                    }
                    let req = String::from_utf8_lossy(&buf).to_string();
                    let path = req.split_whitespace().nth(1).unwrap_or("").to_string();
                    log.lock().unwrap().push(path);
                    let body = lead_null_body();
                    let _ = write!(s, "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len());
                });
            }
        });
        format!("http://{addr}")
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn days_range_e2e() {
        let _env = crate::env_lock();
        let log = Arc::new(Mutex::new(Vec::new()));
        let url = serve(log.clone());
        std::env::set_var("MAGNETO_API_BASE_URL", &url);
        std::env::set_var("MAGNETO_API_TOKEN", "check-dummy-token");

        let ok = fetch_mystique_energy_days(Some(31)).await.expect("31 ok");
        assert_eq!(*log.lock().unwrap(), vec!["/telemetry/mystique/energy/days?days=31".to_string()]);
        assert_eq!(ok.days.len(), 31);
        assert_eq!(ok.days.iter().filter(|r| r.kwh.is_none()).count(), 16);
        assert!(ok.days[..16].iter().all(|r| r.kwh.is_none() && r.wh.is_none()));
        assert!(ok.days[30].today && ok.days[30].in_progress);

        log.lock().unwrap().clear();
        fetch_mystique_energy_days(None).await.expect("none ok");
        assert_eq!(*log.lock().unwrap(), vec!["/telemetry/mystique/energy/days?days=7".to_string()]);

        log.lock().unwrap().clear();
        for bad in [Some(32), Some(30), Some(0)] {
            let e = fetch_mystique_energy_days(bad).await.err();
            assert_eq!(e.as_deref(), Some("days unavailable"), "{bad:?}");
        }
        assert!(log.lock().unwrap().is_empty(), "rejected days must not reach the API");
    }
}

#[cfg(test)]
mod energy_days_parse_tests {
    use super::{json_kwh_number, parse_energy_days_body};
    use serde_json::json;

    #[test]
    fn happy_path_null_and_tenth_kwh() {
        let body = json!({
            "tz": "Europe/Lisbon",
            "as_of": "2026-10-14T19:00:00+01:00",
            "days_requested": 7,
            "days": [
                {
                    "day": "2026-10-08",
                    "day_start": "2026-10-08T00:00:00+01:00",
                    "wh": 12000,
                    "kwh": 12.0,
                    "partial": false,
                    "dst_hours": 24,
                    "today": false,
                    "in_progress": false
                },
                {
                    "day": "2026-10-09",
                    "day_start": "2026-10-09T00:00:00+01:00",
                    "wh": null,
                    "kwh": null,
                    "partial": true,
                    "dst_hours": 24,
                    "today": false,
                    "in_progress": false
                },
                {
                    "day": "2026-10-14",
                    "day_start": "2026-10-14T00:00:00+01:00",
                    "wh": 1500,
                    "kwh": 1.5,
                    "partial": true,
                    "dst_hours": 24,
                    "today": true,
                    "in_progress": true
                }
            ]
        });
        let ok = parse_energy_days_body(&body).expect("parse");
        assert_eq!(ok.days_requested, 7);
        assert_eq!(ok.days.len(), 3);
        assert_eq!(ok.days[0].kwh, Some(12.0));
        assert_eq!(ok.days[1].kwh, None);
        assert_eq!(ok.days[1].wh, None);
        assert!(ok.days[2].in_progress);
        assert_eq!(ok.days[2].kwh, Some(1.5));
        // as_f64 path for int kwh
        assert_eq!(json_kwh_number(&json!(12)), Some(12.0));
    }

    #[test]
    fn clamps_negative_kwh() {
        let body = json!({
            "tz": "Europe/Lisbon",
            "as_of": "2026-10-14T19:00:00+01:00",
            "days_requested": 1,
            "days": [{
                "day": "2026-10-14",
                "day_start": "2026-10-14T00:00:00+01:00",
                "wh": 0,
                "kwh": -0.5,
                "partial": false,
                "dst_hours": 24,
                "today": true,
                "in_progress": true
            }]
        });
        let ok = parse_energy_days_body(&body).expect("parse");
        assert_eq!(ok.days[0].kwh, Some(0.0));
    }

    #[test]
    fn rejects_missing_days_array() {
        let body = json!({
            "tz": "Europe/Lisbon",
            "as_of": "2026-10-14T19:00:00+01:00",
            "days_requested": 7
        });
        assert!(parse_energy_days_body(&body).is_err());
    }
}

#[cfg(test)]
mod offline_status_parse_tests {
    use super::parse_offline_status;
    use serde_json::json;

    #[test]
    fn ages_via_as_f64_int_and_float_and_null() {
        let ing = json!({"live_age_s": {"power_w": 3, "voltage_v": 4.5, "current_a": null,
            "frequency_hz": "x", "dht": 130.25}});
        let st = json!({"status": "offline"});
        let v = parse_offline_status(&ing, Some(&st)).expect("parse");
        let a = &v["live_age_s"];
        assert_eq!(a["power_w"].as_f64(), Some(3.0));
        assert_eq!(a["voltage_v"].as_f64(), Some(4.5));
        assert!(a["current_a"].is_null());
        assert!(a["frequency_hz"].is_null());
        assert!(a["energy_wh"].is_null());
        assert_eq!(a["dht"].as_f64(), Some(130.25));
        assert_eq!(v["sabretooth_status"], json!("offline"));
    }

    #[test]
    fn status_503_is_null_and_bad_status_errs() {
        let ing = json!({"live_age_s": {}});
        let v = parse_offline_status(&ing, None).expect("parse");
        assert!(v["sabretooth_status"].is_null());
        assert!(parse_offline_status(&ing, Some(&json!({"status": "weird"}))).is_err());
    }

    #[test]
    fn missing_live_age_s_errs() {
        assert!(parse_offline_status(&json!({"uptime_s": 1}), None).is_err());
        assert!(parse_offline_status(&json!({"live_age_s": 5}), None).is_err());
    }
}

#[cfg(test)]
mod power_peak_parse_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn power_peak_parse_ok_float_and_int() {
        let a = parse_power_peak(&json!({"peak_w": 3184.0, "hhmm": "19:41", "day": "2026-10-15",
            "peak_at": "2026-10-15T19:41:05+01:00"})).unwrap();
        assert_eq!(a.peak_w, 3184.0);
        assert_eq!(a.hhmm, "19:41");
        let b = parse_power_peak(&json!({"peak_w": 845, "hhmm": "07:12"})).unwrap();
        assert_eq!(b.peak_w, 845.0);
    }

    #[test]
    fn power_peak_parse_rejects_bad_numbers() {
        assert!(parse_power_peak(&json!({"peak_w": "3184", "hhmm": "19:41"})).is_err());
        assert!(parse_power_peak(&json!({"peak_w": -1.0, "hhmm": "19:41"})).is_err());
        assert!(parse_power_peak(&json!({"peak_w": null, "hhmm": "19:41"})).is_err());
        assert!(parse_power_peak(&json!({"hhmm": "19:41"})).is_err());
    }

    #[test]
    fn power_peak_parse_rejects_bad_hhmm() {
        assert!(parse_power_peak(&json!({"peak_w": 1.0, "hhmm": "7:41"})).is_err());
        assert!(parse_power_peak(&json!({"peak_w": 1.0, "hhmm": "19-41"})).is_err());
        assert!(parse_power_peak(&json!({"peak_w": 1.0})).is_err());
    }
}

#[cfg(test)]
mod inputs_parse_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn inputs_parse_on_off_exact() {
        assert_eq!(parse_input_leaf(&json!({"k3": "ON"}), "k3").as_deref(), Some("ON"));
        assert_eq!(parse_input_leaf(&json!({"manual": "OFF"}), "manual").as_deref(), Some("OFF"));
    }

    #[test]
    fn inputs_parse_rejects_junk_and_missing() {
        assert_eq!(parse_input_leaf(&json!({"k3": "on"}), "k3"), None);
        assert_eq!(parse_input_leaf(&json!({"k3": true}), "k3"), None);
        assert_eq!(parse_input_leaf(&json!({"k3": 1}), "k3"), None);
        assert_eq!(parse_input_leaf(&json!({"k3": "CLOSED"}), "k3"), None);
        assert_eq!(parse_input_leaf(&json!({"k4": "ON"}), "k3"), None);
    }

    #[test]
    fn inputs_parse_status() {
        assert_eq!(parse_input_status(&json!({"status": "online"})).as_deref(), Some("online"));
        assert_eq!(parse_input_status(&json!({"status": "offline"})).as_deref(), Some("offline"));
        assert_eq!(parse_input_status(&json!({"status": "ON"})), None);
        assert_eq!(parse_input_status(&json!({})), None);
    }

    #[test]
    fn inputs_leaves_are_exactly_k1_k9_manual_auto() {
        assert_eq!(INPUT_LEAVES.len(), 11);
        assert!(!INPUT_LEAVES.iter().any(|n| n.starts_with('d') || *n == "kb" || *n == "id1" || *n == "cmd-230v"));
    }
}

#[cfg(test)]
mod loadshed_result_parse {
    use super::loadshed_result;

    #[test]
    fn maps_status_codes_to_kinds() {
        let b = serde_json::json!({ "mode": "off" });
        assert_eq!(loadshed_result(Some(200), Some(b.clone()))["body"], b);
        assert_eq!(loadshed_result(Some(401), None)["kind"], "unauthorized");
        assert_eq!(loadshed_result(Some(500), None)["kind"], "token");
        assert_eq!(loadshed_result(Some(503), None)["kind"], "waiting");
        assert_eq!(loadshed_result(None, None)["kind"], "offline");
        assert_eq!(loadshed_result(Some(200), None)["kind"], "offline");
    }
}

#[cfg(test)]
mod loadshed_summary_result_parse {
    use super::summary_result;

    #[test]
    fn maps_status_codes_to_kinds_with_notfound() {
        let b = serde_json::json!({ "tz": "Europe/Lisbon", "days": [] });
        assert_eq!(summary_result(Some(200), Some(b.clone()))["body"], b);
        assert_eq!(summary_result(Some(404), None)["kind"], "notfound");
        assert_eq!(summary_result(Some(401), None)["kind"], "unauthorized");
        assert_eq!(summary_result(Some(500), None)["kind"], "token");
        assert_eq!(summary_result(Some(503), None)["kind"], "waiting");
        assert_eq!(summary_result(None, None)["kind"], "offline");
        assert_eq!(summary_result(Some(502), None)["kind"], "offline");
    }
}

#[cfg(test)]
mod inputs_batch_unit_tests {
    use super::*;
    use serde_json::json;

    fn ok(r: Result<SentinelInputsOk, String>) -> SentinelInputsOk {
        match r {
            Ok(v) => v,
            Err(e) => panic!("unexpected Err {e}"),
        }
    }

    #[test]
    fn inputs_batch_unit_200_copies_in_input_leaves_order_and_drops_extras() {
        let b = json!({"as_of_t": 1.5, "mqtt_down_for_s": 40, "link_down": ["auto", "k2", "zz", 7],
            "leaves": {"auto": "OFF", "k1": "ON", "k2": null, "manual": "on", "zz": "ON"},
            "status_link_down": false, "status": "online"});
        let v = ok(inputs_from_batch(200, Some(&b)));
        assert_eq!(v.status.as_deref(), Some("online"));
        assert!(!v.status_link_down);
        assert_eq!(v.link_down, vec!["k2", "auto"]);
        assert_eq!(v.leaves.len(), 11);
        assert_eq!(v.leaves["k1"].as_deref(), Some("ON"));
        assert_eq!(v.leaves["auto"].as_deref(), Some("OFF"));
        assert_eq!(v.leaves["manual"], None, "exact ON/OFF only");
        let s = serde_json::to_string(&v).unwrap();
        assert!(!s.contains("as_of_t") && !s.contains("mqtt_down_for_s") && !s.contains("zz"));
    }

    #[test]
    fn inputs_batch_unit_401_and_404_unavailable() {
        assert_eq!(inputs_from_batch(401, None).err().as_deref(), Some("inputs unavailable"));
        assert_eq!(inputs_from_batch(404, None).err().as_deref(), Some("inputs unavailable"), "v1.08: 404 → unavailable, no fallback");
    }

    #[test]
    fn inputs_batch_unit_504_and_500_mimic_twelve_calls() {
        let v = ok(inputs_from_batch(504, None));
        assert!(v.status_link_down && v.status.is_none());
        assert_eq!(v.link_down, INPUT_LEAVES.to_vec());
        assert!(v.leaves.values().all(|x| x.is_none()) && v.leaves.len() == 11);
        let v = ok(inputs_from_batch(500, None));
        assert!(!v.status_link_down && v.status.is_none() && v.link_down.is_empty());
        assert!(v.leaves.values().all(|x| x.is_none()) && v.leaves.len() == 11);
    }

    #[test]
    fn inputs_batch_unit_junk_body_is_safe() {
        let v = ok(inputs_from_batch(200, Some(&json!({"leaves": [1], "link_down": "k1", "status": "ONLINE", "status_link_down": "true"}))));
        assert!(v.status.is_none() && !v.status_link_down && v.link_down.is_empty());
        assert!(v.leaves.values().all(|x| x.is_none()));
    }
}

// v1.08 end-to-end: the REAL fetch_sentinel_inputs command against a std TcpListener fake API on
// 127.0.0.1 that answers the batch route AND the 12 single routes consistently. Results must equal the
// golden recorded on main b14d9b0 (INPUTS_BATCH_GEN=1); I10 (404) is pinned to main's I08 (401).
// I07 and P504 are fake-only states. Exactly 1 request per tick in every state, even on a 404.
#[cfg(test)]
mod inputs_batch_e2e_tests {
    use super::*;
    use std::io::{Read, Write};
    use std::sync::{Arc, Mutex};

    const KEYS: [&str; 11] = ["k1", "k2", "k3", "k4", "k5", "k6", "k7", "k8", "k9", "manual", "auto"];
    const BASE: [&str; 11] = ["ON", "OFF", "ON", "OFF", "OFF", "OFF", "ON", "OFF", "OFF", "ON", "OFF"];

    #[derive(Clone, Default)]
    struct Sc { never: Vec<&'static str>, link: bool, status_link: bool, offline: bool, top: Option<u16>, badjson: bool, old: bool }

    fn scenarios() -> Vec<(&'static str, Sc)> {
        vec![
            ("I01", Sc::default()),
            ("I02", Sc { never: vec!["k3"], ..Sc::default() }),
            ("I03", Sc { never: vec!["manual", "auto"], ..Sc::default() }),
            ("I04", Sc { link: true, ..Sc::default() }),
            ("I05", Sc { never: vec!["k3"], link: true, ..Sc::default() }),
            ("I06", Sc { offline: true, ..Sc::default() }),
            ("I07", Sc { status_link: true, ..Sc::default() }),
            ("I08", Sc { top: Some(401), ..Sc::default() }),
            ("I09", Sc::default()), // network error: closed port
            ("I10", Sc { never: vec!["k5"], old: true, ..Sc::default() }),
            ("I11", Sc { top: Some(500), ..Sc::default() }),
            ("I12", Sc { badjson: true, ..Sc::default() }),
            ("P504", Sc { top: Some(504), ..Sc::default() }),
        ]
    }

    fn answer(path: &str, sc: &Sc) -> (u16, String) {
        if let Some(c) = sc.top {
            return (c, if c == 504 { "<html>504 Gateway Time-out</html>".into() } else { format!("{{\"detail\":\"{c}\"}}") });
        }
        if sc.badjson {
            return (200, "<html>proxy</html>".into());
        }
        let seen = |k: &str| !sc.never.contains(&k);
        if path == "/telemetry/sabretooth/sentinel/inputs" {
            if sc.old {
                return (404, "{\"detail\":\"Not Found\"}".into());
            }
            let mut leaves = serde_json::Map::new();
            let mut ld = Vec::new();
            for (k, v) in KEYS.iter().zip(BASE).rev() {
                if seen(k) && sc.link { ld.push(k.to_string()); leaves.insert(k.to_string(), serde_json::Value::Null); }
                else if seen(k) { leaves.insert(k.to_string(), v.into()); }
                else { leaves.insert(k.to_string(), serde_json::Value::Null); }
            }
            let stl = sc.link || sc.status_link;
            let st = if stl { serde_json::Value::Null } else if sc.offline { "offline".into() } else { "online".into() };
            return (200, serde_json::json!({"as_of_t": 1.0, "mqtt_down_for_s": null, "link_down": ld, "leaves": leaves, "status_link_down": stl, "status": st}).to_string());
        }
        if path == "/telemetry/sabretooth/status" {
            if sc.link || sc.status_link { return (504, "{\"detail\":\"stale\"}".into()); }
            return (200, format!("{{\"status\":\"{}\"}}", if sc.offline { "offline" } else { "online" }));
        }
        if let Some(k) = path.strip_prefix("/telemetry/sabretooth/sentinel/") {
            if let Some(i) = KEYS.iter().position(|x| *x == k) {
                if !seen(k) { return (503, "{\"detail\":\"no data yet\"}".into()); }
                if sc.link { return (504, "{\"detail\":\"stale\"}".into()); }
                return (200, format!("{{\"{k}\":\"{}\"}}", BASE[i]));
            }
        }
        (404, "{\"detail\":\"Not Found\"}".into())
    }

    fn serve(sc: Arc<Mutex<Sc>>, log: Arc<Mutex<Vec<String>>>) -> String {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let sc = sc.clone();
                let log = log.clone();
                std::thread::spawn(move || {
                    let mut buf = Vec::new();
                    let mut b = [0u8; 1024];
                    while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                        match s.read(&mut b) { Ok(0) | Err(_) => return, Ok(n) => buf.extend_from_slice(&b[..n]) }
                    }
                    let req = String::from_utf8_lossy(&buf).to_string();
                    let path = req.split_whitespace().nth(1).unwrap_or("").to_string();
                    log.lock().unwrap().push(path.clone());
                    let (code, body) = answer(&path, &sc.lock().unwrap().clone());
                    let _ = write!(s, "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len());
                });
            }
        });
        format!("http://{addr}")
    }

    async fn tick(log: &Arc<Mutex<Vec<String>>>) -> (String, Vec<String>) {
        log.lock().unwrap().clear();
        let r = match fetch_sentinel_inputs().await {
            Ok(v) => serde_json::to_string(&v).unwrap(),
            Err(e) => format!("ERR:{e}"),
        };
        (r, log.lock().unwrap().clone())
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn inputs_batch_e2e_goldens_and_request_counts() {
        let _env = crate::env_lock();
        let sc = Arc::new(Mutex::new(Sc::default()));
        let log = Arc::new(Mutex::new(Vec::new()));
        let url = serve(sc.clone(), log.clone());
        std::env::set_var("MAGNETO_API_TOKEN", "check-dummy-token");
        let gpath = concat!(env!("CARGO_MANIFEST_DIR"), "/../scripts/fixtures/inputs-batch-golden.json");
        let mut got = serde_json::Map::new();
        let mut counts = std::collections::BTreeMap::new();
        // I10 (404) last so main's 60 s memo (when recording goldens on main) cannot leak into other states
        let mut order = scenarios();
        let i10 = order.remove(9);
        order.push(i10);
        for (id, s) in order {
            *sc.lock().unwrap() = s;
            std::env::set_var("MAGNETO_API_BASE_URL", if id == "I09" { "http://127.0.0.1:1".to_string() } else { url.clone() });
            let (r, calls) = tick(&log).await;
            got.insert(id.to_string(), r.into());
            counts.insert(id, calls);
        }
        if std::env::var("INPUTS_BATCH_GEN").as_deref() == Ok("1") {
            let v = serde_json::json!({"_source": "magneto-desktop b14d9b0 INPUTS_BATCH_GEN=1 (v1.07 fetch_sentinel_inputs)", "cases": got});
            std::fs::write(gpath, serde_json::to_string_pretty(&v).unwrap() + "\n").unwrap();
            return;
        }
        let g: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(gpath).unwrap_or_default()).unwrap_or_default();
        let mut fails = Vec::new();
        for (id, _) in scenarios() {
            let want = if id == "I10" { "I08" } else { id };
            if g["cases"][want] != got[id] { fails.push(format!("{id} result != main {want}: got {} want {}", got[id], g["cases"][want])); }
        }
        let b = "/telemetry/sabretooth/sentinel/inputs";
        for (id, calls) in &counts {
            let want = if *id == "I09" { 0 } else { 1 };
            if calls.len() != want { fails.push(format!("{id} requests {} want {want}", calls.len())); }
            if want >= 1 && calls.first().map(|s| s.as_str()) != Some(b) { fails.push(format!("{id} first request {:?} want batch", calls.first())); }
        }
        // I10 (404) ticked 4× back to back → 1,1,1,1, only the batch path, unavailable every time (no memo)
        *sc.lock().unwrap() = scenarios()[9].1.clone();
        std::env::set_var("MAGNETO_API_BASE_URL", url.clone());
        let mut seq = Vec::new();
        for _ in 0..4 { seq.push(tick(&log).await); }
        let ns: Vec<usize> = seq.iter().map(|(_, c)| c.len()).collect();
        if ns != vec![1, 1, 1, 1] { fails.push(format!("I10 404 counts {ns:?} want [1, 1, 1, 1]")); }
        if !seq.iter().all(|(_, c)| c.iter().all(|p| p == b)) { fails.push("I10 404 hit a single-leaf route".into()); }
        if !seq.iter().all(|(r, _)| r == "ERR:inputs unavailable") { fails.push("I10 404 not inputs unavailable on every tick".into()); }
        *sc.lock().unwrap() = Sc::default();
        let (_, c4) = tick(&log).await;
        if c4.len() != 1 { fails.push(format!("upgraded API right after 404 ticks: {} requests want 1", c4.len())); }
        assert!(fails.is_empty(), "inputs_batch e2e: {} failed:\n{}", fails.len(), fails.join("\n"));
    }
}

#[cfg(test)]
mod snapshot_unit_tests {
    use super::*;
    use serde_json::json;

    fn base() -> serde_json::Value {
        let mut l = serde_json::Map::new();
        for (n, _) in SNAPSHOT_LEAVES {
            l.insert(n.into(), (if n == "door" { "CLOSED" } else { "OFF" }).into());
        }
        json!({"status": "online", "status_link_down": false, "leaves": l, "link_down": [], "mqtt_down_for_s": null, "as_of_t": 1.0})
    }

    #[test]
    fn snapshot_unit_200_ok_keys_and_cmd_230v() {
        let v = snapshot_texts(200, Some(&base()));
        assert_eq!(v["status"], json!({"ok": {"status": "online"}}));
        assert_eq!(v["door"], json!({"ok": {"door": "CLOSED"}}));
        assert_eq!(v["cmd-230v"], json!({"ok": {"cmd_230v": "OFF"}}));
        assert_eq!(v.as_object().unwrap().len(), 25);
    }

    #[test]
    fn snapshot_unit_null_503_vs_link_down_504() {
        let mut b = base();
        b["leaves"]["k3"] = json!(null);
        b["leaves"]["kb"] = json!(null);
        b["link_down"] = json!(["k3"]);
        b["status"] = json!(null);
        b["status_link_down"] = json!(true);
        let v = snapshot_texts(200, Some(&b));
        assert_eq!(v["k3"]["err"], "k3 HTTP 504");
        assert_eq!(v["kb"]["err"], "no sentinel kb yet (FastAPI 503)");
        assert_eq!(v["status"]["err"], "status HTTP 504");
        b["status_link_down"] = json!(false);
        assert_eq!(snapshot_texts(200, Some(&b))["status"]["err"], "no status yet (FastAPI 503)");
    }

    #[test]
    fn snapshot_unit_whole_request_codes() {
        let v = snapshot_texts(503, None);
        assert_eq!(v["status"]["err"], "no status yet (FastAPI 503)");
        assert_eq!(v["cmd-230v"]["err"], "no sentinel cmd-230v yet (FastAPI 503)");
        assert_eq!(snapshot_texts(401, None)["d4"]["err"], "unauthorized (check MAGNETO_API_TOKEN)");
        assert_eq!(snapshot_texts(404, None)["id1"]["err"], "id1 unavailable (HTTP 404)", "no fallback on 404");
        assert_eq!(snapshot_texts(504, None)["status"]["err"], "status HTTP 504");
        assert_eq!(snapshot_texts(500, None)["k9"]["err"], "k9 unavailable (HTTP 500)");
    }

    #[test]
    fn snapshot_unit_invalid_payloads() {
        let mut b = base();
        b["leaves"]["door"] = json!("ON");
        b["leaves"]["cmd-230v"] = json!("on");
        b["status"] = json!("ONLINE");
        let v = snapshot_texts(200, Some(&b));
        assert_eq!(v["door"]["err"], "invalid door payload");
        assert_eq!(v["cmd-230v"]["err"], "invalid cmd_230v payload");
        assert_eq!(v["status"]["err"], "invalid status payload");
        let v = snapshot_texts(200, Some(&json!({"status": "online"})));
        assert_eq!(v["k1"]["err"], "invalid k1 payload");
        assert_eq!(v["status"], json!({"ok": {"status": "online"}}));
    }

    #[test]
    fn snapshot_unit_net_text_matches_net_err() {
        // v1.48: one helper for net_err and the snapshot commands; connect timeout = timeout (Q2)
        assert_eq!(friendly_net("door", true, false), "door timeout");
        assert_eq!(friendly_net("door", false, false), "door unreachable");
        assert_eq!(friendly_net("k1", false, true), "k1 unavailable (bad payload)");
        let v = snapshot_fail(|n| format!("{n} timeout"));
        assert_eq!(v["status"]["err"], "status timeout");
        assert_eq!(v.as_object().unwrap().len(), 25);
    }
}

// v1.11/v1.12 end-to-end: the REAL fetch_sentinel_snapshot vs the 25 single-route command results recorded by
// main f0e7ef9's real commands (v1.12: those commands are removed; their results are the FROZEN golden
// scripts/fixtures/snapshot-results.json "singles", sha256-pinned) against a std TcpListener fake API, S01–S12.
// Every card must equal its frozen single command's Ok/Err; only S12 (connection refused) may differ, and only by the
// URL inside the reqwest text (accepted, pinned). Exactly 1 request per snapshot, never a leaf route.
#[cfg(test)]
mod snapshot_e2e_tests {
    use super::*;
    use std::io::{Read, Write};
    use std::sync::{Arc, Mutex};

    #[derive(Clone, Default)]
    struct Sc { never: Vec<&'static str>, no_status: bool, link: bool, offline: bool, vals: Vec<(&'static str, &'static str)>, top: Option<u16>, badjson: bool, net: bool }

    fn scenarios() -> Vec<(&'static str, Sc)> {
        let all: Vec<&'static str> = SNAPSHOT_LEAVES.iter().map(|(n, _)| *n).collect();
        vec![
            ("S01", Sc::default()),
            ("S02", Sc { offline: true, ..Sc::default() }),
            ("S03", Sc { never: all, no_status: true, ..Sc::default() }),
            ("S04", Sc { link: true, ..Sc::default() }),
            ("S05", Sc { link: true, never: vec!["kb"], ..Sc::default() }),
            ("S06", Sc { vals: vec![("door", "OPEN"), ("k3", "ON"), ("d4", "ON"), ("auto", "ON")], ..Sc::default() }),
            ("S07", Sc { top: Some(401), ..Sc::default() }),
            ("S08", Sc { top: Some(504), ..Sc::default() }),
            ("S09", Sc { top: Some(500), ..Sc::default() }),
            ("S10", Sc { top: Some(404), ..Sc::default() }),
            ("S11", Sc { badjson: true, ..Sc::default() }),
            ("S12", Sc { net: true, ..Sc::default() }),
        ]
    }

    fn val(sc: &Sc, k: &str) -> String {
        if let Some((_, v)) = sc.vals.iter().find(|(n, _)| *n == k) { return v.to_string(); }
        (if k == "door" { "CLOSED" } else if ["k1", "manual", "k7"].contains(&k) { "ON" } else { "OFF" }).to_string()
    }

    fn answer(path: &str, sc: &Sc) -> (u16, String) {
        if let Some(c) = sc.top {
            return (c, if c == 504 { "<html>504 Gateway Time-out</html>".into() } else { format!("{{\"detail\":\"{c}\"}}") });
        }
        if sc.badjson { return (200, "<html>proxy</html>".into()); }
        if path == "/telemetry/sabretooth/sentinel/snapshot" {
            let mut l = serde_json::Map::new();
            let mut ld = Vec::new();
            for (n, _) in SNAPSHOT_LEAVES {
                let never = sc.never.contains(&n);
                if !never && sc.link { ld.push(n.to_string()); }
                l.insert(n.into(), if never || sc.link { serde_json::Value::Null } else { val(sc, n).into() });
            }
            let st = if sc.link || sc.no_status { serde_json::Value::Null } else if sc.offline { "offline".into() } else { "online".into() };
            return (200, serde_json::json!({"status": st, "status_link_down": sc.link && !sc.no_status, "leaves": l, "link_down": ld, "mqtt_down_for_s": null, "as_of_t": 1.0}).to_string());
        }
        if path == "/telemetry/sabretooth/status" {
            if sc.no_status { return (503, "{\"detail\":\"no data yet\"}".into()); }
            if sc.link { return (504, "{\"detail\":\"stale\"}".into()); }
            return (200, format!("{{\"status\":\"{}\"}}", if sc.offline { "offline" } else { "online" }));
        }
        if let Some(k) = path.strip_prefix("/telemetry/sabretooth/sentinel/") {
            if let Some((_, key)) = SNAPSHOT_LEAVES.iter().find(|(n, _)| *n == k) {
                if sc.never.contains(&k) { return (503, "{\"detail\":\"no data yet\"}".into()); }
                if sc.link { return (504, "{\"detail\":\"stale\"}".into()); }
                return (200, format!("{{\"{key}\":\"{}\"}}", val(sc, k)));
            }
        }
        (404, "{\"detail\":\"Not Found\"}".into())
    }

    fn serve(sc: Arc<Mutex<Sc>>, log: Arc<Mutex<Vec<String>>>) -> String {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let sc = sc.clone();
                let log = log.clone();
                std::thread::spawn(move || {
                    let mut buf = Vec::new();
                    let mut b = [0u8; 1024];
                    while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                        match s.read(&mut b) { Ok(0) | Err(_) => return, Ok(n) => buf.extend_from_slice(&b[..n]) }
                    }
                    let req = String::from_utf8_lossy(&buf).to_string();
                    let path = req.split_whitespace().nth(1).unwrap_or("").to_string();
                    log.lock().unwrap().push(path.clone());
                    let (code, body) = answer(&path, &sc.lock().unwrap().clone());
                    let _ = write!(s, "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len());
                });
            }
        });
        format!("http://{addr}")
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn snapshot_e2e_equals_frozen_singles_with_one_request() {
        let _env = crate::env_lock();
        let sc = Arc::new(Mutex::new(Sc::default()));
        let log = Arc::new(Mutex::new(Vec::new()));
        let url = serve(sc.clone(), log.clone());
        std::env::set_var("MAGNETO_API_TOKEN", "check-dummy-token");
        let mut fails = Vec::new();
        let fpath = concat!(env!("CARGO_MANIFEST_DIR"), "/../scripts/fixtures/snapshot-results.json");
        let raw = std::fs::read_to_string(fpath).unwrap_or_default();
        let fx: serde_json::Value = serde_json::from_str(&raw).unwrap_or_default();
        if !fx["_source"].as_str().unwrap_or("").contains("main f0e7ef9 code") { fails.push("frozen golden _source is not f0e7ef9's single commands".into()); }
        for (id, s) in scenarios() {
            let net = s.net;
            *sc.lock().unwrap() = s;
            std::env::set_var("MAGNETO_API_BASE_URL", if net { "http://127.0.0.1:1".to_string() } else { url.clone() });
            let want = fx["cases"][id]["singles"].clone();
            if want.as_object().map(|o| o.len()) != Some(25) { fails.push(format!("{id}: frozen singles missing / not 25 cards")); continue }
            log.lock().unwrap().clear();
            let got = match fetch_sentinel_snapshot().await { Ok(v) => v, Err(e) => { fails.push(format!("{id} Err {e}")); continue } };
            let calls = log.lock().unwrap().clone();
            if fx["cases"][id]["snapshot"] != got { fails.push(format!("{id}: snapshot != frozen scripts/fixtures/snapshot-results.json")); }
            let n_want = if net { 0 } else { 1 };
            if calls.len() != n_want || (n_want == 1 && calls[0] != "/telemetry/sabretooth/sentinel/snapshot") {
                fails.push(format!("{id} requests {calls:?} want {n_want} × snapshot"));
            }
            for (k, w) in want.as_object().unwrap() {
                let g = &got[k];
                let (gs, ws) = (g.to_string(), w.to_string());
                // v1.48: S12 (network) is "<k> unreachable" for the single and the snapshot alike (no URL in the text)
                let same = gs == ws && (!net || gs == format!("{{\"err\":\"{k} unreachable\"}}"));
                if !same { fails.push(format!("{id} {k}: got {gs} want {ws}")); }
            }
        }
        std::env::set_var("MAGNETO_API_TOKEN", "");
        let r = fetch_sentinel_snapshot().await;
        if r.as_ref().err().map(String::as_str) != Some("MAGNETO_API_TOKEN is not set") { fails.push(format!("missing token: {r:?}")); }
        std::env::set_var("MAGNETO_API_TOKEN", "check-dummy-token");
        assert!(fails.is_empty(), "snapshot e2e: {} failed:\n{}", fails.len(), fails.join("\n"));
    }
}

#[cfg(test)]
mod mystique_snap_unit_tests {
    use super::*;
    use serde_json::json;

    fn full() -> serde_json::Value {
        json!({"leaves": {"power_w": 2410.5, "voltage_v": 231.4, "current_a": 10.1, "frequency_hz": 50.01, "energy_wh": 1234567.0, "energy_kwh": 1234.567},
               "stale": {}, "link_down": [], "mqtt_down_for_s": null, "as_of_t": 1.0})
    }

    #[test]
    fn mystique_snap_unit_200_ok_shapes() {
        let v = mystique_texts(200, Some(&full()));
        assert_eq!(v["power"], json!({"ok": {"power_w": 2410.5}}));
        assert_eq!(v["voltage"], json!({"ok": {"voltage_v": 231.4}}));
        assert_eq!(v["energy"], json!({"ok": {"energy_kwh": 1234.567, "energy_wh": 1234567.0}}));
        assert_eq!(v.as_object().unwrap().len(), 5);
    }

    #[test]
    fn mystique_snap_unit_null_stale_link_never() {
        let mut b = full();
        b["leaves"]["power_w"] = json!(null);
        b["stale"] = json!({"power_w": "power_w stale: last update 20 s ago (ttl 12 s)"});
        b["leaves"]["voltage_v"] = json!(null);
        b["link_down"] = json!(["voltage_v"]);
        b["mqtt_down_for_s"] = json!(40);
        b["leaves"]["current_a"] = json!(null);
        let v = mystique_texts(200, Some(&b));
        assert_eq!(v["power"]["err"], "power_w stale: last update 20 s ago (ttl 12 s)");
        assert_eq!(v["voltage"]["err"], "voltage_v stale: mqtt link down 40 s", "V1: no (grace G s)");
        assert_eq!(v["current"]["err"], "no current_a yet (FastAPI 503)");
        b["stale"] = json!({"power_w": "voltage_v stale: wrong prefix"});
        b["mqtt_down_for_s"] = json!(null);
        let v = mystique_texts(200, Some(&b));
        assert_eq!(v["power"]["err"], "power_w stale (HTTP 504)");
        assert_eq!(v["voltage"]["err"], "voltage_v stale (HTTP 504)");
        // stale_text's 160-char filter, both sides of the edge
        let p = "power_w stale: ";
        let at = format!("{p}{}", "x".repeat(160 - p.len()));
        let over = format!("{p}{}", "x".repeat(161 - p.len()));
        b["stale"] = json!({"power_w": at.clone()});
        assert_eq!(mystique_texts(200, Some(&b))["power"]["err"], json!(at));
        b["stale"] = json!({"power_w": over});
        assert_eq!(mystique_texts(200, Some(&b))["power"]["err"], "power_w stale (HTTP 504)");
        // link_down wins over stale for the same leaf (paper order)
        b["stale"] = json!({"voltage_v": "voltage_v stale: last update 20 s ago (ttl 12 s)"});
        b["mqtt_down_for_s"] = json!(40);
        assert_eq!(mystique_texts(200, Some(&b))["voltage"]["err"], "voltage_v stale: mqtt link down 40 s");
    }

    #[test]
    fn mystique_snap_unit_whole_request_codes() {
        assert_eq!(mystique_texts(503, None)["frequency"]["err"], "no frequency_hz yet (FastAPI 503)");
        assert_eq!(mystique_texts(401, None)["power"]["err"], "unauthorized (check MAGNETO_API_TOKEN)");
        assert_eq!(mystique_texts(404, None)["current"]["err"], "mystique current unavailable (HTTP 404)", "no fallback on 404");
        assert_eq!(mystique_texts(500, None)["power"]["err"], "power unavailable (HTTP 500)");
        assert_eq!(mystique_texts(504, None)["energy"]["err"], "energy_wh stale (HTTP 504)");
    }

    #[test]
    fn mystique_snap_unit_invalid_payloads() {
        let mut b = full();
        b["leaves"]["power_w"] = json!("2410");
        b["leaves"]["energy_kwh"] = json!(null);
        let v = mystique_texts(200, Some(&b));
        assert_eq!(v["power"]["err"], "invalid power payload");
        assert_eq!(v["energy"]["err"], "invalid mystique energy payload");
        assert_eq!(mystique_texts(200, Some(&json!({})))["voltage"]["err"], "invalid mystique voltage payload");
        let f = mystique_fail(|_, label| format!("{label} timeout"));
        assert_eq!(f["voltage"]["err"], "mystique voltage timeout");
        assert_eq!(f["power"]["err"], "power timeout");
    }
}

// v1.14 end-to-end (v1.15: the five single-route commands are removed): the REAL fetch_mystique_snapshot vs their
// results FROZEN in scripts/fixtures/mystique-results.json "singles" (recorded live by v1.14 on 567a95a), against a std
// TcpListener fake API (magneto-api 0.104.0), M01–M14.
// Every card must equal its single command's Ok/Err, except the accepted V1 (link-down text drops
// " (grace G s)") and V2 (a transport error names the snapshot URL). Exactly 1 request per snapshot.
// The fixture is frozen (no GEN any more: the singles can no longer be re-recorded) and sha-pinned by, and fed to,
// scripts/check-mystique-snapshot.mjs (REAL main.js).
#[cfg(test)]
mod mystique_snap_e2e_tests {
    use super::*;
    use std::io::{Read, Write};
    use std::sync::{Arc, Mutex};

    const L: [&str; 5] = ["power_w", "voltage_v", "current_a", "frequency_hz", "energy_wh"];
    const VAL: [f64; 5] = [2410.5, 231.4, 10.1, 50.01, 1234567.0];

    #[derive(Clone, Default)]
    struct Sc { st: Vec<(&'static str, String)>, down: Option<u64>, top: Option<u16>, badjson: bool, net: bool }

    fn all(f: impl Fn(&str) -> String) -> Vec<(&'static str, String)> { L.iter().map(|l| (*l, f(l))).collect() }
    fn with(mut v: Vec<(&'static str, String)>, l: &'static str, s: &str) -> Vec<(&'static str, String)> {
        for x in v.iter_mut() { if x.0 == l { x.1 = s.to_string(); } }
        v
    }

    fn scenarios() -> Vec<(&'static str, Sc)> {
        let ok = all(|_| "ok".into());
        vec![
            ("M01", Sc { st: ok.clone(), ..Sc::default() }),
            ("M02", Sc { st: with(ok.clone(), "power_w", "stale:power_w stale: last update 20 s ago (ttl 12 s)"), ..Sc::default() }),
            ("M03", Sc { st: all(|l| format!("stale:{l} stale: restored, last update 90 s ago")), ..Sc::default() }),
            ("M04", Sc { st: with(all(|l| format!("stale:{l} stale: retained value, age unknown (ttl 30 s)")), "current_a", "ok"), ..Sc::default() }),
            ("M05", Sc { st: all(|_| "never".into()), ..Sc::default() }),
            ("M06", Sc { st: with(all(|_| "link".into()), "frequency_hz", "never"), down: Some(40), ..Sc::default() }),
            ("M07", Sc { st: all(|_| "link".into()), down: Some(40), ..Sc::default() }),
            ("M08", Sc { st: with(with(ok.clone(), "voltage_v", "never"), "energy_wh", "stale:energy_wh stale: last update 45 s ago (ttl 30 s)"), ..Sc::default() }),
            ("M09", Sc { top: Some(401), ..Sc::default() }),
            ("M10", Sc { top: Some(500), ..Sc::default() }),
            ("M11", Sc { top: Some(404), ..Sc::default() }),
            ("M12", Sc { net: true, ..Sc::default() }),
            ("M13", Sc { badjson: true, ..Sc::default() }),
            ("M14", Sc { top: Some(504), ..Sc::default() }),
        ]
    }

    fn answer(path: &str, sc: &Sc) -> (u16, String) {
        if let Some(c) = sc.top {
            return (c, if c == 504 { "<html>504 Gateway Time-out</html>".into() } else { format!("{{\"detail\":\"{c}\"}}") });
        }
        if sc.badjson { return (200, "<html>proxy</html>".into()); }
        let state = |l: &str| sc.st.iter().find(|x| x.0 == l).map(|x| x.1.clone()).unwrap_or_default();
        let kwh = |w: f64| (w.round()) / 1000.0;
        if path == MYSTIQUE_SNAPSHOT_PATH {
            let mut lv = serde_json::Map::new();
            let mut stale = serde_json::Map::new();
            let mut ld = Vec::new();
            for (i, l) in L.iter().enumerate() {
                let s = state(l);
                lv.insert((*l).into(), if s == "ok" { VAL[i].into() } else { serde_json::Value::Null });
                if s == "link" { ld.push(l.to_string()); }
                if let Some(d) = s.strip_prefix("stale:") { stale.insert((*l).into(), d.into()); }
            }
            let ew = lv["energy_wh"].as_f64();
            lv.insert("energy_kwh".into(), ew.map(|w| kwh(w).into()).unwrap_or(serde_json::Value::Null));
            return (200, serde_json::json!({"leaves": lv, "stale": stale, "link_down": ld, "mqtt_down_for_s": sc.down, "as_of_t": 1.0}).to_string());
        }
        let route = [("power", 0), ("voltage", 1), ("current", 2), ("frequency", 3), ("energy", 4)];
        if let Some(r) = path.strip_prefix("/telemetry/mystique/") {
            if let Some((_, i)) = route.iter().find(|(n, _)| *n == r) {
                let l = L[*i];
                let s = state(l);
                if s == "never" { return (503, format!("{{\"detail\":\"no {l} yet\"}}")); }
                if s == "link" { return (504, format!("{{\"detail\":\"{l} stale: mqtt link down {} s (grace 15 s)\"}}", sc.down.unwrap_or(0))); }
                if let Some(d) = s.strip_prefix("stale:") { return (504, serde_json::json!({"detail": d}).to_string()); }
                if l == "energy_wh" { return (200, serde_json::json!({"energy_kwh": kwh(VAL[4]), "energy_wh": VAL[4]}).to_string()); }
                return (200, serde_json::json!({ l: VAL[*i] }).to_string());
            }
        }
        (404, "{\"detail\":\"Not Found\"}".into())
    }

    fn serve(sc: Arc<Mutex<Sc>>, log: Arc<Mutex<Vec<String>>>) -> String {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let sc = sc.clone();
                let log = log.clone();
                std::thread::spawn(move || {
                    let mut buf = Vec::new();
                    let mut b = [0u8; 1024];
                    while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                        match s.read(&mut b) { Ok(0) | Err(_) => return, Ok(n) => buf.extend_from_slice(&b[..n]) }
                    }
                    let req = String::from_utf8_lossy(&buf).to_string();
                    let path = req.split_whitespace().nth(1).unwrap_or("").to_string();
                    log.lock().unwrap().push(path.clone());
                    let (code, body) = answer(&path, &sc.lock().unwrap().clone());
                    let _ = write!(s, "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len());
                });
            }
        });
        format!("http://{addr}")
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn mystique_snap_e2e_equals_singles_with_one_request() {
        let _env = crate::env_lock();
        let sc = Arc::new(Mutex::new(Sc::default()));
        let log = Arc::new(Mutex::new(Vec::new()));
        let url = serve(sc.clone(), log.clone());
        std::env::set_var("MAGNETO_API_TOKEN", "check-dummy-token");
        let mut fails = Vec::new();
        let mut cases = serde_json::Map::new();
        let fpath = concat!(env!("CARGO_MANIFEST_DIR"), "/../scripts/fixtures/mystique-results.json");
        let fx: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(fpath).unwrap_or_default()).unwrap_or_default();
        let fx_singles: std::collections::HashMap<String, serde_json::Value> = fx["cases"].as_object().map(|o| o.iter()
            .map(|(id, c)| (id.clone(), c["singles"].clone())).collect()).unwrap_or_default();
        for (id, s) in scenarios() {
            let net = s.net;
            *sc.lock().unwrap() = s;
            std::env::set_var("MAGNETO_API_BASE_URL", if net { "http://127.0.0.1:1".to_string() } else { url.clone() });
            log.lock().unwrap().clear();
            let got = match fetch_mystique_snapshot().await { Ok(v) => v, Err(e) => { fails.push(format!("{id} Err {e}")); continue } };
            let calls = log.lock().unwrap().clone();
            let n_want = if net { 0 } else { 1 };
            if calls.len() != n_want || (n_want == 1 && calls[0] != MYSTIQUE_SNAPSHOT_PATH) {
                fails.push(format!("{id} requests {calls:?} want {n_want} × snapshot"));
            }
            // v1.15: the single commands are removed; compare with their results frozen by v1.14 (recorded live on 567a95a).
            let singles = if net {
                // M12 is not pinned (host-specific reqwest text): the single texts named their own route
                serde_json::json!({})
            } else {
                fx_singles.get(id).cloned().unwrap_or_else(|| { fails.push(format!("{id}: no frozen singles in mystique-results.json")); serde_json::json!({}) })
            };
            for (k, _, label, _) in MYSTIQUE_LEAVES {
                let g = got[k].to_string();
                if net {
                    // V2 pinned directly (v1.48: no URL in the text): "<label> unreachable"
                    let want = format!("{{\"err\":\"{label} unreachable\"}}");
                    if g != want { fails.push(format!("{id} {k}: V2 got {g} want {want}")); }
                } else {
                    let w = singles[k].to_string();
                    let want = w.replace(" (grace 15 s)", "");
                    if g != want { fails.push(format!("{id} {k}: got {g} want {want} (frozen single {w})")); }
                }
                if net && !g.ends_with(" unreachable\"}") { fails.push(format!("{id} {k}: V2 expected an unreachable text, got {g}")); }
                if id == "M07" && !singles[k].to_string().contains(" (grace 15 s)") { fails.push(format!("{id} {k}: state not link-down: {}", singles[k])); }
            }
            cases.insert(id.into(), serde_json::json!({ "singles": singles, "snapshot": got }));
        }
        if cases["M01"]["snapshot"]["power"] != serde_json::json!({"ok": {"power_w": 2410.5}}) { fails.push("M01 decimal power 2410.5 (Q3)".into()); }
        // only portable cases are pinned (M12's text contains a host-specific reqwest message)
        let mut pinned = cases.clone();
        pinned.remove("M12");
        let doc = serde_json::json!({ "_source": "v1.14 cargo mystique_snap_e2e (real single commands + real snapshot)", "cases": pinned });
        // v1.15: the fixture is frozen (its singles can no longer be re-recorded); the live snapshot must reproduce it.
        if fx != doc { fails.push("scripts/fixtures/mystique-results.json != frozen singles + live snapshot".into()); }
        std::env::set_var("MAGNETO_API_TOKEN", "");
        let r = fetch_mystique_snapshot().await;
        if r.as_ref().err().map(String::as_str) != Some("MAGNETO_API_TOKEN is not set") { fails.push(format!("missing token: {r:?}")); }
        std::env::set_var("MAGNETO_API_TOKEN", "check-dummy-token");
        assert!(fails.is_empty(), "mystique snapshot e2e: {} failed:\n{}", fails.len(), fails.join("\n"));
    }
}

// v1.20: Energy today + hours strip from ONE GET /telemetry/mystique/energy/snapshot?days=1. The two single commands are
// kept (uncalled); their results on main be2ad7b are frozen in scripts/fixtures/energy-singles.json (ENERGY_GEN=1).
#[cfg(test)]
mod energy_snap_e2e_tests {
    use super::*;
    use std::io::{Read, Write};
    use std::sync::{Arc, Mutex};

    #[derive(Clone, Default)]
    struct Sc { today: String, hours: String, down: Option<u64>, top: Option<u16>, badjson: bool, net: bool, today_body: Option<serde_json::Value>, hours_body: Option<serde_json::Value> }

    fn today_body() -> serde_json::Value {
        serde_json::json!({"tz": "Europe/Lisbon", "day_start": "2026-10-17T00:00:00+01:00", "today_kwh": 9.84, "partial": false, "since": null,
            "yesterday_kwh": 12.31, "yesterday_partial": false, "as_of": "2026-10-17T15:00:00+01:00"})
    }
    fn hours_body() -> serde_json::Value {
        let b: Vec<serde_json::Value> = (0..16).map(|i| serde_json::json!({"start": format!("2026-10-17T{i:02}:00:00+01:00"),
            "kwh": ((300 + 37 * i) as f64 / 100.0).round() / 10.0, "wh": 300 + 37 * i, "partial": false, "in_progress": i == 15})).collect();
        serde_json::json!({"tz": "Europe/Lisbon", "as_of": "2026-10-17T15:00:00+01:00", "today": {"day": "2026-10-17", "day_start": "2026-10-17T00:00:00+01:00",
            "total": 9.8, "partial": false, "since": null, "buckets": b}, "yesterday": null})
    }
    fn with_today(f: impl Fn(&mut serde_json::Map<String, serde_json::Value>)) -> Option<serde_json::Value> {
        let mut t = today_body(); f(t.as_object_mut().unwrap()); Some(t)
    }

    fn scenarios() -> Vec<(&'static str, Sc)> {
        let s = |t: &str, h: &str| Sc { today: t.into(), hours: h.into(), ..Sc::default() };
        let long = format!("stale:energy_wh stale: {}", "x".repeat(170));
        vec![
            ("E01", s("ok", "ok")),
            ("E02", Sc { today_body: with_today(|t| { t.insert("partial".into(), true.into()); t.insert("since".into(), "2026-10-17T08:12:00+01:00".into()); t.insert("yesterday_kwh".into(), 4.06.into()); t.insert("yesterday_partial".into(), true.into()); }), ..s("ok", "ok") }),
            ("E03", s("ok", "un:no energy hours yet")),
            ("E04", s("un:no energy today yet", "ok")),
            ("E05", s("un:no energy_wh yet", "un:no energy_wh yet")),
            ("E06", Sc { down: Some(40), ..s("link", "link") }),
            ("E07", s("stale:energy_wh stale: last update 45 s ago (ttl 30 s)", "stale:energy_wh stale: last update 45 s ago (ttl 30 s)")),
            ("E08", s("stale:energy_wh stale: restored, last update 90 s ago", "stale:energy_wh stale: restored, last update 90 s ago")),
            ("E09", s("stale:energy_wh stale: retained value, age unknown (ttl 30 s)", "stale:energy_wh stale: retained value, age unknown (ttl 30 s)")),
            ("E10", s(&long, &long)),
            ("E11", Sc { today_body: with_today(|t| { t.insert("today_kwh".into(), "9.84".into()); }), ..s("ok", "ok") }),
            ("E12", Sc { hours_body: Some(serde_json::json!({"tz": "Europe/Lisbon", "as_of": "2026-10-17T15:00:00+01:00"})), ..s("ok", "ok") }),
            ("E13", Sc { top: Some(401), ..Sc::default() }),
            ("E14", Sc { top: Some(500), ..Sc::default() }),
            ("E15", Sc { top: Some(404), ..Sc::default() }),
            ("E16", Sc { net: true, ..Sc::default() }),
            ("E17", Sc { badjson: true, ..Sc::default() }),
            ("E18", Sc { top: Some(504), ..Sc::default() }),
            ("E19", Sc { top: Some(503), ..Sc::default() }),
            ("E20", Sc { today_body: with_today(|t| { t.insert("partial".into(), true.into()); t.insert("since".into(), "2026-10-17T08:00:00+01:00".into()); t.insert("yesterday_kwh".into(), serde_json::Value::Null); t.insert("yesterday_partial".into(), serde_json::Value::Null); }), ..s("ok", "ok") }),
        ]
    }

    fn answer(path: &str, sc: &Sc) -> (u16, String) {
        if let Some(c) = sc.top {
            return match c {
                504 => (c, "<html>504 Gateway Time-out</html>".into()),
                503 => (c, "{\"detail\":\"Service Unavailable\"}".into()),
                _ => (c, format!("{{\"detail\":\"{c}\"}}")),
            };
        }
        if sc.badjson { return (200, "<html>proxy</html>".into()); }
        let body = |k: &str| if k == "today" { sc.today_body.clone().unwrap_or_else(today_body) } else { sc.hours_body.clone().unwrap_or_else(hours_body) };
        let st = |k: &str| if k == "today" { sc.today.clone() } else { sc.hours.clone() };
        let (p, q) = path.split_once('?').unwrap_or((path, ""));
        if p == "/telemetry/mystique/energy/snapshot" {
            let mut parts = serde_json::json!({"today": null, "hours": null, "days": null});
            let (mut un, mut stale, mut ld) = (serde_json::Map::new(), serde_json::Map::new(), Vec::<String>::new());
            for k in ["today", "hours"] {
                let s = st(k);
                if s == "ok" { parts[k] = body(k); }
                else if s == "link" { ld.push(k.into()); }
                else if let Some(d) = s.strip_prefix("un:") { un.insert(k.into(), d.into()); }
                else if let Some(d) = s.strip_prefix("stale:") { stale.insert(k.into(), d.into()); }
            }
            let days: u64 = q.strip_prefix("days=").and_then(|d| d.parse().ok()).unwrap_or(7);
            return (200, serde_json::json!({"parts": parts, "unavailable": un, "stale": stale, "link_down": ld, "mqtt_down_for_s": sc.down, "days": days, "as_of_t": 1.0}).to_string());
        }
        let k = match p { "/telemetry/mystique/energy/today" => "today", "/telemetry/mystique/energy/hours" => "hours", _ => return (404, "{\"detail\":\"Not Found\"}".into()) };
        let s = st(k);
        if s == "link" { return (504, format!("{{\"detail\":\"energy_wh stale: mqtt link down {} s (grace 15 s)\"}}", sc.down.unwrap_or(0))); }
        if let Some(d) = s.strip_prefix("un:") { return (503, serde_json::json!({"detail": d}).to_string()); }
        if let Some(d) = s.strip_prefix("stale:") { return (504, serde_json::json!({"detail": d}).to_string()); }
        (200, body(k).to_string())
    }

    fn serve(sc: Arc<Mutex<Sc>>, log: Arc<Mutex<Vec<String>>>) -> String {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let sc = sc.clone();
                let log = log.clone();
                std::thread::spawn(move || {
                    let mut buf = Vec::new();
                    let mut b = [0u8; 1024];
                    while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                        match s.read(&mut b) { Ok(0) | Err(_) => return, Ok(n) => buf.extend_from_slice(&b[..n]) }
                    }
                    let req = String::from_utf8_lossy(&buf).to_string();
                    let path = req.split_whitespace().nth(1).unwrap_or("").to_string();
                    log.lock().unwrap().push(path.clone());
                    let (code, body) = answer(&path, &sc.lock().unwrap().clone());
                    let _ = write!(s, "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len());
                });
            }
        });
        format!("http://{addr}")
    }

    fn res<T: serde::Serialize>(r: Result<T, String>) -> serde_json::Value {
        match r { Ok(v) => serde_json::json!({ "ok": v }), Err(e) => serde_json::json!({ "err": e }) }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn energy_snap_e2e_equals_frozen_singles_with_one_request() {
        let _env = crate::env_lock();
        let sc = Arc::new(Mutex::new(Sc::default()));
        let log = Arc::new(Mutex::new(Vec::new()));
        let url = serve(sc.clone(), log.clone());
        std::env::set_var("MAGNETO_API_TOKEN", "check-dummy-token");
        let mut fails: Vec<String> = Vec::new();
        let mut live = serde_json::Map::new();
        let fpath = concat!(env!("CARGO_MANIFEST_DIR"), "/../scripts/fixtures/energy-singles.json");
        let fx: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(fpath).unwrap_or_default()).unwrap_or_default();
        for (id, s) in scenarios() {
            let net = s.net;
            *sc.lock().unwrap() = s;
            std::env::set_var("MAGNETO_API_BASE_URL", if net { "http://127.0.0.1:1".to_string() } else { url.clone() });
            // the kept single commands (uncalled by main.js since v1.20)
            let singles = serde_json::json!({ "today": res(fetch_mystique_energy_today().await), "hours": res(fetch_mystique_energy_hours().await) });
            log.lock().unwrap().clear();
            let got = match fetch_mystique_energy_snapshot().await { Ok(v) => v, Err(e) => { fails.push(format!("{id} Err {e}")); continue } };
            let calls = log.lock().unwrap().clone();
            let n_want = if net { 0 } else { 1 };
            if calls.len() != n_want || (n_want == 1 && calls[0] != "/telemetry/mystique/energy/snapshot?days=1") {
                fails.push(format!("{id} requests {calls:?} want {n_want} × {ENERGY_SNAPSHOT_PATH}"));
            }
            for (k, label, _, _) in ENERGY_PARTS {
                let g = got[k].to_string();
                if net {
                    // V2 pinned directly (v1.48: no URL in the text): "<label> unreachable"
                    let want = format!("{{\"err\":\"{label} unreachable\"}}");
                    if g != want { fails.push(format!("{id} {k}: V2 got {g} want {want}")); }
                } else {
                    let w = singles[k].to_string();
                    let frozen = fx["cases"][id]["singles"][k].to_string();
                    let want = frozen.replace(" (grace 15 s)", "");
                    if g != want { fails.push(format!("{id} {k}: snapshot {g} want frozen single {want}")); }
                    if w != frozen { fails.push(format!("{id} {k}: kept single {w} != frozen {frozen}")); }
                    if id == "E06" && !frozen.contains(" (grace 15 s)") { fails.push(format!("{id} {k}: state not link-down: {frozen}")); }
                }
            }
            if !net { live.insert(id.into(), serde_json::json!({ "singles": singles })); }
        }
        let doc = serde_json::json!({ "_source": "magneto-desktop be2ad7b real fetch_mystique_energy_today + fetch_mystique_energy_hours (cargo energy_snap_e2e, ENERGY_GEN=1, v1.20)", "cases": live });
        if std::env::var("ENERGY_GEN").as_deref() == Ok("1") {
            std::fs::write(fpath, serde_json::to_string_pretty(&doc).unwrap() + "\n").unwrap();
        } else if fx != doc {
            fails.push("scripts/fixtures/energy-singles.json != the kept single commands' live results".into());
        }
        std::env::set_var("MAGNETO_API_TOKEN", "");
        let r = fetch_mystique_energy_snapshot().await;
        if r.as_ref().err().map(String::as_str) != Some("MAGNETO_API_TOKEN is not set") { fails.push(format!("missing token: {r:?}")); }
        std::env::set_var("MAGNETO_API_TOKEN", "check-dummy-token");
        assert!(fails.is_empty(), "energy snapshot e2e: {} failed:\n{}", fails.len(), fails.join("\n"));
    }
}

#[cfg(test)]
mod energy_snap_unit_tests {
    use super::energy_texts;
    use serde_json::json;

    fn today() -> serde_json::Value {
        json!({"tz": "Europe/Lisbon", "day_start": "2026-10-17T00:00:00+01:00", "today_kwh": 9.84, "partial": false, "since": null,
            "yesterday_kwh": null, "yesterday_partial": null, "as_of": "2026-10-17T15:00:00+01:00"})
    }
    fn body(x: serde_json::Value) -> serde_json::Value {
        let mut b = json!({"parts": {"today": null, "hours": null, "days": null}, "unavailable": {}, "stale": {}, "link_down": [], "mqtt_down_for_s": null, "days": 1});
        for (k, v) in x.as_object().unwrap() { b[k] = v.clone(); }
        b
    }
    fn err(v: &serde_json::Value, k: &str) -> String { v[k]["err"].as_str().unwrap_or("<ok>").to_string() }

    #[test]
    fn energy_snap_unit_null_parts() {
        let r = energy_texts(200, Some(&body(json!({"unavailable": {"today": "no energy today yet", "hours": 7}}))));
        assert_eq!(err(&r, "today"), "no energy today yet (FastAPI 503)");
        assert_eq!(err(&r, "hours"), "no energy hours yet (FastAPI 503)");
        let r = energy_texts(200, Some(&body(json!({"link_down": ["today", "hours"], "mqtt_down_for_s": 40.4, "stale": {"today": "energy_wh stale: a"}}))));
        assert_eq!(err(&r, "today"), "energy_wh stale: mqtt link down 40 s");
        let r = energy_texts(200, Some(&body(json!({"link_down": ["today"]}))));
        assert_eq!(err(&r, "today"), "energy_wh stale (HTTP 504)");
        let r = energy_texts(200, Some(&body(json!({"stale": {"today": format!("energy_wh stale: {}", "x".repeat(143)), "hours": format!("energy_wh stale: {}", "x".repeat(144))}}))));
        assert_eq!(err(&r, "today").chars().count(), 160);
        assert_eq!(err(&r, "hours"), "energy_wh stale (HTTP 504)");
        let r = energy_texts(200, Some(&body(json!({"stale": {"today": "power_w stale: x"}}))));
        assert_eq!(err(&r, "today"), "energy_wh stale (HTTP 504)");
        let r = energy_texts(200, Some(&body(json!({}))));
        assert_eq!(err(&r, "today"), "invalid mystique energy today payload");
        assert_eq!(err(&r, "hours"), "invalid mystique energy hours payload");
    }

    #[test]
    fn energy_snap_unit_parts_and_codes() {
        let r = energy_texts(200, Some(&body(json!({"parts": {"today": today(), "hours": {"tz": "x"}}}))));
        assert_eq!(r["today"]["ok"]["today_kwh"], json!(9.84));
        assert_eq!(err(&r, "hours"), "invalid mystique energy hours payload");
        let mut bad = today(); bad["partial"] = json!("no");
        assert_eq!(err(&energy_texts(200, Some(&body(json!({"parts": {"today": bad}})))), "today"), "invalid mystique energy today payload");
        for (c, t, h) in [(401, "unauthorized (check MAGNETO_API_TOKEN)", "unauthorized (check MAGNETO_API_TOKEN)"), (404, "mystique energy today unavailable (HTTP 404)", "mystique energy hours unavailable (HTTP 404)"),
            (500, "mystique energy today unavailable (HTTP 500)", "mystique energy hours unavailable (HTTP 500)"), (504, "energy_wh stale (HTTP 504)", "energy_wh stale (HTTP 504)"), (503, "no energy today yet (FastAPI 503)", "no energy hours yet (FastAPI 503)")] {
            let r = energy_texts(c, None);
            assert_eq!((err(&r, "today").as_str(), err(&r, "hours").as_str()), (t, h), "code {c}");
        }
        assert_eq!(err(&energy_texts(503, Some(&json!({"detail": "Service Unavailable"}))), "hours"), "Service Unavailable (FastAPI 503)");
    }
}

#[cfg(test)]
mod relays_tests {
    use super::*;
    use serde_json::json;
    use std::io::{Read, Write};

    #[test]
    fn result_shape() {
        let b = json!({"relays": []});
        assert_eq!(relays_result(Some(200), Some(b.clone()), false), json!({"code": 200, "body": b, "timeout": false}));
        assert_eq!(relays_result(Some(401), Some(json!({"detail": "x"})), false), json!({"code": 401, "body": null, "timeout": false}));
        assert_eq!(relays_result(None, None, true), json!({"code": null, "body": null, "timeout": true}));
        assert_eq!(relays_result(Some(500), None, true)["timeout"], false);
    }

    fn serve(code: u16, body: &'static str) -> (String, std::sync::Arc<std::sync::Mutex<Vec<String>>>) {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let mut buf = Vec::new();
                let mut b = [0u8; 1024];
                while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                    match s.read(&mut b) { Ok(0) | Err(_) => break, Ok(n) => buf.extend_from_slice(&b[..n]) }
                }
                let req = String::from_utf8_lossy(&buf).to_string();
                lg.lock().unwrap().push(req.lines().next().unwrap_or("").to_string());
                let _ = write!(s, "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len());
            }
        });
        (format!("http://{addr}"), log)
    }

    fn with_env<F: std::future::Future<Output = serde_json::Value>>(base: &str, f: impl FnOnce() -> F) -> serde_json::Value {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        std::env::set_var("MAGNETO_API_TOKEN", "t-relays");
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap().block_on(f())
    }

    #[test]
    fn e2e_one_get_on_the_read_route() {
        let (base, log) = serve(200, "{\"status\":\"online\",\"relays\":[]}");
        let v = with_env(&base, || async { fetch_sabretooth_relays().await.unwrap() });
        assert_eq!(v["code"], 200);
        assert_eq!(v["body"]["status"], "online");
        assert_eq!(log.lock().unwrap().as_slice(), ["GET /telemetry/sabretooth/relays HTTP/1.1"]);
    }

    #[test]
    fn e2e_401_and_500_pass_the_code_only() {
        let (base, _) = serve(401, "{\"detail\":\"Invalid token\"}");
        let v = with_env(&base, || async { fetch_sabretooth_relays().await.unwrap() });
        assert_eq!(v, json!({"code": 401, "body": null, "timeout": false}));
        let (base, _) = serve(500, "{\"detail\":\"x\"}");
        let v = with_env(&base, || async { fetch_sabretooth_relays().await.unwrap() });
        assert_eq!(v["code"], 500);
    }

    #[test]
    fn e2e_network_error_is_unreachable() {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", l.local_addr().unwrap());
        drop(l);
        let v = with_env(&base, || async { fetch_sabretooth_relays().await.unwrap() });
        assert_eq!(v, json!({"code": null, "body": null, "timeout": false}));
    }
}

#[cfg(test)]
mod friendly_err_tests {
    // v1.48: real commands against a 127.0.0.1 listener; the error text must be a fixed phrase (no URL, reqwest
    // or serde text). B2: every test sets MAGNETO_API_TOKEN to a dummy BEFORE any fetch and never removes it, so
    // load_env() (dotenvy, which sets only keys that are not already present) can never load a real ../.env token.
    use super::*;
    use std::io::{Read, Write};

    const DUMMY: &str = "dummy-v148-not-a-token";

    fn serve(code: u16, body: &'static str) -> String {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let mut buf = Vec::new();
                let mut b = [0u8; 1024];
                while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                    match s.read(&mut b) { Ok(0) | Err(_) => break, Ok(n) => buf.extend_from_slice(&b[..n]) }
                }
                let _ = write!(s, "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len());
            }
        });
        format!("http://{addr}")
    }

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    fn herr<T>(r: Result<T, String>) -> String {
        match r { Err(e) => e, Ok(_) => panic!("expected an error text") }
    }

    fn clean(t: &str) {
        for bad in ["http", "127.0.0.1", "error sending", "error decoding", "expected value", "reqwest", "serde", "JSON:", "fetch failed"] {
            assert!(!t.contains(bad), "raw text {bad:?} in {t:?}");
        }
    }

    #[test]
    fn refused_is_unreachable() {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", l.local_addr().unwrap());
        drop(l);
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        let v = rt().block_on(async { fetch_sentinel_snapshot().await.unwrap() });
        let t = v["door"]["err"].as_str().unwrap().to_string();
        assert_eq!(t, "door unreachable");
        clean(&t);
        let h = herr(rt().block_on(fetch_health()));
        assert_eq!(h, "health unreachable");
    }

    #[test]
    fn timeout_is_timeout() {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
        // accepts and never answers: the 5 s total timeout fires
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", l.local_addr().unwrap());
        std::thread::spawn(move || {
            let mut held = Vec::new();
            for s in l.incoming().flatten() {
                held.push(s);
            }
        });
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        let t0 = std::time::Instant::now();
        let h = herr(rt().block_on(fetch_health()));
        assert_eq!(h, "health timeout");
        assert!(t0.elapsed() < std::time::Duration::from_secs(6));
    }

    #[test]
    fn non_json_is_bad_payload() {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
        std::env::set_var("MAGNETO_API_BASE_URL", serve(200, "<html>not json"));
        let h = herr(rt().block_on(fetch_health()));
        assert_eq!(h, "health unavailable (bad payload)");
        clean(&h);
        let v = rt().block_on(async { fetch_sentinel_snapshot().await.unwrap() });
        assert_eq!(v["k1"]["err"], "k1 unavailable (bad payload)");
    }

    #[test]
    fn http_500_is_unavailable() {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
        std::env::set_var("MAGNETO_API_BASE_URL", serve(500, "{\"detail\":\"x\"}"));
        let h = herr(rt().block_on(fetch_health()));
        assert_eq!(h, "health unavailable (HTTP 500)");
        let v = rt().block_on(async { fetch_sentinel_snapshot().await.unwrap() });
        assert_eq!(v["door"]["err"], "door unavailable (HTTP 500)");
    }

    #[test]
    fn http_401_is_unauth() {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
        std::env::set_var("MAGNETO_API_BASE_URL", serve(401, "{\"detail\":\"x\"}"));
        let v = rt().block_on(async { fetch_sentinel_snapshot().await.unwrap() });
        assert_eq!(v["door"]["err"], "unauthorized (check MAGNETO_API_TOKEN)");
        let h = herr(rt().block_on(fetch_health()));
        assert_eq!(h, "unauthorized (check MAGNETO_API_TOKEN)");
    }
}

#[cfg(test)]
mod link_health_tests {
    use super::*;
    use serde_json::json;
    use std::io::{Read, Write};
    use std::sync::{Arc, Mutex};

    type Log = Arc<Mutex<Vec<(String, bool)>>>;

    /// 127.0.0.1 only. Logs each request line and whether an authorization header was present
    /// (presence only; the header value is never stored or printed).
    fn serve(code: u16, body: &'static str) -> (String, Log) {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log: Log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let mut buf = Vec::new();
                let mut b = [0u8; 1024];
                while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                    match s.read(&mut b) { Ok(0) | Err(_) => break, Ok(n) => buf.extend_from_slice(&b[..n]) }
                }
                let req = String::from_utf8_lossy(&buf).to_string();
                let line = req.lines().next().unwrap_or("").to_string();
                let auth = req.lines().any(|h| h.to_ascii_lowercase().starts_with("authorization:"));
                lg.lock().unwrap().push((line, auth));
                let _ = write!(s, "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len());
            }
        });
        (format!("http://{addr}"), log)
    }

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    fn with_env(base: &str) -> serde_json::Value {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        std::env::set_var("MAGNETO_API_TOKEN", "t-link");
        rt().block_on(async { fetch_sabretooth_link_health().await.unwrap() })
    }

    #[test]
    fn e2e_one_get_on_the_read_route() {
        let (base, log) = serve(200, "{\"schema_version\":1,\"state\":\"online\"}");
        let v = with_env(&base);
        assert_eq!(v["code"], 200);
        assert_eq!(v["body"]["state"], "online");
        assert_eq!(v["timeout"], false);
        let got = log.lock().unwrap().clone();
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].0, "GET /telemetry/sabretooth/link-health HTTP/1.1");
        assert!(got[0].1, "authorization header present");
    }

    #[test]
    fn e2e_401_404_500_pass_the_code_only() {
        for code in [401u16, 404, 500] {
            let (base, _) = serve(code, "{\"detail\":\"x\"}");
            let v = with_env(&base);
            assert_eq!(v, json!({"code": code, "body": null, "timeout": false}));
        }
    }

    #[test]
    fn e2e_200_bad_json_is_body_null() {
        let (base, _) = serve(200, "{not json");
        let v = with_env(&base);
        assert_eq!(v, json!({"code": 200, "body": null, "timeout": false}));
    }

    #[test]
    fn e2e_network_error_is_unreachable() {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", l.local_addr().unwrap());
        drop(l);
        let v = with_env(&base);
        assert_eq!(v, json!({"code": null, "body": null, "timeout": false}));
    }

    #[test]
    fn e2e_timeout_sets_the_flag() {
        // accepts and never answers: the 5 s total timeout (http(), TOTAL) fires
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", l.local_addr().unwrap());
        std::thread::spawn(move || {
            let mut held = Vec::new();
            for s in l.incoming().flatten() {
                held.push(s);
            }
        });
        let t0 = std::time::Instant::now();
        let v = with_env(&base);
        assert_eq!(v, json!({"code": null, "body": null, "timeout": true}));
        assert!(t0.elapsed() >= std::time::Duration::from_secs(4));
    }

    #[test]
    fn token_empty_sends_nothing() {
        // B1: empty, never removed. load_env() -> dotenvy::dotenv() walks up to ../.env and sets only keys
        // whose env::var is not Ok; an empty-but-present token keeps a real .env token out of this request.
        let _g = env_lock();
        // BASE_URL points at a LIVE serve() server, so a request that was sent would be logged.
        let (base, log) = serve(200, "{\"schema_version\":1}");
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        std::env::set_var("MAGNETO_API_TOKEN", "");
        assert_eq!(std::env::var("MAGNETO_API_TOKEN").as_deref(), Ok(""), "token must be present and empty before the call");
        let v = rt().block_on(async { fetch_sabretooth_link_health().await.unwrap() });
        assert_eq!(v, json!({"code": null, "body": null, "timeout": false}));
        std::thread::sleep(std::time::Duration::from_millis(200));
        assert!(log.lock().unwrap().is_empty(), "no request when the token is empty");
        assert_eq!(std::env::var("MAGNETO_API_TOKEN").as_deref(), Ok(""), "load_env must not replace the empty token");
        std::env::set_var("MAGNETO_API_TOKEN", "t-link");
    }
}

#[cfg(test)]
mod leaf_dht_tests {
    // v1.52: the two read routes (paper §7.1). Dummy token only (t-leafdht); never remove_var (B1).
    use super::*;
    use serde_json::json;
    use std::io::{Read, Write};
    use std::sync::{Arc, Mutex};

    type Log = Arc<Mutex<Vec<(String, bool)>>>;

    /// 127.0.0.1 only. Logs each request line and whether an authorization header was present
    /// (presence only; the header value is never stored or printed).
    fn serve(code: u16, body: &'static str) -> (String, Log) {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log: Log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let mut buf = Vec::new();
                let mut b = [0u8; 1024];
                while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                    match s.read(&mut b) { Ok(0) | Err(_) => break, Ok(n) => buf.extend_from_slice(&b[..n]) }
                }
                let req = String::from_utf8_lossy(&buf).to_string();
                let line = req.lines().next().unwrap_or("").to_string();
                let auth = req.lines().any(|h| h.to_ascii_lowercase().starts_with("authorization:"));
                lg.lock().unwrap().push((line, auth));
                let _ = write!(s, "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len());
            }
        });
        (format!("http://{addr}"), log)
    }

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    #[derive(Clone, Copy)]
    enum Cmd { Leaves, Dht }
    const BOTH: [Cmd; 2] = [Cmd::Leaves, Cmd::Dht];

    fn call(c: Cmd) -> serde_json::Value {
        rt().block_on(async {
            match c {
                Cmd::Leaves => fetch_leaves_age().await.unwrap(),
                Cmd::Dht => fetch_sabretooth_dht_stats().await.unwrap(),
            }
        })
    }

    fn with_env(base: &str, c: Cmd) -> serde_json::Value {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        std::env::set_var("MAGNETO_API_TOKEN", "t-leafdht");
        call(c)
    }

    #[test]
    fn e2e_leaves_one_get() {
        let (base, log) = serve(200, "{\"schema_version\":1,\"devices\":{}}");
        let v = with_env(&base, Cmd::Leaves);
        assert_eq!(v["code"], 200);
        assert_eq!(v["body"]["schema_version"], 1);
        assert_eq!(v["timeout"], false);
        let got = log.lock().unwrap().clone();
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].0, "GET /telemetry/leaves/age HTTP/1.1");
        assert!(got[0].1, "authorization header present");
    }

    #[test]
    fn e2e_dht_one_get() {
        let (base, log) = serve(200, "{\"schema_version\":1,\"last\":{}}");
        let v = with_env(&base, Cmd::Dht);
        assert_eq!(v["code"], 200);
        assert_eq!(v["body"]["schema_version"], 1);
        assert_eq!(v["timeout"], false);
        let got = log.lock().unwrap().clone();
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].0, "GET /telemetry/sabretooth/dht/stats HTTP/1.1");
        assert!(got[0].1, "authorization header present");
    }

    #[test]
    fn e2e_codes_pass_code_only() {
        for c in BOTH {
            for code in [401u16, 404, 500, 503] {
                let (base, _) = serve(code, "{\"detail\":\"no live dht samples yet\"}");
                let v = with_env(&base, c);
                assert_eq!(v, json!({"code": code, "body": null, "timeout": false}));
            }
        }
    }

    #[test]
    fn e2e_bad_json_is_body_null() {
        for c in BOTH {
            let (base, _) = serve(200, "{not json");
            let v = with_env(&base, c);
            assert_eq!(v, json!({"code": 200, "body": null, "timeout": false}));
        }
    }

    #[test]
    fn e2e_network_error_is_unreachable() {
        for c in BOTH {
            let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let base = format!("http://{}", l.local_addr().unwrap());
            drop(l);
            let v = with_env(&base, c);
            assert_eq!(v, json!({"code": null, "body": null, "timeout": false}));
        }
    }

    #[test]
    fn e2e_timeout_sets_the_flag() {
        // accepts and never answers: the 5 s total timeout (http(), TOTAL) fires
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", l.local_addr().unwrap());
        std::thread::spawn(move || {
            let mut held = Vec::new();
            for s in l.incoming().flatten() {
                held.push(s);
            }
        });
        for c in BOTH {
            let t0 = std::time::Instant::now();
            let v = with_env(&base, c);
            assert_eq!(v, json!({"code": null, "body": null, "timeout": true}));
            assert!(t0.elapsed() >= std::time::Duration::from_secs(4));
        }
    }

    #[test]
    fn token_empty_sends_nothing() {
        // B1: empty, never removed. load_env() -> dotenvy::dotenv() walks up to ../.env and sets only keys
        // whose env::var is not Ok; an empty-but-present token keeps a real .env token out of this request.
        let _g = env_lock();
        // BASE_URL points at a LIVE serve() server, so a request that was sent would be logged.
        let (base, log) = serve(200, "{\"schema_version\":1}");
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        std::env::set_var("MAGNETO_API_TOKEN", "");
        assert_eq!(std::env::var("MAGNETO_API_TOKEN").as_deref(), Ok(""), "token must be present and empty before the calls");
        for c in BOTH {
            let v = call(c);
            assert_eq!(v, json!({"code": null, "body": null, "timeout": false}));
        }
        std::thread::sleep(std::time::Duration::from_millis(200));
        assert!(log.lock().unwrap().is_empty(), "no request when the token is empty");
        assert_eq!(std::env::var("MAGNETO_API_TOKEN").as_deref(), Ok(""), "load_env must not replace the empty token");
        std::env::set_var("MAGNETO_API_TOKEN", "t-leafdht");
    }

    #[test]
    fn paths_are_constants() {
        assert_eq!(LEAVES_AGE_PATH, "/telemetry/leaves/age");
        assert_eq!(DHT_STATS_PATH, "/telemetry/sabretooth/dht/stats");
        assert!(!LEAVES_AGE_PATH.contains('?') && !DHT_STATS_PATH.contains('?'));
    }
}

#[cfg(test)]
mod energy_cost_tests {
    // v1.56: GET /telemetry/mystique/energy/cost. Dummy token only. 127.0.0.1 before any fetch.
    // v1.48 A7: an empty token is set with set_var, never cleared, so dotenvy cannot load a real one.
    use super::*;
    use serde_json::json;
    use std::io::{Read, Write};
    use std::sync::{Arc, Mutex};

    const DUMMY: &str = "dummy-v156-not-a-token";

    type Log = Arc<Mutex<Vec<(String, bool)>>>;

    fn fixture(name: &str) -> String {
        let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../scripts/fixtures/energy-cost-bodies")
            .join(name);
        std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("fixture {name}: {e}"))
    }

    fn auth_ok(req: &str) -> bool {
        let want = format!("Bearer {DUMMY}");
        req.lines().any(|h| {
            let mut parts = h.splitn(2, ':');
            let name = parts.next().unwrap_or("").trim();
            let val = parts.next().unwrap_or("").trim();
            name.eq_ignore_ascii_case("authorization") && val == want
        })
    }

    /// 127.0.0.1 only. The log stores the request line and whether the dummy bearer matched.
    /// The header value is never stored.
    fn serve(code: u16, body: String) -> (String, Log) {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log: Log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let mut buf = Vec::new();
                let mut b = [0u8; 2048];
                while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                    match s.read(&mut b) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => buf.extend_from_slice(&b[..n]),
                    }
                }
                let req = String::from_utf8_lossy(&buf).to_string();
                let line = req.lines().next().unwrap_or("").to_string();
                let ok = auth_ok(&req);
                lg.lock().unwrap().push((line, ok));
                let _ = write!(
                    s,
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (format!("http://{addr}"), log)
    }

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    /// M = wh null. P = partial && wh != null. Not totals.days_partial.
    fn mp(body: &serde_json::Value) -> (i64, i64) {
        let mut m = 0i64;
        let mut p = 0i64;
        for d in body["days"].as_array().unwrap() {
            let wh_null = d.get("wh").map(|v| v.is_null()).unwrap_or(true);
            let partial = d.get("partial").and_then(|v| v.as_bool()).unwrap_or(false);
            if wh_null {
                m += 1;
            } else if partial {
                p += 1;
            }
        }
        (m, p)
    }

    #[test]
    fn path_allowlist() {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
        let (base, log) = serve(200, fixture("happy-7.json"));
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        assert!(base.starts_with("http://127.0.0.1:"));
        assert_eq!(energy_cost_path(None).unwrap(), "/telemetry/mystique/energy/cost?days=7");
        assert_eq!(energy_cost_path(Some(7)).unwrap(), "/telemetry/mystique/energy/cost?days=7");
        assert_eq!(energy_cost_path(Some(31)).unwrap(), "/telemetry/mystique/energy/cost?days=31");
        assert_eq!(energy_cost_path(Some(30)).unwrap_err(), "days unavailable");
        for d in [0_i64, 1, 6, 8, 30, 32, -1, 365] {
            let err = rt().block_on(fetch_mystique_energy_cost(Some(d))).unwrap_err();
            assert_eq!(err, "days unavailable", "days={d}");
        }
        assert!(log.lock().unwrap().is_empty(), "bad days never calls the API");
        let _ = rt().block_on(fetch_mystique_energy_cost(None)).unwrap();
        let got = log.lock().unwrap().clone();
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].0, "GET /telemetry/mystique/energy/cost?days=7 HTTP/1.1");
        assert!(got[0].1, "authorization matched the dummy bearer");
        let _ = rt().block_on(fetch_mystique_energy_cost(Some(7))).unwrap();
        let _ = rt().block_on(fetch_mystique_energy_cost(Some(31))).unwrap();
        let got = log.lock().unwrap().clone();
        assert_eq!(got[1].0, "GET /telemetry/mystique/energy/cost?days=7 HTTP/1.1");
        assert_eq!(got[2].0, "GET /telemetry/mystique/energy/cost?days=31 HTTP/1.1");
    }

    #[test]
    fn happy_7_parse() {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
        let raw = fixture("happy-7.json");
        let (base, _) = serve(200, raw.clone());
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        assert!(base.starts_with("http://127.0.0.1:"));
        let got = rt().block_on(fetch_mystique_energy_cost(None)).unwrap();
        let want: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(got, want);
        assert_eq!(mp(&got), (0, 0));
    }

    #[test]
    fn happy_31_parse() {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
        let raw = fixture("happy-31.json");
        let (base, log) = serve(200, raw.clone());
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        assert!(base.starts_with("http://127.0.0.1:"));
        let got = rt().block_on(fetch_mystique_energy_cost(Some(31))).unwrap();
        let want: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(got, want);
        assert_eq!(got["totals"]["energy_eur"], json!(41.1));
        assert_eq!(got["totals"]["total_eur"], json!(49.88));
        assert_eq!(log.lock().unwrap()[0].0, "GET /telemetry/mystique/energy/cost?days=31 HTTP/1.1");
    }

    #[test]
    fn missing_mixed_partial_mp() {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
        let cases = [
            ("missing.json", (1, 0), 1_i64),
            ("mixed.json", (1, 1), 2),
            ("partial.json", (0, 1), 1),
        ];
        for (name, want_mp, days_partial) in cases {
            let raw = fixture(name);
            let (base, _) = serve(200, raw.clone());
            std::env::set_var("MAGNETO_API_BASE_URL", &base);
            assert!(base.starts_with("http://127.0.0.1:"));
            let got = rt().block_on(fetch_mystique_energy_cost(Some(7))).unwrap();
            let want: serde_json::Value = serde_json::from_str(&raw).unwrap();
            assert_eq!(got, want, "{name}");
            assert_eq!(mp(&got), want_mp, "{name}");
            assert_eq!(got["totals"]["days_partial"], json!(days_partial), "{name}");
            if name == "mixed.json" {
                assert_ne!(mp(&got).1, days_partial, "P is not totals.days_partial");
            }
            if name == "missing.json" {
                assert_eq!(mp(&got).1, 0);
                assert_ne!(mp(&got).1, got["totals"]["days_partial"].as_i64().unwrap());
            }
        }
    }

    #[test]
    fn schema_2_and_bad_payload() {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
        let mut v: serde_json::Value = serde_json::from_str(&fixture("happy-7.json")).unwrap();
        v["schema_version"] = json!(2);
        let (base, _) = serve(200, serde_json::to_string(&v).unwrap());
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        assert!(base.starts_with("http://127.0.0.1:"));
        let err = rt().block_on(fetch_mystique_energy_cost(None)).unwrap_err();
        assert_eq!(err, "energy cost: unsupported schema");
        assert!(!err.contains("56.725") && !err.contains("9.28"));
        let (base, _) = serve(200, "{\"schema_version\":1}".to_string());
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        let err = rt().block_on(fetch_mystique_energy_cost(None)).unwrap_err();
        assert_eq!(err, "energy cost unavailable (bad payload)");
        let (base, _) = serve(200, "{not json".to_string());
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        let err = rt().block_on(fetch_mystique_energy_cost(None)).unwrap_err();
        assert_eq!(err, "energy cost unavailable (bad payload)");
    }

    #[test]
    fn http_401_404_500_504_503() {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
        let (base, _) = serve(401, "{\"detail\":\"x\"}".to_string());
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        assert!(base.starts_with("http://127.0.0.1:"));
        assert_eq!(
            rt().block_on(fetch_mystique_energy_cost(None)).unwrap_err(),
            "unauthorized (check MAGNETO_API_TOKEN)"
        );
        for (code, want) in [(404u16, "energy cost unavailable (HTTP 404)"), (500, "energy cost unavailable (HTTP 500)")] {
            let (base, _) = serve(code, "{\"detail\":\"x\"}".to_string());
            std::env::set_var("MAGNETO_API_BASE_URL", &base);
            assert_eq!(rt().block_on(fetch_mystique_energy_cost(None)).unwrap_err(), want);
        }
        let (base, _) = serve(504, "{\"detail\":\"stale-marker\"}".to_string());
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        let err = rt().block_on(fetch_mystique_energy_cost(None)).unwrap_err();
        assert_eq!(err, "energy cost unavailable (HTTP 504)");
        assert!(!err.contains("stale-marker"));
        for detail in ["no energy_wh yet", "no energy days yet"] {
            let (base, _) = serve(503, format!("{{\"detail\":\"{detail}\"}}"));
            std::env::set_var("MAGNETO_API_BASE_URL", &base);
            assert_eq!(
                rt().block_on(fetch_mystique_energy_cost(None)).unwrap_err(),
                format!("{detail} (FastAPI 503)")
            );
        }
        let (base, _) = serve(503, "{\"detail\":\"other\"}".to_string());
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        let err = rt().block_on(fetch_mystique_energy_cost(None)).unwrap_err();
        assert_eq!(err, "energy cost unavailable (HTTP 503)");
        assert!(!err.contains("other"));
    }

    #[test]
    fn timeout_and_unreachable() {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let closed = format!("http://{}", l.local_addr().unwrap());
        drop(l);
        std::env::set_var("MAGNETO_API_BASE_URL", &closed);
        assert!(closed.starts_with("http://127.0.0.1:"));
        assert_eq!(
            rt().block_on(fetch_mystique_energy_cost(None)).unwrap_err(),
            "energy cost unreachable"
        );
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let hang = format!("http://{}", l.local_addr().unwrap());
        std::thread::spawn(move || {
            let mut held = Vec::new();
            for s in l.incoming().flatten() {
                held.push(s);
            }
        });
        std::env::set_var("MAGNETO_API_BASE_URL", &hang);
        let t0 = std::time::Instant::now();
        let err = rt().block_on(fetch_mystique_energy_cost(None)).unwrap_err();
        assert_eq!(err, "energy cost timeout");
        assert!(t0.elapsed() >= std::time::Duration::from_secs(4));
        assert!(t0.elapsed() < std::time::Duration::from_secs(8));
    }

    #[test]
    fn dummy_loopback_before_fetch() {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
        let (base, log) = serve(200, fixture("happy-7.json"));
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        assert!(base.starts_with("http://127.0.0.1:"));
        assert_eq!(std::env::var("MAGNETO_API_TOKEN").as_deref(), Ok(DUMMY));
        let got = rt().block_on(fetch_mystique_energy_cost(None)).unwrap();
        assert_eq!(got["totals"]["total_eur"], json!(11.26));
        assert!(log.lock().unwrap()[0].1, "dummy bearer accepted");
        std::env::set_var("MAGNETO_API_TOKEN", "");
        assert_eq!(std::env::var("MAGNETO_API_TOKEN").as_deref(), Ok(""));
        let n = log.lock().unwrap().len();
        let err = rt().block_on(fetch_mystique_energy_cost(None)).unwrap_err();
        assert_eq!(err, "MAGNETO_API_TOKEN is not set");
        std::thread::sleep(std::time::Duration::from_millis(200));
        assert_eq!(log.lock().unwrap().len(), n, "empty token sends nothing");
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
    }
}

#[cfg(test)]
mod continuity_tests {
    // v1.60: GET /telemetry/mystique/power/continuity?window_s=3600.
    // Dummy token only. 127.0.0.1 before any fetch. Empty token is set with set_var, never cleared.
    use super::*;
    use std::io::{Read, Write};
    use std::sync::{Arc, Mutex};

    const DUMMY: &str = "dummy-v160-not-a-token";

    type Log = Arc<Mutex<Vec<(String, bool)>>>;

    fn fixture(name: &str) -> String {
        let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../scripts/fixtures/continuity-bodies")
            .join(name);
        std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("fixture {name}: {e}"))
    }

    fn auth_ok(req: &str) -> bool {
        let want = format!("Bearer {DUMMY}");
        req.lines().any(|h| {
            let mut parts = h.splitn(2, ':');
            let name = parts.next().unwrap_or("").trim();
            let val = parts.next().unwrap_or("").trim();
            name.eq_ignore_ascii_case("authorization") && val == want
        })
    }

    /// 127.0.0.1 only. The log stores the request line and whether the dummy bearer matched.
    /// The header value is never stored.
    fn serve(code: u16, body: String) -> (String, Log) {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log: Log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let mut buf = Vec::new();
                let mut b = [0u8; 2048];
                while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                    match s.read(&mut b) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => buf.extend_from_slice(&b[..n]),
                    }
                }
                let req = String::from_utf8_lossy(&buf).to_string();
                let line = req.lines().next().unwrap_or("").to_string();
                let ok = auth_ok(&req);
                lg.lock().unwrap().push((line, ok));
                let _ = write!(
                    s,
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (format!("http://{addr}"), log)
    }

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    #[test]
    fn path_constant_and_dummy_auth() {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
        let (base, log) = serve(200, fixture("ok.json"));
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        assert!(base.starts_with("http://127.0.0.1:"));
        assert_eq!(CONTINUITY_PATH, "/telemetry/mystique/power/continuity?window_s=3600");
        assert_eq!(std::env::var("MAGNETO_API_TOKEN").as_deref(), Ok(DUMMY));
        let _ = rt().block_on(fetch_mystique_power_continuity()).unwrap();
        let got = log.lock().unwrap().clone();
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].0, "GET /telemetry/mystique/power/continuity?window_s=3600 HTTP/1.1");
        assert!(got[0].1, "authorization matched the dummy bearer");
    }

    #[test]
    fn schema_1_returns_body() {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
        let raw = fixture("ok.json");
        let (base, _) = serve(200, raw.clone());
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        assert!(base.starts_with("http://127.0.0.1:"));
        let got = rt().block_on(fetch_mystique_power_continuity()).unwrap();
        let want: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(got, want);
        assert_eq!(got["schema_version"], 1);
        assert_eq!(got["source"], "magneto-api live receive of power_w");
        assert_eq!(got["window"]["window_s"], 3600.0);
    }

    #[test]
    fn schema_2_missing_and_bad_json() {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
        let (base, _) = serve(200, fixture("schema2.json"));
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        assert!(base.starts_with("http://127.0.0.1:"));
        let err = rt().block_on(fetch_mystique_power_continuity()).unwrap_err();
        assert_eq!(err, "continuity: unsupported schema");
        assert!(!err.contains("3600"));
        let (base, _) = serve(200, "{\"source\":\"x\"}".to_string());
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        let err = rt().block_on(fetch_mystique_power_continuity()).unwrap_err();
        assert_eq!(err, "continuity unavailable (bad payload)");
        let (base, _) = serve(200, "{not json".to_string());
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        let err = rt().block_on(fetch_mystique_power_continuity()).unwrap_err();
        assert_eq!(err, "continuity unavailable (bad payload)");
    }

    #[test]
    fn http_401_404_500_504_503() {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
        let (base, _) = serve(401, "{\"detail\":\"x\"}".to_string());
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        assert!(base.starts_with("http://127.0.0.1:"));
        assert_eq!(
            rt().block_on(fetch_mystique_power_continuity()).unwrap_err(),
            "unauthorized (check MAGNETO_API_TOKEN)"
        );
        for (code, want) in [
            (404u16, "continuity unavailable (HTTP 404)"),
            (500, "continuity unavailable (HTTP 500)"),
            (422, "continuity unavailable (HTTP 422)"),
        ] {
            let (base, _) = serve(code, "{\"detail\":\"x\"}".to_string());
            std::env::set_var("MAGNETO_API_BASE_URL", &base);
            assert_eq!(rt().block_on(fetch_mystique_power_continuity()).unwrap_err(), want);
        }
        let (base, _) = serve(504, "{\"detail\":\"held\"}".to_string());
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        let err = rt().block_on(fetch_mystique_power_continuity()).unwrap_err();
        assert_eq!(err, "continuity unavailable (HTTP 504)");
        assert!(!err.contains("held"));
        let (base, _) = serve(503, "{\"detail\":\"no power_w history yet\"}".to_string());
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        assert_eq!(
            rt().block_on(fetch_mystique_power_continuity()).unwrap_err(),
            "no power_w history yet (FastAPI 503)"
        );
        let (base, _) = serve(503, "{\"detail\":\"other\"}".to_string());
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        let err = rt().block_on(fetch_mystique_power_continuity()).unwrap_err();
        assert_eq!(err, "continuity unavailable (HTTP 503)");
        assert!(!err.contains("other"));
    }

    #[test]
    fn timeout_and_unreachable() {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let closed = format!("http://{}", l.local_addr().unwrap());
        drop(l);
        std::env::set_var("MAGNETO_API_BASE_URL", &closed);
        assert!(closed.starts_with("http://127.0.0.1:"));
        assert_eq!(
            rt().block_on(fetch_mystique_power_continuity()).unwrap_err(),
            "continuity unreachable"
        );
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let hang = format!("http://{}", l.local_addr().unwrap());
        std::thread::spawn(move || {
            let mut held = Vec::new();
            for s in l.incoming().flatten() {
                held.push(s);
            }
        });
        std::env::set_var("MAGNETO_API_BASE_URL", &hang);
        let t0 = std::time::Instant::now();
        let err = rt().block_on(fetch_mystique_power_continuity()).unwrap_err();
        assert_eq!(err, "continuity timeout");
        assert!(t0.elapsed() >= std::time::Duration::from_secs(4));
        assert!(t0.elapsed() < std::time::Duration::from_secs(8));
    }

    #[test]
    fn empty_token_sends_nothing() {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
        let (base, log) = serve(200, fixture("ok.json"));
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        assert!(base.starts_with("http://127.0.0.1:"));
        assert_eq!(std::env::var("MAGNETO_API_TOKEN").as_deref(), Ok(DUMMY));
        let _ = rt().block_on(fetch_mystique_power_continuity()).unwrap();
        assert!(log.lock().unwrap()[0].1, "dummy bearer accepted");
        std::env::set_var("MAGNETO_API_TOKEN", "");
        assert_eq!(std::env::var("MAGNETO_API_TOKEN").as_deref(), Ok(""));
        let n = log.lock().unwrap().len();
        let err = rt().block_on(fetch_mystique_power_continuity()).unwrap_err();
        assert_eq!(err, "MAGNETO_API_TOKEN is not set");
        std::thread::sleep(std::time::Duration::from_millis(200));
        assert_eq!(log.lock().unwrap().len(), n, "empty token sends nothing");
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
    }
}

#[cfg(test)]
mod power_stats_tests {
    // v1.63: GET /telemetry/mystique/power/stats?window_s=900|3600.
    // Dummy token only. 127.0.0.1 before any fetch. Empty token is set with set_var, never cleared.
    use super::*;
    use std::io::{Read, Write};
    use std::sync::{Arc, Mutex};

    const DUMMY: &str = "dummy-v163-not-a-token";

    type Log = Arc<Mutex<Vec<(String, bool)>>>;

    fn fixture(name: &str) -> String {
        let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../scripts/fixtures/power-stats-bodies")
            .join(name);
        std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("fixture {name}: {e}"))
    }

    fn auth_ok(req: &str) -> bool {
        let want = format!("Bearer {DUMMY}");
        req.lines().any(|h| {
            let mut parts = h.splitn(2, ':');
            let name = parts.next().unwrap_or("").trim();
            let val = parts.next().unwrap_or("").trim();
            name.eq_ignore_ascii_case("authorization") && val == want
        })
    }

    /// 127.0.0.1 only. The log stores the request line and whether the dummy bearer matched.
    /// The header value is never stored.
    fn serve(code: u16, body: String) -> (String, Log) {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log: Log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let mut buf = Vec::new();
                let mut b = [0u8; 2048];
                while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                    match s.read(&mut b) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => buf.extend_from_slice(&b[..n]),
                    }
                }
                let req = String::from_utf8_lossy(&buf).to_string();
                let line = req.lines().next().unwrap_or("").to_string();
                let ok = auth_ok(&req);
                lg.lock().unwrap().push((line, ok));
                let _ = write!(
                    s,
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (format!("http://{addr}"), log)
    }

    /// Counts accepted connections. A rejected window must not connect.
    fn serve_count() -> (String, Arc<Mutex<usize>>) {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let n = Arc::new(Mutex::new(0usize));
        let c = n.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                if s.is_ok() {
                    *c.lock().unwrap() += 1;
                }
            }
        });
        (format!("http://{addr}"), n)
    }

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    fn arm(base: &str) {
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        assert!(base.starts_with("http://127.0.0.1:"), "{base}");
        assert_eq!(std::env::var("MAGNETO_API_TOKEN").as_deref(), Ok(DUMMY));
    }

    #[test]
    fn path_allowlist() {
        assert_eq!(power_stats_path(3600).unwrap(), POWER_STATS_PATH_3600);
        assert_eq!(power_stats_path(900).unwrap(), POWER_STATS_PATH_900);
        assert_eq!(
            POWER_STATS_PATH_3600,
            "/telemetry/mystique/power/stats?window_s=3600"
        );
        assert_eq!(
            POWER_STATS_PATH_900,
            "/telemetry/mystique/power/stats?window_s=900"
        );
    }

    #[test]
    fn path_rejects() {
        let _g = env_lock();
        let (base, hits) = serve_count();
        arm(&base);
        for w in [0i64, 59, 60, 899, 901, 3599, 3601, -1, i64::MIN, i64::MAX] {
            let err = rt().block_on(fetch_mystique_power_stats(w)).unwrap_err();
            assert_eq!(err, "power stats unavailable", "window {w}");
            assert!(!err.chars().any(|c| c.is_ascii_digit()), "{err}");
        }
        std::thread::sleep(std::time::Duration::from_millis(150));
        assert_eq!(*hits.lock().unwrap(), 0, "rejected windows send 0 requests");
    }

    #[test]
    fn path_and_dummy_auth() {
        let _g = env_lock();
        let (base, log) = serve(200, fixture("ok-3600.json"));
        arm(&base);
        let _ = rt().block_on(fetch_mystique_power_stats(900)).unwrap();
        let _ = rt().block_on(fetch_mystique_power_stats(3600)).unwrap();
        let got = log.lock().unwrap().clone();
        assert_eq!(got.len(), 2);
        assert_eq!(got[0].0, "GET /telemetry/mystique/power/stats?window_s=900 HTTP/1.1");
        assert_eq!(got[1].0, "GET /telemetry/mystique/power/stats?window_s=3600 HTTP/1.1");
        assert!(got[0].1 && got[1].1, "authorization matched the dummy bearer");
        let dumped = format!("{got:?}");
        assert!(!dumped.contains(DUMMY), "header value is not stored");
        assert!(!dumped.contains("Bearer"), "header value is not stored");
    }

    #[test]
    fn schema_1_returns_body() {
        let _g = env_lock();
        let raw = fixture("ok-3600.json");
        let (base, _) = serve(200, raw.clone());
        arm(&base);
        let got = rt().block_on(fetch_mystique_power_stats(3600)).unwrap();
        let want: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(got, want);
        assert_eq!(got["schema_version"], 1);
        assert_eq!(got["window_s"], 3600);
        assert_eq!(got["source"], "magneto-api receive of power_w (live and restored)");
    }

    #[test]
    fn schema_2_missing_and_bad_json() {
        let _g = env_lock();
        let (base, _) = serve(200, fixture("schema2-3600.json"));
        arm(&base);
        let err = rt().block_on(fetch_mystique_power_stats(3600)).unwrap_err();
        assert_eq!(err, "power stats: unsupported schema");
        assert!(!err.contains("3600"));
        let (base, _) = serve(200, "{\"source\":\"x\"}".to_string());
        arm(&base);
        let err = rt().block_on(fetch_mystique_power_stats(3600)).unwrap_err();
        assert_eq!(err, "power stats unavailable (bad payload)");
        let (base, _) = serve(200, "{not json".to_string());
        arm(&base);
        let err = rt().block_on(fetch_mystique_power_stats(3600)).unwrap_err();
        assert_eq!(err, "power stats unavailable (bad payload)");
    }

    #[test]
    fn http_401_404_422_500_504_503() {
        let _g = env_lock();
        let (base, _) = serve(401, "{\"detail\":\"x\"}".to_string());
        arm(&base);
        assert_eq!(
            rt().block_on(fetch_mystique_power_stats(3600)).unwrap_err(),
            "unauthorized (check MAGNETO_API_TOKEN)"
        );
        for (code, want) in [
            (404u16, "power stats unavailable (HTTP 404)"),
            (422, "power stats unavailable (HTTP 422)"),
            (500, "power stats unavailable (HTTP 500)"),
        ] {
            let (base, _) = serve(code, "{\"detail\":\"x\"}".to_string());
            arm(&base);
            assert_eq!(rt().block_on(fetch_mystique_power_stats(3600)).unwrap_err(), want);
        }
        let (base, _) = serve(504, "{\"detail\":\"held\"}".to_string());
        arm(&base);
        let err = rt().block_on(fetch_mystique_power_stats(3600)).unwrap_err();
        assert_eq!(err, "power stats unavailable (HTTP 504)");
        assert!(!err.contains("held"));
        let (base, _) = serve(503, "{\"detail\":\"no power_w history yet\"}".to_string());
        arm(&base);
        assert_eq!(
            rt().block_on(fetch_mystique_power_stats(3600)).unwrap_err(),
            "no power_w history yet (FastAPI 503)"
        );
        let (base, _) = serve(503, "{\"detail\":\"other\"}".to_string());
        arm(&base);
        let err = rt().block_on(fetch_mystique_power_stats(3600)).unwrap_err();
        assert_eq!(err, "power stats unavailable (HTTP 503)");
        assert!(!err.contains("other"));
    }

    #[test]
    fn timeout_and_unreachable() {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let closed = format!("http://{}", l.local_addr().unwrap());
        drop(l);
        arm(&closed);
        assert_eq!(
            rt().block_on(fetch_mystique_power_stats(3600)).unwrap_err(),
            "power stats unreachable"
        );
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let hang = format!("http://{}", l.local_addr().unwrap());
        std::thread::spawn(move || {
            let mut held = Vec::new();
            for s in l.incoming().flatten() {
                held.push(s);
            }
        });
        arm(&hang);
        let t0 = std::time::Instant::now();
        let err = rt().block_on(fetch_mystique_power_stats(3600)).unwrap_err();
        assert_eq!(err, "power stats timeout");
        assert!(t0.elapsed() >= std::time::Duration::from_secs(4));
        assert!(t0.elapsed() < std::time::Duration::from_secs(8));
    }

    #[test]
    fn empty_token_sends_nothing() {
        let _g = env_lock();
        let (base, log) = serve(200, fixture("ok-3600.json"));
        arm(&base);
        let _ = rt().block_on(fetch_mystique_power_stats(3600)).unwrap();
        assert!(log.lock().unwrap()[0].1, "dummy bearer accepted");
        std::env::set_var("MAGNETO_API_TOKEN", "");
        assert_eq!(std::env::var("MAGNETO_API_TOKEN").as_deref(), Ok(""));
        let n = log.lock().unwrap().len();
        let err = rt().block_on(fetch_mystique_power_stats(3600)).unwrap_err();
        assert_eq!(err, "MAGNETO_API_TOKEN is not set");
        std::thread::sleep(std::time::Duration::from_millis(200));
        assert_eq!(log.lock().unwrap().len(), n, "empty token sends nothing");
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
    }
}

#[cfg(test)]
mod energy_months_tests {
    // v1.66: GET /telemetry/mystique/energy/months?months=12.
    // Dummy token only. 127.0.0.1 before any fetch. Empty token is set with set_var, never cleared.
    use super::*;
    use std::io::{Read, Write};
    use std::sync::{Arc, Mutex};

    const DUMMY: &str = "dummy-v166-not-a-token";

    type Log = Arc<Mutex<Vec<(String, bool)>>>;

    fn fixture(name: &str) -> String {
        let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../scripts/fixtures/energy-months-bodies")
            .join(name);
        std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("fixture {name}: {e}"))
    }

    fn auth_ok(req: &str) -> bool {
        let want = format!("Bearer {DUMMY}");
        req.lines().any(|h| {
            let mut parts = h.splitn(2, ':');
            let name = parts.next().unwrap_or("").trim();
            let val = parts.next().unwrap_or("").trim();
            name.eq_ignore_ascii_case("authorization") && val == want
        })
    }

    /// 127.0.0.1 only. The log stores the request line and whether the dummy bearer matched.
    /// The header value is never stored.
    fn serve(code: u16, body: String) -> (String, Log) {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log: Log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let mut buf = Vec::new();
                let mut b = [0u8; 8192];
                while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                    match s.read(&mut b) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => buf.extend_from_slice(&b[..n]),
                    }
                }
                let req = String::from_utf8_lossy(&buf).to_string();
                let line = req.lines().next().unwrap_or("").to_string();
                let ok = auth_ok(&req);
                lg.lock().unwrap().push((line, ok));
                let _ = write!(
                    s,
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (format!("http://{addr}"), log)
    }

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    fn arm(base: &str) {
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        assert!(base.starts_with("http://127.0.0.1:"), "{base}");
        assert_eq!(std::env::var("MAGNETO_API_TOKEN").as_deref(), Ok(DUMMY));
    }

    fn months_re(s: &str) -> bool {
        matches!(
            s,
            "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "10" | "11" | "12" | "13"
        )
    }

    #[test]
    fn path_constant() {
        assert_eq!(
            ENERGY_MONTHS_PATH,
            "/telemetry/mystique/energy/months?months=12"
        );
        let months = ENERGY_MONTHS_PATH.rsplit('=').next().unwrap();
        assert!(months_re(months), "{months}");
        assert!(!months_re("0") && !months_re("14") && !months_re("012"));
    }

    #[test]
    fn path_and_dummy_auth() {
        let _g = env_lock();
        let (base, log) = serve(200, fixture("ok.json"));
        arm(&base);
        let _ = rt().block_on(fetch_mystique_energy_months()).unwrap();
        let got = log.lock().unwrap().clone();
        assert_eq!(got.len(), 1);
        assert_eq!(
            got[0].0,
            "GET /telemetry/mystique/energy/months?months=12 HTTP/1.1"
        );
        assert!(got[0].1, "authorization matched the dummy bearer");
        let dumped = format!("{got:?}");
        assert!(!dumped.contains(DUMMY), "header value is not stored");
        assert!(!dumped.contains("Bearer"), "header value is not stored");
    }

    #[test]
    fn schema_1_returns_body() {
        let _g = env_lock();
        let raw = fixture("ok.json");
        let (base, _) = serve(200, raw.clone());
        arm(&base);
        let got = rt().block_on(fetch_mystique_energy_months()).unwrap();
        let want: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(got, want);
        assert_eq!(got["schema_version"], 1);
        assert_eq!(got["months"].as_array().map(|a| a.len()), Some(12));
    }

    #[test]
    fn schema_2_missing_bad_json() {
        let _g = env_lock();
        let mut v: serde_json::Value = serde_json::from_str(&fixture("ok.json")).unwrap();
        v["schema_version"] = serde_json::json!(2);
        let (base, _) = serve(200, v.to_string());
        arm(&base);
        let err = rt().block_on(fetch_mystique_energy_months()).unwrap_err();
        assert_eq!(err, "energy months: unsupported schema");
        let (base, _) = serve(200, "{\"source\":\"x\"}".to_string());
        arm(&base);
        let err = rt().block_on(fetch_mystique_energy_months()).unwrap_err();
        assert_eq!(err, "energy months unavailable (bad payload)");
        let (base, _) = serve(200, "{not json".to_string());
        arm(&base);
        let err = rt().block_on(fetch_mystique_energy_months()).unwrap_err();
        assert_eq!(err, "energy months unavailable (bad payload)");
    }

    #[test]
    fn http_map() {
        let _g = env_lock();
        for body in [
            "{\"detail\":\"Missing or invalid Authorization header\"}",
            "{\"detail\":\"Invalid token\"}",
        ] {
            let (base, _) = serve(401, body.to_string());
            arm(&base);
            assert_eq!(
                rt().block_on(fetch_mystique_energy_months()).unwrap_err(),
                "unauthorized (check MAGNETO_API_TOKEN)"
            );
        }
        for (code, want) in [
            (404u16, "energy months unavailable (HTTP 404)"),
            (422, "energy months unavailable (HTTP 422)"),
            (500, "energy months unavailable (HTTP 500)"),
        ] {
            let (base, _) = serve(code, "{\"detail\":\"x\"}".to_string());
            arm(&base);
            assert_eq!(rt().block_on(fetch_mystique_energy_months()).unwrap_err(), want);
        }
        let (base, _) = serve(503, "{\"detail\":\"timezone unavailable\"}".to_string());
        arm(&base);
        let err = rt().block_on(fetch_mystique_energy_months()).unwrap_err();
        assert_eq!(err, "energy months unavailable (HTTP 503)");
        assert!(!err.contains("timezone"));
        let (base, _) = serve(503, "{\"detail\":\"no energy snapshots yet\"}".to_string());
        arm(&base);
        assert_eq!(
            rt().block_on(fetch_mystique_energy_months()).unwrap_err(),
            "no energy snapshots yet (FastAPI 503)"
        );
        let (base, _) = serve(503, "{\"detail\":\"other\"}".to_string());
        arm(&base);
        let err = rt().block_on(fetch_mystique_energy_months()).unwrap_err();
        assert_eq!(err, "energy months unavailable (HTTP 503)");
        assert!(!err.contains("other"));
        let (base, _) = serve(503, "{not json".to_string());
        arm(&base);
        assert_eq!(
            rt().block_on(fetch_mystique_energy_months()).unwrap_err(),
            "energy months unavailable (HTTP 503)"
        );
    }

    #[test]
    fn no_504_special_case() {
        let _g = env_lock();
        let (base, _) = serve(504, "{\"detail\":\"held\"}".to_string());
        arm(&base);
        let err = rt().block_on(fetch_mystique_energy_months()).unwrap_err();
        assert_eq!(err, "energy months unavailable (HTTP 504)");
        assert!(!err.contains("held"));
    }

    #[test]
    fn timeout_and_unreachable() {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let closed = format!("http://{}", l.local_addr().unwrap());
        drop(l);
        arm(&closed);
        assert_eq!(
            rt().block_on(fetch_mystique_energy_months()).unwrap_err(),
            "energy months unreachable"
        );
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let hang = format!("http://{}", l.local_addr().unwrap());
        std::thread::spawn(move || {
            let mut held = Vec::new();
            for s in l.incoming().flatten() {
                held.push(s);
            }
        });
        arm(&hang);
        let t0 = std::time::Instant::now();
        let err = rt().block_on(fetch_mystique_energy_months()).unwrap_err();
        assert_eq!(err, "energy months timeout");
        assert!(t0.elapsed() >= std::time::Duration::from_secs(4));
        assert!(t0.elapsed() < std::time::Duration::from_secs(8));
    }

    #[test]
    fn empty_token_sends_nothing() {
        let _g = env_lock();
        let (base, log) = serve(200, fixture("ok.json"));
        arm(&base);
        let _ = rt().block_on(fetch_mystique_energy_months()).unwrap();
        assert!(log.lock().unwrap()[0].1, "dummy bearer accepted");
        std::env::set_var("MAGNETO_API_TOKEN", "");
        assert_eq!(std::env::var("MAGNETO_API_TOKEN").as_deref(), Ok(""));
        let n = log.lock().unwrap().len();
        let err = rt().block_on(fetch_mystique_energy_months()).unwrap_err();
        assert_eq!(err, "MAGNETO_API_TOKEN is not set");
        std::thread::sleep(std::time::Duration::from_millis(200));
        assert_eq!(log.lock().unwrap().len(), n, "empty token sends nothing");
        std::env::set_var("MAGNETO_API_TOKEN", DUMMY);
    }
}

#[cfg(test)]
mod integrity_tests {
    use super::*;
    use serde_json::json;
    use std::io::{Read, Write};
    use std::sync::{Arc, Mutex};

    type Log = Arc<Mutex<Vec<String>>>;

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    fn serve(code: u16, body: &'static str) -> (String, Log) {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log: Log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let mut buf = Vec::new();
                let mut b = [0u8; 2048];
                while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                    match s.read(&mut b) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => buf.extend_from_slice(&b[..n]),
                    }
                }
                let req = String::from_utf8_lossy(&buf);
                lg.lock().unwrap().push(req.lines().next().unwrap_or("").to_string());
                let _ = write!(
                    s,
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (format!("http://{addr}"), log)
    }

    fn serve_hang() -> String {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        std::thread::spawn(move || {
            let mut held = Vec::new();
            for s in l.incoming().flatten() {
                held.push(s);
            }
        });
        format!("http://{addr}")
    }

    fn serve_stall_body() -> String {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        std::thread::spawn(move || {
            let mut held = Vec::new();
            for s in l.incoming().flatten() {
                let mut s = s;
                let mut buf = Vec::new();
                let mut b = [0u8; 2048];
                while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                    match s.read(&mut b) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => buf.extend_from_slice(&b[..n]),
                    }
                }
                let _ = s.write_all(
                    b"HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: 80\r\nconnection: close\r\n\r\n{\"uptime_s\":",
                );
                let _ = s.flush();
                held.push(s);
            }
        });
        format!("http://{addr}")
    }

    fn call(base: &str, token: &str) -> serde_json::Value {
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        std::env::set_var("MAGNETO_API_TOKEN", token);
        rt().block_on(fetch_mystique_integrity()).expect("integrity command returns Ok")
    }

    #[test]
    fn i1_token_unset() {
        assert_eq!(
            integrity_result(IntegrityOutcome::NoToken),
            json!({"code": null, "body": null, "reason": "token_unset"})
        );
        let _g = env_lock();
        let (base, log) = serve(200, "{\"uptime_s\":1}");
        for blank in ["", "   ", "\t"] {
            let n = log.lock().unwrap().len();
            let v = call(&base, blank);
            assert_eq!(v, json!({"code": null, "body": null, "reason": "token_unset"}));
            std::thread::sleep(std::time::Duration::from_millis(100));
            assert_eq!(log.lock().unwrap().len(), n, "blank token sends no request");
        }
    }

    #[test]
    fn i2_client_build_is_unreachable() {
        assert_eq!(
            integrity_result(IntegrityOutcome::ClientBuild),
            json!({"code": null, "body": null, "reason": "unreachable"})
        );
    }

    #[test]
    fn i3_refused_is_unreachable() {
        assert_eq!(
            integrity_result(IntegrityOutcome::Send { timeout: false }),
            json!({"code": null, "body": null, "reason": "unreachable"})
        );
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", l.local_addr().unwrap());
        drop(l);
        let _g = env_lock();
        let v = call(&base, "t-integrity");
        assert_eq!(v, json!({"code": null, "body": null, "reason": "unreachable"}));
    }

    #[test]
    fn i4_send_timeout() {
        assert_eq!(
            integrity_result(IntegrityOutcome::Send { timeout: true }),
            json!({"code": null, "body": null, "reason": "timeout"})
        );
        let base = serve_hang();
        let _g = env_lock();
        let t0 = std::time::Instant::now();
        let v = call(&base, "t-integrity");
        assert_eq!(v, json!({"code": null, "body": null, "reason": "timeout"}));
        let elapsed = t0.elapsed();
        assert!(elapsed >= std::time::Duration::from_secs(4), "send timeout waited {elapsed:?}");
        assert!(elapsed < std::time::Duration::from_secs(8), "send timeout returned {elapsed:?}");
    }

    #[test]
    fn i5_unauthorized() {
        let _g = env_lock();
        let (base, log) = serve(401, "{\"detail\":\"Invalid token\"}");
        let v = call(&base, "t-integrity");
        assert_eq!(v, json!({"code": 401, "body": null, "reason": "unauthorized"}));
        assert!(!v.to_string().contains("Invalid token"), "401 body is not returned");
        let got = log.lock().unwrap().clone();
        assert_eq!(got, vec!["GET /telemetry/mystique/ingest HTTP/1.1".to_string()]);
    }

    #[test]
    fn i6_body_read_timeout() {
        assert_eq!(
            integrity_result(IntegrityOutcome::BodyRead { timeout: true }),
            json!({"code": null, "body": null, "reason": "timeout"})
        );
        assert_eq!(
            integrity_result(IntegrityOutcome::BodyRead { timeout: false }),
            json!({"code": 200, "body": null, "reason": "bad_json"})
        );
        let base = serve_stall_body();
        let _g = env_lock();
        let t0 = std::time::Instant::now();
        let v = call(&base, "t-integrity");
        assert_eq!(v, json!({"code": null, "body": null, "reason": "timeout"}));
        let elapsed = t0.elapsed();
        assert!(elapsed >= std::time::Duration::from_secs(4), "body timeout waited {elapsed:?}");
        assert!(elapsed < std::time::Duration::from_secs(8), "body timeout returned {elapsed:?}");
    }

    #[test]
    fn i7_not_found() {
        let _g = env_lock();
        let (base, _) = serve(404, "{\"detail\":\"Not Found\"}");
        let v = call(&base, "t-integrity");
        assert_eq!(v, json!({"code": 404, "body": null, "reason": "not_found"}));
        assert!(!v.to_string().contains("Not Found"));
    }

    #[test]
    fn i8_http_error() {
        let _g = env_lock();
        for (code, body) in [(201u16, ""), (204, ""), (500, ""), (502, "x"), (503, "<!DOCTYPE html><html><body>unavailable</body></html>")] {
            let (base, _) = serve(code, body);
            let v = call(&base, "t-integrity");
            assert_eq!(v["code"], code);
            assert_eq!(v["body"], json!(null));
            assert_eq!(v["reason"], "http_error");
            assert!(!v.to_string().contains("DOCTYPE"), "http_error does not return the body");
        }
    }

    #[test]
    fn i9_bad_json() {
        let _g = env_lock();
        let (base, _) = serve(200, "{\"boot_t\":");
        let v = call(&base, "t-integrity");
        assert_eq!(v, json!({"code": 200, "body": null, "reason": "bad_json"}));
    }

    #[test]
    fn i10_bad_payload() {
        assert_eq!(
            integrity_result(IntegrityOutcome::Json(json!([]))),
            json!({"code": 200, "body": null, "reason": "bad_payload"})
        );
        assert_eq!(
            integrity_result(IntegrityOutcome::Json(json!({"uptime_s": "12"}))),
            json!({"code": 200, "body": null, "reason": "bad_payload"})
        );
        assert_eq!(
            integrity_result(IntegrityOutcome::Json(json!({"uptime_s": null}))),
            json!({"code": 200, "body": null, "reason": "bad_payload"})
        );
        let _g = env_lock();
        let (base, _) = serve(200, "{\"boot_t\":1}");
        let v = call(&base, "t-integrity");
        assert_eq!(v, json!({"code": 200, "body": null, "reason": "bad_payload"}));
    }

    #[test]
    fn i11_ok_body_passed_through() {
        let raw = "{\"uptime_s\":42,\"note\":\"RAW_SHOULD_NOT_SHOW\",\"coarse_hold\":null}";
        let parsed: serde_json::Value = serde_json::from_str(raw).unwrap();
        assert!(parse_ingest_health_body(&parsed).is_err(), "strict parser still rejects a partial body");
        assert_eq!(
            integrity_result(IntegrityOutcome::Json(parsed.clone())),
            json!({"code": 200, "body": parsed, "reason": null})
        );
        let _g = env_lock();
        let (base, log) = serve(200, raw);
        let v = call(&base, "t-integrity");
        assert_eq!(v["code"], 200);
        assert_eq!(v["reason"], json!(null));
        assert_eq!(v["body"]["uptime_s"], 42);
        assert_eq!(v["body"]["note"], "RAW_SHOULD_NOT_SHOW");
        assert!(v["body"]["coarse_hold"].is_null());
        assert_eq!(v.as_object().unwrap().len(), 3);
        assert_eq!(log.lock().unwrap().clone(), vec!["GET /telemetry/mystique/ingest HTTP/1.1".to_string()]);
    }
}

#[cfg(test)]
mod state_persist_tests {
    // v1.82: GET /state/persist. Dummy token t-statepersist only. Never remove_var (B1).
    // Listener delays are std::thread::sleep (tokio has no time feature). The two F9 tests
    // start their timer after env_lock(), inside block_on, immediately before the await.
    use super::*;
    use serde_json::json;
    use std::io::{Read, Write};
    use std::sync::{Arc, Mutex};

    const TOKEN: &str = "t-statepersist";
    const OK_BODY: &str = concat!(
        r#"{"enabled":true,"interval_s":60.0,"writes_ok":1234,"writes_failed":0,"#,
        r#""skipped_unchanged":0,"bytes_last":12300,"bytes_total":4100000,"#,
        r#""last_write_t":1795984403.3378448,"last_write_age_s":42,"last_error":null,"#,
        r#""last_error_t":null,"extra":"drop-me"}"#
    );
    const HOSTILE_ERROR: &str =
        "OSError: [Errno 28] No space left on device: '/var/lib/magneto-api/state.json'";

    type Log = Arc<Mutex<Vec<(String, bool)>>>;

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    fn serve(code: u16, body: &str) -> (String, Log) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log: Log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let mut buf = Vec::new();
                let mut b = [0u8; 2048];
                while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                    match s.read(&mut b) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => buf.extend_from_slice(&b[..n]),
                    }
                }
                let req = String::from_utf8_lossy(&buf).to_string();
                let line = req.lines().next().unwrap_or("").to_string();
                let auth = req.lines().any(|h| h.to_ascii_lowercase().starts_with("authorization:"));
                lg.lock().unwrap().push((line, auth));
                let _ = write!(
                    s,
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (format!("http://{addr}"), log)
    }

    /// Valid ok body after `delay`. `headers_first` writes the status line immediately and the
    /// body only after the delay (stall). Otherwise the whole response waits (slow).
    fn serve_delayed(delay: std::time::Duration, headers_first: bool, body: &str) -> String {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let mut buf = Vec::new();
                let mut b = [0u8; 2048];
                while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                    match s.read(&mut b) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => buf.extend_from_slice(&b[..n]),
                    }
                }
                let bytes = body.as_bytes().to_vec();
                let header = format!(
                    "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
                    bytes.len()
                );
                if headers_first {
                    let _ = s.write_all(header.as_bytes());
                    let _ = s.flush();
                    std::thread::sleep(delay);
                    let _ = s.write_all(&bytes);
                } else {
                    std::thread::sleep(delay);
                    let _ = s.write_all(header.as_bytes());
                    let _ = s.write_all(&bytes);
                }
                let _ = s.flush();
                break;
            }
        });
        format!("http://{addr}")
    }

    /// Lock, set the two env names, build the runtime, then time only the await.
    fn timed_call(base: &str) -> (serde_json::Value, std::time::Duration) {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        std::env::set_var("MAGNETO_API_TOKEN", TOKEN);
        let rt = rt();
        rt.block_on(async {
            let t0 = std::time::Instant::now();
            let v = fetch_state_persist().await.expect("command returns Ok");
            (v, t0.elapsed())
        })
    }

    fn call(base: &str) -> serde_json::Value {
        timed_call(base).0
    }

    fn assert_timeout_window(elapsed: std::time::Duration) {
        assert!(
            elapsed >= std::time::Duration::from_millis(4500),
            "elapsed {elapsed:?} is under 4.5 s"
        );
        assert!(
            elapsed < std::time::Duration::from_secs(6),
            "elapsed {elapsed:?} is not under 6 s"
        );
    }

    fn hostile_body() -> String {
        let mut body = serde_json::from_str::<serde_json::Value>(OK_BODY).unwrap();
        let obj = body.as_object_mut().unwrap();
        obj.insert("last_error".into(), json!(HOSTILE_ERROR));
        obj.insert("last_error_t".into(), json!(1795984403.3434775));
        obj.insert("writes_failed".into(), json!(1));
        obj.insert("path".into(), json!("/var/lib/magneto-api/state.json"));
        body.to_string()
    }

    #[test]
    fn e2e_one_get_on_the_route() {
        let (base, log) = serve(200, OK_BODY);
        let v = call(&base);
        assert_eq!(v["code"], 200);
        assert_eq!(v["reason"], json!(null));
        let got = log.lock().unwrap().clone();
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].0, "GET /state/persist HTTP/1.1");
        assert!(got[0].1, "authorization header present");
    }

    #[test]
    fn e2e_ok_passes_the_11_keys_only() {
        let (base, _) = serve(200, OK_BODY);
        let v = call(&base);
        let parsed: serde_json::Value = serde_json::from_str(OK_BODY).unwrap();
        let want = state_persist_pick(parsed.as_object().unwrap());
        assert_eq!(v["code"], 200);
        assert_eq!(v["reason"], json!(null));
        assert_eq!(v["body"], want);
        let body = v["body"].as_object().unwrap();
        assert_eq!(body.len(), 11);
        assert!(!body.contains_key("extra"));
        assert!(!body.contains_key("path"));
        assert_eq!(body["writes_ok"], json!(1234));
        assert_eq!(body["last_error"], json!(null));
        assert!(!v.to_string().contains("drop-me"));
    }

    #[test]
    fn e2e_hostile_last_error_is_category_only() {
        let raw = hostile_body();
        let (base, _) = serve(200, &raw);
        let v = call(&base);
        let text = v.to_string();
        assert!(!text.contains('/'), "slash leaked: {text}");
        assert!(!text.contains("Errno"), "Errno leaked: {text}");
        assert!(!text.contains("state.json"), "state.json leaked: {text}");
        assert!(!text.contains("path"), "path leaked: {text}");
        assert_eq!(v["body"]["last_error"], json!("other"));
        assert_eq!(v["code"], 200);
        assert_eq!(v["reason"], json!(null));
        assert!(!v["body"].as_object().unwrap().contains_key("path"));
        assert!(!v["body"].as_object().unwrap().contains_key("extra"));

        let picked = |err: serde_json::Value| {
            let body = json!({ "last_error": err });
            state_persist_result(StatePersistOutcome::Json(body))["body"]["last_error"].clone()
        };
        assert_eq!(picked(json!("PermissionError")), json!("permission"));
        assert_eq!(picked(json!("FileNotFoundError")), json!("missing"));
        assert_eq!(picked(json!("NotADirectoryError")), json!("notdir"));
        assert_eq!(picked(json!("IsADirectoryError")), json!("notdir"));
        assert_eq!(picked(json!("OSError")), json!("os"));
        for id in ["permission", "missing", "notdir", "os", "other"] {
            assert_eq!(picked(json!(id)), json!(id), "{id} passes through");
        }
        assert_eq!(picked(json!("")), json!("other"));
        assert_eq!(picked(json!(HOSTILE_ERROR)), json!("other"));
        assert_eq!(picked(json!(null)), json!(null));
        assert_eq!(picked(json!(1)), json!(false));
        assert_eq!(picked(json!(true)), json!(false));
        assert_eq!(picked(json!(false)), json!(false));
    }

    #[test]
    fn e2e_missing_key_stays_missing_and_wrong_kind_is_false() {
        let raw = r#"{"enabled":true,"interval_s":"60","writes_ok":false,"writes_failed":0,"skipped_unchanged":0,"bytes_last":null,"bytes_total":0,"last_write_t":null,"last_write_age_s":null,"last_error":null}"#;
        let (base, _) = serve(200, raw);
        let v = call(&base);
        let body = v["body"].as_object().unwrap();
        assert_eq!(v["code"], 200);
        assert_eq!(v["reason"], json!(null));
        assert!(!body.contains_key("last_error_t"), "missing key stays missing");
        assert_eq!(body.len(), 10);
        assert_eq!(body["writes_ok"], json!(false), "wrong kind false stays false");
        assert_eq!(body["interval_s"], json!("60"));
        assert_eq!(body["enabled"], json!(true));
    }

    #[test]
    fn e2e_codes_401_404_500_503_reason_only() {
        let cases = [
            (401u16, r#"{"detail":"Invalid token"}"#, "unauthorized"),
            (404, r#"{"detail":"Not Found"}"#, "not_found"),
            (500, r#"{"detail":"error"}"#, "http_error"),
            (503, r#"{"detail":"unavailable"}"#, "http_error"),
        ];
        for (code, raw, reason) in cases {
            let (base, _) = serve(code, raw);
            let v = call(&base);
            assert_eq!(v["code"], code, "{code}");
            assert_eq!(v["body"], json!(null), "{code}");
            assert_eq!(v["reason"], reason, "{code}");
            let text = v.to_string();
            assert!(!text.contains("Invalid"), "{text}");
            assert!(!text.contains("Not Found"), "{text}");
            assert!(!text.contains("detail"), "{text}");
            assert!(!text.contains("unavailable"), "{text}");
        }
    }

    #[test]
    fn e2e_bad_json_and_non_object() {
        let (base, _) = serve(200, "{not json");
        assert_eq!(call(&base), json!({"code": 200, "body": null, "reason": "bad_json"}));
        let (base, _) = serve(200, "[1,2]");
        assert_eq!(call(&base), json!({"code": 200, "body": null, "reason": "bad_payload"}));
        let (base, _) = serve(200, "null");
        assert_eq!(call(&base), json!({"code": 200, "body": null, "reason": "bad_payload"}));
        assert_eq!(
            state_persist_result(StatePersistOutcome::Json(json!("hi"))),
            json!({"code": 200, "body": null, "reason": "bad_payload"})
        );
        assert_eq!(
            state_persist_result(StatePersistOutcome::BodyRead { timeout: false }),
            json!({"code": 200, "body": null, "reason": "bad_json"})
        );
    }

    #[test]
    fn e2e_refused_is_unreachable() {
        assert_eq!(
            state_persist_result(StatePersistOutcome::Send { timeout: false }),
            json!({"code": null, "body": null, "reason": "unreachable"})
        );
        assert_eq!(
            state_persist_result(StatePersistOutcome::ClientBuild),
            json!({"code": null, "body": null, "reason": "unreachable"})
        );
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", l.local_addr().unwrap());
        drop(l);
        let v = call(&base);
        assert_eq!(v, json!({"code": null, "body": null, "reason": "unreachable"}));
    }

    #[test]
    fn e2e_slow_valid_body_is_timeout() {
        let base = serve_delayed(std::time::Duration::from_secs(6), false, OK_BODY);
        let (v, elapsed) = timed_call(&base);
        assert_eq!(v, json!({"code": null, "body": null, "reason": "timeout"}));
        assert_timeout_window(elapsed);
    }

    #[test]
    fn e2e_stalled_body_is_timeout() {
        let base = serve_delayed(std::time::Duration::from_secs(6), true, OK_BODY);
        let (v, elapsed) = timed_call(&base);
        assert_eq!(v, json!({"code": null, "body": null, "reason": "timeout"}));
        assert_timeout_window(elapsed);
    }

    #[test]
    fn token_empty_sends_nothing() {
        let _g = env_lock();
        let (base, log) = serve(200, OK_BODY);
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        for blank in ["", "   ", "\t"] {
            std::env::set_var("MAGNETO_API_TOKEN", blank);
            assert_eq!(std::env::var("MAGNETO_API_TOKEN").as_deref(), Ok(blank));
            let n = log.lock().unwrap().len();
            let v = rt().block_on(async { fetch_state_persist().await.expect("command returns Ok") });
            assert_eq!(v, json!({"code": null, "body": null, "reason": "token_unset"}));
            std::thread::sleep(std::time::Duration::from_millis(150));
            assert_eq!(log.lock().unwrap().len(), n, "blank token sends no request");
            assert_eq!(std::env::var("MAGNETO_API_TOKEN").as_deref(), Ok(blank));
        }
        std::env::set_var("MAGNETO_API_TOKEN", TOKEN);
    }
}

#[cfg(test)]
mod midnights_tests {
    // v1.85: GET /telemetry/mystique/energy/midnights?days=31. Dummy token t-midnights only. Never remove_var.
    // Loopback listeners only. Listener delays are std::thread::sleep (tokio has no time feature). The two timeout
    // tests start their timer after env_lock(), inside block_on, immediately before the await (v1.82 M-1).
    use super::*;
    use serde_json::json;
    use std::io::{Read, Write};
    use std::sync::{Arc, Mutex};

    const TOKEN: &str = "t-midnights";
    const OK: &str = include_str!("../../scripts/fixtures/midnights-bodies/ok.json");
    const FRESH: &str = include_str!("../../scripts/fixtures/midnights-bodies/fresh.json");
    const EMPTY: &str = include_str!("../../scripts/fixtures/midnights-bodies/empty-window.json");
    const PLANTED: [&str; 6] = ["<img", "<script", "/var/lib", "midnights.db", "onerror", "drop-me"];

    type Log = Arc<Mutex<Vec<(String, bool)>>>;

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    fn read_head(s: &mut std::net::TcpStream) -> String {
        let mut buf = Vec::new();
        let mut b = [0u8; 2048];
        while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
            match s.read(&mut b) {
                Ok(0) | Err(_) => break,
                Ok(n) => buf.extend_from_slice(&b[..n]),
            }
        }
        String::from_utf8_lossy(&buf).to_string()
    }

    fn serve(code: u16, body: &str) -> (String, Log) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log: Log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                let auth = req.lines().any(|h| h.to_ascii_lowercase() == format!("authorization: bearer {TOKEN}"));
                lg.lock().unwrap().push((line, auth));
                let _ = write!(
                    s,
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (format!("http://{addr}"), log)
    }

    /// `code` with `body` after `delay`. `headers_first` writes the head at once and the body only after the delay
    /// (stall). Otherwise the whole response waits (slow).
    fn serve_delayed(code: u16, delay: std::time::Duration, headers_first: bool, body: &str) -> String {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let _ = read_head(&mut s);
                let bytes = body.as_bytes().to_vec();
                let header = format!(
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
                    bytes.len()
                );
                if headers_first {
                    let _ = s.write_all(header.as_bytes());
                    let _ = s.flush();
                    std::thread::sleep(delay);
                    let _ = s.write_all(&bytes);
                } else {
                    std::thread::sleep(delay);
                    let _ = s.write_all(header.as_bytes());
                    let _ = s.write_all(&bytes);
                }
                let _ = s.flush();
                break;
            }
        });
        format!("http://{addr}")
    }

    fn timed_call(base: &str) -> (serde_json::Value, std::time::Duration) {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        std::env::set_var("MAGNETO_API_TOKEN", TOKEN);
        let rt = rt();
        rt.block_on(async {
            let t0 = std::time::Instant::now();
            let v = fetch_midnights().await.expect("command returns Ok");
            (v, t0.elapsed())
        })
    }

    fn call(base: &str) -> serde_json::Value {
        timed_call(base).0
    }

    fn assert_timeout_window(elapsed: std::time::Duration) {
        assert!(elapsed >= std::time::Duration::from_millis(4500), "elapsed {elapsed:?} is under 4.5 s");
        assert!(elapsed < std::time::Duration::from_secs(6), "elapsed {elapsed:?} is not under 6 s");
    }

    fn assert_no_planted(v: &serde_json::Value) {
        let text = v.to_string();
        for p in PLANTED {
            assert!(!text.contains(p), "{p} leaked: {text}");
        }
    }

    /// The consumed shape: 7 top keys, stored 3, every row 5, totals 3.
    fn assert_consumed_shape(body: &serde_json::Value) {
        let top = body.as_object().unwrap();
        let mut keys: Vec<&str> = top.keys().map(|k| k.as_str()).collect();
        keys.sort_unstable();
        assert_eq!(keys, ["as_of", "days", "days_requested", "schema_version", "stored", "today", "totals"]);
        assert_eq!(top["stored"].as_object().unwrap().len(), 3);
        assert!(!top["stored"].as_object().unwrap().contains_key("retention_days"));
        assert_eq!(top["totals"].as_object().unwrap().len(), 3);
        for r in top["days"].as_array().unwrap() {
            assert_eq!(r.as_object().unwrap().len(), 5);
        }
    }

    fn hostile_body() -> String {
        let mut b: serde_json::Value = serde_json::from_str(OK).unwrap();
        let o = b.as_object_mut().unwrap();
        o.insert("source".into(), json!("<img src=x onerror=alert(1)>"));
        o.insert("tz".into(), json!("/var/lib/magneto-api/midnights.db"));
        o.insert("path".into(), json!("/var/lib/magneto-api/midnights.db"));
        o.insert("extra".into(), json!("drop-me"));
        o.get_mut("stored").unwrap().as_object_mut().unwrap().insert("retention_days".into(), json!("<script>alert(1)</script>"));
        o.get_mut("totals").unwrap().as_object_mut().unwrap().insert("note".into(), json!("<script>x</script>"));
        o.get_mut("days").unwrap().as_array_mut().unwrap()[30].as_object_mut().unwrap().insert("src".into(), json!("/var/lib/x"));
        b.to_string()
    }

    #[test]
    fn e2e_one_get_on_the_fixed_path() {
        let (base, log) = serve(200, OK);
        let v = call(&base);
        assert_eq!(v["code"], 200);
        assert_eq!(v["reason"], json!(null));
        let got = log.lock().unwrap().clone();
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].0, "GET /telemetry/mystique/energy/midnights?days=31 HTTP/1.1");
        assert!(got[0].1, "the dummy bearer token was sent");
    }

    #[test]
    fn e2e_ok_fresh_empty_pass_the_consumed_keys_only() {
        for (name, raw, present) in [("ok", OK, 29), ("fresh", FRESH, 1), ("empty", EMPTY, 0)] {
            let (base, _) = serve(200, raw);
            let v = call(&base);
            assert_eq!(v["code"], 200, "{name}");
            assert_eq!(v["reason"], json!(null), "{name}");
            assert_consumed_shape(&v["body"]);
            assert_eq!(v["body"]["days"].as_array().unwrap().len(), 31, "{name}");
            assert_eq!(v["body"]["totals"]["present"], json!(present), "{name}");
            let text = v.to_string();
            assert!(!text.contains("Europe/Lisbon"), "{name}: tz dropped");
            assert!(!text.contains("magneto-api Lisbon-midnight"), "{name}: source dropped");
            assert!(!text.contains("as_of_t"), "{name}: as_of_t dropped");
            let parsed: serde_json::Value = serde_json::from_str(raw).unwrap();
            assert_eq!(v["body"]["days"], parsed["days"], "{name}: rows unchanged");
        }
    }

    #[test]
    fn e2e_hostile_extras_dropped() {
        let (base, _) = serve(200, &hostile_body());
        let v = call(&base);
        assert_eq!(v["code"], 200);
        assert_eq!(v["reason"], json!(null));
        assert_consumed_shape(&v["body"]);
        assert_no_planted(&v);
        assert!(!v.to_string().contains('/'), "no slash survives: {v}");
    }

    #[test]
    fn e2e_wait_and_tz_503_are_reason_ids_only() {
        let cases = [
            (r#"{"detail":"no energy snapshots yet"}"#, "wait"),
            (r#"{"detail":"timezone unavailable"}"#, "tz"),
            (r#"{"detail":"unavailable"}"#, "http_error"),
            (r#"{"detail":"no energy snapshots yet "}"#, "http_error"),
            (r#"{"detail":["no energy snapshots yet"]}"#, "http_error"),
            ("Service Unavailable", "http_error"),
            ("", "http_error"),
        ];
        for (raw, reason) in cases {
            let (base, _) = serve(503, raw);
            let v = call(&base);
            assert_eq!(v, json!({"code": 503, "body": null, "reason": reason}), "{raw}");
            let text = v.to_string();
            assert!(!text.contains("snapshots") && !text.contains("timezone") && !text.contains("detail"), "{text}");
        }
    }

    #[test]
    fn e2e_codes_reason_only() {
        let cases = [
            (401u16, r#"{"detail":"Invalid token"}"#, "unauthorized"),
            (404, r#"{"detail":"Not Found"}"#, "not_found"),
            (422, r#"{"detail":[{"msg":"Input should be less than or equal to 400"}]}"#, "http_error"),
            (500, r#"{"detail":"MAGNETO_API_TOKEN is not configured"}"#, "http_error"),
            (502, "Bad Gateway", "http_error"),
            (504, "Gateway Timeout", "http_error"),
        ];
        for (code, raw, reason) in cases {
            let (base, _) = serve(code, raw);
            let v = call(&base);
            assert_eq!(v, json!({"code": code, "body": null, "reason": reason}), "{code}");
            let text = v.to_string();
            for bad in ["Invalid", "Not Found", "detail", "MAGNETO_API_TOKEN", "Gateway", "Input"] {
                assert!(!text.contains(bad), "{code}: {text}");
            }
        }
    }

    #[test]
    fn e2e_bad_json_and_bad_shapes() {
        let (base, _) = serve(200, "{");
        assert_eq!(call(&base), json!({"code": 200, "body": null, "reason": "bad_json"}));
        for raw in [
            "[1,2]",
            "null",
            "\"<script>\"",
            r#"{"schema_version":1,"stored":"<script>"}"#,
            r#"{"schema_version":1,"days":"<img>"}"#,
            r#"{"schema_version":1,"days":["<img src=x>"]}"#,
            r#"{"schema_version":1,"totals":[1]}"#,
        ] {
            let (base, _) = serve(200, raw);
            assert_eq!(call(&base), json!({"code": 200, "body": null, "reason": "bad_payload"}), "{raw}");
        }
        let mut big: serde_json::Value = serde_json::from_str(OK).unwrap();
        let row = big["days"][0].clone();
        big["days"] = serde_json::Value::Array(vec![row; 401]);
        assert_eq!(
            midnights_result(MidnightsOutcome::Json(big)),
            json!({"code": 200, "body": null, "reason": "bad_payload"})
        );
        // A missing key stays missing and a wrong kind passes as is: the card's normalizeMidnights rejects both.
        let (base, _) = serve(200, r#"{"schema_version":"1","today":7,"extra":"drop-me"}"#);
        let v = call(&base);
        assert_eq!(v, json!({"code": 200, "body": {"schema_version": "1", "today": 7}, "reason": null}));
        assert_eq!(
            midnights_result(MidnightsOutcome::BodyRead { timeout: false }),
            json!({"code": 200, "body": null, "reason": "bad_json"})
        );
    }

    #[test]
    fn e2e_down_is_unreachable() {
        assert_eq!(
            midnights_result(MidnightsOutcome::Send { timeout: false }),
            json!({"code": null, "body": null, "reason": "unreachable"})
        );
        assert_eq!(
            midnights_result(MidnightsOutcome::ClientBuild),
            json!({"code": null, "body": null, "reason": "unreachable"})
        );
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", l.local_addr().unwrap());
        drop(l);
        assert_eq!(call(&base), json!({"code": null, "body": null, "reason": "unreachable"}));
    }

    #[test]
    fn e2e_slow_valid_body_is_timeout() {
        let base = serve_delayed(200, std::time::Duration::from_secs(6), false, OK);
        let (v, elapsed) = timed_call(&base);
        assert_eq!(v, json!({"code": null, "body": null, "reason": "timeout"}));
        assert_timeout_window(elapsed);
    }

    #[test]
    fn e2e_stalled_body_is_timeout() {
        let base = serve_delayed(200, std::time::Duration::from_secs(6), true, OK);
        let (v, elapsed) = timed_call(&base);
        assert_eq!(v, json!({"code": null, "body": null, "reason": "timeout"}));
        assert_timeout_window(elapsed);
    }

    #[test]
    fn e2e_stalled_503_detail_is_http_error() {
        let base = serve_delayed(503, std::time::Duration::from_secs(6), true, r#"{"detail":"no energy snapshots yet"}"#);
        let (v, elapsed) = timed_call(&base);
        assert_eq!(v, json!({"code": 503, "body": null, "reason": "http_error"}));
        assert_timeout_window(elapsed);
    }

    #[test]
    fn pick_equals_the_web_pick() {
        // scripts/fixtures/midnights-golden.json: raw bodies and web pickMidnights output (magneto-web b1a53858).
        let g: serde_json::Value = serde_json::from_str(include_str!("../../scripts/fixtures/midnights-golden.json")).unwrap();
        for name in ["ok", "fresh", "empty", "hostile"] {
            let got = midnights_result(MidnightsOutcome::Json(g["raw"][name].clone()));
            assert_eq!(got["reason"], json!(null), "{name}");
            assert_eq!(got["body"], g["picks"][name], "{name}: Rust pick differs from the web pick");
        }
        assert_no_planted(&midnights_result(MidnightsOutcome::Json(g["raw"]["hostile"].clone())));
    }

    #[test]
    fn token_empty_sends_nothing() {
        let _g = env_lock();
        let (base, log) = serve(200, OK);
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        for blank in ["", "   ", "\t"] {
            std::env::set_var("MAGNETO_API_TOKEN", blank);
            let n = log.lock().unwrap().len();
            let v = rt().block_on(async { fetch_midnights().await.expect("command returns Ok") });
            assert_eq!(v, json!({"code": null, "body": null, "reason": "token_unset"}));
            std::thread::sleep(std::time::Duration::from_millis(150));
            assert_eq!(log.lock().unwrap().len(), n, "blank token sends no request");
        }
        std::env::set_var("MAGNETO_API_TOKEN", TOKEN);
    }
}

#[cfg(test)]
mod energy_window_tests {
    use super::*;
    use serde::Deserialize;
    use serde_json::json;
    use std::io::{ErrorKind, Read, Write};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    const TOKEN: &str = "t-energy-window";
    const OK: &str = include_str!("../../scripts/fixtures/energy-window-bodies/ok-last-month.json");
    const START: &str = "2026-11-01";
    const END: &str = "2026-11-30";

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    fn read_head(s: &mut std::net::TcpStream) -> String {
        let mut buf = Vec::new();
        let mut b = [0u8; 2048];
        let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
        while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
            match s.read(&mut b) {
                Ok(0) | Err(_) => break,
                Ok(n) => buf.extend_from_slice(&b[..n]),
            }
        }
        String::from_utf8_lossy(&buf).to_string()
    }

    fn env(base: &str) {
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        std::env::set_var("MAGNETO_API_TOKEN", TOKEN);
    }

    fn call(rt: &tokio::runtime::Runtime, start: &str, end: &str, seq: u64) -> serde_json::Value {
        rt.block_on(async { fetch_energy_window(start.into(), end.into(), seq).await.expect("Ok") })
    }

    fn serve(code: u16, body: &str) -> (String, Arc<Mutex<Vec<(String, bool)>>>) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                let auth = req.lines().any(|h| h.to_ascii_lowercase() == format!("authorization: bearer {TOKEN}"));
                lg.lock().unwrap().push((line, auth));
                let _ = write!(
                    s,
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (format!("http://{addr}"), log)
    }

    /// First connection waits `delay` before finishing. `headers` delays the status line; otherwise the
    /// status line is written at once and the body waits. Records whether the client closed early.
    fn serve_slow(delay: Duration, headers: bool, body: &str) -> (String, Arc<Mutex<Vec<String>>>) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            let mut n = 0u32;
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                n += 1;
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                lg.lock().unwrap().push(format!("accept {n} {line}"));
                if n == 1 {
                    let t0 = Instant::now();
                    let _ = s.set_read_timeout(Some(Duration::from_millis(40)));
                    if !headers {
                        let _ = write!(
                            s,
                            "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
                            body.len()
                        );
                        let _ = s.flush();
                    }
                    let mut closed = false;
                    while t0.elapsed() < delay {
                        let mut b = [0u8; 8];
                        match s.read(&mut b) {
                            Ok(0) => {
                                closed = true;
                                break;
                            }
                            Err(e) if e.kind() == ErrorKind::WouldBlock || e.kind() == ErrorKind::TimedOut => {}
                            Err(_) => {
                                closed = true;
                                break;
                            }
                            Ok(_) => {}
                        }
                    }
                    lg.lock().unwrap().push(format!("first closed={closed} ms={}", t0.elapsed().as_millis()));
                    if !closed {
                        if headers {
                            let _ = write!(
                                s,
                                "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                                body.len()
                            );
                        } else {
                            let _ = s.write_all(body.as_bytes());
                        }
                    }
                } else {
                    let _ = write!(
                        s,
                        "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                        body.len()
                    );
                }
            }
        });
        (format!("http://{addr}"), log)
    }

    #[test]
    fn validate_matches_web_matrix() {
        let raw: serde_json::Value = serde_json::from_str(include_str!("../../scripts/fixtures/energy-window-bodies/parse-window-matrix.json")).unwrap();
        let rows = raw["rows"].as_array().unwrap();
        assert_eq!(rows.len(), 448);
        for row in rows {
            let start = row["start"].as_str().unwrap();
            let end = row["end"].as_str().unwrap();
            let got = ew_validate(start, end);
            if row["ok"] == true {
                assert!(got.is_ok(), "{start}..{end}");
            } else {
                assert_eq!(got.err(), Some(row["reason"].as_str().unwrap()), "{start}..{end}");
            }
        }
    }

    #[test]
    fn validate_rejects_non_route_shapes() {
        assert_eq!(ew_days(1970, 1, 1), 0, "unix epoch");
        assert_eq!(ew_inclusive("2020-01-01", "2020-01-01"), Some(1));
        assert_eq!(ew_inclusive("2020-02-28", "2020-03-01"), Some(3));
        assert_eq!(ew_inclusive("2021-02-28", "2021-03-01"), Some(2));
        for s in ["", " ", "2026-11-01\n", "٢٠٢٦-١١-٠١", "２０２６-11-01", "2026-1-01", "2026-02-30", "0000-01-01"] {
            assert_eq!(ew_validate(s, "2026-11-30"), Err("bad date"), "{s:?}");
        }
        assert_eq!(ew_validate("0001-01-01", "0001-01-02"), Err("date out of bounds"));
        assert_eq!(ew_validate("0099-12-31", "0099-12-31"), Err("date out of bounds"));
        assert_eq!(ew_validate("2026-02-02", "2026-02-01"), Err("end before start"));
        assert!(ew_validate("2020-01-01", "2021-02-03").is_ok(), "400 days");
        assert_eq!(ew_validate("2020-01-01", "2021-02-04"), Err("period too long"));
    }

    #[test]
    fn request_line_is_start_end_only() {
        let _g = env_lock();
        let (base, log) = serve(200, OK);
        env(&base);
        let v = call(&rt(), START, END, 1);
        assert_eq!(v["code"], 200);
        assert_eq!(v["reason"], json!(null));
        let got = log.lock().unwrap().clone();
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].0, "GET /telemetry/mystique/energy/window?start=2026-11-01&end=2026-11-30 HTTP/1.1");
        assert!(got[0].1, "bearer present");
    }

    #[test]
    fn invalid_range_never_sends() {
        let _g = env_lock();
        let (base, log) = serve(200, OK);
        env(&base);
        let rt = rt();
        for (s, e) in [("2026-02-30", "2026-03-01"), ("2026-02-02", "2026-02-01"), ("2019-12-31", "2020-01-01"), ("not-a-date", "2026-11-30")] {
            let v = call(&rt, s, e, 3);
            assert_eq!(v["reason"], "invalid_range", "{s}..{e}");
        }
        std::thread::sleep(Duration::from_millis(80));
        assert_eq!(log.lock().unwrap().len(), 0, "invalid range sends nothing");
    }

    #[test]
    fn pick_keeps_known_keys_only() {
        let mut b: serde_json::Value = serde_json::from_str(OK).unwrap();
        let o = b.as_object_mut().unwrap();
        o.insert("source".into(), json!("<img src=x onerror=alert(1)>"));
        o.insert("tz".into(), json!("/var/lib/magneto-api/energy.db"));
        o.insert("extra".into(), json!("drop-me"));
        o.insert("reason".into(), json!("constructor"));
        let got = ew_result(EwOutcome::Json(b));
        let text = got.to_string();
        for p in ["<img", "onerror", "/var/lib", "energy.db", "drop-me", "constructor", "extra"] {
            assert!(!text.contains(p), "{p} leaked: {text}");
        }
        assert_eq!(got["body"]["source"], "");
        assert_eq!(got["body"]["tz"], "");
        assert_eq!(got["body"]["reason"], json!(null));
        assert!(got["body"].get("extra").is_none());
    }

    #[test]
    fn status_codes_map_to_reasons() {
        let _g = env_lock();
        let rt = rt();
        for (code, reason) in [(401u16, "unauthorized"), (404, "not_found"), (422, "http_error"), (400, "http_error"), (500, "http_error")] {
            let (base, _) = serve(code, r#"{"detail":"<script>nope</script>"}"#);
            env(&base);
            let v = call(&rt, START, END, 4);
            assert_eq!(v["code"], code, "{code}");
            assert_eq!(v["reason"], reason, "{code}");
            assert_eq!(v["body"], json!(null));
        }
    }

    #[test]
    fn detail_is_never_returned() {
        let _g = env_lock();
        let (base, _) = serve(422, r#"{"detail":"<img src=x onerror=alert(1)> hostile"}"#);
        env(&base);
        let v = call(&rt(), START, END, 5);
        let text = v.to_string();
        assert_eq!(v, json!({"code": 422, "body": null, "reason": "http_error"}));
        assert!(!text.contains("hostile") && !text.contains("<img") && !text.contains("detail"));
    }

    #[test]
    fn five_o_three_details() {
        let _g = env_lock();
        let rt = rt();
        for (raw, reason) in [
            (r#"{"detail":"no energy snapshots yet"}"#, "wait"),
            (r#"{"detail":"timezone unavailable"}"#, "tz"),
            (r#"{"detail":"<script>x</script>"}"#, "http_error"),
        ] {
            let (base, _) = serve(503, raw);
            env(&base);
            let v = call(&rt, START, END, 6);
            assert_eq!(v, json!({"code": 503, "body": null, "reason": reason}), "{raw}");
            assert!(!v.to_string().contains("script") && !v.to_string().contains("detail"));
        }
    }

    #[test]
    fn timeout_and_unreachable() {
        let _g = env_lock();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", l.local_addr().unwrap());
        drop(l);
        env(&base);
        assert_eq!(call(&rt(), START, END, 7)["reason"], "unreachable");
        let (slow, _) = serve_slow(Duration::from_secs(6), true, OK);
        env(&slow);
        let rt = rt();
        let (v, elapsed) = rt.block_on(async {
            let t0 = Instant::now();
            let v = fetch_energy_window(START.into(), END.into(), 8).await.unwrap();
            (v, t0.elapsed())
        });
        assert_eq!(v["reason"], "timeout");
        assert!(elapsed >= Duration::from_millis(4500) && elapsed < Duration::from_secs(8), "{elapsed:?}");
    }

    #[test]
    fn bad_json_and_bad_payload() {
        let _g = env_lock();
        let rt = rt();
        let (base, _) = serve(200, "{");
        env(&base);
        assert_eq!(call(&rt, START, END, 9), json!({"code": 200, "body": null, "reason": "bad_json"}));
        for raw in ["[1,2]", "null", r#"{"schema_version":1}"#] {
            let (base, _) = serve(200, raw);
            env(&base);
            assert_eq!(call(&rt, START, END, 10)["reason"], "bad_payload", "{raw}");
        }
    }

    #[test]
    fn token_unset_sends_nothing() {
        let _g = env_lock();
        let (base, log) = serve(200, OK);
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        let rt = rt();
        for blank in ["", "   "] {
            std::env::set_var("MAGNETO_API_TOKEN", blank);
            let n = log.lock().unwrap().len();
            let v = rt.block_on(async { fetch_energy_window(START.into(), END.into(), 11).await.unwrap() });
            assert_eq!(v["reason"], "token_unset");
            std::thread::sleep(Duration::from_millis(60));
            assert_eq!(log.lock().unwrap().len(), n);
        }
        std::env::set_var("MAGNETO_API_TOKEN", TOKEN);
    }

    #[test]
    fn newer_call_aborts_older() {
        let _g = env_lock();
        let (base, log) = serve_slow(Duration::from_millis(1500), true, OK);
        env(&base);
        let rt = rt();
        let (older, newer) = rt.block_on(async {
            let older = tokio::spawn(fetch_energy_window(START.into(), END.into(), 20));
            tokio::time::sleep(Duration::from_millis(40)).await;
            let newer = fetch_energy_window(START.into(), END.into(), 21).await.unwrap();
            let older = older.await.unwrap().unwrap();
            (older, newer)
        });
        assert_eq!(older["reason"], "superseded");
        assert_eq!(newer["code"], 200, "{newer}");
        let t0 = Instant::now();
        while t0.elapsed() < Duration::from_secs(2) && !log.lock().unwrap().iter().any(|l| l.starts_with("first closed")) {
            std::thread::sleep(Duration::from_millis(20));
        }
        let lines = log.lock().unwrap().clone();
        let closed = lines.iter().find(|l| l.starts_with("first closed")).cloned().unwrap_or_default();
        assert!(closed.contains("closed=true"), "{lines:?}");
        let ms: u128 = closed.split("ms=").nth(1).unwrap_or("9999").parse().unwrap_or(9999);
        assert!(ms < 800, "headers abort took {ms} ms: {lines:?}");
    }

    #[test]
    fn sequential_calls_are_not_superseded() {
        let _g = env_lock();
        let (base, log) = serve(200, OK);
        env(&base);
        let rt = rt();
        let a = call(&rt, START, END, 30);
        let b = call(&rt, START, END, 31);
        assert_eq!(a["reason"], json!(null));
        assert_eq!(b["reason"], json!(null));
        assert_eq!(a["code"], 200);
        assert_eq!(b["code"], 200);
        assert_eq!(log.lock().unwrap().len(), 2);
    }

    #[test]
    fn pick_equals_the_web_pick() {
        let g: serde_json::Value = serde_json::from_str(include_str!("../../scripts/fixtures/energy-window-golden.json")).unwrap();
        let picks = g["picks"].as_object().unwrap();
        assert_eq!(picks.len(), 11);
        for (name, exp) in picks {
            let raw: serde_json::Value = serde_json::from_str(
                &std::fs::read_to_string(format!(
                    "{}/../scripts/fixtures/energy-window-bodies/{name}.json",
                    env!("CARGO_MANIFEST_DIR")
                ))
                .unwrap(),
            )
            .unwrap();
            let got = ew_result(EwOutcome::Json(raw));
            assert_eq!(got["reason"], json!(null), "{name}");
            assert!(json_same(&got["body"], exp), "{name}: rust {got} web {exp}");
        }
    }

    fn json_same(a: &serde_json::Value, b: &serde_json::Value) -> bool {
        match (a, b) {
            (serde_json::Value::Number(x), serde_json::Value::Number(y)) => x.as_f64() == y.as_f64(),
            (serde_json::Value::Array(x), serde_json::Value::Array(y)) => x.len() == y.len() && x.iter().zip(y).all(|(p, q)| json_same(p, q)),
            (serde_json::Value::Object(x), serde_json::Value::Object(y)) => {
                x.len() == y.len() && x.iter().all(|(k, v)| y.get(k).is_some_and(|w| json_same(v, w)))
            }
            _ => a == b,
        }
    }

    #[test]
    fn body_is_read_inside_the_task() {
        let _g = env_lock();
        let (base, log) = serve_slow(Duration::from_millis(1500), false, OK);
        env(&base);
        let rt = rt();
        let (older, newer, elapsed) = rt.block_on(async {
            let older = tokio::spawn(fetch_energy_window(START.into(), END.into(), 40));
            tokio::time::sleep(Duration::from_millis(40)).await;
            let t0 = Instant::now();
            let newer = fetch_energy_window(START.into(), END.into(), 41).await.unwrap();
            let older = older.await.unwrap().unwrap();
            (older, newer, t0.elapsed())
        });
        assert_eq!(older["reason"], "superseded");
        assert_eq!(newer["code"], 200, "{newer}");
        assert!(elapsed < Duration::from_millis(800), "body abort took {elapsed:?}");
        let t0 = Instant::now();
        while t0.elapsed() < Duration::from_secs(2) && !log.lock().unwrap().iter().any(|l| l.contains("closed=")) {
            std::thread::sleep(Duration::from_millis(20));
        }
        let lines = log.lock().unwrap().clone();
        assert!(lines.iter().any(|l| l.contains("closed=true")), "{lines:?}");
    }

    #[test]
    fn seq_rules() {
        let _g = env_lock();
        #[derive(Deserialize)]
        struct SeqOnly {
            seq: u64,
        }
        for n in [1u64, 2, 3] {
            let v: SeqOnly = serde_json::from_str(&format!(r#"{{"seq":{n}}}"#)).unwrap();
            assert_eq!(v.seq, n);
        }
        assert!(serde_json::from_str::<SeqOnly>(r#"{"seq":null}"#).is_err(), "NaN clock would be null");
        assert!(serde_json::from_str::<SeqOnly>(r#"{"seq":-1}"#).is_err());
        assert!(serde_json::from_str::<SeqOnly>(r#"{"seq":-1024}"#).is_err());
        let near = (1u64 << 53) - 1;
        let v: SeqOnly = serde_json::from_str(&format!(r#"{{"seq":{near}}}"#)).unwrap();
        assert_eq!(v.seq, near);

        let (base, log) = serve_slow(Duration::from_millis(800), true, OK);
        env(&base);
        let rt = rt();
        rt.block_on(async {
            let older = tokio::spawn(fetch_energy_window(START.into(), END.into(), 100));
            tokio::time::sleep(Duration::from_millis(50)).await;
            let late = fetch_energy_window(START.into(), END.into(), 50).await.unwrap();
            assert_eq!(late["reason"], "superseded");
            let _ = older.await;
        });
        let accepts = log.lock().unwrap().iter().filter(|l| l.starts_with("accept")).count();
        assert_eq!(accepts, 1, "late older seq sends nothing: {:?}", log.lock().unwrap());

        let (fast, _) = serve(200, OK);
        env(&fast);
        rt.block_on(async {
            for round in 0..50u64 {
                let low = 1000 + round * 2;
                let high = low + 1;
                let (a, b) = tokio::join!(
                    fetch_energy_window(START.into(), END.into(), low),
                    fetch_energy_window(START.into(), END.into(), high),
                );
                assert_ne!(b.unwrap()["reason"], "superseded", "round {round} aborted the higher seq");
                let _ = a;
            }
        });

        let huge = call(&rt, START, END, 9_000_000_000_000_000);
        assert_eq!(huge["code"], 200);
        let small = call(&rt, START, END, 7);
        assert_eq!(small["reason"], json!(null), "idle slot accepts a lower seq");
        assert_eq!(small["code"], 200);

        let (slow, _) = serve_slow(Duration::from_millis(400), false, OK);
        env(&slow);
        rt.block_on(async {
            let job = tokio::spawn(fetch_energy_window(START.into(), END.into(), 50));
            tokio::time::sleep(Duration::from_millis(60)).await;
            job.abort();
            let _ = job.await;
        });
        std::thread::sleep(Duration::from_millis(700));
        let again = call(&rt, START, END, 40);
        assert_ne!(again["reason"], "superseded", "dropped command future left the slot wedged: {again}");
    }
}

#[cfg(test)]
mod energy_weeks_tests {
    use super::*;
    use serde_json::json;
    use std::io::{ErrorKind, Read, Write};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    const TOKEN: &str = "t-energy-weeks";
    const OK: &str = include_str!("../../scripts/fixtures/energy-weeks-bodies/ok-8.json");

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    fn read_head(s: &mut std::net::TcpStream) -> String {
        let mut buf = Vec::new();
        let mut b = [0u8; 2048];
        let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
        while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
            match s.read(&mut b) {
                Ok(0) | Err(_) => break,
                Ok(n) => buf.extend_from_slice(&b[..n]),
            }
        }
        String::from_utf8_lossy(&buf).to_string()
    }

    fn env(base: &str) {
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        std::env::set_var("MAGNETO_API_TOKEN", TOKEN);
    }

    fn call(rt: &tokio::runtime::Runtime, weeks: i64, seq: u64) -> serde_json::Value {
        rt.block_on(async { fetch_energy_weeks(weeks, seq).await.expect("Ok") })
    }

    fn serve(code: u16, body: &str) -> (String, Arc<Mutex<Vec<(String, bool)>>>) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                let auth = req.lines().any(|h| h.to_ascii_lowercase() == format!("authorization: bearer {TOKEN}"));
                lg.lock().unwrap().push((line, auth));
                let _ = write!(
                    s,
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (format!("http://{addr}"), log)
    }

    fn serve_slow(delay: Duration, headers: bool, body: &str) -> (String, Arc<Mutex<Vec<String>>>) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            let mut n = 0u32;
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                n += 1;
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                lg.lock().unwrap().push(format!("accept {n} {line}"));
                if n == 1 {
                    let t0 = Instant::now();
                    let _ = s.set_read_timeout(Some(Duration::from_millis(40)));
                    if !headers {
                        let _ = write!(
                            s,
                            "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
                            body.len()
                        );
                        let _ = s.flush();
                    }
                    let mut closed = false;
                    while t0.elapsed() < delay {
                        let mut b = [0u8; 8];
                        match s.read(&mut b) {
                            Ok(0) => {
                                closed = true;
                                break;
                            }
                            Err(e) if e.kind() == ErrorKind::WouldBlock || e.kind() == ErrorKind::TimedOut => {}
                            Err(_) => {
                                closed = true;
                                break;
                            }
                            Ok(_) => {}
                        }
                    }
                    lg.lock().unwrap().push(format!("first closed={closed}"));
                    if !closed {
                        if headers {
                            let _ = write!(
                                s,
                                "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                                body.len()
                            );
                        } else {
                            let _ = s.write_all(body.as_bytes());
                        }
                    }
                } else {
                    let _ = write!(
                        s,
                        "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                        body.len()
                    );
                }
            }
        });
        (format!("http://{addr}"), log)
    }

    #[test]
    fn allowlist_sends_only_the_four_paths() {
        let _g = env_lock();
        let (base, log) = serve(200, OK);
        env(&base);
        let rt = rt();
        for weeks in [0, 1, 7, 12, 14, 25, 27, 56, 58, -1, 80] {
            let v = call(&rt, weeks, 1);
            assert_eq!(v["reason"], "invalid_weeks", "{weeks}");
            assert!(v["body"].is_null());
        }
        std::thread::sleep(Duration::from_millis(80));
        assert_eq!(log.lock().unwrap().len(), 0, "rejected weeks send nothing");
        let paths = [
            (8, "GET /telemetry/mystique/energy/weeks?weeks=8 HTTP/1.1"),
            (13, "GET /telemetry/mystique/energy/weeks?weeks=13 HTTP/1.1"),
            (26, "GET /telemetry/mystique/energy/weeks?weeks=26 HTTP/1.1"),
            (57, "GET /telemetry/mystique/energy/weeks?weeks=57 HTTP/1.1"),
        ];
        for (i, (weeks, line)) in paths.iter().enumerate() {
            let v = call(&rt, *weeks, (i as u64) + 2);
            assert_eq!(v["code"], 200, "{weeks}");
            assert!(v["reason"].is_null());
            let got = log.lock().unwrap().clone();
            assert_eq!(got[i].0, *line);
            assert!(got[i].1, "bearer present");
        }
    }

    #[test]
    fn ok_strips_unknown_keys() {
        let _g = env_lock();
        let mut body: serde_json::Value = serde_json::from_str(OK).unwrap();
        body.as_object_mut().unwrap().insert("drop_me_key".into(), json!("<script>drop-me"));
        body["weeks"][0].as_object_mut().unwrap().insert("note".into(), json!("<img src=x>"));
        body["weeks"][0]["snap_start"].as_object_mut().unwrap().insert("path".into(), json!("/var/lib/energy.db"));
        let raw = body.to_string();
        let (base, _) = serve(200, &raw);
        env(&base);
        let v = call(&rt(), 8, 3);
        assert!(v["reason"].is_null());
        let text = v["body"].to_string();
        for planted in ["drop_me_key", "<script>", "<img", "/var/lib", "energy.db"] {
            assert!(!text.contains(planted), "{planted} leaked");
        }
        assert_eq!(v["body"]["weeks_requested"], 8);
        assert_eq!(v["body"]["weeks"].as_array().unwrap().len(), 8);
        assert!(v["body"]["weeks"][0].get("note").is_none());
        assert!(v["body"]["weeks"][0]["snap_start"].get("path").is_none());
    }

    #[test]
    fn statuses_401_404_500_and_both_503s() {
        let _g = env_lock();
        let rt = rt();
        let cases = [
            (401, r#"{"detail":"Invalid token"}"#, 401, "unauthorized"),
            (404, r#"{"detail":"Not Found"}"#, 404, "not_found"),
            (500, r#"{"detail":"MAGNETO_API_TOKEN is not configured"}"#, 500, "http_error"),
            (503, r#"{"detail":"no energy snapshots yet"}"#, 503, "wait"),
            (503, r#"{"detail":"timezone unavailable"}"#, 503, "tz"),
            (503, r#"{"detail":"<script>alert(1)</script>"}"#, 503, "http_error"),
        ];
        for (code, raw, want_code, reason) in cases {
            let (base, _) = serve(code, raw);
            env(&base);
            let v = call(&rt, 8, 4);
            assert_eq!(v["code"], want_code, "{reason}");
            assert_eq!(v["reason"], reason, "{reason}");
            assert!(v["body"].is_null());
            let text = v.to_string();
            for leaked in ["Invalid token", "Not Found", "not configured", "<script>", "alert"] {
                assert!(!text.contains(leaked), "{leaked}");
            }
        }
    }

    #[test]
    fn bad_json_and_non_object() {
        let _g = env_lock();
        let rt = rt();
        let (base, _) = serve(200, "{");
        env(&base);
        assert_eq!(call(&rt, 8, 5), json!({"code": 200, "body": null, "reason": "bad_json"}));
        for raw in ["[1,2]", "null", r#""<script>""#, r#"{"schema_version":1}"#] {
            let (base, _) = serve(200, raw);
            env(&base);
            let v = call(&rt, 8, 6);
            assert_eq!(v["reason"], "bad_payload", "{raw}");
            assert!(v["body"].is_null());
        }
    }

    #[test]
    fn timeout_and_unreachable() {
        let _g = env_lock();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let refused = format!("http://{}", l.local_addr().unwrap());
        drop(l);
        env(&refused);
        let rt = rt();
        assert_eq!(call(&rt, 8, 7)["reason"], "unreachable");
        let (base, _) = serve_slow(Duration::from_secs(6), true, OK);
        env(&base);
        let t0 = Instant::now();
        let v = call(&rt, 8, 8);
        let elapsed = t0.elapsed();
        assert_eq!(v["reason"], "timeout");
        assert!(v["body"].is_null());
        assert!(elapsed >= Duration::from_millis(4500) && elapsed < Duration::from_secs(8), "{elapsed:?}");
    }

    #[test]
    fn supersede_during_headers() {
        let _g = env_lock();
        let (base, log) = serve_slow(Duration::from_millis(1500), true, OK);
        env(&base);
        let rt = rt();
        let (older, late, newer, elapsed) = rt.block_on(async {
            let older = tokio::spawn(fetch_energy_weeks(8, 20));
            tokio::time::sleep(Duration::from_millis(40)).await;
            let late = fetch_energy_weeks(8, 10).await.unwrap();
            let t0 = Instant::now();
            let newer = fetch_energy_weeks(13, 21).await.unwrap();
            let older = older.await.unwrap().unwrap();
            (older, late, newer, t0.elapsed())
        });
        assert_eq!(late["reason"], "superseded");
        assert_eq!(older["reason"], "superseded");
        assert_eq!(newer["code"], 200, "{newer}");
        assert!(elapsed < Duration::from_millis(800), "header abort took {elapsed:?}");
        let t0 = Instant::now();
        while t0.elapsed() < Duration::from_secs(2) && !log.lock().unwrap().iter().any(|l| l.contains("closed=")) {
            std::thread::sleep(Duration::from_millis(20));
        }
        let lines = log.lock().unwrap().clone();
        assert!(lines.iter().any(|l| l.contains("closed=true")), "{lines:?}");
        assert_eq!(lines.iter().filter(|l| l.starts_with("accept")).count(), 2, "{lines:?}");
    }

    #[test]
    fn supersede_during_body() {
        let _g = env_lock();
        let (base, log) = serve_slow(Duration::from_millis(1500), false, OK);
        env(&base);
        let rt = rt();
        let (older, newer, elapsed) = rt.block_on(async {
            let older = tokio::spawn(fetch_energy_weeks(8, 30));
            tokio::time::sleep(Duration::from_millis(40)).await;
            let t0 = Instant::now();
            let newer = fetch_energy_weeks(26, 31).await.unwrap();
            let older = older.await.unwrap().unwrap();
            (older, newer, t0.elapsed())
        });
        assert_eq!(older["reason"], "superseded");
        assert_eq!(newer["code"], 200, "{newer}");
        assert!(elapsed < Duration::from_millis(800), "body abort took {elapsed:?}");
        let t0 = Instant::now();
        while t0.elapsed() < Duration::from_secs(2) && !log.lock().unwrap().iter().any(|l| l.contains("closed=")) {
            std::thread::sleep(Duration::from_millis(20));
        }
        assert!(log.lock().unwrap().iter().any(|l| l.contains("closed=true")));
    }

    #[test]
    fn empty_token_sends_nothing() {
        let _g = env_lock();
        let (base, log) = serve(200, OK);
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        let rt = rt();
        for blank in ["", "   ", "\t"] {
            std::env::set_var("MAGNETO_API_TOKEN", blank);
            assert_eq!(std::env::var("MAGNETO_API_TOKEN").as_deref(), Ok(blank));
            let n = log.lock().unwrap().len();
            let v = call(&rt, 8, 9);
            assert_eq!(v, json!({"code": null, "body": null, "reason": "token_unset"}));
            std::thread::sleep(Duration::from_millis(80));
            assert_eq!(log.lock().unwrap().len(), n, "blank token sends no request");
            assert_eq!(std::env::var("MAGNETO_API_TOKEN").as_deref(), Ok(blank));
        }
    }
}

#[cfg(test)]
mod months_cost_tests {
    // v1.88: GET /telemetry/mystique/energy/months/cost?months=12. Dummy token t-months-cost only. Never remove_var.
    // Loopback listeners only. The timeout test starts its timer after env_lock(), inside block_on, immediately before
    // the await (v1.82 M-1).
    use super::*;
    use serde_json::json;
    use std::io::{Read, Write};
    use std::sync::{Arc, Mutex};

    const TOKEN: &str = "t-months-cost";
    const OK: &str = include_str!("../../scripts/fixtures/months-cost-bodies/ok.json");
    const MIXED: &str = include_str!("../../scripts/fixtures/months-cost-bodies/mixed.json");
    const PENDING: &str = include_str!("../../scripts/fixtures/months-cost-bodies/pending.json");
    const YOUNG: &str = include_str!("../../scripts/fixtures/months-cost-bodies/young.json");
    const PRICED2: &str = include_str!("../../scripts/fixtures/months-cost-bodies/priced-2.json");
    const MID: &str = include_str!("../../scripts/fixtures/months-cost-bodies/mid-month.json");
    const PLANTED: [&str; 7] = ["<img", "<script", "/var/lib", "energy.db", "onerror", "drop-me", "constructor"];

    type Log = Arc<Mutex<Vec<(String, bool)>>>;

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    fn read_head(s: &mut std::net::TcpStream) -> String {
        let mut buf = Vec::new();
        let mut b = [0u8; 2048];
        while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
            match s.read(&mut b) {
                Ok(0) | Err(_) => break,
                Ok(n) => buf.extend_from_slice(&b[..n]),
            }
        }
        String::from_utf8_lossy(&buf).to_string()
    }

    fn serve(code: u16, body: &str) -> (String, Log) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log: Log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                let auth = req.lines().any(|h| h.to_ascii_lowercase() == format!("authorization: bearer {TOKEN}"));
                lg.lock().unwrap().push((line, auth));
                let _ = write!(
                    s,
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (format!("http://{addr}"), log)
    }

    fn serve_slow(delay: std::time::Duration, body: &str) -> String {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let _ = read_head(&mut s);
                std::thread::sleep(delay);
                let _ = write!(
                    s,
                    "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = s.flush();
                break;
            }
        });
        format!("http://{addr}")
    }

    fn timed_call(base: &str) -> (serde_json::Value, std::time::Duration) {
        let _g = env_lock();
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        std::env::set_var("MAGNETO_API_TOKEN", TOKEN);
        let rt = rt();
        rt.block_on(async {
            let t0 = std::time::Instant::now();
            let v = fetch_months_cost().await.expect("command returns Ok");
            (v, t0.elapsed())
        })
    }

    fn call(base: &str) -> serde_json::Value {
        timed_call(base).0
    }

    fn assert_no_planted(v: &serde_json::Value) {
        let text = v.to_string();
        for p in PLANTED {
            assert!(!text.contains(p), "{p} leaked: {text}");
        }
    }

    /// The consumed shape: 8 top keys, prices 3, snapshots 3, every row 12, totals 11.
    fn assert_consumed_shape(body: &serde_json::Value) {
        let top = body.as_object().unwrap();
        let mut keys: Vec<&str> = top.keys().map(|k| k.as_str()).collect();
        keys.sort_unstable();
        assert_eq!(keys, ["as_of", "months", "months_requested", "prices", "schema_version", "snapshots", "today", "totals"]);
        assert_eq!(top["prices"].as_object().unwrap().len(), 3);
        assert_eq!(top["snapshots"].as_object().unwrap().len(), 3);
        assert_eq!(top["totals"].as_object().unwrap().len(), 11);
        for r in top["months"].as_array().unwrap() {
            assert_eq!(r.as_object().unwrap().len(), 12);
        }
    }

    fn hostile_body() -> String {
        let mut b: serde_json::Value = serde_json::from_str(MIXED).unwrap();
        let o = b.as_object_mut().unwrap();
        o.insert("source".into(), json!("<img src=x onerror=alert(1)>"));
        o.insert("tz".into(), json!("/var/lib/magneto-api/energy.db"));
        o.insert("extra".into(), json!("drop-me"));
        o.get_mut("prices").unwrap().as_object_mut().unwrap().insert("rounding".into(), json!("<script>alert(1)</script>"));
        o.get_mut("snapshots").unwrap().as_object_mut().unwrap().insert("retention_days".into(), json!("/var/lib/x"));
        o.get_mut("totals").unwrap().as_object_mut().unwrap().insert("note".into(), json!("<script>x</script>"));
        let rows = o.get_mut("months").unwrap().as_array_mut().unwrap();
        let unknown: Vec<usize> = rows.iter().enumerate().filter(|(_, r)| r["status"] == "unknown").map(|(i, _)| i).collect();
        rows[unknown[0]]["reason"] = json!("<img src=x onerror=alert(9)> /var/lib/magneto-api/energy.db");
        rows[unknown[1]]["reason"] = json!("constructor");
        rows[0].as_object_mut().unwrap().insert("src".into(), json!("/var/lib/x"));
        b.to_string()
    }

    #[test]
    fn e2e_one_get_on_the_fixed_path() {
        let (base, log) = serve(200, OK);
        let v = call(&base);
        assert_eq!(v["code"], 200);
        assert_eq!(v["reason"], json!(null));
        let got = log.lock().unwrap().clone();
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].0, "GET /telemetry/mystique/energy/months/cost?months=12 HTTP/1.1");
        assert!(got[0].1, "the dummy bearer token was sent");
    }

    #[test]
    fn e2e_fixtures_pass_the_consumed_keys_only() {
        for (name, raw, priced) in [("ok", OK, 11), ("mixed", MIXED, 7), ("pending", PENDING, 10), ("young", YOUNG, 0), ("priced-2", PRICED2, 2), ("mid-month", MID, 12)] {
            let (base, _) = serve(200, raw);
            let v = call(&base);
            assert_eq!(v["code"], 200, "{name}");
            assert_eq!(v["reason"], json!(null), "{name}");
            assert_consumed_shape(&v["body"]);
            assert_eq!(v["body"]["months"].as_array().unwrap().len(), 12, "{name}");
            assert_eq!(v["body"]["totals"]["months_priced"], json!(priced), "{name}");
            let text = v.to_string();
            for gone in ["Europe/Lisbon", "bill_check", "as_of_t", "retention_days", "rounding", "\"source\"", "\"tz\""] {
                assert!(!text.contains(gone), "{name}: {gone} dropped");
            }
            let parsed: serde_json::Value = serde_json::from_str(raw).unwrap();
            assert_eq!(v["body"]["months"], parsed["months"], "{name}: rows unchanged (canonical reasons only)");
            assert_eq!(v["body"]["totals"], parsed["totals"], "{name}: totals unchanged");
        }
    }

    #[test]
    fn e2e_hostile_extras_and_reasons_dropped() {
        let (base, _) = serve(200, &hostile_body());
        let v = call(&base);
        assert_eq!(v["code"], 200);
        assert_eq!(v["reason"], json!(null));
        assert_consumed_shape(&v["body"]);
        assert_no_planted(&v);
        let reasons: Vec<serde_json::Value> = v["body"]["months"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|r| r["status"] == "unknown")
            .map(|r| r["reason"].clone())
            .collect();
        assert_eq!(reasons.iter().filter(|r| r.is_null()).count(), 2, "{reasons:?}");
        assert!(reasons.iter().all(|r| r.is_null() || r == "missing snapshot"), "{reasons:?}");
        let mut pend: serde_json::Value = serde_json::from_str(PENDING).unwrap();
        let i = pend["months"].as_array().unwrap().iter().position(|r| r["status"] == "pending").unwrap();
        pend["months"][i]["reason"] = json!("missing snapshot");
        let got = months_cost_result(MonthsCostOutcome::Json(pend));
        assert_eq!(got["body"]["months"][i]["reason"], json!(null), "a pending row never carries a reason");
        let mut dec: serde_json::Value = serde_json::from_str(MIXED).unwrap();
        let j = dec["months"].as_array().unwrap().iter().position(|r| r["status"] == "unknown").unwrap();
        dec["months"][j]["reason"] = json!("counter decreased");
        dec["months"][j].as_object_mut().unwrap().remove("wh");
        let got = months_cost_result(MonthsCostOutcome::Json(dec));
        assert_eq!(got["body"]["months"][j]["reason"], json!("counter decreased"));
        assert!(got["body"]["months"][j].get("wh").is_none(), "a missing row key stays missing");
    }

    #[test]
    fn e2e_wait_and_tz_503_are_reason_ids_only() {
        let cases = [
            (r#"{"detail":"no energy snapshots yet"}"#, "wait"),
            (r#"{"detail":"timezone unavailable"}"#, "tz"),
            (r#"{"detail":"<script>x</script>"}"#, "http_error"),
            (r#"{"detail":"timezone unavailable "}"#, "http_error"),
            ("Service Unavailable", "http_error"),
            ("", "http_error"),
        ];
        for (raw, reason) in cases {
            let (base, _) = serve(503, raw);
            let v = call(&base);
            assert_eq!(v, json!({"code": 503, "body": null, "reason": reason}), "{raw}");
            let text = v.to_string();
            assert!(!text.contains("snapshots") && !text.contains("timezone") && !text.contains("detail") && !text.contains("<script"), "{text}");
        }
    }

    #[test]
    fn e2e_codes_reason_only() {
        let cases = [
            (401u16, r#"{"detail":"Invalid token"}"#, "unauthorized"),
            (404, r#"{"detail":"Not Found"}"#, "not_found"),
            (422, r#"{"detail":[{"msg":"Input should be less than or equal to 13"}]}"#, "http_error"),
            (500, r#"{"detail":"MAGNETO_API_TOKEN is not configured"}"#, "http_error"),
            (502, "Bad Gateway", "http_error"),
            (504, "Gateway Timeout", "http_error"),
        ];
        for (code, raw, reason) in cases {
            let (base, _) = serve(code, raw);
            let v = call(&base);
            assert_eq!(v, json!({"code": code, "body": null, "reason": reason}), "{code}");
            let text = v.to_string();
            for bad in ["Invalid", "Not Found", "detail", "MAGNETO_API_TOKEN", "Gateway", "Input"] {
                assert!(!text.contains(bad), "{code}: {text}");
            }
        }
    }

    #[test]
    fn e2e_bad_json_and_bad_shapes() {
        let (base, _) = serve(200, "{");
        assert_eq!(call(&base), json!({"code": 200, "body": null, "reason": "bad_json"}));
        for raw in [
            "[1,2]",
            "null",
            "\"<script>\"",
            r#"{"schema_version":1,"prices":"<script>"}"#,
            r#"{"schema_version":1,"snapshots":[1]}"#,
            r#"{"schema_version":1,"months":"<img>"}"#,
            r#"{"schema_version":1,"months":["<img src=x>"]}"#,
            r#"{"schema_version":1,"totals":[1]}"#,
        ] {
            let (base, _) = serve(200, raw);
            assert_eq!(call(&base), json!({"code": 200, "body": null, "reason": "bad_payload"}), "{raw}");
        }
        let mut big: serde_json::Value = serde_json::from_str(OK).unwrap();
        let row = big["months"][0].clone();
        big["months"] = serde_json::Value::Array(vec![row; 25]);
        assert_eq!(
            months_cost_result(MonthsCostOutcome::Json(big)),
            json!({"code": 200, "body": null, "reason": "bad_payload"})
        );
        // A missing key stays missing and a wrong kind passes as is: the card's normalizeMonthsCost rejects both.
        let (base, _) = serve(200, r#"{"schema_version":"1","today":7,"extra":"drop-me"}"#);
        assert_eq!(call(&base), json!({"code": 200, "body": {"schema_version": "1", "today": 7}, "reason": null}));
        assert_eq!(
            months_cost_result(MonthsCostOutcome::BodyRead { timeout: false }),
            json!({"code": 200, "body": null, "reason": "bad_json"})
        );
    }

    #[test]
    fn e2e_down_is_unreachable() {
        assert_eq!(
            months_cost_result(MonthsCostOutcome::Send { timeout: false }),
            json!({"code": null, "body": null, "reason": "unreachable"})
        );
        assert_eq!(
            months_cost_result(MonthsCostOutcome::ClientBuild),
            json!({"code": null, "body": null, "reason": "unreachable"})
        );
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", l.local_addr().unwrap());
        drop(l);
        assert_eq!(call(&base), json!({"code": null, "body": null, "reason": "unreachable"}));
    }

    #[test]
    fn e2e_slow_valid_body_is_timeout() {
        let base = serve_slow(std::time::Duration::from_secs(6), OK);
        let (v, elapsed) = timed_call(&base);
        assert_eq!(v, json!({"code": null, "body": null, "reason": "timeout"}));
        assert!(elapsed >= std::time::Duration::from_millis(4500), "elapsed {elapsed:?} is under 4.5 s");
        assert!(elapsed < std::time::Duration::from_secs(6), "elapsed {elapsed:?} is not under 6 s");
    }

    #[test]
    fn pick_equals_the_web_pick() {
        // scripts/fixtures/months-cost-golden.json: raw bodies and web pickMonthsCost output (magneto-web 77100494).
        let g: serde_json::Value = serde_json::from_str(include_str!("../../scripts/fixtures/months-cost-golden.json")).unwrap();
        let names: Vec<String> = g["raw"].as_object().unwrap().keys().cloned().collect();
        assert_eq!(names.len(), 9, "{names:?}");
        for name in names {
            let got = months_cost_result(MonthsCostOutcome::Json(g["raw"][&name].clone()));
            assert_eq!(got["reason"], json!(null), "{name}");
            assert_eq!(got["body"], g["picks"][&name], "{name}: Rust pick differs from the web pick");
        }
        assert_no_planted(&months_cost_result(MonthsCostOutcome::Json(g["raw"]["hostile"].clone())));
    }

    #[test]
    fn token_empty_sends_nothing() {
        let _g = env_lock();
        let (base, log) = serve(200, OK);
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        for blank in ["", "   ", "\t"] {
            std::env::set_var("MAGNETO_API_TOKEN", blank);
            let n = log.lock().unwrap().len();
            let v = rt().block_on(async { fetch_months_cost().await.expect("command returns Ok") });
            assert_eq!(v, json!({"code": null, "body": null, "reason": "token_unset"}));
            std::thread::sleep(std::time::Duration::from_millis(150));
            assert_eq!(log.lock().unwrap().len(), n, "blank token sends no request");
        }
        std::env::set_var("MAGNETO_API_TOKEN", TOKEN);
    }
}

#[cfg(test)]
mod weeks_cost_tests {
    use super::*;
    use serde_json::json;
    use std::io::{ErrorKind, Read, Write};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    const TOKEN: &str = "t-weeks-cost";
    const OK: &str = include_str!("../../scripts/fixtures/weeks-cost-bodies/ok-8.json");

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    fn read_head(s: &mut std::net::TcpStream) -> String {
        let mut buf = Vec::new();
        let mut b = [0u8; 2048];
        let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
        while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
            match s.read(&mut b) {
                Ok(0) | Err(_) => break,
                Ok(n) => buf.extend_from_slice(&b[..n]),
            }
        }
        String::from_utf8_lossy(&buf).to_string()
    }

    fn env(base: &str) {
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        std::env::set_var("MAGNETO_API_TOKEN", TOKEN);
    }

    fn call(rt: &tokio::runtime::Runtime, weeks: i64, seq: u64) -> serde_json::Value {
        rt.block_on(async { fetch_energy_weeks_cost(weeks, seq).await.expect("Ok") })
    }

    fn serve(code: u16, body: &str) -> (String, Arc<Mutex<Vec<(String, bool)>>>) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                let auth = req.lines().any(|h| h.to_ascii_lowercase() == format!("authorization: bearer {TOKEN}"));
                lg.lock().unwrap().push((line, auth));
                let _ = write!(
                    s,
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (format!("http://{addr}"), log)
    }

    fn serve_slow(delay: Duration, headers: bool, body: &str) -> (String, Arc<Mutex<Vec<String>>>) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            let mut n = 0u32;
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                n += 1;
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                lg.lock().unwrap().push(format!("accept {n} {line}"));
                if n == 1 {
                    let t0 = Instant::now();
                    let _ = s.set_read_timeout(Some(Duration::from_millis(40)));
                    if !headers {
                        let _ = write!(
                            s,
                            "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
                            body.len()
                        );
                        let _ = s.flush();
                    }
                    let mut closed = false;
                    while t0.elapsed() < delay {
                        let mut b = [0u8; 8];
                        match s.read(&mut b) {
                            Ok(0) => {
                                closed = true;
                                break;
                            }
                            Err(e) if e.kind() == ErrorKind::WouldBlock || e.kind() == ErrorKind::TimedOut => {}
                            Err(_) => {
                                closed = true;
                                break;
                            }
                            Ok(_) => {}
                        }
                    }
                    lg.lock().unwrap().push(format!("first closed={closed}"));
                    if !closed {
                        if headers {
                            let _ = write!(
                                s,
                                "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                                body.len()
                            );
                        } else {
                            let _ = s.write_all(body.as_bytes());
                        }
                    }
                } else {
                    let _ = write!(
                        s,
                        "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                        body.len()
                    );
                }
            }
        });
        (format!("http://{addr}"), log)
    }

    #[test]
    fn allowlist_sends_only_the_four_paths() {
        let _g = env_lock();
        let (base, log) = serve(200, OK);
        env(&base);
        let rt = rt();
        for weeks in [0, 1, 7, 58, -1] {
            let v = call(&rt, weeks, 1);
            assert_eq!(v["reason"], "invalid_weeks", "{weeks}");
            assert!(v["body"].is_null());
        }
        std::thread::sleep(Duration::from_millis(80));
        assert_eq!(log.lock().unwrap().len(), 0, "rejected weeks send nothing");
        let paths = [
            (8, "GET /telemetry/mystique/energy/weeks/cost?weeks=8 HTTP/1.1"),
            (13, "GET /telemetry/mystique/energy/weeks/cost?weeks=13 HTTP/1.1"),
            (26, "GET /telemetry/mystique/energy/weeks/cost?weeks=26 HTTP/1.1"),
            (57, "GET /telemetry/mystique/energy/weeks/cost?weeks=57 HTTP/1.1"),
        ];
        for (i, (weeks, line)) in paths.iter().enumerate() {
            let v = call(&rt, *weeks, (i as u64) + 2);
            assert_eq!(v["code"], 200, "{weeks}");
            assert!(v["reason"].is_null());
            let got = log.lock().unwrap().clone();
            assert_eq!(got[i].0, *line);
            assert!(got[i].1, "bearer present");
            assert!(!v.to_string().contains(TOKEN), "token in envelope");
        }
    }

    #[test]
    fn ok_strips_unknown_keys() {
        let _g = env_lock();
        let mut body: serde_json::Value = serde_json::from_str(OK).unwrap();
        body.as_object_mut().unwrap().insert("drop_me_key".into(), json!("<script>drop-me"));
        body["weeks"][0].as_object_mut().unwrap().insert("note".into(), json!("<img src=x>"));
        body["weeks"][0].as_object_mut().unwrap().insert("snap_start".into(), json!({"wh": 1, "path": "/var/lib/energy.db"}));
        let raw = body.to_string();
        let (base, _) = serve(200, &raw);
        env(&base);
        let v = call(&rt(), 8, 3);
        assert!(v["reason"].is_null());
        let text = v["body"].to_string();
        for planted in ["drop_me_key", "<script>", "<img", "/var/lib", "energy.db", "snap_start"] {
            assert!(!text.contains(planted), "{planted} leaked");
        }
        assert_eq!(v["body"]["weeks_requested"], 8);
        assert_eq!(v["body"]["weeks"].as_array().unwrap().len(), 8);
        assert!(v["body"]["weeks"][0].get("note").is_none());
        assert_eq!(v["body"]["totals"]["weeks_unpriced"], 0);
        assert!(!v.to_string().contains(TOKEN));
    }

    #[test]
    fn statuses_401_404_422_and_both_503s() {
        let _g = env_lock();
        let rt = rt();
        let cases = [
            (401, r#"{"detail":"Invalid token"}"#, 401, "unauthorized"),
            (404, r#"{"detail":"Not Found"}"#, 404, "not_found"),
            (422, r#"{"detail":[{"msg":"bad weeks"}]}"#, 422, "http_error"),
            (500, r#"{"detail":"MAGNETO_API_TOKEN is not configured"}"#, 500, "http_error"),
            (503, r#"{"detail":"timezone unavailable"}"#, 503, "tz"),
            (503, r#"{"detail":"no energy snapshots yet"}"#, 503, "wait"),
            (503, r#"{"detail":"<script>alert(1)</script>"}"#, 503, "http_error"),
        ];
        for (code, raw, want_code, reason) in cases {
            let (base, _) = serve(code, raw);
            env(&base);
            let v = call(&rt, 8, 4);
            assert_eq!(v["code"], want_code, "{reason}");
            assert_eq!(v["reason"], reason, "{reason}");
            assert!(v["body"].is_null());
            let text = v.to_string();
            for leaked in ["Invalid token", "Not Found", "not configured", "<script>", "alert", TOKEN] {
                assert!(!text.contains(leaked), "{leaked}");
            }
        }
    }

    #[test]
    fn bad_json_and_non_object() {
        let _g = env_lock();
        let rt = rt();
        let (base, _) = serve(200, "{");
        env(&base);
        assert_eq!(call(&rt, 8, 5), json!({"code": 200, "body": null, "reason": "bad_json"}));
        for raw in ["[1,2]", "null", r#""<script>""#] {
            let (base, _) = serve(200, raw);
            env(&base);
            let v = call(&rt, 8, 6);
            assert_eq!(v["reason"], "bad_payload", "{raw}");
            assert!(v["body"].is_null());
        }
    }

    #[test]
    fn supersede_during_headers() {
        let _g = env_lock();
        let (base, log) = serve_slow(Duration::from_millis(1500), true, OK);
        env(&base);
        let rt = rt();
        let (older, late, newer, elapsed) = rt.block_on(async {
            let older = tokio::spawn(fetch_energy_weeks_cost(8, 20));
            tokio::time::sleep(Duration::from_millis(40)).await;
            let late = fetch_energy_weeks_cost(8, 10).await.unwrap();
            let t0 = Instant::now();
            let newer = fetch_energy_weeks_cost(13, 21).await.unwrap();
            let older = older.await.unwrap().unwrap();
            (older, late, newer, t0.elapsed())
        });
        assert_eq!(late["reason"], "superseded");
        assert_eq!(older["reason"], "superseded");
        assert_eq!(newer["code"], 200, "{newer}");
        assert!(elapsed < Duration::from_millis(800), "header abort took {elapsed:?}");
        let t0 = Instant::now();
        while t0.elapsed() < Duration::from_secs(2) && !log.lock().unwrap().iter().any(|l| l.contains("closed=")) {
            std::thread::sleep(Duration::from_millis(20));
        }
        let lines = log.lock().unwrap().clone();
        assert!(lines.iter().any(|l| l.contains("closed=true")), "{lines:?}");
        assert_eq!(lines.iter().filter(|l| l.starts_with("accept")).count(), 2, "{lines:?}");
    }

    #[test]
    fn supersede_during_body() {
        let _g = env_lock();
        let (base, log) = serve_slow(Duration::from_millis(1500), false, OK);
        env(&base);
        let rt = rt();
        let (older, newer, elapsed) = rt.block_on(async {
            let older = tokio::spawn(fetch_energy_weeks_cost(8, 30));
            tokio::time::sleep(Duration::from_millis(40)).await;
            let t0 = Instant::now();
            let newer = fetch_energy_weeks_cost(26, 31).await.unwrap();
            let older = older.await.unwrap().unwrap();
            (older, newer, t0.elapsed())
        });
        assert_eq!(older["reason"], "superseded");
        assert_eq!(newer["code"], 200, "{newer}");
        assert!(elapsed < Duration::from_millis(800), "body abort took {elapsed:?}");
        let t0 = Instant::now();
        while t0.elapsed() < Duration::from_secs(2) && !log.lock().unwrap().iter().any(|l| l.contains("closed=")) {
            std::thread::sleep(Duration::from_millis(20));
        }
        assert!(log.lock().unwrap().iter().any(|l| l.contains("closed=true")));
    }

    #[test]
    fn empty_token_sends_nothing() {
        let _g = env_lock();
        let (base, log) = serve(200, OK);
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        let rt = rt();
        for blank in ["", "   ", "\t"] {
            std::env::set_var("MAGNETO_API_TOKEN", blank);
            let n = log.lock().unwrap().len();
            let v = call(&rt, 8, 9);
            assert_eq!(v, json!({"code": null, "body": null, "reason": "token_unset"}));
            std::thread::sleep(Duration::from_millis(80));
            assert_eq!(log.lock().unwrap().len(), n, "blank token sends no request");
        }
    }

    #[test]
    fn token_never_in_returned_envelope() {
        let _g = env_lock();
        let (base, _) = serve(200, OK);
        env(&base);
        let v = call(&rt(), 8, 40);
        assert!(v["reason"].is_null());
        assert!(!v.to_string().contains(TOKEN));
        let (base401, _) = serve(401, r#"{"detail":"Invalid token"}"#);
        env(&base401);
        let u = call(&rt(), 8, 41);
        assert_eq!(u["reason"], "unauthorized");
        assert!(!u.to_string().contains(TOKEN));
    }
}

#[cfg(test)]
mod window_cost_tests {
    use super::*;
    use serde_json::json;
    use std::io::{ErrorKind, Read, Write};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    const TOKEN: &str = "t-window-cost";
    const START: &str = "2026-11-23";
    const END: &str = "2026-11-29";
    const OK: &str = include_str!("../../scripts/fixtures/window-cost-bodies/ok-7d.json");

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    fn read_head(s: &mut std::net::TcpStream) -> String {
        let mut buf = Vec::new();
        let mut b = [0u8; 2048];
        let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
        while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
            match s.read(&mut b) {
                Ok(0) | Err(_) => break,
                Ok(n) => buf.extend_from_slice(&b[..n]),
            }
        }
        String::from_utf8_lossy(&buf).to_string()
    }

    fn env(base: &str) {
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        std::env::set_var("MAGNETO_API_TOKEN", TOKEN);
    }

    fn call(rt: &tokio::runtime::Runtime, start: &str, end: &str, seq: u64) -> serde_json::Value {
        rt.block_on(async { fetch_energy_window_cost(start.into(), end.into(), seq).await.expect("Ok") })
    }

    fn serve(code: u16, body: &str) -> (String, Arc<Mutex<Vec<(String, bool)>>>) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                let auth = req.lines().any(|h| h.to_ascii_lowercase() == format!("authorization: bearer {TOKEN}"));
                lg.lock().unwrap().push((line, auth));
                let _ = write!(
                    s,
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (format!("http://{addr}"), log)
    }

    fn serve_slow(delay: Duration, headers: bool, body: &str) -> (String, Arc<Mutex<Vec<String>>>) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            let mut n = 0u32;
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                n += 1;
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                lg.lock().unwrap().push(format!("accept {n} {line}"));
                if n == 1 {
                    let t0 = Instant::now();
                    let _ = s.set_read_timeout(Some(Duration::from_millis(40)));
                    if !headers {
                        let _ = write!(
                            s,
                            "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
                            body.len()
                        );
                        let _ = s.flush();
                    }
                    let mut closed = false;
                    while t0.elapsed() < delay {
                        let mut b = [0u8; 8];
                        match s.read(&mut b) {
                            Ok(0) => {
                                closed = true;
                                break;
                            }
                            Err(e) if e.kind() == ErrorKind::WouldBlock || e.kind() == ErrorKind::TimedOut => {}
                            Err(_) => {
                                closed = true;
                                break;
                            }
                            Ok(_) => {}
                        }
                    }
                    lg.lock().unwrap().push(format!("first closed={closed}"));
                    if !closed {
                        if headers {
                            let _ = write!(
                                s,
                                "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                                body.len()
                            );
                        } else {
                            let _ = s.write_all(body.as_bytes());
                        }
                    }
                } else {
                    let _ = write!(
                        s,
                        "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                        body.len()
                    );
                }
            }
        });
        (format!("http://{addr}"), log)
    }

    #[test]
    fn ew_validate_parity_400_days() {
        assert!(ew_validate("2020-01-01", "2021-02-03").is_ok(), "400 days");
        assert_eq!(ew_validate("2020-01-01", "2021-02-04"), Err("period too long"));
        assert_eq!(ew_validate("2026-02-02", "2026-02-01"), Err("end before start"));
        assert_eq!(ew_validate("2026-1-01", "2026-11-30"), Err("bad date"));
        assert_eq!(ew_validate("2019-12-31", "2020-01-01"), Err("date out of bounds"));
    }

    #[test]
    fn window_cost_pick_22_keys_and_rejects_missing() {
        let body: serde_json::Value = serde_json::from_str(OK).unwrap();
        let picked = window_cost_pick(&body).expect("pick");
        let keys: Vec<&str> = picked.as_object().unwrap().keys().map(|k| k.as_str()).collect();
        assert_eq!(keys.len(), 22, "{keys:?}");
        for k in [
            "schema_version", "source", "tz", "as_of", "as_of_t", "today", "start", "end", "days", "status",
            "reason", "late", "priced", "wh", "kwh", "energy_eur", "power_eur", "total_eur", "prices",
            "snap_start", "snap_end", "snapshots",
        ] {
            assert!(picked.get(k).is_some(), "{k}");
        }
        assert!(picked["prices"].is_object());
        assert!(picked["snapshots"].is_object());
        let mut missing_prices = body.clone();
        missing_prices.as_object_mut().unwrap().remove("prices");
        assert!(window_cost_pick(&missing_prices).is_none());
        let mut missing_snaps = body.clone();
        missing_snaps.as_object_mut().unwrap().remove("snapshots");
        assert!(window_cost_pick(&missing_snaps).is_none());
        let mut bad_prices = body.clone();
        bad_prices["prices"] = json!("nope");
        assert!(window_cost_pick(&bad_prices).is_none());
        let mut planted = body;
        planted.as_object_mut().unwrap().insert("drop_me_key".into(), json!("<script>drop-me"));
        let stripped = window_cost_pick(&planted).unwrap();
        assert!(stripped.get("drop_me_key").is_none());
        assert!(!stripped.to_string().contains("drop-me"));
    }

    #[test]
    fn midnights_503_tz_wait_split() {
        assert_eq!(midnights_503(Some(&json!({"detail": "timezone unavailable"}))), "tz");
        assert_eq!(midnights_503(Some(&json!({"detail": "no energy snapshots yet"}))), "wait");
        assert_eq!(midnights_503(Some(&json!({"detail": "other"}))), "http_error");
    }

    #[test]
    fn statuses_401_404_422_and_both_503s() {
        let _g = env_lock();
        let rt = rt();
        let cases = [
            (401, r#"{"detail":"Invalid token"}"#, 401, "unauthorized"),
            (404, r#"{"detail":"Not Found"}"#, 404, "not_found"),
            (422, r#"{"detail":[{"msg":"bad range"}]}"#, 422, "http_error"),
            (500, r#"{"detail":"MAGNETO_API_TOKEN is not configured"}"#, 500, "http_error"),
            (503, r#"{"detail":"timezone unavailable"}"#, 503, "tz"),
            (503, r#"{"detail":"no energy snapshots yet"}"#, 503, "wait"),
            (503, r#"{"detail":"<script>alert(1)</script>"}"#, 503, "http_error"),
        ];
        for (code, raw, want_code, reason) in cases {
            let (base, _) = serve(code, raw);
            env(&base);
            let v = call(&rt, START, END, 4);
            assert_eq!(v["code"], want_code, "{reason}");
            assert_eq!(v["reason"], reason, "{reason}");
            assert!(v["body"].is_null());
            let text = v.to_string();
            for leaked in ["Invalid token", "Not Found", "not configured", "<script>", "alert", TOKEN, "bad range"] {
                assert!(!text.contains(leaked), "{leaked}");
            }
        }
    }

    #[test]
    fn invalid_range_sends_nothing() {
        let _g = env_lock();
        let (base, log) = serve(200, OK);
        env(&base);
        let rt = rt();
        let v = call(&rt, "2026-11-29", "2026-11-23", 1);
        assert_eq!(v["reason"], "invalid_range");
        std::thread::sleep(Duration::from_millis(80));
        assert_eq!(log.lock().unwrap().len(), 0, "rejected range sends nothing");
        let ok = call(&rt, START, END, 2);
        assert_eq!(ok["code"], 200);
        assert!(ok["reason"].is_null());
        let got = log.lock().unwrap().clone();
        assert_eq!(got[0].0, "GET /telemetry/mystique/energy/window/cost?start=2026-11-23&end=2026-11-29 HTTP/1.1");
        assert!(got[0].1, "bearer present");
        assert!(!ok.to_string().contains(TOKEN));
    }

    #[test]
    fn window_cost_perform_uses_sensitive_weeks_bearer() {
        let auth = weeks_bearer(TOKEN).expect("bearer");
        assert!(auth.is_sensitive(), "weeks_bearer marks the header sensitive");
        let src = include_str!("lib.rs");
        let start = src.find("async fn window_cost_perform").expect("perform");
        let end = src[start..].find("async fn fetch_energy_window_cost").expect("command") + start;
        let body = &src[start..end];
        assert!(body.contains("weeks_bearer(&tok)"), "perform builds auth via weeks_bearer");
        assert!(body.contains("reqwest::header::AUTHORIZATION"));
    }

    #[test]
    fn supersede_during_headers() {
        let _g = env_lock();
        let (base, log) = serve_slow(Duration::from_millis(1500), true, OK);
        env(&base);
        let rt = rt();
        let (older, late, newer, elapsed) = rt.block_on(async {
            let older = tokio::spawn(fetch_energy_window_cost(START.into(), END.into(), 20));
            tokio::time::sleep(Duration::from_millis(40)).await;
            let late = fetch_energy_window_cost(START.into(), END.into(), 10).await.unwrap();
            let t0 = Instant::now();
            let newer = fetch_energy_window_cost(START.into(), END.into(), 21).await.unwrap();
            let older = older.await.unwrap().unwrap();
            (older, late, newer, t0.elapsed())
        });
        assert_eq!(late["reason"], "superseded");
        assert_eq!(older["reason"], "superseded");
        assert_eq!(newer["code"], 200, "{newer}");
        assert!(elapsed < Duration::from_millis(800), "header abort took {elapsed:?}");
        let t0 = Instant::now();
        while t0.elapsed() < Duration::from_secs(2) && !log.lock().unwrap().iter().any(|l| l.contains("closed=")) {
            std::thread::sleep(Duration::from_millis(20));
        }
        let lines = log.lock().unwrap().clone();
        assert!(lines.iter().any(|l| l.contains("closed=true")), "{lines:?}");
        assert_eq!(lines.iter().filter(|l| l.starts_with("accept")).count(), 2, "{lines:?}");
    }

    #[test]
    fn supersede_during_body() {
        let _g = env_lock();
        let (base, log) = serve_slow(Duration::from_millis(1500), false, OK);
        env(&base);
        let rt = rt();
        let (older, newer, elapsed) = rt.block_on(async {
            let older = tokio::spawn(fetch_energy_window_cost(START.into(), END.into(), 30));
            tokio::time::sleep(Duration::from_millis(40)).await;
            let t0 = Instant::now();
            let newer = fetch_energy_window_cost(START.into(), END.into(), 31).await.unwrap();
            let older = older.await.unwrap().unwrap();
            (older, newer, t0.elapsed())
        });
        assert_eq!(older["reason"], "superseded");
        assert_eq!(newer["code"], 200, "{newer}");
        assert!(elapsed < Duration::from_millis(800), "body abort took {elapsed:?}");
        let t0 = Instant::now();
        while t0.elapsed() < Duration::from_secs(2) && !log.lock().unwrap().iter().any(|l| l.contains("closed=")) {
            std::thread::sleep(Duration::from_millis(20));
        }
        assert!(log.lock().unwrap().iter().any(|l| l.contains("closed=true")));
    }

    #[test]
    fn empty_token_sends_nothing() {
        let _g = env_lock();
        let (base, log) = serve(200, OK);
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        let rt = rt();
        for blank in ["", "   ", "\t"] {
            std::env::set_var("MAGNETO_API_TOKEN", blank);
            let n = log.lock().unwrap().len();
            let v = call(&rt, START, END, 9);
            assert_eq!(v, json!({"code": null, "body": null, "reason": "token_unset"}));
            std::thread::sleep(Duration::from_millis(80));
            assert_eq!(log.lock().unwrap().len(), n, "blank token sends no request");
        }
    }

    #[test]
    fn token_never_in_returned_envelope() {
        let _g = env_lock();
        let (base, _) = serve(200, OK);
        env(&base);
        let v = call(&rt(), START, END, 40);
        assert!(v["reason"].is_null());
        assert!(!v.to_string().contains(TOKEN));
        let (base401, _) = serve(401, r#"{"detail":"Invalid token"}"#);
        env(&base401);
        let u = call(&rt(), START, END, 41);
        assert_eq!(u["reason"], "unauthorized");
        assert!(!u.to_string().contains(TOKEN));
    }
}

#[cfg(test)]
mod energy_daily_tests {
    use super::*;
    use serde_json::json;
    use std::io::{ErrorKind, Read, Write};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    const TOKEN: &str = "t-energy-daily";
    const OK: &str = include_str!("../../scripts/fixtures/energy-daily-bodies/ok-31d.json");

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    fn read_head(s: &mut std::net::TcpStream) -> String {
        let mut buf = Vec::new();
        let mut b = [0u8; 2048];
        let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
        while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
            match s.read(&mut b) {
                Ok(0) | Err(_) => break,
                Ok(n) => buf.extend_from_slice(&b[..n]),
            }
        }
        String::from_utf8_lossy(&buf).to_string()
    }

    fn env(base: &str) {
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        std::env::set_var("MAGNETO_API_TOKEN", TOKEN);
    }

    fn call(rt: &tokio::runtime::Runtime, days: i64, seq: u64) -> serde_json::Value {
        rt.block_on(async { fetch_energy_daily(days, seq).await.expect("Ok") })
    }

    fn serve(code: u16, body: &str) -> (String, Arc<Mutex<Vec<(String, bool)>>>) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                let auth = req.lines().any(|h| h.to_ascii_lowercase() == format!("authorization: bearer {TOKEN}"));
                lg.lock().unwrap().push((line, auth));
                let _ = write!(
                    s,
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (format!("http://{addr}"), log)
    }

    fn serve_slow(delay: Duration, headers: bool, body: &str) -> (String, Arc<Mutex<Vec<String>>>) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            let mut n = 0u32;
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                n += 1;
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                lg.lock().unwrap().push(format!("accept {n} {line}"));
                if n == 1 {
                    let t0 = Instant::now();
                    let _ = s.set_read_timeout(Some(Duration::from_millis(40)));
                    if !headers {
                        let _ = write!(
                            s,
                            "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
                            body.len()
                        );
                        let _ = s.flush();
                    }
                    let mut closed = false;
                    while t0.elapsed() < delay {
                        let mut b = [0u8; 8];
                        match s.read(&mut b) {
                            Ok(0) => {
                                closed = true;
                                break;
                            }
                            Err(e) if e.kind() == ErrorKind::WouldBlock || e.kind() == ErrorKind::TimedOut => {}
                            Err(_) => {
                                closed = true;
                                break;
                            }
                            Ok(_) => {}
                        }
                    }
                    lg.lock().unwrap().push(format!("first closed={closed}"));
                    if !closed {
                        if headers {
                            let _ = write!(
                                s,
                                "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                                body.len()
                            );
                        } else {
                            let _ = s.write_all(body.as_bytes());
                        }
                    }
                } else {
                    let _ = write!(
                        s,
                        "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                        body.len()
                    );
                }
            }
        });
        (format!("http://{addr}"), log)
    }

    #[test]
    fn energy_daily_days_validation() {
        assert!(!energy_daily_days_ok(0));
        assert!(!energy_daily_days_ok(-1));
        assert!(!energy_daily_days_ok(400));
        assert!(energy_daily_days_ok(1));
        assert!(energy_daily_days_ok(31));
        assert!(energy_daily_days_ok(399));
    }

    #[test]
    fn energy_daily_pick_exact_keys_and_source() {
        let body: serde_json::Value = serde_json::from_str(OK).unwrap();
        let picked = energy_daily_pick(&body).expect("pick");
        assert_eq!(picked.as_object().unwrap().len(), 10);
        assert_eq!(picked["source"], ENERGY_DAILY_SOURCE);
        let mut extra = body.clone();
        extra.as_object_mut().unwrap().insert("total_eur".into(), json!(1.23));
        assert!(energy_daily_pick(&extra).is_none());
        let mut snap5 = body.clone();
        snap5["snapshots"].as_object_mut().unwrap().insert("eur".into(), json!(1));
        assert!(energy_daily_pick(&snap5).is_none());
        let mut tot5 = body.clone();
        tot5["totals"].as_object_mut().unwrap().insert("days_priced".into(), json!(0));
        assert!(energy_daily_pick(&tot5).is_none());
        let mut row7 = body.clone();
        row7["days"][0].as_object_mut().unwrap().insert("kwh_eur".into(), json!(0));
        assert!(energy_daily_pick(&row7).is_none());
        let mut empty = body.clone();
        empty["source"] = json!("");
        assert!(energy_daily_pick(&empty).is_none());
        let mut nonstr = body.clone();
        nonstr["source"] = json!(1);
        assert!(energy_daily_pick(&nonstr).is_none());
        let mut forged = body;
        forged["source"] = json!("forged source");
        assert!(energy_daily_pick(&forged).is_none(), "N-3 mismatched non-empty source");
    }

    #[test]
    fn energy_daily_result_closed_envelope() {
        assert_eq!(energy_daily_result(EnergyDailyOutcome::Status(401))["reason"], "unauthorized");
        assert_eq!(energy_daily_result(EnergyDailyOutcome::Status(404))["reason"], "not_found");
        assert_eq!(
            energy_daily_result(EnergyDailyOutcome::Unavailable(Some(json!({"detail": "timezone unavailable"}))))["reason"],
            "tz"
        );
        assert_eq!(
            energy_daily_result(EnergyDailyOutcome::Unavailable(Some(json!({"detail": "no energy snapshots yet"}))))["reason"],
            "wait"
        );
        assert_eq!(energy_daily_result(EnergyDailyOutcome::Send { timeout: true })["reason"], "timeout");
        assert_eq!(energy_daily_result(EnergyDailyOutcome::BodyRead { timeout: false })["reason"], "bad_json");
        assert_eq!(energy_daily_result(EnergyDailyOutcome::Json(json!({"nope": true})))["reason"], "bad_payload");
        let body: serde_json::Value = serde_json::from_str(OK).unwrap();
        let ok = energy_daily_result(EnergyDailyOutcome::Json(body));
        assert_eq!(ok["code"], 200);
        assert!(ok["reason"].is_null());
    }

    #[test]
    fn energy_daily_invalid_days_sends_nothing() {
        let _g = env_lock();
        let (base, log) = serve(200, OK);
        env(&base);
        let rt = rt();
        for days in [0, -1, 400] {
            let v = call(&rt, days, 1);
            assert_eq!(v["reason"], "invalid_days");
        }
        std::thread::sleep(Duration::from_millis(80));
        assert_eq!(log.lock().unwrap().len(), 0, "rejected days sends nothing");
        let ok = call(&rt, 31, 2);
        assert_eq!(ok["code"], 200);
        assert!(ok["reason"].is_null());
        let got = log.lock().unwrap().clone();
        assert_eq!(got[0].0, "GET /telemetry/mystique/energy/daily?days=31 HTTP/1.1");
        assert!(got[0].1, "bearer present");
        assert!(!ok.to_string().contains(TOKEN));
    }

    #[test]
    fn energy_daily_statuses_401_404_503() {
        let _g = env_lock();
        let rt = rt();
        let cases = [
            (401, r#"{"detail":"Invalid token"}"#, 401, "unauthorized"),
            (404, r#"{"detail":"Not Found"}"#, 404, "not_found"),
            (503, r#"{"detail":"timezone unavailable"}"#, 503, "tz"),
            (503, r#"{"detail":"no energy snapshots yet"}"#, 503, "wait"),
            (500, r#"{"detail":"MAGNETO_API_TOKEN is not configured"}"#, 500, "http_error"),
        ];
        for (code, raw, want_code, reason) in cases {
            let (base, _) = serve(code, raw);
            env(&base);
            let v = call(&rt, 31, 4);
            assert_eq!(v["code"], want_code, "{reason}");
            assert_eq!(v["reason"], reason, "{reason}");
            assert!(v["body"].is_null());
            let text = v.to_string();
            for leaked in ["Invalid token", "Not Found", "not configured", TOKEN] {
                assert!(!text.contains(leaked), "{leaked}");
            }
        }
        let (base, _) = serve(200, "{");
        env(&base);
        let bad = call(&rt, 31, 5);
        assert_eq!(bad["reason"], "bad_json");
        let mut forged: serde_json::Value = serde_json::from_str(OK).unwrap();
        forged["source"] = json!("forged source");
        let (base2, _) = serve(200, &forged.to_string());
        env(&base2);
        let payload = call(&rt, 31, 6);
        assert_eq!(payload["reason"], "bad_payload");
    }

    #[test]
    fn energy_daily_perform_uses_sensitive_weeks_bearer() {
        let auth = weeks_bearer(TOKEN).expect("bearer");
        assert!(auth.is_sensitive(), "weeks_bearer marks the header sensitive");
        let src = include_str!("lib.rs");
        let start = src.find("async fn energy_daily_perform").expect("perform");
        let end = src[start..].find("async fn fetch_energy_daily").expect("command") + start;
        let body = &src[start..end];
        assert!(body.contains("weeks_bearer(&tok)"), "perform builds auth via weeks_bearer");
        assert!(body.contains("reqwest::header::AUTHORIZATION"));
    }

    #[test]
    fn energy_daily_supersede_during_headers() {
        let _g = env_lock();
        let (base, log) = serve_slow(Duration::from_millis(1500), true, OK);
        env(&base);
        let rt = rt();
        let (older, late, newer, elapsed) = rt.block_on(async {
            let older = tokio::spawn(fetch_energy_daily(31, 20));
            tokio::time::sleep(Duration::from_millis(40)).await;
            let late = fetch_energy_daily(31, 10).await.unwrap();
            let t0 = Instant::now();
            let newer = fetch_energy_daily(31, 21).await.unwrap();
            let older = older.await.unwrap().unwrap();
            (older, late, newer, t0.elapsed())
        });
        assert_eq!(late["reason"], "superseded");
        assert_eq!(older["reason"], "superseded");
        assert_eq!(newer["code"], 200, "{newer}");
        assert!(elapsed < Duration::from_millis(800), "header abort took {elapsed:?}");
        let t0 = Instant::now();
        while t0.elapsed() < Duration::from_secs(2) && !log.lock().unwrap().iter().any(|l| l.contains("closed=")) {
            std::thread::sleep(Duration::from_millis(20));
        }
        let lines = log.lock().unwrap().clone();
        assert!(lines.iter().any(|l| l.contains("closed=true")), "{lines:?}");
        assert_eq!(lines.iter().filter(|l| l.starts_with("accept")).count(), 2, "{lines:?}");
    }

    #[test]
    fn energy_daily_supersede_during_body() {
        let _g = env_lock();
        let (base, log) = serve_slow(Duration::from_millis(1500), false, OK);
        env(&base);
        let rt = rt();
        let (older, newer, elapsed) = rt.block_on(async {
            let older = tokio::spawn(fetch_energy_daily(31, 30));
            tokio::time::sleep(Duration::from_millis(40)).await;
            let t0 = Instant::now();
            let newer = fetch_energy_daily(31, 31).await.unwrap();
            let older = older.await.unwrap().unwrap();
            (older, newer, t0.elapsed())
        });
        assert_eq!(older["reason"], "superseded");
        assert_eq!(newer["code"], 200, "{newer}");
        assert!(elapsed < Duration::from_millis(800), "body abort took {elapsed:?}");
        let t0 = Instant::now();
        while t0.elapsed() < Duration::from_secs(2) && !log.lock().unwrap().iter().any(|l| l.contains("closed=")) {
            std::thread::sleep(Duration::from_millis(20));
        }
        assert!(log.lock().unwrap().iter().any(|l| l.contains("closed=true")));
    }

    #[test]
    fn energy_daily_empty_token_sends_nothing() {
        let _g = env_lock();
        let (base, log) = serve(200, OK);
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        let rt = rt();
        for blank in ["", "   ", "\t"] {
            std::env::set_var("MAGNETO_API_TOKEN", blank);
            let n = log.lock().unwrap().len();
            let v = call(&rt, 31, 9);
            assert_eq!(v, json!({"code": null, "body": null, "reason": "token_unset"}));
            std::thread::sleep(Duration::from_millis(80));
            assert_eq!(log.lock().unwrap().len(), n, "blank token sends no request");
        }
    }

    #[test]
    fn energy_daily_token_never_in_returned_envelope() {
        let _g = env_lock();
        let (base, _) = serve(200, OK);
        env(&base);
        let v = call(&rt(), 31, 40);
        assert!(v["reason"].is_null());
        assert!(!v.to_string().contains(TOKEN));
        let (base401, _) = serve(401, r#"{"detail":"Invalid token"}"#);
        env(&base401);
        let u = call(&rt(), 31, 41);
        assert_eq!(u["reason"], "unauthorized");
        assert!(!u.to_string().contains(TOKEN));
    }
}

#[cfg(test)]
mod daily_cost_tests {
    use super::*;
    use serde_json::json;
    use std::io::{ErrorKind, Read, Write};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    const TOKEN: &str = "t-daily-cost";
    const OK: &str = include_str!("../../scripts/fixtures/daily-cost-bodies/ok-31d.json");

    fn stop_if_ancestor_env() {
        let mut dir = std::env::current_dir().expect("cwd");
        loop {
            if dir.join(".env").exists() {
                panic!("STOP: ancestor .env present");
            }
            if !dir.pop() {
                break;
            }
        }
    }

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    fn read_head(s: &mut std::net::TcpStream) -> String {
        let mut buf = Vec::new();
        let mut b = [0u8; 2048];
        let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
        while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
            match s.read(&mut b) {
                Ok(0) | Err(_) => break,
                Ok(n) => buf.extend_from_slice(&b[..n]),
            }
        }
        String::from_utf8_lossy(&buf).to_string()
    }

    fn env(base: &str) {
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        std::env::set_var("MAGNETO_API_TOKEN", TOKEN);
    }

    fn call(rt: &tokio::runtime::Runtime, days: i64, seq: u64) -> serde_json::Value {
        rt.block_on(async { fetch_energy_daily_cost(days, seq).await.expect("Ok") })
    }

    fn serve(code: u16, body: &str) -> (String, Arc<Mutex<Vec<(String, bool)>>>) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                let auth = req.lines().any(|h| h.to_ascii_lowercase() == format!("authorization: bearer {TOKEN}"));
                lg.lock().unwrap().push((line, auth));
                let _ = write!(
                    s,
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (format!("http://{addr}"), log)
    }

    fn serve_slow(delay: Duration, headers: bool, body: &str) -> (String, Arc<Mutex<Vec<String>>>) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            let mut n = 0u32;
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                n += 1;
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                lg.lock().unwrap().push(format!("accept {n} {line}"));
                if n == 1 {
                    let t0 = Instant::now();
                    let _ = s.set_read_timeout(Some(Duration::from_millis(40)));
                    if !headers {
                        let _ = write!(
                            s,
                            "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
                            body.len()
                        );
                        let _ = s.flush();
                    }
                    let mut closed = false;
                    while t0.elapsed() < delay {
                        let mut b = [0u8; 8];
                        match s.read(&mut b) {
                            Ok(0) => {
                                closed = true;
                                break;
                            }
                            Err(e) if e.kind() == ErrorKind::WouldBlock || e.kind() == ErrorKind::TimedOut => {}
                            Err(_) => {
                                closed = true;
                                break;
                            }
                            Ok(_) => {}
                        }
                    }
                    lg.lock().unwrap().push(format!("first closed={closed}"));
                    if !closed {
                        if headers {
                            let _ = write!(
                                s,
                                "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                                body.len()
                            );
                        } else {
                            let _ = s.write_all(body.as_bytes());
                        }
                    }
                } else {
                    let _ = write!(
                        s,
                        "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                        body.len()
                    );
                }
            }
        });
        (format!("http://{addr}"), log)
    }

    #[test]
    fn daily_cost_token_unset_empty_string() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, OK);
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        let rt = rt();
        for blank in ["", "   ", "\t"] {
            std::env::set_var("MAGNETO_API_TOKEN", blank);
            let n = log.lock().unwrap().len();
            let v = call(&rt, 31, 9);
            assert_eq!(v, json!({"code": null, "body": null, "reason": "token_unset"}));
            std::thread::sleep(Duration::from_millis(80));
            assert_eq!(log.lock().unwrap().len(), n, "blank token sends no request");
        }
        std::env::set_var("MAGNETO_API_TOKEN", "");
    }

    #[test]
    fn daily_cost_invalid_days_sends_nothing() {
        stop_if_ancestor_env();
        let _g = env_lock();
        assert!(!daily_cost_days_ok(0));
        assert!(!daily_cost_days_ok(-1));
        assert!(!daily_cost_days_ok(400));
        assert!(daily_cost_days_ok(1));
        assert!(daily_cost_days_ok(31));
        assert!(daily_cost_days_ok(399));
        let (base, log) = serve(200, OK);
        env(&base);
        let rt = rt();
        for days in [0, -1, 400] {
            let v = call(&rt, days, 1);
            assert_eq!(v["reason"], "invalid_days");
        }
        std::thread::sleep(Duration::from_millis(80));
        assert_eq!(log.lock().unwrap().len(), 0, "rejected days sends nothing");
        let ok = call(&rt, 31, 2);
        assert_eq!(ok["code"], 200);
        assert!(ok["reason"].is_null());
        let got = log.lock().unwrap().clone();
        assert_eq!(got[0].0, "GET /telemetry/mystique/energy/daily/cost?days=31 HTTP/1.1");
        assert!(got[0].1, "bearer present");
        assert!(!ok.to_string().contains(TOKEN));
    }

    #[test]
    fn daily_cost_statuses_401_404_503() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let rt = rt();
        let cases = [
            (401, r#"{"detail":"Invalid token"}"#, 401, "unauthorized"),
            (404, r#"{"detail":"Not Found"}"#, 404, "not_found"),
            (503, r#"{"detail":"timezone unavailable"}"#, 503, "tz"),
            (503, r#"{"detail":"no energy snapshots yet"}"#, 503, "wait"),
            (500, r#"{"detail":"MAGNETO_API_TOKEN is not configured"}"#, 500, "http_error"),
        ];
        for (code, raw, want_code, reason) in cases {
            let (base, _) = serve(code, raw);
            env(&base);
            let v = call(&rt, 31, 4);
            assert_eq!(v["code"], want_code, "{reason}");
            assert_eq!(v["reason"], reason, "{reason}");
            assert!(v["body"].is_null());
            let text = v.to_string();
            for leaked in ["Invalid token", "Not Found", "not configured", TOKEN] {
                assert!(!text.contains(leaked), "{leaked}");
            }
        }
        let (base, _) = serve(200, "{");
        env(&base);
        let bad = call(&rt, 31, 5);
        assert_eq!(bad["reason"], "bad_json");
        assert_eq!(daily_cost_result(DailyCostOutcome::Status(401))["reason"], "unauthorized");
        assert_eq!(daily_cost_result(DailyCostOutcome::Send { timeout: true })["reason"], "timeout");
        let auth = weeks_bearer(TOKEN).expect("bearer");
        assert!(auth.is_sensitive(), "weeks_bearer marks the header sensitive");
        let src = include_str!("lib.rs");
        let start = src.find("async fn daily_cost_perform").expect("perform");
        let end = src[start..].find("async fn fetch_energy_daily_cost").expect("command") + start;
        let body = &src[start..end];
        assert!(body.contains("weeks_bearer(&tok)"), "perform builds auth via weeks_bearer");
        assert!(body.contains("reqwest::header::AUTHORIZATION"));
    }

    #[test]
    fn daily_cost_pick_allowlist_and_schema_passthrough() {
        stop_if_ancestor_env();
        let body: serde_json::Value = serde_json::from_str(OK).unwrap();
        let picked = daily_cost_pick(&body).expect("pick");
        assert_eq!(picked.as_object().unwrap().len(), 11);
        assert_eq!(picked["source"], DAILY_COST_SOURCE);
        assert_eq!(picked["schema_version"], 1);
        let mut extra = body.clone();
        extra.as_object_mut().unwrap().insert("priced".into(), json!(true));
        assert!(daily_cost_pick(&extra).is_none());
        let mut snap5 = body.clone();
        snap5["snapshots"].as_object_mut().unwrap().insert("eur".into(), json!(1));
        assert!(daily_cost_pick(&snap5).is_none());
        let mut tot11 = body.clone();
        tot11["totals"].as_object_mut().unwrap().insert("extra".into(), json!(0));
        assert!(daily_cost_pick(&tot11).is_none());
        let mut row10 = body.clone();
        row10["days"][0].as_object_mut().unwrap().insert("priced".into(), json!(true));
        assert!(daily_cost_pick(&row10).is_none());
        let mut empty = body.clone();
        empty["source"] = json!("");
        assert!(daily_cost_pick(&empty).is_none());
        let mut forged = body.clone();
        forged["source"] = json!("forged source");
        assert!(daily_cost_pick(&forged).is_none());
        let mut schema2 = body;
        schema2["schema_version"] = json!(2);
        let passed = daily_cost_pick(&schema2).expect("N-3 schema_version 2 is sealed, not bad_payload");
        assert_eq!(passed["schema_version"], 2);
        assert_eq!(daily_cost_result(DailyCostOutcome::Json(schema2))["reason"], serde_json::Value::Null);
        assert_eq!(daily_cost_result(DailyCostOutcome::Json(json!({"nope": true})))["reason"], "bad_payload");
    }

    #[test]
    fn daily_cost_supersede_and_drop() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve_slow(Duration::from_millis(1500), true, OK);
        env(&base);
        let rt = rt();
        let (older, late, newer, elapsed) = rt.block_on(async {
            let older = tokio::spawn(fetch_energy_daily_cost(31, 20));
            tokio::time::sleep(Duration::from_millis(40)).await;
            let late = fetch_energy_daily_cost(31, 10).await.unwrap();
            let t0 = Instant::now();
            let newer = fetch_energy_daily_cost(31, 21).await.unwrap();
            let older = older.await.unwrap().unwrap();
            (older, late, newer, t0.elapsed())
        });
        assert_eq!(late["reason"], "superseded");
        assert_eq!(older["reason"], "superseded");
        assert_eq!(newer["code"], 200, "{newer}");
        assert!(elapsed < Duration::from_millis(800), "header abort took {elapsed:?}");
        let t0 = Instant::now();
        while t0.elapsed() < Duration::from_secs(2) && !log.lock().unwrap().iter().any(|l| l.contains("closed=")) {
            std::thread::sleep(Duration::from_millis(20));
        }
        let lines = log.lock().unwrap().clone();
        assert!(lines.iter().any(|l| l.contains("closed=true")), "{lines:?}");
        assert_eq!(lines.iter().filter(|l| l.starts_with("accept")).count(), 2, "{lines:?}");
        let slot = daily_cost_lock();
        assert!(!slot.inflight, "Drop guard clears inflight");
        assert!(slot.abort.is_none(), "Drop guard clears abort");
    }

    #[test]
    fn daily_cost_200_roundtrip() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, OK);
        env(&base);
        let v = call(&rt(), 31, 40);
        assert_eq!(v["code"], 200);
        assert!(v["reason"].is_null());
        assert_eq!(v["body"]["days_requested"], 31);
        assert_eq!(v["body"]["source"], DAILY_COST_SOURCE);
        assert!(!v.to_string().contains(TOKEN));
        let got = log.lock().unwrap().clone();
        assert_eq!(got[0].0, "GET /telemetry/mystique/energy/daily/cost?days=31 HTTP/1.1");
        let (base401, _) = serve(401, r#"{"detail":"Invalid token"}"#);
        env(&base401);
        let u = call(&rt(), 31, 41);
        assert_eq!(u["reason"], "unauthorized");
        assert!(!u.to_string().contains(TOKEN));
        let mut forged: serde_json::Value = serde_json::from_str(OK).unwrap();
        forged["source"] = json!("forged source");
        let (base2, _) = serve(200, &forged.to_string());
        env(&base2);
        let payload = call(&rt(), 31, 42);
        assert_eq!(payload["reason"], "bad_payload");
    }
}

#[cfg(test)]
mod dht_history_tests {
    use super::*;
    use serde_json::json;
    use std::io::{ErrorKind, Read, Write};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    const TOKEN: &str = "t-dht-history";
    const OK: &str = include_str!("../../scripts/fixtures/dht-history-bodies/ok-1h.json");

    fn stop_if_ancestor_env() {
        let mut dir = std::env::current_dir().expect("cwd");
        loop {
            if dir.join(".env").exists() {
                panic!("STOP: ancestor .env present");
            }
            if !dir.pop() {
                break;
            }
        }
    }

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    fn read_head(s: &mut std::net::TcpStream) -> String {
        let mut buf = Vec::new();
        let mut b = [0u8; 2048];
        let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
        while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
            match s.read(&mut b) {
                Ok(0) | Err(_) => break,
                Ok(n) => buf.extend_from_slice(&b[..n]),
            }
        }
        String::from_utf8_lossy(&buf).to_string()
    }

    fn env(base: &str) {
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        std::env::set_var("MAGNETO_API_TOKEN", TOKEN);
    }

    fn call(rt: &tokio::runtime::Runtime, window_s: i64, seq: u64) -> serde_json::Value {
        rt.block_on(async { fetch_sabretooth_dht_history(window_s, seq).await.expect("Ok") })
    }

    fn serve(code: u16, body: &str) -> (String, Arc<Mutex<Vec<(String, bool)>>>) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                let auth = req.lines().any(|h| h.to_ascii_lowercase() == format!("authorization: bearer {TOKEN}"));
                lg.lock().unwrap().push((line, auth));
                let _ = write!(
                    s,
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (format!("http://{addr}"), log)
    }

    fn serve_slow(delay: Duration, headers: bool, body: &str) -> (String, Arc<Mutex<Vec<String>>>) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            let mut n = 0u32;
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                n += 1;
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                lg.lock().unwrap().push(format!("accept {n} {line}"));
                if n == 1 {
                    let t0 = Instant::now();
                    let _ = s.set_read_timeout(Some(Duration::from_millis(40)));
                    if !headers {
                        let _ = write!(
                            s,
                            "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
                            body.len()
                        );
                        let _ = s.flush();
                    }
                    let mut closed = false;
                    while t0.elapsed() < delay {
                        let mut b = [0u8; 8];
                        match s.read(&mut b) {
                            Ok(0) => {
                                closed = true;
                                break;
                            }
                            Err(e) if e.kind() == ErrorKind::WouldBlock || e.kind() == ErrorKind::TimedOut => {}
                            Err(_) => {
                                closed = true;
                                break;
                            }
                            Ok(_) => {}
                        }
                    }
                    lg.lock().unwrap().push(format!("first closed={closed}"));
                    if !closed {
                        if headers {
                            let _ = write!(
                                s,
                                "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                                body.len()
                            );
                        } else {
                            let _ = s.write_all(body.as_bytes());
                        }
                    }
                } else {
                    let _ = write!(
                        s,
                        "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                        body.len()
                    );
                }
            }
        });
        (format!("http://{addr}"), log)
    }

    fn leak_free(v: &serde_json::Value) {
        let text = v.to_string();
        for leaked in [TOKEN, "Bearer", "http://", "no live dht samples yet", "Invalid token", "Not Found", "not configured"] {
            assert!(!text.contains(leaked), "{leaked}");
        }
    }

    #[test]
    fn dht_history_token_unset_empty_string() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, OK);
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        let rt = rt();
        for blank in ["", "   ", "\t"] {
            std::env::set_var("MAGNETO_API_TOKEN", blank);
            let n = log.lock().unwrap().len();
            let v = call(&rt, 3600, 9);
            assert_eq!(v, json!({"code": null, "body": null, "reason": "token_unset"}));
            let bad = call(&rt, 59, 10);
            assert_eq!(bad["reason"], "token_unset", "token presence is checked before the window range");
            std::thread::sleep(Duration::from_millis(80));
            assert_eq!(log.lock().unwrap().len(), n, "blank token sends no request");
        }
        std::env::set_var("MAGNETO_API_TOKEN", "");
    }

    #[test]
    fn dht_history_invalid_window_sends_nothing() {
        stop_if_ancestor_env();
        let _g = env_lock();
        assert!(!dht_history_window_ok(59));
        assert!(!dht_history_window_ok(86401));
        assert!(!dht_history_window_ok(0));
        assert!(!dht_history_window_ok(-1));
        assert!(!dht_history_window_ok(i64::MIN));
        assert!(dht_history_window_ok(60));
        assert!(dht_history_window_ok(86400));
        let (base, log) = serve(200, OK);
        env(&base);
        let rt = rt();
        for window_s in [59, 86401, 0, -1, i64::MIN] {
            let v = call(&rt, window_s, 1);
            assert_eq!(v["reason"], "invalid_window");
        }
        std::thread::sleep(Duration::from_millis(80));
        assert_eq!(log.lock().unwrap().len(), 0, "rejected window sends nothing");
        let lo = call(&rt, 60, 2);
        assert_eq!(lo["code"], 200);
        let hi = call(&rt, 86400, 3);
        assert_eq!(hi["code"], 200);
        let got = log.lock().unwrap().clone();
        assert_eq!(got[0].0, "GET /telemetry/sabretooth/dht/history?window_s=60 HTTP/1.1");
        assert_eq!(got[1].0, "GET /telemetry/sabretooth/dht/history?window_s=86400 HTTP/1.1");
        assert!(got[0].1 && got[1].1, "bearer present");
    }

    #[test]
    fn dht_history_statuses_401_403_404_422_503() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let rt = rt();
        let cases = [
            (401, r#"{"detail":"Invalid token"}"#, 401, "unauthorized"),
            (403, r#"{"detail":"no"}"#, 401, "unauthorized"),
            (404, r#"{"detail":"Not Found"}"#, 404, "not_found"),
            (422, r#"{"detail":[{"type":"greater_than_equal","loc":["query","window_s"]}]}"#, 422, "http_error"),
            (503, r#"{"detail":"no live dht samples yet"}"#, 503, "wait"),
            (503, r#"{"detail":"unavailable"}"#, 503, "http_error"),
            (500, r#"{"detail":"MAGNETO_API_TOKEN is not configured"}"#, 500, "http_error"),
        ];
        for (code, raw, want_code, reason) in cases {
            let (base, _) = serve(code, raw);
            env(&base);
            let v = call(&rt, 3600, 4);
            assert_eq!(v["code"], want_code, "{reason}");
            assert_eq!(v["reason"], reason, "{reason}");
            assert!(v["body"].is_null());
            leak_free(&v);
        }
        let (base, _) = serve(200, "{");
        env(&base);
        let bad = call(&rt, 3600, 5);
        assert_eq!(bad["reason"], "bad_json");
        assert_eq!(dht_history_result(DhtHistoryOutcome::Status(401))["reason"], "unauthorized");
        assert_eq!(dht_history_result(DhtHistoryOutcome::Status(403))["reason"], "unauthorized");
        assert_eq!(dht_history_result(DhtHistoryOutcome::Send { timeout: true })["reason"], "timeout");
        let auth = weeks_bearer(TOKEN).expect("bearer");
        assert!(auth.is_sensitive(), "weeks_bearer marks the header sensitive");
        let src = include_str!("lib.rs");
        let start = src.find("async fn dht_history_perform").expect("perform");
        let end = src[start..].find("async fn fetch_sabretooth_dht_history").expect("command") + start;
        let body = &src[start..end];
        assert!(body.contains("weeks_bearer(&tok)"), "perform builds auth via weeks_bearer");
        assert!(body.contains("reqwest::header::AUTHORIZATION"));
    }

    #[test]
    fn dht_history_pick_seven_levels_and_schema_passthrough() {
        stop_if_ancestor_env();
        let body: serde_json::Value = serde_json::from_str(OK).unwrap();
        let picked = dht_history_pick(&body).expect("pick");
        assert_eq!(picked.as_object().unwrap().len(), 14);
        assert_eq!(picked["source"], DHT_HISTORY_SOURCE);
        assert_eq!(picked["schema_version"], 1);
        let mut extra = body.clone();
        extra.as_object_mut().unwrap().insert("priced".into(), json!(true));
        assert!(dht_history_pick(&extra).is_none());
        let mut miss = body.clone();
        miss.as_object_mut().unwrap().remove("ring");
        assert!(dht_history_pick(&miss).is_none());
        let mut c6 = body.clone();
        c6["counter"].as_object_mut().unwrap().insert("extra".into(), json!(1));
        assert!(dht_history_pick(&c6).is_none());
        let mut m4 = body.clone();
        m4["api_mqtt"].as_object_mut().unwrap().insert("extra".into(), json!(1));
        assert!(dht_history_pick(&m4).is_none());
        let mut l6 = body.clone();
        l6["last"].as_object_mut().unwrap().insert("extra".into(), json!(1));
        assert!(dht_history_pick(&l6).is_none());
        let mut t6 = body.clone();
        t6["temperature_c"].as_object_mut().unwrap().insert("extra".into(), json!(1));
        assert!(dht_history_pick(&t6).is_none());
        let mut h6 = body.clone();
        h6["humidity_pct"].as_object_mut().unwrap().insert("extra".into(), json!(1));
        assert!(dht_history_pick(&h6).is_none());
        let mut r5 = body.clone();
        r5["ring"].as_object_mut().unwrap().insert("extra".into(), json!(1));
        assert!(dht_history_pick(&r5).is_none());
        let mut empty = body.clone();
        empty["source"] = json!("");
        assert!(dht_history_pick(&empty).is_none());
        let mut schema2 = body;
        schema2["schema_version"] = json!(2);
        let passed = dht_history_pick(&schema2).expect("schema_version 2 is sealed, not bad_payload");
        assert_eq!(passed["schema_version"], 2);
        assert_eq!(dht_history_result(DhtHistoryOutcome::Json(schema2))["reason"], serde_json::Value::Null);
        assert_eq!(dht_history_result(DhtHistoryOutcome::Json(json!({"nope": true})))["reason"], "bad_payload");
    }

    #[test]
    fn dht_history_supersede_and_drop() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve_slow(Duration::from_millis(1500), true, OK);
        env(&base);
        let rt = rt();
        let (older, late, newer, elapsed) = rt.block_on(async {
            let older = tokio::spawn(fetch_sabretooth_dht_history(3600, 20));
            tokio::time::sleep(Duration::from_millis(40)).await;
            let late = fetch_sabretooth_dht_history(3600, 10).await.unwrap();
            let t0 = Instant::now();
            let newer = fetch_sabretooth_dht_history(3600, 21).await.unwrap();
            let older = older.await.unwrap().unwrap();
            (older, late, newer, t0.elapsed())
        });
        assert_eq!(late["reason"], "superseded");
        assert_eq!(older["reason"], "superseded");
        assert_eq!(newer["code"], 200, "{newer}");
        assert!(elapsed < Duration::from_millis(800), "header abort took {elapsed:?}");
        let t0 = Instant::now();
        while t0.elapsed() < Duration::from_secs(2) && !log.lock().unwrap().iter().any(|l| l.contains("closed=")) {
            std::thread::sleep(Duration::from_millis(20));
        }
        let lines = log.lock().unwrap().clone();
        assert!(lines.iter().any(|l| l.contains("closed=true")), "{lines:?}");
        assert_eq!(lines.iter().filter(|l| l.starts_with("accept")).count(), 2, "{lines:?}");
        let slot = dht_history_lock();
        assert!(!slot.inflight, "Drop guard clears inflight");
        assert!(slot.abort.is_none(), "Drop guard clears abort");
    }

    #[test]
    fn dht_history_200_roundtrip_url_and_bearer() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, OK);
        env(&base);
        let v = call(&rt(), 3600, 40);
        assert_eq!(v["code"], 200);
        assert!(v["reason"].is_null());
        assert_eq!(v["body"]["window_s"], 3600);
        assert_eq!(v["body"]["source"], DHT_HISTORY_SOURCE);
        leak_free(&v);
        let got = log.lock().unwrap().clone();
        assert_eq!(got[0].0, "GET /telemetry/sabretooth/dht/history?window_s=3600 HTTP/1.1");
        assert!(got[0].1, "Authorization Bearer present upstream");
        let (base401, _) = serve(401, r#"{"detail":"Invalid token"}"#);
        env(&base401);
        let u = call(&rt(), 3600, 41);
        assert_eq!(u["reason"], "unauthorized");
        leak_free(&u);
        let mut forged: serde_json::Value = serde_json::from_str(OK).unwrap();
        forged["source"] = json!("forged source");
        let (base2, _) = serve(200, &forged.to_string());
        env(&base2);
        let payload = call(&rt(), 3600, 42);
        assert_eq!(payload["reason"], "bad_payload");
    }

    #[test]
    fn dht_history_timeout_and_unreachable() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve_slow(Duration::from_millis(6500), true, OK);
        env(&base);
        let timed = call(&rt(), 3600, 50);
        assert_eq!(timed["reason"], "timeout");
        leak_free(&timed);
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        drop(listener);
        env(&format!("http://{addr}"));
        let down = call(&rt(), 3600, 51);
        assert_eq!(down["reason"], "unreachable");
        leak_free(&down);
    }

    #[test]
    fn dht_history_closed_envelope_no_token_or_url() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let rt = rt();
        let (base, _) = serve(200, OK);
        env(&base);
        leak_free(&call(&rt, 3600, 60));
        let (base401, _) = serve(401, r#"{"detail":"Invalid token"}"#);
        env(&base401);
        leak_free(&call(&rt, 3600, 61));
        let (base503, _) = serve(503, r#"{"detail":"no live dht samples yet"}"#);
        env(&base503);
        leak_free(&call(&rt, 3600, 62));
        std::env::set_var("MAGNETO_API_TOKEN", "");
        leak_free(&call(&rt, 3600, 63));
        env(&base);
        leak_free(&call(&rt, 59, 64));
        let src = include_str!("lib.rs");
        let gh = src.find("generate_handler!").expect("handler");
        let block = &src[gh..src[gh..].find(']').unwrap() + gh];
        let daily = block.find("fetch_energy_daily_cost").expect("daily cost");
        let hist = block.find("fetch_sabretooth_dht_history").expect("dht history");
        assert!(hist > daily, "command registered after fetch_energy_daily_cost");
        let cmd = src.find("async fn fetch_sabretooth_dht_history").expect("command");
        let cmd_body = &src[cmd..src[cmd..].find("mod energy_today_parse_tests").unwrap() + cmd];
        let tok_at = cmd_body.find("token_unset").expect("token_unset");
        let win_at = cmd_body.find("invalid_window").expect("invalid_window");
        assert!(tok_at < win_at, "token presence is checked before the window range");
    }
}

#[cfg(test)]
mod led_mode_tests {
    use super::*;
    use serde_json::json;
    use std::io::{ErrorKind, Read, Write};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    const TOKEN: &str = "t-led-mode";
    const OK: &str = include_str!("../../scripts/fixtures/led-mode-bodies/both_solid_retained.json");

    fn stop_if_ancestor_env() {
        let mut dir = std::env::current_dir().expect("cwd");
        loop {
            if dir.join(".env").exists() {
                panic!("STOP: ancestor .env present");
            }
            if !dir.pop() {
                break;
            }
        }
    }

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    fn read_head(s: &mut std::net::TcpStream) -> String {
        let mut buf = Vec::new();
        let mut b = [0u8; 2048];
        let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
        while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
            match s.read(&mut b) {
                Ok(0) | Err(_) => break,
                Ok(n) => buf.extend_from_slice(&b[..n]),
            }
        }
        String::from_utf8_lossy(&buf).to_string()
    }

    fn env(base: &str) {
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        std::env::set_var("MAGNETO_API_TOKEN", TOKEN);
    }

    fn call(rt: &tokio::runtime::Runtime) -> serde_json::Value {
        rt.block_on(async { fetch_sabretooth_led_mode().await.expect("Ok") })
    }

    fn serve(code: u16, body: &str) -> (String, Arc<Mutex<Vec<(String, bool)>>>) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                let auth = req.lines().any(|h| h.to_ascii_lowercase() == format!("authorization: bearer {TOKEN}"));
                lg.lock().unwrap().push((line, auth));
                let _ = write!(
                    s,
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (format!("http://{addr}"), log)
    }

    fn serve_slow(delay: Duration, body: &str) -> String {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let _ = read_head(&mut s);
                std::thread::sleep(delay);
                let _ = write!(
                    s,
                    "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        format!("http://{addr}")
    }

    fn leak_free(v: &serde_json::Value) {
        let text = v.to_string();
        for leaked in [TOKEN, "Bearer", "http://", "Missing or invalid", "Not Found", "not configured"] {
            assert!(!text.contains(leaked), "{leaked}");
        }
        assert!(v.get("code").is_some() && v.get("body").is_some() && v.get("reason").is_some());
        assert_eq!(v.as_object().map(|o| o.len()), Some(3));
    }

    #[test]
    fn led_mode_token_unset_empty_string() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, OK);
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        let rt = rt();
        for blank in ["", "   ", "\t"] {
            std::env::set_var("MAGNETO_API_TOKEN", blank);
            let n = log.lock().unwrap().len();
            let v = call(&rt);
            assert_eq!(v, json!({"code": null, "body": null, "reason": "token_unset"}));
            std::thread::sleep(Duration::from_millis(80));
            assert_eq!(log.lock().unwrap().len(), n, "blank token sends no request");
        }
        std::env::set_var("MAGNETO_API_TOKEN", "");
    }

    #[test]
    fn led_mode_200_roundtrip_url_and_bearer() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, OK);
        env(&base);
        let v = call(&rt());
        assert_eq!(v["code"], 200);
        assert!(v["reason"].is_null());
        assert_eq!(v["body"]["schema_version"], 1);
        assert_eq!(v["body"]["strips"][0]["id"], "asteroid-m");
        assert_eq!(v["body"]["strips"][1]["id"], "outdoor");
        leak_free(&v);
        let got = log.lock().unwrap().clone();
        assert_eq!(got[0].0, "GET /telemetry/sabretooth/led/mode HTTP/1.1");
        assert!(got[0].1, "Authorization Bearer present upstream");
    }

    #[test]
    fn led_mode_401_and_403_unauthorized() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let rt = rt();
        let (base401, _) = serve(401, r#"{"detail":"Missing or invalid Authorization header"}"#);
        env(&base401);
        let u = call(&rt);
        assert_eq!(u["code"], 401);
        assert_eq!(u["reason"], "unauthorized");
        assert!(u["body"].is_null());
        leak_free(&u);
        let (base403, _) = serve(403, r#"{"detail":"Forbidden"}"#);
        env(&base403);
        let f = call(&rt);
        assert_eq!(f["code"], 401);
        assert_eq!(f["reason"], "unauthorized");
        leak_free(&f);
    }

    #[test]
    fn led_mode_404_not_found() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(404, r#"{"detail":"Not Found"}"#);
        env(&base);
        let v = call(&rt());
        assert_eq!(v["code"], 404);
        assert_eq!(v["reason"], "not_found");
        leak_free(&v);
    }

    #[test]
    fn led_mode_500_http_error() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(500, r#"{"detail":"MAGNETO_API_TOKEN is not configured"}"#);
        env(&base);
        let v = call(&rt());
        assert_eq!(v["code"], 500);
        assert_eq!(v["reason"], "http_error");
        leak_free(&v);
    }

    #[test]
    fn led_mode_invalid_json_bad_json() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(200, "{");
        env(&base);
        let v = call(&rt());
        assert_eq!(v["code"], 200);
        assert_eq!(v["reason"], "bad_json");
        assert!(v["body"].is_null());
        leak_free(&v);
    }

    #[test]
    fn led_mode_timeout_and_unreachable() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let base = serve_slow(Duration::from_millis(6500), OK);
        env(&base);
        let timed = call(&rt());
        assert_eq!(timed["reason"], "timeout");
        leak_free(&timed);
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        drop(listener);
        env(&format!("http://{addr}"));
        let down = call(&rt());
        assert_eq!(down["reason"], "unreachable");
        leak_free(&down);
    }

    #[test]
    fn led_mode_closed_envelope_and_source_guards() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let rt = rt();
        let (base, _) = serve(200, OK);
        env(&base);
        leak_free(&call(&rt));
        let (base401, _) = serve(401, r#"{"detail":"Missing or invalid Authorization header"}"#);
        env(&base401);
        leak_free(&call(&rt));
        std::env::set_var("MAGNETO_API_TOKEN", "");
        leak_free(&call(&rt));
        let src = include_str!("lib.rs");
        assert!(src.lines().any(|l| l.trim() == "async fn fetch_sabretooth_led_mode() -> Result<serde_json::Value, String> {"));
        assert!(src.contains("LED_MODE_PATH: &str = \"/telemetry/sabretooth/led/mode\""));
        let gh = src.find("generate_handler!").expect("handler");
        let block = &src[gh..src[gh..].find(']').unwrap() + gh];
        let hist = block.find("fetch_sabretooth_dht_history").expect("dht history");
        let led = block.find("fetch_sabretooth_led_mode").expect("led mode");
        assert!(led > hist, "command registered after fetch_sabretooth_dht_history");
        let cmd = src.find("async fn fetch_sabretooth_led_mode()").expect("command");
        let cmd_body = &src[cmd..src[cmd..].find("mod energy_today_parse_tests").unwrap() + cmd];
        let tok_at = cmd_body.find("token_unset").expect("token_unset");
        let http_at = cmd_body.find("http()").expect("http");
        assert!(tok_at < http_at, "token_unset before HTTP");
        assert!(!cmd_body.contains(".post("));
        assert!(!cmd_body.contains("/control/"));
        let _ = Instant::now();
        let _ = ErrorKind::TimedOut;
    }
}

#[cfg(test)]
mod link_health_transitions_tests {
    use super::*;
    use serde_json::json;
    use std::io::{ErrorKind, Read, Write};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    const TOKEN: &str = "t-link-health-transitions";
    const F1: &str = include_str!("../../scripts/fixtures/link-health-transitions-bodies/api_gap_and_reconnect.json");
    const F2: &str = include_str!("../../scripts/fixtures/link-health-transitions-bodies/baseline_online_only.json");
    const F3: &str = include_str!("../../scripts/fixtures/link-health-transitions-bodies/cold_start.json");
    const F4: &str = include_str!("../../scripts/fixtures/link-health-transitions-bodies/limit_truncated.json");
    const F5: &str = include_str!("../../scripts/fixtures/link-health-transitions-bodies/link_down_past_grace.json");
    const F6: &str = include_str!("../../scripts/fixtures/link-health-transitions-bodies/live_flips_online_offline.json");
    const F7: &str = include_str!("../../scripts/fixtures/link-health-transitions-bodies/narrow_window_empty.json");
    const F8: &str = include_str!("../../scripts/fixtures/link-health-transitions-bodies/ring_cap_truncated.json");
    const F9: &str = include_str!("../../scripts/fixtures/link-health-transitions-bodies/unauthenticated_401.json");

    fn stop_if_ancestor_env() {
        let mut dir = std::env::current_dir().expect("cwd");
        loop {
            if dir.join(".env").exists() {
                panic!("STOP: ancestor .env present");
            }
            if !dir.pop() {
                break;
            }
        }
    }

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    fn read_head(s: &mut std::net::TcpStream) -> String {
        let mut buf = Vec::new();
        let mut b = [0u8; 2048];
        let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
        while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
            match s.read(&mut b) {
                Ok(0) | Err(_) => break,
                Ok(n) => buf.extend_from_slice(&b[..n]),
            }
        }
        String::from_utf8_lossy(&buf).to_string()
    }

    fn env(base: &str) {
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        std::env::set_var("MAGNETO_API_TOKEN", TOKEN);
    }

    fn call(rt: &tokio::runtime::Runtime, window_s: i64, limit: i64) -> serde_json::Value {
        rt.block_on(async { fetch_sabretooth_link_health_transitions(window_s, limit).await.expect("Ok") })
    }

    fn serve(code: u16, body: &str) -> (String, Arc<Mutex<Vec<(String, bool)>>>) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                let auth = req.lines().any(|h| h.to_ascii_lowercase() == format!("authorization: bearer {TOKEN}"));
                lg.lock().unwrap().push((line, auth));
                let _ = write!(
                    s,
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (format!("http://{addr}"), log)
    }

    fn serve_slow(delay: Duration, body: &str) -> String {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let _ = read_head(&mut s);
                std::thread::sleep(delay);
                let _ = write!(
                    s,
                    "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        format!("http://{addr}")
    }

    fn leak_free(v: &serde_json::Value) {
        let text = v.to_string();
        for leaked in [TOKEN, "Bearer", "http://", "Missing or invalid", "Not Found", "not configured"] {
            assert!(!text.contains(leaked), "{leaked}");
        }
        assert!(v.get("code").is_some() && v.get("body").is_some() && v.get("reason").is_some());
        assert_eq!(v.as_object().map(|o| o.len()), Some(3));
    }

    #[test]
    fn link_health_transitions_token_unset_before_range() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, F6);
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        std::env::set_var("MAGNETO_API_TOKEN", "");
        let v = call(&rt(), 59, 0);
        assert_eq!(v, json!({"code": null, "body": null, "reason": "token_unset"}));
        std::thread::sleep(Duration::from_millis(80));
        assert_eq!(log.lock().unwrap().len(), 0, "unset token sends no request");
        leak_free(&v);
    }

    #[test]
    fn link_health_transitions_range_boundaries() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, F6);
        env(&base);
        let rt = rt();
        for (w, l, reason) in [(59, 200, "invalid_window"), (86401, 200, "invalid_window"), (86400, 0, "invalid_limit"), (86400, 501, "invalid_limit")] {
            let n = log.lock().unwrap().len();
            let v = call(&rt, w, l);
            assert_eq!(v["reason"], reason);
            assert!(v["code"].is_null());
            std::thread::sleep(Duration::from_millis(40));
            assert_eq!(log.lock().unwrap().len(), n, "rejected range sends nothing");
        }
        let ok60 = call(&rt, 60, 1);
        assert_eq!(ok60["code"], 200);
        let ok_hi = call(&rt, 86400, 500);
        assert_eq!(ok_hi["code"], 200);
        leak_free(&ok60);
        leak_free(&ok_hi);
    }

    #[test]
    fn link_health_transitions_request_line_and_bearer() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, F6);
        env(&base);
        let v = call(&rt(), 900, 50);
        assert_eq!(v["code"], 200);
        leak_free(&v);
        let got = log.lock().unwrap().clone();
        assert_eq!(got[0].0, "GET /telemetry/sabretooth/link-health/transitions?window_s=900&limit=50 HTTP/1.1");
        assert!(got[0].1, "Authorization Bearer present upstream");
        let (base2, log2) = serve(200, F6);
        env(&base2);
        let d = call(&rt(), 86400, 200);
        assert_eq!(d["code"], 200);
        let got2 = log2.lock().unwrap().clone();
        assert_eq!(got2[0].0, "GET /telemetry/sabretooth/link-health/transitions?window_s=86400&limit=200 HTTP/1.1");
    }

    #[test]
    fn link_health_transitions_200_fixtures_passthrough() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let rt = rt();
        for body in [F1, F2, F3, F4, F5, F6, F7, F8] {
            let parsed: serde_json::Value = serde_json::from_str(body).unwrap();
            let (base, _) = serve(200, body);
            env(&base);
            let v = call(&rt, parsed["window_s"].as_i64().unwrap(), parsed["limit"].as_i64().unwrap());
            assert_eq!(v["code"], 200);
            assert!(v["reason"].is_null());
            assert_eq!(v["body"], parsed);
            leak_free(&v);
        }
    }

    #[test]
    fn link_health_transitions_401_and_403_unauthorized() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let rt = rt();
        let (base401, _) = serve(401, F9);
        env(&base401);
        let u = call(&rt, 86400, 200);
        assert_eq!(u["code"], 401);
        assert_eq!(u["reason"], "unauthorized");
        assert!(u["body"].is_null());
        leak_free(&u);
        let (base403, _) = serve(403, r#"{"detail":"Forbidden"}"#);
        env(&base403);
        let f = call(&rt, 86400, 200);
        assert_eq!(f["code"], 401);
        assert_eq!(f["reason"], "unauthorized");
        assert!(f["body"].is_null());
        leak_free(&f);
    }

    #[test]
    fn link_health_transitions_404_not_found() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(404, r#"{"detail":"Not Found"}"#);
        env(&base);
        let v = call(&rt(), 86400, 200);
        assert_eq!(v["code"], 404);
        assert_eq!(v["reason"], "not_found");
        leak_free(&v);
    }

    #[test]
    fn link_health_transitions_422_http_error() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(422, r#"{"detail":"query rejected"}"#);
        env(&base);
        let v = call(&rt(), 86400, 200);
        assert_eq!(v["code"], 422);
        assert_eq!(v["reason"], "http_error");
        assert!(v["body"].is_null());
        leak_free(&v);
    }

    #[test]
    fn link_health_transitions_500_http_error() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(500, r#"{"detail":"MAGNETO_API_TOKEN is not configured"}"#);
        env(&base);
        let v = call(&rt(), 86400, 200);
        assert_eq!(v["code"], 500);
        assert_eq!(v["reason"], "http_error");
        leak_free(&v);
    }

    #[test]
    fn link_health_transitions_bad_json_timeout_unreachable() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(200, "{");
        env(&base);
        let v = call(&rt(), 86400, 200);
        assert_eq!(v["code"], 200);
        assert_eq!(v["reason"], "bad_json");
        assert!(v["body"].is_null());
        leak_free(&v);
        let slow = serve_slow(Duration::from_millis(6500), F6);
        env(&slow);
        let timed = call(&rt(), 86400, 200);
        assert_eq!(timed["reason"], "timeout");
        leak_free(&timed);
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        drop(listener);
        env(&format!("http://{addr}"));
        let down = call(&rt(), 86400, 200);
        assert_eq!(down["reason"], "unreachable");
        leak_free(&down);
    }

    #[test]
    fn link_health_transitions_source_guards() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let src = include_str!("lib.rs");
        assert!(src.lines().any(|l| l.trim() == "async fn fetch_sabretooth_link_health_transitions(window_s: i64, limit: i64) -> Result<serde_json::Value, String> {"));
        assert!(src.contains("LINK_HEALTH_TRANSITIONS_PATH: &str = \"/telemetry/sabretooth/link-health/transitions\""));
        let gh = src.find("generate_handler!").expect("handler");
        let block = &src[gh..src[gh..].find(']').unwrap() + gh];
        let led = block.find("fetch_sabretooth_led_mode").expect("led mode");
        let tr = block.find("fetch_sabretooth_link_health_transitions").expect("transitions");
        assert!(tr > led, "command registered after fetch_sabretooth_led_mode");
        let cmd = src.find("async fn fetch_sabretooth_link_health_transitions").expect("command");
        let cmd_body = &src[cmd..src[cmd..].find("mod energy_today_parse_tests").unwrap() + cmd];
        let tok_at = cmd_body.find("token_unset").expect("token_unset");
        let win_at = cmd_body.find("invalid_window").expect("invalid_window");
        let lim_at = cmd_body.find("invalid_limit").expect("invalid_limit");
        assert!(tok_at < win_at && tok_at < lim_at, "token_unset before range");
        assert!(cmd_body.contains(".get("));
        assert!(!cmd_body.contains(".post("));
        assert!(!cmd_body.contains("/control/"));
        let (base, _) = serve(200, F6);
        env(&base);
        leak_free(&call(&rt(), 86400, 200));
        std::env::set_var("MAGNETO_API_TOKEN", "");
        leak_free(&call(&rt(), 86400, 200));
        let _ = Instant::now();
        let _ = ErrorKind::TimedOut;
    }
}

#[cfg(test)]
mod continuity_gaps_tests {
    use super::*;
    use serde_json::json;
    use std::io::{ErrorKind, Read, Write};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    const TOKEN: &str = "t-continuity-gaps";
    const F_BROKER: &str = include_str!("../../scripts/fixtures/power-continuity-gaps-bodies/broker_down_tail_api_gap.json");
    const F_COLD: &str = include_str!("../../scripts/fixtures/power-continuity-gaps-bodies/cold_start_503.json");
    const F_CONT: &str = include_str!("../../scripts/fixtures/power-continuity-gaps-bodies/continuous_no_gaps.json");
    const F_LIMIT: &str = include_str!("../../scripts/fixtures/power-continuity-gaps-bodies/limit_truncated.json");
    const F_MIXED: &str = include_str!("../../scripts/fixtures/power-continuity-gaps-bodies/mixed_kinds_newest_first.json");
    const F_NARROW: &str = include_str!("../../scripts/fixtures/power-continuity-gaps-bodies/narrow_window_no_gaps.json");
    const F_RING: &str = include_str!("../../scripts/fixtures/power-continuity-gaps-bodies/ring_cap_truncated.json");
    const F_SILENT: &str = include_str!("../../scripts/fixtures/power-continuity-gaps-bodies/silent_tail_gap.json");
    const F_401: &str = include_str!("../../scripts/fixtures/power-continuity-gaps-bodies/unauthenticated_401.json");

    fn stop_if_ancestor_env() {
        let mut dir = std::env::current_dir().expect("cwd");
        loop {
            if dir.join(".env").exists() {
                panic!("STOP: ancestor .env present");
            }
            if !dir.pop() {
                break;
            }
        }
    }

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    fn read_head(s: &mut std::net::TcpStream) -> String {
        let mut buf = Vec::new();
        let mut b = [0u8; 2048];
        let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
        while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
            match s.read(&mut b) {
                Ok(0) | Err(_) => break,
                Ok(n) => buf.extend_from_slice(&b[..n]),
            }
        }
        String::from_utf8_lossy(&buf).to_string()
    }

    fn env(base: &str) {
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        std::env::set_var("MAGNETO_API_TOKEN", TOKEN);
    }

    fn call(rt: &tokio::runtime::Runtime, window_s: i64, limit: i64) -> serde_json::Value {
        rt.block_on(async { fetch_mystique_power_continuity_gaps(window_s, limit).await.expect("Ok") })
    }

    fn serve(code: u16, body: &str) -> (String, Arc<Mutex<Vec<(String, bool)>>>) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                let auth = req.lines().any(|h| h.to_ascii_lowercase() == format!("authorization: bearer {TOKEN}"));
                lg.lock().unwrap().push((line, auth));
                let _ = write!(
                    s,
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (format!("http://{addr}"), log)
    }

    fn serve_slow(delay: Duration, body: &str) -> String {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let _ = read_head(&mut s);
                std::thread::sleep(delay);
                let _ = write!(
                    s,
                    "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        format!("http://{addr}")
    }

    fn leak_free(v: &serde_json::Value) {
        let text = v.to_string();
        for leaked in [TOKEN, "Bearer", "http://", "Missing or invalid", "Not Found", "not configured"] {
            assert!(!text.contains(leaked), "{leaked}");
        }
        assert!(v.get("code").is_some() && v.get("body").is_some() && v.get("reason").is_some());
        assert_eq!(v.as_object().map(|o| o.len()), Some(3));
    }

    #[test]
    fn continuity_gaps_token_unset_before_range() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, F_MIXED);
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        std::env::set_var("MAGNETO_API_TOKEN", "");
        let v = call(&rt(), 59, 501);
        assert_eq!(v, json!({"code": null, "body": null, "reason": "token_unset"}));
        std::thread::sleep(Duration::from_millis(80));
        assert_eq!(log.lock().unwrap().len(), 0, "unset token sends no request");
        leak_free(&v);
    }

    #[test]
    fn continuity_gaps_range_boundaries() {
        stop_if_ancestor_env();
        let _g = env_lock();
        assert!(continuity_gaps_window_ok(60));
        assert!(continuity_gaps_window_ok(3600));
        assert!(!continuity_gaps_window_ok(59));
        assert!(!continuity_gaps_window_ok(3601));
        assert!(continuity_gaps_limit_ok(1));
        assert!(continuity_gaps_limit_ok(500));
        assert!(!continuity_gaps_limit_ok(0));
        assert!(!continuity_gaps_limit_ok(501));
        let (base, log) = serve(200, F_MIXED);
        env(&base);
        let rt = rt();
        for (w, l, reason) in [(59, 200, "invalid_window"), (3601, 200, "invalid_window"), (3600, 0, "invalid_limit"), (3600, 501, "invalid_limit")] {
            let n = log.lock().unwrap().len();
            let v = call(&rt, w, l);
            assert_eq!(v["reason"], reason);
            assert!(v["code"].is_null());
            std::thread::sleep(Duration::from_millis(40));
            assert_eq!(log.lock().unwrap().len(), n, "rejected range sends nothing");
        }
        let ok60 = call(&rt, 60, 1);
        assert_eq!(ok60["code"], 200);
        let ok_hi = call(&rt, 3600, 500);
        assert_eq!(ok_hi["code"], 200);
        leak_free(&ok60);
        leak_free(&ok_hi);
    }

    #[test]
    fn continuity_gaps_request_line_and_bearer() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, F_MIXED);
        env(&base);
        let v = call(&rt(), 900, 50);
        assert_eq!(v["code"], 200);
        leak_free(&v);
        let got = log.lock().unwrap().clone();
        assert_eq!(got[0].0, "GET /telemetry/mystique/power/continuity/gaps?window_s=900&limit=50 HTTP/1.1");
        assert!(got[0].1, "Authorization Bearer present upstream");
        let (base2, log2) = serve(200, F_MIXED);
        env(&base2);
        let d = call(&rt(), 3600, 200);
        assert_eq!(d["code"], 200);
        let got2 = log2.lock().unwrap().clone();
        assert_eq!(got2[0].0, "GET /telemetry/mystique/power/continuity/gaps?window_s=3600&limit=200 HTTP/1.1");
    }

    #[test]
    fn continuity_gaps_200_fixtures_passthrough() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let rt = rt();
        for body in [F_BROKER, F_CONT, F_LIMIT, F_MIXED, F_NARROW, F_RING, F_SILENT] {
            let parsed: serde_json::Value = serde_json::from_str(body).unwrap();
            let (base, _) = serve(200, body);
            env(&base);
            let v = call(&rt, parsed["window_s"].as_i64().unwrap(), parsed["limit"].as_i64().unwrap());
            assert_eq!(v["code"], 200);
            assert!(v["reason"].is_null());
            assert_eq!(v["body"], parsed);
            leak_free(&v);
        }
    }

    #[test]
    fn continuity_gaps_401_and_403_unauthorized() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let rt = rt();
        let (base401, _) = serve(401, F_401);
        env(&base401);
        let u = call(&rt, 3600, 200);
        assert_eq!(u["code"], 401);
        assert_eq!(u["reason"], "unauthorized");
        assert!(u["body"].is_null());
        leak_free(&u);
        let (base403, _) = serve(403, r#"{"detail":"Forbidden"}"#);
        env(&base403);
        let f = call(&rt, 3600, 200);
        assert_eq!(f["code"], 401);
        assert_eq!(f["reason"], "unauthorized");
        assert!(f["body"].is_null());
        leak_free(&f);
        let (base401h, _) = serve(401, r#"{"detail":"hostile-body-must-not-echo"}"#);
        env(&base401h);
        let h = call(&rt, 3600, 200);
        assert_eq!(h["code"], 401);
        assert!(h["body"].is_null());
        leak_free(&h);
        assert!(!h.to_string().contains("hostile-body-must-not-echo"));
    }

    #[test]
    fn continuity_gaps_404_not_found() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(404, r#"{"detail":"Not Found"}"#);
        env(&base);
        let v = call(&rt(), 3600, 200);
        assert_eq!(v["code"], 404);
        assert_eq!(v["reason"], "not_found");
        leak_free(&v);
    }

    #[test]
    fn continuity_gaps_503_waiting_vs_other() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(503, F_COLD);
        env(&base);
        let v = call(&rt(), 3600, 200);
        assert_eq!(v["code"], 503);
        assert_eq!(v["reason"], "waiting");
        assert!(v["body"].is_null());
        leak_free(&v);
        let (base2, _) = serve(503, r#"{"detail":"hostile-503-must-not-echo"}"#);
        env(&base2);
        let o = call(&rt(), 3600, 200);
        assert_eq!(o["code"], 503);
        assert_eq!(o["reason"], "http_error");
        assert!(o["body"].is_null());
        leak_free(&o);
        assert!(!o.to_string().contains("hostile-503-must-not-echo"));
    }

    #[test]
    fn continuity_gaps_422_and_500_http_error() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(422, r#"{"detail":"query rejected"}"#);
        env(&base);
        let v = call(&rt(), 3600, 200);
        assert_eq!(v["code"], 422);
        assert_eq!(v["reason"], "http_error");
        assert!(v["body"].is_null());
        leak_free(&v);
        let (base5, _) = serve(500, r#"{"detail":"MAGNETO_API_TOKEN is not configured"}"#);
        env(&base5);
        let f = call(&rt(), 3600, 200);
        assert_eq!(f["code"], 500);
        assert_eq!(f["reason"], "http_error");
        leak_free(&f);
    }

    #[test]
    fn continuity_gaps_bad_json_timeout_unreachable() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(200, "{");
        env(&base);
        let v = call(&rt(), 3600, 200);
        assert_eq!(v["code"], 200);
        assert_eq!(v["reason"], "bad_json");
        assert!(v["body"].is_null());
        leak_free(&v);
        let slow = serve_slow(Duration::from_millis(6500), F_MIXED);
        env(&slow);
        let timed = call(&rt(), 3600, 200);
        assert_eq!(timed["reason"], "timeout");
        leak_free(&timed);
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        drop(listener);
        env(&format!("http://{addr}"));
        let down = call(&rt(), 3600, 200);
        assert_eq!(down["reason"], "unreachable");
        leak_free(&down);
    }

    #[test]
    fn continuity_gaps_source_guards() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let src = include_str!("lib.rs");
        assert!(src.lines().any(|l| l.trim() == "async fn fetch_mystique_power_continuity_gaps(window_s: i64, limit: i64) -> Result<serde_json::Value, String> {"));
        assert!(src.contains("CONTINUITY_GAPS_PATH: &str = \"/telemetry/mystique/power/continuity/gaps\""));
        let gh = src.find("generate_handler!").expect("handler");
        let block = &src[gh..src[gh..].find(']').unwrap() + gh];
        let tr = block.find("fetch_sabretooth_link_health_transitions").expect("transitions");
        let gp = block.find("fetch_mystique_power_continuity_gaps").expect("gaps");
        assert!(gp > tr, "command registered after fetch_sabretooth_link_health_transitions");
        let cmd = src.find("async fn fetch_mystique_power_continuity_gaps").expect("command");
        let cmd_body = &src[cmd..src[cmd..].find("mod energy_today_parse_tests").unwrap() + cmd];
        let tok_at = cmd_body.find("token_unset").expect("token_unset");
        let win_at = cmd_body.find("invalid_window").expect("invalid_window");
        let lim_at = cmd_body.find("invalid_limit").expect("invalid_limit");
        assert!(tok_at < win_at && tok_at < lim_at, "token_unset before range");
        assert!(cmd_body.contains(".get("));
        assert!(!cmd_body.contains(".post("));
        assert!(!cmd_body.contains("/control/"));
        let (base, _) = serve(200, F_MIXED);
        env(&base);
        leak_free(&call(&rt(), 3600, 200));
        std::env::set_var("MAGNETO_API_TOKEN", "");
        leak_free(&call(&rt(), 3600, 200));
        let _ = Instant::now();
        let _ = ErrorKind::TimedOut;
    }
}

#[cfg(test)]
mod dht_continuity_tests {
    use super::*;
    use serde_json::json;
    use std::io::{ErrorKind, Read, Write};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    const TOKEN: &str = "t-dht-continuity";
    const F_BROKER: &str = include_str!("../../scripts/fixtures/dht-continuity-bodies/broker_down_tail_api_gap.json");
    const F_COLD: &str = include_str!("../../scripts/fixtures/dht-continuity-bodies/cold_start_503.json");
    const F_CONT: &str = include_str!("../../scripts/fixtures/dht-continuity-bodies/continuous_no_gaps.json");
    const F_DIV: &str = include_str!("../../scripts/fixtures/dht-continuity-bodies/field_divergence_humidity_gap.json");
    const F_LIMIT: &str = include_str!("../../scripts/fixtures/dht-continuity-bodies/limit_truncated.json");
    const F_MIXED: &str = include_str!("../../scripts/fixtures/dht-continuity-bodies/mixed_kinds_newest_first.json");
    const F_SILENT: &str = include_str!("../../scripts/fixtures/dht-continuity-bodies/silent_tail_sensor_gap.json");
    const F_401: &str = include_str!("../../scripts/fixtures/dht-continuity-bodies/unauthenticated_401.json");
    const F_WINDOW: &str = include_str!("../../scripts/fixtures/dht-continuity-bodies/window_without_samples_200.json");

    fn stop_if_ancestor_env() {
        let mut dir = std::env::current_dir().expect("cwd");
        loop {
            if dir.join(".env").exists() {
                panic!("STOP: ancestor .env present");
            }
            if !dir.pop() {
                break;
            }
        }
    }

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    fn read_head(s: &mut std::net::TcpStream) -> String {
        let mut buf = Vec::new();
        let mut b = [0u8; 2048];
        let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
        while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
            match s.read(&mut b) {
                Ok(0) | Err(_) => break,
                Ok(n) => buf.extend_from_slice(&b[..n]),
            }
        }
        String::from_utf8_lossy(&buf).to_string()
    }

    fn env(base: &str) {
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        std::env::set_var("MAGNETO_API_TOKEN", TOKEN);
    }

    fn call(rt: &tokio::runtime::Runtime, window_s: i64, limit: i64) -> serde_json::Value {
        rt.block_on(async { fetch_sabretooth_dht_continuity(window_s, limit).await.expect("Ok") })
    }

    fn serve(code: u16, body: &str) -> (String, Arc<Mutex<Vec<(String, bool)>>>) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                let auth = req.lines().any(|h| h.to_ascii_lowercase() == format!("authorization: bearer {TOKEN}"));
                lg.lock().unwrap().push((line, auth));
                let _ = write!(
                    s,
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (format!("http://{addr}"), log)
    }

    fn serve_slow(delay: Duration, body: &str) -> String {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let _ = read_head(&mut s);
                std::thread::sleep(delay);
                let _ = write!(
                    s,
                    "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        format!("http://{addr}")
    }

    fn leak_free(v: &serde_json::Value) {
        let text = v.to_string();
        for leaked in [TOKEN, "Bearer", "http://", "Missing or invalid", "Not Found", "not configured"] {
            assert!(!text.contains(leaked), "{leaked}");
        }
        assert!(v.get("code").is_some() && v.get("body").is_some() && v.get("reason").is_some());
        assert_eq!(v.as_object().map(|o| o.len()), Some(3));
    }

    #[test]
    fn dht_continuity_token_unset_before_range() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, F_MIXED);
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        std::env::set_var("MAGNETO_API_TOKEN", "");
        let v = call(&rt(), 59, 501);
        assert_eq!(v, json!({"code": null, "body": null, "reason": "token_unset"}));
        std::thread::sleep(Duration::from_millis(80));
        assert_eq!(log.lock().unwrap().len(), 0, "unset token sends no request");
        leak_free(&v);
    }

    #[test]
    fn dht_continuity_range_boundaries() {
        stop_if_ancestor_env();
        let _g = env_lock();
        assert!(dht_continuity_window_ok(60));
        assert!(dht_continuity_window_ok(86400));
        assert!(!dht_continuity_window_ok(59));
        assert!(!dht_continuity_window_ok(86401));
        assert!(dht_continuity_limit_ok(1));
        assert!(dht_continuity_limit_ok(500));
        assert!(!dht_continuity_limit_ok(0));
        assert!(!dht_continuity_limit_ok(501));
        let (base, log) = serve(200, F_MIXED);
        env(&base);
        let rt = rt();
        for (w, l, reason) in [(59, 200, "invalid_window"), (86401, 200, "invalid_window"), (3600, 0, "invalid_limit"), (3600, 501, "invalid_limit")] {
            let n = log.lock().unwrap().len();
            let v = call(&rt, w, l);
            assert_eq!(v["reason"], reason);
            assert!(v["code"].is_null());
            std::thread::sleep(Duration::from_millis(40));
            assert_eq!(log.lock().unwrap().len(), n, "rejected range sends nothing");
        }
        let ok60 = call(&rt, 60, 1);
        assert_eq!(ok60["code"], 200);
        let ok_hi = call(&rt, 86400, 500);
        assert_eq!(ok_hi["code"], 200);
        leak_free(&ok60);
        leak_free(&ok_hi);
    }

    #[test]
    fn dht_continuity_request_line_and_bearer() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, F_MIXED);
        env(&base);
        let v = call(&rt(), 900, 50);
        assert_eq!(v["code"], 200);
        leak_free(&v);
        let got = log.lock().unwrap().clone();
        assert_eq!(got[0].0, "GET /telemetry/sabretooth/dht/continuity?window_s=900&limit=50 HTTP/1.1");
        assert!(got[0].1, "Authorization Bearer present upstream");
        let (base2, log2) = serve(200, F_MIXED);
        env(&base2);
        let d = call(&rt(), 3600, 200);
        assert_eq!(d["code"], 200);
        let got2 = log2.lock().unwrap().clone();
        assert_eq!(got2[0].0, "GET /telemetry/sabretooth/dht/continuity?window_s=3600&limit=200 HTTP/1.1");
    }

    #[test]
    fn dht_continuity_200_fixtures_passthrough() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let rt = rt();
        for body in [F_BROKER, F_CONT, F_DIV, F_LIMIT, F_MIXED, F_SILENT, F_WINDOW] {
            let parsed: serde_json::Value = serde_json::from_str(body).unwrap();
            let (base, _) = serve(200, body);
            env(&base);
            let v = call(&rt, parsed["window_s"].as_i64().unwrap(), parsed["limit"].as_i64().unwrap());
            assert_eq!(v["code"], 200);
            assert!(v["reason"].is_null());
            assert_eq!(v["body"], parsed);
            leak_free(&v);
        }
    }

    #[test]
    fn dht_continuity_401_and_403_unauthorized() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let rt = rt();
        let (base401, _) = serve(401, F_401);
        env(&base401);
        let u = call(&rt, 3600, 200);
        assert_eq!(u["code"], 401);
        assert_eq!(u["reason"], "unauthorized");
        assert!(u["body"].is_null());
        leak_free(&u);
        let (base403, _) = serve(403, r#"{"detail":"Forbidden"}"#);
        env(&base403);
        let f = call(&rt, 3600, 200);
        assert_eq!(f["code"], 401);
        assert_eq!(f["reason"], "unauthorized");
        assert!(f["body"].is_null());
        leak_free(&f);
        let (base401h, _) = serve(401, r#"{"detail":"hostile-body-must-not-echo"}"#);
        env(&base401h);
        let h = call(&rt, 3600, 200);
        assert_eq!(h["code"], 401);
        assert!(h["body"].is_null());
        leak_free(&h);
        assert!(!h.to_string().contains("hostile-body-must-not-echo"));
    }

    #[test]
    fn dht_continuity_404_not_found() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(404, r#"{"detail":"Not Found"}"#);
        env(&base);
        let v = call(&rt(), 3600, 200);
        assert_eq!(v["code"], 404);
        assert_eq!(v["reason"], "not_found");
        leak_free(&v);
    }

    #[test]
    fn dht_continuity_503_waiting_vs_other() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(503, F_COLD);
        env(&base);
        let v = call(&rt(), 3600, 200);
        assert_eq!(v["code"], 503);
        assert_eq!(v["reason"], "waiting");
        assert!(v["body"].is_null());
        leak_free(&v);
        let (base2, _) = serve(503, r#"{"detail":"hostile-503-must-not-echo"}"#);
        env(&base2);
        let o = call(&rt(), 3600, 200);
        assert_eq!(o["code"], 503);
        assert_eq!(o["reason"], "http_error");
        assert!(o["body"].is_null());
        leak_free(&o);
        assert!(!o.to_string().contains("hostile-503-must-not-echo"));
    }

    #[test]
    fn dht_continuity_422_and_500_http_error() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(422, r#"{"detail":"query rejected"}"#);
        env(&base);
        let v = call(&rt(), 3600, 200);
        assert_eq!(v["code"], 422);
        assert_eq!(v["reason"], "http_error");
        assert!(v["body"].is_null());
        leak_free(&v);
        let (base5, _) = serve(500, r#"{"detail":"MAGNETO_API_TOKEN is not configured"}"#);
        env(&base5);
        let f = call(&rt(), 3600, 200);
        assert_eq!(f["code"], 500);
        assert_eq!(f["reason"], "http_error");
        leak_free(&f);
    }

    #[test]
    fn dht_continuity_bad_json_timeout_unreachable() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(200, "{");
        env(&base);
        let v = call(&rt(), 3600, 200);
        assert_eq!(v["code"], 200);
        assert_eq!(v["reason"], "bad_json");
        assert!(v["body"].is_null());
        leak_free(&v);
        let slow = serve_slow(Duration::from_millis(6500), F_MIXED);
        env(&slow);
        let timed = call(&rt(), 3600, 200);
        assert_eq!(timed["reason"], "timeout");
        leak_free(&timed);
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        drop(listener);
        env(&format!("http://{addr}"));
        let down = call(&rt(), 3600, 200);
        assert_eq!(down["reason"], "unreachable");
        leak_free(&down);
    }

    #[test]
    fn dht_continuity_source_guards() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let src = include_str!("lib.rs");
        assert!(src.lines().any(|l| l.trim() == "async fn fetch_sabretooth_dht_continuity(window_s: i64, limit: i64) -> Result<serde_json::Value, String> {"));
        assert!(src.contains("DHT_CONTINUITY_PATH: &str = \"/telemetry/sabretooth/dht/continuity\""));
        let gh = src.find("generate_handler!").expect("handler");
        let block = &src[gh..src[gh..].find(']').unwrap() + gh];
        let gp = block.find("fetch_mystique_power_continuity_gaps").expect("gaps");
        let dc = block.find("fetch_sabretooth_dht_continuity").expect("dht continuity");
        assert!(dc > gp, "command registered after fetch_mystique_power_continuity_gaps");
        let cmd = src.find("async fn fetch_sabretooth_dht_continuity").expect("command");
        let cmd_body = &src[cmd..src[cmd..].find("mod energy_today_parse_tests").unwrap() + cmd];
        let tok_at = cmd_body.find("token_unset").expect("token_unset");
        let win_at = cmd_body.find("invalid_window").expect("invalid_window");
        let lim_at = cmd_body.find("invalid_limit").expect("invalid_limit");
        assert!(tok_at < win_at && tok_at < lim_at, "token_unset before range");
        assert!(cmd_body.contains(".get("));
        assert!(!cmd_body.contains(".post("));
        assert!(!cmd_body.contains("/control/"));
        let (base, _) = serve(200, F_MIXED);
        env(&base);
        leak_free(&call(&rt(), 3600, 200));
        std::env::set_var("MAGNETO_API_TOKEN", "");
        leak_free(&call(&rt(), 3600, 200));
        let _ = Instant::now();
        let _ = ErrorKind::TimedOut;
    }
}

// v1.130: GET /telemetry/mystique/energy/hours/cost (magneto-api 0.133.0).
// Zero arguments. Closed camelCase {code, body, reason, detailKind} envelope.
// Rust is transport + status mapper; the JSON body is passed through. Strict
// schema validation lives in src/hours-cost.js. token() is checked first.
// GET only. Never echoes raw upstream detail.
const HOURS_COST_PATH: &str = "/telemetry/mystique/energy/hours/cost";

fn hours_cost_pack(
    code: Option<u16>,
    body: Option<serde_json::Value>,
    reason: Option<&str>,
    detail_kind: Option<&str>,
) -> serde_json::Value {
    serde_json::json!({ "code": code, "body": body, "reason": reason, "detailKind": detail_kind })
}

fn hours_cost_503(body: Option<&serde_json::Value>) -> (&'static str, Option<&'static str>) {
    match body.and_then(|b| b.get("detail")).and_then(|d| d.as_str()) {
        Some("no energy_wh yet") => ("waiting", Some("no_energy_wh")),
        Some("no energy hours yet") => ("waiting", Some("no_energy_hours")),
        _ => ("http_error", None),
    }
}

enum HoursCostOutcome {
    ClientBuild,
    Send { timeout: bool },
    Status(u16),
    Unavailable(Option<serde_json::Value>),
    BodyRead { timeout: bool },
    Json(serde_json::Value),
}

fn hours_cost_result(outcome: HoursCostOutcome) -> serde_json::Value {
    match outcome {
        HoursCostOutcome::ClientBuild => hours_cost_pack(None, None, Some("unreachable"), None),
        HoursCostOutcome::Send { timeout: true } => hours_cost_pack(None, None, Some("timeout"), None),
        HoursCostOutcome::Send { timeout: false } => hours_cost_pack(None, None, Some("unreachable"), None),
        HoursCostOutcome::Status(401) | HoursCostOutcome::Status(403) => {
            hours_cost_pack(Some(401), None, Some("unauthorized"), None)
        }
        HoursCostOutcome::Status(404) => hours_cost_pack(Some(404), None, Some("not_found"), None),
        HoursCostOutcome::Status(504) => hours_cost_pack(Some(504), None, Some("stale"), None),
        HoursCostOutcome::Unavailable(body) => {
            let (reason, kind) = hours_cost_503(body.as_ref());
            hours_cost_pack(Some(503), None, Some(reason), kind)
        }
        HoursCostOutcome::Status(code) => hours_cost_pack(Some(code), None, Some("http_error"), None),
        HoursCostOutcome::BodyRead { timeout: true } => hours_cost_pack(None, None, Some("timeout"), None),
        HoursCostOutcome::BodyRead { timeout: false } => hours_cost_pack(Some(200), None, Some("bad_json"), None),
        HoursCostOutcome::Json(body) => hours_cost_pack(Some(200), Some(body), None, None),
    }
}

#[tauri::command]
async fn fetch_mystique_energy_hours_cost() -> Result<serde_json::Value, String> {
    load_env();
    let Ok(tok) = token() else {
        return Ok(hours_cost_pack(None, None, Some("token_unset"), None));
    };
    let Ok(client) = http() else {
        return Ok(hours_cost_result(HoursCostOutcome::ClientBuild));
    };
    let Ok(auth) = weeks_bearer(&tok) else {
        return Ok(hours_cost_result(HoursCostOutcome::ClientBuild));
    };
    let res = match client
        .get(base_url() + HOURS_COST_PATH)
        .header(reqwest::header::AUTHORIZATION, auth)
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => return Ok(hours_cost_result(HoursCostOutcome::Send { timeout: e.is_timeout() })),
    };
    let code = res.status().as_u16();
    if code == 503 {
        return Ok(hours_cost_result(HoursCostOutcome::Unavailable(res.json::<serde_json::Value>().await.ok())));
    }
    if code != 200 {
        return Ok(hours_cost_result(HoursCostOutcome::Status(code)));
    }
    match res.json::<serde_json::Value>().await {
        Ok(body) => Ok(hours_cost_result(HoursCostOutcome::Json(body))),
        Err(e) => Ok(hours_cost_result(HoursCostOutcome::BodyRead { timeout: e.is_timeout() })),
    }
}

#[cfg(test)]
mod hours_cost_tests {
    use super::*;
    use serde_json::json;
    use std::io::{ErrorKind, Read, Write};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    const TOKEN: &str = "t-hours-cost";
    const F_OK: &str = include_str!("../../scripts/fixtures/hours-cost-bodies/yesterday_and_today_priced.json");
    const F_COLD: &str = include_str!("../../scripts/fixtures/hours-cost-bodies/cold_start_503.json");
    const F_HOURS: &str = include_str!("../../scripts/fixtures/hours-cost-bodies/no_energy_hours_503.json");
    const F_STALE: &str = include_str!("../../scripts/fixtures/hours-cost-bodies/stale_retained_504.json");
    const F_401: &str = include_str!("../../scripts/fixtures/hours-cost-bodies/unauthenticated_401.json");

    fn stop_if_ancestor_env() {
        let mut dir = std::env::current_dir().expect("cwd");
        loop {
            if dir.join(".env").exists() {
                panic!("STOP: ancestor .env present");
            }
            if !dir.pop() {
                break;
            }
        }
    }

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    fn read_head(s: &mut std::net::TcpStream) -> String {
        let mut buf = Vec::new();
        let mut b = [0u8; 2048];
        let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
        while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
            match s.read(&mut b) {
                Ok(0) | Err(_) => break,
                Ok(n) => buf.extend_from_slice(&b[..n]),
            }
        }
        String::from_utf8_lossy(&buf).to_string()
    }

    fn env(base: &str) {
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        std::env::set_var("MAGNETO_API_TOKEN", TOKEN);
    }

    fn call(rt: &tokio::runtime::Runtime) -> serde_json::Value {
        rt.block_on(async { fetch_mystique_energy_hours_cost().await.expect("Ok") })
    }

    fn serve(code: u16, body: &str) -> (String, Arc<Mutex<Vec<(String, bool)>>>) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                let auth = req.lines().any(|h| h.to_ascii_lowercase() == format!("authorization: bearer {TOKEN}"));
                lg.lock().unwrap().push((line, auth));
                let _ = write!(
                    s,
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (format!("http://{addr}"), log)
    }

    fn serve_slow(delay: Duration, body: &str) -> String {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let _ = read_head(&mut s);
                std::thread::sleep(delay);
                let _ = write!(
                    s,
                    "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        format!("http://{addr}")
    }

    fn leak_free(v: &serde_json::Value) {
        let text = v.to_string();
        for leaked in [TOKEN, "Bearer", "http://", "Missing or invalid", "Not Found", "not configured", "no energy_wh yet", "no energy hours yet", "energy_wh stale"] {
            assert!(!text.contains(leaked), "{leaked}");
        }
        assert!(v.get("code").is_some() && v.get("body").is_some() && v.get("reason").is_some() && v.get("detailKind").is_some());
        assert_eq!(v.as_object().map(|o| o.len()), Some(4));
    }

    #[test]
    fn hours_cost_path_and_no_query_string() {
        stop_if_ancestor_env();
        assert_eq!(HOURS_COST_PATH, "/telemetry/mystique/energy/hours/cost");
        assert!(!HOURS_COST_PATH.contains('?'));
    }

    #[test]
    fn hours_cost_token_unset_returns_token_unset() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, F_OK);
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        std::env::set_var("MAGNETO_API_TOKEN", "");
        let v = call(&rt());
        assert_eq!(v, json!({"code": null, "body": null, "reason": "token_unset", "detailKind": null}));
        std::thread::sleep(Duration::from_millis(80));
        assert_eq!(log.lock().unwrap().len(), 0, "unset token sends no request");
        leak_free(&v);
    }

    #[test]
    fn hours_cost_maps_401_and_403_to_unauthorized_401() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let rt = rt();
        let (base401, _) = serve(401, F_401);
        env(&base401);
        let u = call(&rt);
        assert_eq!(u["code"], 401);
        assert_eq!(u["reason"], "unauthorized");
        assert!(u["body"].is_null());
        assert!(u["detailKind"].is_null());
        leak_free(&u);
        let (base403, _) = serve(403, r#"{"detail":"Forbidden"}"#);
        env(&base403);
        let f = call(&rt);
        assert_eq!(f["code"], 401);
        assert_eq!(f["reason"], "unauthorized");
        assert!(f["body"].is_null());
        leak_free(&f);
    }

    #[test]
    fn hours_cost_maps_503_no_energy_wh_to_waiting() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(503, F_COLD);
        env(&base);
        let v = call(&rt());
        assert_eq!(v["code"], 503);
        assert_eq!(v["reason"], "waiting");
        assert_eq!(v["detailKind"], "no_energy_wh");
        assert!(v["body"].is_null());
        leak_free(&v);
    }

    #[test]
    fn hours_cost_maps_503_no_energy_hours_to_waiting() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(503, F_HOURS);
        env(&base);
        let v = call(&rt());
        assert_eq!(v["code"], 503);
        assert_eq!(v["reason"], "waiting");
        assert_eq!(v["detailKind"], "no_energy_hours");
        assert!(v["body"].is_null());
        leak_free(&v);
    }

    #[test]
    fn hours_cost_maps_503_other_detail_to_http_error() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(503, r#"{"detail":"hostile-503-must-not-echo"}"#);
        env(&base);
        let v = call(&rt());
        assert_eq!(v["code"], 503);
        assert_eq!(v["reason"], "http_error");
        assert!(v["detailKind"].is_null());
        leak_free(&v);
        assert!(!v.to_string().contains("hostile-503-must-not-echo"));
        let (base2, _) = serve(503, "not-json");
        env(&base2);
        let n = call(&rt());
        assert_eq!(n["reason"], "http_error");
        leak_free(&n);
    }

    #[test]
    fn hours_cost_maps_504_to_stale() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(504, F_STALE);
        env(&base);
        let v = call(&rt());
        assert_eq!(v["code"], 504);
        assert_eq!(v["reason"], "stale");
        assert!(v["detailKind"].is_null());
        assert!(v["body"].is_null());
        leak_free(&v);
    }

    #[test]
    fn hours_cost_maps_404_500_timeout_unreachable_bad_json() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base404, _) = serve(404, r#"{"detail":"Not Found"}"#);
        env(&base404);
        let n = call(&rt());
        assert_eq!(n["code"], 404);
        assert_eq!(n["reason"], "not_found");
        leak_free(&n);
        let (base500, _) = serve(500, r#"{"detail":"MAGNETO_API_TOKEN is not configured"}"#);
        env(&base500);
        let f = call(&rt());
        assert_eq!(f["code"], 500);
        assert_eq!(f["reason"], "http_error");
        leak_free(&f);
        let (base, _) = serve(200, "{");
        env(&base);
        let bad = call(&rt());
        assert_eq!(bad["code"], 200);
        assert_eq!(bad["reason"], "bad_json");
        leak_free(&bad);
        let slow = serve_slow(Duration::from_millis(6500), F_OK);
        env(&slow);
        let timed = call(&rt());
        assert_eq!(timed["reason"], "timeout");
        leak_free(&timed);
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        drop(listener);
        env(&format!("http://{addr}"));
        let down = call(&rt());
        assert_eq!(down["reason"], "unreachable");
        leak_free(&down);
        let _ = Instant::now();
        let _ = ErrorKind::TimedOut;
    }

    #[test]
    fn hours_cost_live_loopback_200_and_headers() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, F_OK);
        env(&base);
        let v = call(&rt());
        assert_eq!(v["code"], 200);
        assert!(v["reason"].is_null());
        let parsed: serde_json::Value = serde_json::from_str(F_OK).unwrap();
        assert_eq!(v["body"], parsed);
        leak_free(&v);
        let got = log.lock().unwrap().clone();
        assert_eq!(got[0].0, "GET /telemetry/mystique/energy/hours/cost HTTP/1.1");
        assert!(got[0].1, "Authorization Bearer present upstream");
    }

    #[test]
    fn hours_cost_command_signature_and_handler_registration() {
        stop_if_ancestor_env();
        let src = include_str!("lib.rs");
        assert!(src.lines().any(|l| l.trim() == "async fn fetch_mystique_energy_hours_cost() -> Result<serde_json::Value, String> {"));
        assert!(src.contains("HOURS_COST_PATH: &str = \"/telemetry/mystique/energy/hours/cost\""));
        let gh = src.find("generate_handler!").expect("handler");
        let block = &src[gh..src[gh..].find(']').unwrap() + gh];
        let dc = block.find("fetch_sabretooth_dht_continuity").expect("dht continuity");
        let hc = block.find("fetch_mystique_energy_hours_cost").expect("hours cost");
        assert!(hc > dc, "command registered after fetch_sabretooth_dht_continuity");
        let cmd = src.find("async fn fetch_mystique_energy_hours_cost()").expect("command");
        let cmd_body = &src[cmd..src[cmd..].find("mod hours_cost_tests").unwrap() + cmd];
        assert!(cmd_body.contains("token_unset"));
        assert!(cmd_body.contains(".get("));
        assert!(!cmd_body.contains(".post("));
        assert!(!cmd_body.contains(".put("));
        assert!(!cmd_body.contains(".patch("));
        assert!(!cmd_body.contains(".delete("));
        assert!(!cmd_body.contains("/control/"));
        assert!(!HOURS_COST_PATH.contains('?'));
    }
}

// v1.133: GET /loadshed/dryrun/table (magneto-api 0.134.0).
// Zero arguments. Closed camelCase {code, body, reason, detailKind} envelope.
// Rust is transport + status mapper; the JSON body is passed through. Strict
// schema validation lives in src/loadshed-dryrun-table.js. token() is checked first.
// GET only. Never echoes raw upstream detail.
const LOADSHED_DRYRUN_TABLE_PATH: &str = "/loadshed/dryrun/table";

fn loadshed_table_pack(
    code: Option<u16>,
    body: Option<serde_json::Value>,
    reason: Option<&str>,
    detail_kind: Option<&str>,
) -> serde_json::Value {
    serde_json::json!({ "code": code, "body": body, "reason": reason, "detailKind": detail_kind })
}

enum LoadshedTableOutcome {
    ClientBuild,
    Send { timeout: bool },
    Status(u16),
    BodyRead { timeout: bool },
    Json(serde_json::Value),
}

fn loadshed_table_result(outcome: LoadshedTableOutcome) -> serde_json::Value {
    match outcome {
        LoadshedTableOutcome::ClientBuild => loadshed_table_pack(None, None, Some("unreachable"), None),
        LoadshedTableOutcome::Send { timeout: true } => loadshed_table_pack(None, None, Some("timeout"), None),
        LoadshedTableOutcome::Send { timeout: false } => loadshed_table_pack(None, None, Some("unreachable"), None),
        LoadshedTableOutcome::Status(401) | LoadshedTableOutcome::Status(403) => {
            loadshed_table_pack(Some(401), None, Some("unauthorized"), None)
        }
        LoadshedTableOutcome::Status(404) => loadshed_table_pack(Some(404), None, Some("not_found"), None),
        LoadshedTableOutcome::Status(500) => {
            loadshed_table_pack(Some(500), None, Some("token_unset"), Some("server_token"))
        }
        LoadshedTableOutcome::Status(503) => loadshed_table_pack(Some(503), None, Some("waiting"), None),
        LoadshedTableOutcome::Status(code) => loadshed_table_pack(Some(code), None, Some("http_error"), None),
        LoadshedTableOutcome::BodyRead { timeout: true } => loadshed_table_pack(None, None, Some("timeout"), None),
        LoadshedTableOutcome::BodyRead { timeout: false } => loadshed_table_pack(Some(200), None, Some("bad_json"), None),
        LoadshedTableOutcome::Json(body) => loadshed_table_pack(Some(200), Some(body), None, None),
    }
}

#[tauri::command]
async fn fetch_loadshed_dryrun_table() -> Result<serde_json::Value, String> {
    load_env();
    let Ok(tok) = token() else {
        return Ok(loadshed_table_pack(None, None, Some("token_unset"), None));
    };
    let Ok(client) = http() else {
        return Ok(loadshed_table_result(LoadshedTableOutcome::ClientBuild));
    };
    let Ok(auth) = weeks_bearer(&tok) else {
        return Ok(loadshed_table_result(LoadshedTableOutcome::ClientBuild));
    };
    let res = match client
        .get(base_url() + LOADSHED_DRYRUN_TABLE_PATH)
        .header(reqwest::header::AUTHORIZATION, auth)
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => return Ok(loadshed_table_result(LoadshedTableOutcome::Send { timeout: e.is_timeout() })),
    };
    let code = res.status().as_u16();
    if code != 200 {
        return Ok(loadshed_table_result(LoadshedTableOutcome::Status(code)));
    }
    match res.json::<serde_json::Value>().await {
        Ok(body) => Ok(loadshed_table_result(LoadshedTableOutcome::Json(body))),
        Err(e) => Ok(loadshed_table_result(LoadshedTableOutcome::BodyRead { timeout: e.is_timeout() })),
    }
}

#[cfg(test)]
mod loadshed_dryrun_table_tests {
    use super::*;
    use serde_json::json;
    use std::io::{ErrorKind, Read, Write};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    const TOKEN: &str = "t-loadshed-table";
    const F_OK: &str = include_str!("../../scripts/fixtures/loadshed-dryrun-table-bodies/dryrun_default_table_200.json");
    const F_401: &str = include_str!("../../scripts/fixtures/loadshed-dryrun-table-bodies/unauthenticated_401.json");

    fn stop_if_ancestor_env() {
        let mut dir = std::env::current_dir().expect("cwd");
        loop {
            if dir.join(".env").exists() {
                panic!("STOP: ancestor .env present");
            }
            if !dir.pop() {
                break;
            }
        }
    }

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    fn read_head(s: &mut std::net::TcpStream) -> String {
        let mut buf = Vec::new();
        let mut b = [0u8; 2048];
        let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
        while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
            match s.read(&mut b) {
                Ok(0) | Err(_) => break,
                Ok(n) => buf.extend_from_slice(&b[..n]),
            }
        }
        String::from_utf8_lossy(&buf).to_string()
    }

    fn env(base: &str) {
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        std::env::set_var("MAGNETO_API_TOKEN", TOKEN);
    }

    fn call(rt: &tokio::runtime::Runtime) -> serde_json::Value {
        rt.block_on(async { fetch_loadshed_dryrun_table().await.expect("Ok") })
    }

    fn serve(code: u16, body: &str) -> (String, Arc<Mutex<Vec<(String, bool)>>>) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                let auth = req.lines().any(|h| h.to_ascii_lowercase() == format!("authorization: bearer {TOKEN}"));
                lg.lock().unwrap().push((line, auth));
                let _ = write!(
                    s,
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (format!("http://{addr}"), log)
    }

    fn leak_free(v: &serde_json::Value) {
        let text = v.to_string();
        for leaked in [TOKEN, "Bearer", "http://", "Missing or invalid", "Invalid token", "Not Found", "not configured"] {
            assert!(!text.contains(leaked), "{leaked}");
        }
        assert!(v.get("code").is_some() && v.get("body").is_some() && v.get("reason").is_some() && v.get("detailKind").is_some());
        assert_eq!(v.as_object().map(|o| o.len()), Some(4));
    }

    #[test]
    fn path_is_fixed_get_no_query() {
        stop_if_ancestor_env();
        assert_eq!(LOADSHED_DRYRUN_TABLE_PATH, "/loadshed/dryrun/table");
        assert!(!LOADSHED_DRYRUN_TABLE_PATH.contains('?'));
    }

    #[test]
    fn envelope_keys_closed_camel_case() {
        stop_if_ancestor_env();
        let v = loadshed_table_pack(Some(200), Some(json!({"ok": true})), None, None);
        assert_eq!(v.as_object().map(|o| o.len()), Some(4));
        assert!(v.get("code").is_some() && v.get("body").is_some() && v.get("reason").is_some() && v.get("detailKind").is_some());
        assert!(v.get("detail_kind").is_none());
    }

    #[test]
    fn outcome_maps_401_403_404_500_503_other() {
        stop_if_ancestor_env();
        assert_eq!(loadshed_table_result(LoadshedTableOutcome::Status(401)), json!({"code": 401, "body": null, "reason": "unauthorized", "detailKind": null}));
        assert_eq!(loadshed_table_result(LoadshedTableOutcome::Status(403)), json!({"code": 401, "body": null, "reason": "unauthorized", "detailKind": null}));
        assert_eq!(loadshed_table_result(LoadshedTableOutcome::Status(404)), json!({"code": 404, "body": null, "reason": "not_found", "detailKind": null}));
        assert_eq!(loadshed_table_result(LoadshedTableOutcome::Status(500)), json!({"code": 500, "body": null, "reason": "token_unset", "detailKind": "server_token"}));
        assert_eq!(loadshed_table_result(LoadshedTableOutcome::Status(503)), json!({"code": 503, "body": null, "reason": "waiting", "detailKind": null}));
        assert_eq!(loadshed_table_result(LoadshedTableOutcome::Status(418)), json!({"code": 418, "body": null, "reason": "http_error", "detailKind": null}));
    }

    #[test]
    fn outcome_maps_timeout_unreachable_bad_json_ok() {
        stop_if_ancestor_env();
        assert_eq!(loadshed_table_result(LoadshedTableOutcome::ClientBuild)["reason"], "unreachable");
        assert_eq!(loadshed_table_result(LoadshedTableOutcome::Send { timeout: true })["reason"], "timeout");
        assert_eq!(loadshed_table_result(LoadshedTableOutcome::Send { timeout: false })["reason"], "unreachable");
        assert_eq!(loadshed_table_result(LoadshedTableOutcome::BodyRead { timeout: true })["reason"], "timeout");
        assert_eq!(loadshed_table_result(LoadshedTableOutcome::BodyRead { timeout: false }), json!({"code": 200, "body": null, "reason": "bad_json", "detailKind": null}));
        let body = json!({"mode": "dryrun"});
        assert_eq!(loadshed_table_result(LoadshedTableOutcome::Json(body.clone())), json!({"code": 200, "body": body, "reason": null, "detailKind": null}));
    }

    #[test]
    fn command_returns_token_unset_when_empty_no_network() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, F_OK);
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        std::env::set_var("MAGNETO_API_TOKEN", "");
        let v = call(&rt());
        assert_eq!(v, json!({"code": null, "body": null, "reason": "token_unset", "detailKind": null}));
        std::thread::sleep(Duration::from_millis(80));
        assert_eq!(log.lock().unwrap().len(), 0, "unset token sends no request");
        leak_free(&v);
    }

    #[test]
    fn loopback_200_default_table_passes_through_body() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, F_OK);
        env(&base);
        let v = call(&rt());
        assert_eq!(v["code"], 200);
        assert!(v["reason"].is_null());
        let parsed: serde_json::Value = serde_json::from_str(F_OK).unwrap();
        assert_eq!(v["body"], parsed);
        leak_free(&v);
        let got = log.lock().unwrap().clone();
        assert_eq!(got[0].0, "GET /loadshed/dryrun/table HTTP/1.1");
        assert!(got[0].1, "Authorization Bearer present upstream");
    }

    #[test]
    fn loopback_401_maps_unauthorized_no_raw_detail() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(401, F_401);
        env(&base);
        let v = call(&rt());
        assert_eq!(v["code"], 401);
        assert_eq!(v["reason"], "unauthorized");
        assert!(v["body"].is_null());
        leak_free(&v);
        assert!(!v.to_string().contains("Missing or invalid"));
    }

    #[test]
    fn loopback_404_500_503_map_without_leaking_body() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let rt = rt();
        let (base404, _) = serve(404, r#"{"detail":"Not Found"}"#);
        env(&base404);
        let n = call(&rt);
        assert_eq!(n["code"], 404);
        assert_eq!(n["reason"], "not_found");
        leak_free(&n);
        let (base500, _) = serve(500, r#"{"detail":"MAGNETO_API_TOKEN is not configured"}"#);
        env(&base500);
        let f = call(&rt);
        assert_eq!(f["code"], 500);
        assert_eq!(f["reason"], "token_unset");
        assert_eq!(f["detailKind"], "server_token");
        leak_free(&f);
        let (base503, _) = serve(503, r#"{"detail":"hostile-503-must-not-echo"}"#);
        env(&base503);
        let w = call(&rt);
        assert_eq!(w["code"], 503);
        assert_eq!(w["reason"], "waiting");
        leak_free(&w);
        assert!(!w.to_string().contains("hostile-503-must-not-echo"));
    }

    #[test]
    fn loopback_bad_json_maps_bad_json() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(200, "{");
        env(&base);
        let bad = call(&rt());
        assert_eq!(bad["code"], 200);
        assert_eq!(bad["reason"], "bad_json");
        leak_free(&bad);
        let _ = Instant::now();
        let _ = ErrorKind::TimedOut;
    }

    #[test]
    fn source_contract_zero_args_get_only_registered_no_qe() {
        stop_if_ancestor_env();
        let src = include_str!("lib.rs");
        assert!(src.lines().any(|l| l.trim() == "async fn fetch_loadshed_dryrun_table() -> Result<serde_json::Value, String> {"));
        assert!(src.contains("LOADSHED_DRYRUN_TABLE_PATH: &str = \"/loadshed/dryrun/table\""));
        let gh = src.find("generate_handler!").expect("handler");
        let block = &src[gh..src[gh..].find(']').unwrap() + gh];
        let hc = block.find("fetch_mystique_energy_hours_cost").expect("hours cost");
        let lt = block.find("fetch_loadshed_dryrun_table").expect("loadshed table");
        assert!(lt > hc, "command registered after fetch_mystique_energy_hours_cost");
        let cmds: Vec<_> = block.split(|c: char| !c.is_ascii_alphanumeric() && c != '_').filter(|s| s.starts_with("fetch_")).collect();
        assert_eq!(cmds.len(), 47);
        let cmd = src.find("async fn fetch_loadshed_dryrun_table()").expect("command");
        let cmd_body = &src[cmd..src[cmd..].find("mod loadshed_dryrun_table_tests").unwrap() + cmd];
        assert!(cmd_body.contains("token_unset"));
        assert!(cmd_body.contains(".get("));
        assert!(!cmd_body.contains(".post("));
        assert!(!cmd_body.contains(".put("));
        assert!(!cmd_body.contains(".patch("));
        assert!(!cmd_body.contains(".delete("));
        assert!(!cmd_body.contains("/control/"));
        assert!(!LOADSHED_DRYRUN_TABLE_PATH.contains('?'));
        let topic = ["q", "e/"].concat();
        assert!(!src.contains(&topic));
    }
}

// v1.136: GET /telemetry/mystique/energy/pending (magneto-api 0.135.0).
// Zero arguments. Closed camelCase {code, body, reason, detailKind} envelope.
// Rust is transport + status mapper; the JSON body is passed through. Strict
// schema validation lives in src/mystique-energy-pending.js. token() is checked first.
// GET only. Never echoes raw upstream detail.
const MYSTIQUE_ENERGY_PENDING_PATH: &str = "/telemetry/mystique/energy/pending";

fn mystique_pending_pack(
    code: Option<u16>,
    body: Option<serde_json::Value>,
    reason: Option<&str>,
    detail_kind: Option<&str>,
) -> serde_json::Value {
    serde_json::json!({ "code": code, "body": body, "reason": reason, "detailKind": detail_kind })
}

enum MystiquePendingOutcome {
    ClientBuild,
    Send { timeout: bool },
    Status(u16),
    BodyRead { timeout: bool },
    Json(serde_json::Value),
}

fn mystique_pending_result(outcome: MystiquePendingOutcome) -> serde_json::Value {
    match outcome {
        MystiquePendingOutcome::ClientBuild => mystique_pending_pack(None, None, Some("unreachable"), None),
        MystiquePendingOutcome::Send { timeout: true } => mystique_pending_pack(None, None, Some("timeout"), None),
        MystiquePendingOutcome::Send { timeout: false } => mystique_pending_pack(None, None, Some("unreachable"), None),
        MystiquePendingOutcome::Status(401) => mystique_pending_pack(Some(401), None, Some("unauthorized"), None),
        MystiquePendingOutcome::Status(403) => mystique_pending_pack(Some(401), None, Some("unauthorized"), None),
        MystiquePendingOutcome::Status(404) => mystique_pending_pack(Some(404), None, Some("not_found"), None),
        MystiquePendingOutcome::Status(500) => mystique_pending_pack(Some(500), None, Some("token_unset"), Some("server_token")),
        MystiquePendingOutcome::Status(503) => mystique_pending_pack(Some(503), None, Some("waiting"), None),
        MystiquePendingOutcome::Status(code) => mystique_pending_pack(Some(code), None, Some("http_error"), None),
        MystiquePendingOutcome::BodyRead { timeout: true } => mystique_pending_pack(None, None, Some("timeout"), None),
        MystiquePendingOutcome::BodyRead { timeout: false } => mystique_pending_pack(Some(200), None, Some("bad_json"), None),
        MystiquePendingOutcome::Json(body) => mystique_pending_pack(Some(200), Some(body), None, None),
    }
}

#[tauri::command]
async fn fetch_mystique_energy_pending() -> Result<serde_json::Value, String> {
    load_env();
    let Ok(tok) = token() else {
        return Ok(mystique_pending_pack(None, None, Some("token_unset"), None));
    };
    let Ok(client) = http() else {
        return Ok(mystique_pending_result(MystiquePendingOutcome::ClientBuild));
    };
    let Ok(auth) = weeks_bearer(&tok) else {
        return Ok(mystique_pending_result(MystiquePendingOutcome::ClientBuild));
    };
    let res = match client
        .get(base_url() + MYSTIQUE_ENERGY_PENDING_PATH)
        .header(reqwest::header::AUTHORIZATION, auth)
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => return Ok(mystique_pending_result(MystiquePendingOutcome::Send { timeout: e.is_timeout() })),
    };
    let code = res.status().as_u16();
    if code != 200 {
        return Ok(mystique_pending_result(MystiquePendingOutcome::Status(code)));
    }
    match res.json::<serde_json::Value>().await {
        Ok(body) => Ok(mystique_pending_result(MystiquePendingOutcome::Json(body))),
        Err(e) => Ok(mystique_pending_result(MystiquePendingOutcome::BodyRead { timeout: e.is_timeout() })),
    }
}

#[cfg(test)]
mod mystique_energy_pending_tests {
    use super::*;
    use serde_json::json;
    use std::io::{ErrorKind, Read, Write};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    const TOKEN: &str = "t-mystique-pending";
    const F_OK: &str = include_str!("../../scripts/fixtures/mystique-energy-pending-bodies/03_pending_up_count1_fresh.json");
    const F_401: &str = include_str!("../../scripts/fixtures/mystique-energy-pending-bodies/09_unauthorized_missing_header.json");

    fn stop_if_ancestor_env() {
        let mut dir = std::env::current_dir().expect("cwd");
        loop {
            if dir.join(".env").exists() {
                panic!("STOP: ancestor .env present");
            }
            if !dir.pop() {
                break;
            }
        }
    }

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    fn read_head(s: &mut std::net::TcpStream) -> String {
        let mut buf = Vec::new();
        let mut b = [0u8; 2048];
        let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
        while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
            match s.read(&mut b) {
                Ok(0) | Err(_) => break,
                Ok(n) => buf.extend_from_slice(&b[..n]),
            }
        }
        String::from_utf8_lossy(&buf).to_string()
    }

    fn env(base: &str) {
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        std::env::set_var("MAGNETO_API_TOKEN", TOKEN);
    }

    fn call(rt: &tokio::runtime::Runtime) -> serde_json::Value {
        rt.block_on(async { fetch_mystique_energy_pending().await.expect("Ok") })
    }

    fn serve(code: u16, body: &str) -> (String, Arc<Mutex<Vec<(String, bool)>>>) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                let auth = req.lines().any(|h| h.to_ascii_lowercase() == format!("authorization: bearer {TOKEN}"));
                lg.lock().unwrap().push((line, auth));
                let _ = write!(
                    s,
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (format!("http://{addr}"), log)
    }

    fn leak_free(v: &serde_json::Value) {
        let text = v.to_string();
        for leaked in [TOKEN, "Bearer", "http://", "Missing or invalid", "Invalid token", "Not Found", "not configured"] {
            assert!(!text.contains(leaked), "{leaked}");
        }
        assert!(v.get("code").is_some() && v.get("body").is_some() && v.get("reason").is_some() && v.get("detailKind").is_some());
        assert_eq!(v.as_object().map(|o| o.len()), Some(4));
    }

    #[test]
    fn path_is_fixed_get_no_query() {
        stop_if_ancestor_env();
        assert_eq!(MYSTIQUE_ENERGY_PENDING_PATH, "/telemetry/mystique/energy/pending");
        assert!(!MYSTIQUE_ENERGY_PENDING_PATH.contains('?'));
    }

    #[test]
    fn envelope_keys_closed_camel_case() {
        stop_if_ancestor_env();
        let v = mystique_pending_pack(Some(200), Some(json!({"ok": true})), None, None);
        assert_eq!(v.as_object().map(|o| o.len()), Some(4));
        assert!(v.get("code").is_some() && v.get("body").is_some() && v.get("reason").is_some() && v.get("detailKind").is_some());
        assert!(v.get("detail_kind").is_none());
    }

    #[test]
    fn outcome_maps_401_403_404_500_503_other() {
        stop_if_ancestor_env();
        assert_eq!(mystique_pending_result(MystiquePendingOutcome::Status(401)), json!({"code": 401, "body": null, "reason": "unauthorized", "detailKind": null}));
        assert_eq!(mystique_pending_result(MystiquePendingOutcome::Status(403)), json!({"code": 401, "body": null, "reason": "unauthorized", "detailKind": null}));
        assert_eq!(mystique_pending_result(MystiquePendingOutcome::Status(404)), json!({"code": 404, "body": null, "reason": "not_found", "detailKind": null}));
        assert_eq!(mystique_pending_result(MystiquePendingOutcome::Status(500)), json!({"code": 500, "body": null, "reason": "token_unset", "detailKind": "server_token"}));
        assert_eq!(mystique_pending_result(MystiquePendingOutcome::Status(503)), json!({"code": 503, "body": null, "reason": "waiting", "detailKind": null}));
        assert_eq!(mystique_pending_result(MystiquePendingOutcome::Status(418)), json!({"code": 418, "body": null, "reason": "http_error", "detailKind": null}));
    }

    #[test]
    fn outcome_maps_timeout_unreachable_bad_json_ok() {
        stop_if_ancestor_env();
        assert_eq!(mystique_pending_result(MystiquePendingOutcome::ClientBuild)["reason"], "unreachable");
        assert_eq!(mystique_pending_result(MystiquePendingOutcome::Send { timeout: true })["reason"], "timeout");
        assert_eq!(mystique_pending_result(MystiquePendingOutcome::Send { timeout: false })["reason"], "unreachable");
        assert_eq!(mystique_pending_result(MystiquePendingOutcome::BodyRead { timeout: true })["reason"], "timeout");
        assert_eq!(mystique_pending_result(MystiquePendingOutcome::BodyRead { timeout: false }), json!({"code": 200, "body": null, "reason": "bad_json", "detailKind": null}));
        let body = json!({"pending": true});
        assert_eq!(mystique_pending_result(MystiquePendingOutcome::Json(body.clone())), json!({"code": 200, "body": body, "reason": null, "detailKind": null}));
    }

    #[test]
    fn command_returns_token_unset_when_empty_no_network() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, F_OK);
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        std::env::set_var("MAGNETO_API_TOKEN", "");
        let v = call(&rt());
        assert_eq!(v, json!({"code": null, "body": null, "reason": "token_unset", "detailKind": null}));
        std::thread::sleep(Duration::from_millis(80));
        assert_eq!(log.lock().unwrap().len(), 0, "unset token sends no request");
        leak_free(&v);
    }

    #[test]
    fn loopback_200_pending_up_passes_through_body() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, F_OK);
        env(&base);
        let v = call(&rt());
        assert_eq!(v["code"], 200);
        assert!(v["reason"].is_null());
        let parsed: serde_json::Value = serde_json::from_str(F_OK).unwrap();
        assert_eq!(v["body"], parsed);
        leak_free(&v);
        let got = log.lock().unwrap().clone();
        assert_eq!(got[0].0, "GET /telemetry/mystique/energy/pending HTTP/1.1");
        assert!(got[0].1, "Authorization Bearer present upstream");
    }

    #[test]
    fn loopback_401_maps_unauthorized_no_raw_detail() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(401, F_401);
        env(&base);
        let v = call(&rt());
        assert_eq!(v["code"], 401);
        assert_eq!(v["reason"], "unauthorized");
        assert!(v["body"].is_null());
        leak_free(&v);
        assert!(!v.to_string().contains("Missing or invalid"));
    }

    #[test]
    fn loopback_404_500_503_map_without_leaking_body() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let rt = rt();
        let (base404, _) = serve(404, r#"{"detail":"Not Found"}"#);
        env(&base404);
        let n = call(&rt);
        assert_eq!(n["code"], 404);
        assert_eq!(n["reason"], "not_found");
        leak_free(&n);
        let (base500, _) = serve(500, r#"{"detail":"MAGNETO_API_TOKEN is not configured"}"#);
        env(&base500);
        let f = call(&rt);
        assert_eq!(f["code"], 500);
        assert_eq!(f["reason"], "token_unset");
        assert_eq!(f["detailKind"], "server_token");
        leak_free(&f);
        let (base503, _) = serve(503, r#"{"detail":"hostile-503-must-not-echo"}"#);
        env(&base503);
        let w = call(&rt);
        assert_eq!(w["code"], 503);
        assert_eq!(w["reason"], "waiting");
        leak_free(&w);
        assert!(!w.to_string().contains("hostile-503-must-not-echo"));
    }

    #[test]
    fn loopback_bad_json_maps_bad_json() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(200, "{");
        env(&base);
        let bad = call(&rt());
        assert_eq!(bad["code"], 200);
        assert_eq!(bad["reason"], "bad_json");
        leak_free(&bad);
        let _ = Instant::now();
        let _ = ErrorKind::TimedOut;
    }

    #[test]
    fn source_contract_zero_args_get_only_registered_no_qe() {
        stop_if_ancestor_env();
        let src = include_str!("lib.rs");
        assert!(src.lines().any(|l| l.trim() == "async fn fetch_mystique_energy_pending() -> Result<serde_json::Value, String> {"));
        assert!(src.contains("MYSTIQUE_ENERGY_PENDING_PATH: &str = \"/telemetry/mystique/energy/pending\""));
        let gh = src.find("generate_handler!").expect("handler");
        let block = &src[gh..src[gh..].find(']').unwrap() + gh];
        let lt = block.find("fetch_loadshed_dryrun_table").expect("loadshed table");
        let mp = block.find("fetch_mystique_energy_pending").expect("mystique pending");
        assert!(mp > lt, "command registered after fetch_loadshed_dryrun_table");
        let cmds: Vec<_> = block.split(|c: char| !c.is_ascii_alphanumeric() && c != '_').filter(|s| s.starts_with("fetch_")).collect();
        assert_eq!(cmds.len(), 47);
        let cmd = src.find("async fn fetch_mystique_energy_pending()").expect("command");
        let cmd_body = &src[cmd..src[cmd..].find("mod mystique_energy_pending_tests").unwrap() + cmd];
        assert!(cmd_body.contains("token_unset"));
        assert!(cmd_body.contains(".get("));
        assert!(!cmd_body.contains(".post("));
        assert!(!cmd_body.contains(".put("));
        assert!(!cmd_body.contains(".patch("));
        assert!(!cmd_body.contains(".delete("));
        assert!(!cmd_body.contains("/control/"));
        assert!(!MYSTIQUE_ENERGY_PENDING_PATH.contains('?'));
        let topic = ["q", "e/"].concat();
        assert!(!src.contains(&topic));
    }
}

// v1.139: GET /loadshed/dryrun/active (magneto-api 0.136.0).
// Zero arguments. Closed camelCase {code, body, reason, detailKind} envelope.
// Rust is transport + status mapper; the JSON body is passed through. Strict
// schema validation lives in src/loadshed-dryrun-active.js. token() is checked first.
// GET only. Never echoes raw upstream detail.
const LOADSHED_DRYRUN_ACTIVE_PATH: &str = "/loadshed/dryrun/active";

fn loadshed_active_pack(
    code: Option<u16>,
    body: Option<serde_json::Value>,
    reason: Option<&str>,
    detail_kind: Option<&str>,
) -> serde_json::Value {
    serde_json::json!({ "code": code, "body": body, "reason": reason, "detailKind": detail_kind })
}

enum LoadshedActiveOutcome {
    ClientBuild,
    Send { timeout: bool },
    Status(u16),
    BodyRead { timeout: bool },
    Json(serde_json::Value),
}

fn loadshed_active_result(outcome: LoadshedActiveOutcome) -> serde_json::Value {
    match outcome {
        LoadshedActiveOutcome::ClientBuild => loadshed_active_pack(None, None, Some("unreachable"), None),
        LoadshedActiveOutcome::Send { timeout: true } => loadshed_active_pack(None, None, Some("timeout"), None),
        LoadshedActiveOutcome::Send { timeout: false } => loadshed_active_pack(None, None, Some("unreachable"), None),
        LoadshedActiveOutcome::Status(401) => loadshed_active_pack(Some(401), None, Some("unauthorized"), None),
        LoadshedActiveOutcome::Status(403) => loadshed_active_pack(Some(401), None, Some("unauthorized"), None),
        LoadshedActiveOutcome::Status(404) => loadshed_active_pack(Some(404), None, Some("not_found"), None),
        LoadshedActiveOutcome::Status(500) => loadshed_active_pack(Some(500), None, Some("token_unset"), Some("server_token")),
        LoadshedActiveOutcome::Status(503) => loadshed_active_pack(Some(503), None, Some("waiting"), None),
        LoadshedActiveOutcome::Status(code) => loadshed_active_pack(Some(code), None, Some("http_error"), None),
        LoadshedActiveOutcome::BodyRead { timeout: true } => loadshed_active_pack(None, None, Some("timeout"), None),
        LoadshedActiveOutcome::BodyRead { timeout: false } => loadshed_active_pack(Some(200), None, Some("bad_json"), None),
        LoadshedActiveOutcome::Json(body) => loadshed_active_pack(Some(200), Some(body), None, None),
    }
}

#[tauri::command]
async fn fetch_loadshed_dryrun_active() -> Result<serde_json::Value, String> {
    load_env();
    let Ok(tok) = token() else {
        return Ok(loadshed_active_pack(None, None, Some("token_unset"), None));
    };
    let Ok(client) = http() else {
        return Ok(loadshed_active_result(LoadshedActiveOutcome::ClientBuild));
    };
    let Ok(auth) = weeks_bearer(&tok) else {
        return Ok(loadshed_active_result(LoadshedActiveOutcome::ClientBuild));
    };
    let res = match client
        .get(base_url() + LOADSHED_DRYRUN_ACTIVE_PATH)
        .header(reqwest::header::AUTHORIZATION, auth)
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => return Ok(loadshed_active_result(LoadshedActiveOutcome::Send { timeout: e.is_timeout() })),
    };
    let code = res.status().as_u16();
    if code != 200 {
        return Ok(loadshed_active_result(LoadshedActiveOutcome::Status(code)));
    }
    match res.json::<serde_json::Value>().await {
        Ok(body) => Ok(loadshed_active_result(LoadshedActiveOutcome::Json(body))),
        Err(e) => Ok(loadshed_active_result(LoadshedActiveOutcome::BodyRead { timeout: e.is_timeout() })),
    }
}

#[cfg(test)]
mod loadshed_dryrun_active_tests {
    use super::*;
    use serde_json::json;
    use std::io::{ErrorKind, Read, Write};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    const TOKEN: &str = "t-loadshed-active";
    const F_OK: &str = include_str!("../../scripts/fixtures/loadshed-dryrun-active-bodies/04_multiple_active_raised.json");
    const F_401: &str = include_str!("../../scripts/fixtures/loadshed-dryrun-active-bodies/09_unauthorized_missing_header.json");

    fn stop_if_ancestor_env() {
        let mut dir = std::env::current_dir().expect("cwd");
        loop {
            if dir.join(".env").exists() {
                panic!("STOP: ancestor .env present");
            }
            if !dir.pop() {
                break;
            }
        }
    }

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    fn read_head(s: &mut std::net::TcpStream) -> String {
        let mut buf = Vec::new();
        let mut b = [0u8; 2048];
        let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
        while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
            match s.read(&mut b) {
                Ok(0) | Err(_) => break,
                Ok(n) => buf.extend_from_slice(&b[..n]),
            }
        }
        String::from_utf8_lossy(&buf).to_string()
    }

    fn env(base: &str) {
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        std::env::set_var("MAGNETO_API_TOKEN", TOKEN);
    }

    fn call(rt: &tokio::runtime::Runtime) -> serde_json::Value {
        rt.block_on(async { fetch_loadshed_dryrun_active().await.expect("Ok") })
    }

    fn serve(code: u16, body: &str) -> (String, Arc<Mutex<Vec<(String, bool)>>>) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                let auth = req.lines().any(|h| h.to_ascii_lowercase() == format!("authorization: bearer {TOKEN}"));
                lg.lock().unwrap().push((line, auth));
                let _ = write!(
                    s,
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (format!("http://{addr}"), log)
    }

    fn leak_free(v: &serde_json::Value) {
        let text = v.to_string();
        for leaked in [TOKEN, "Bearer", "http://", "Missing or invalid", "Invalid token", "Not Found", "not configured"] {
            assert!(!text.contains(leaked), "{leaked}");
        }
        assert!(v.get("code").is_some() && v.get("body").is_some() && v.get("reason").is_some() && v.get("detailKind").is_some());
        assert_eq!(v.as_object().map(|o| o.len()), Some(4));
    }

    #[test]
    fn path_is_fixed_get_no_query() {
        stop_if_ancestor_env();
        assert_eq!(LOADSHED_DRYRUN_ACTIVE_PATH, "/loadshed/dryrun/active");
        assert!(!LOADSHED_DRYRUN_ACTIVE_PATH.contains('?'));
    }

    #[test]
    fn envelope_keys_closed_camel_case() {
        stop_if_ancestor_env();
        let v = loadshed_active_pack(Some(200), Some(json!({"ok": true})), None, None);
        assert_eq!(v.as_object().map(|o| o.len()), Some(4));
        assert!(v.get("code").is_some() && v.get("body").is_some() && v.get("reason").is_some() && v.get("detailKind").is_some());
        assert!(v.get("detail_kind").is_none());
    }

    #[test]
    fn outcome_maps_401_403_404_500_503_other() {
        stop_if_ancestor_env();
        assert_eq!(loadshed_active_result(LoadshedActiveOutcome::Status(401)), json!({"code": 401, "body": null, "reason": "unauthorized", "detailKind": null}));
        assert_eq!(loadshed_active_result(LoadshedActiveOutcome::Status(403)), json!({"code": 401, "body": null, "reason": "unauthorized", "detailKind": null}));
        assert_eq!(loadshed_active_result(LoadshedActiveOutcome::Status(404)), json!({"code": 404, "body": null, "reason": "not_found", "detailKind": null}));
        assert_eq!(loadshed_active_result(LoadshedActiveOutcome::Status(500)), json!({"code": 500, "body": null, "reason": "token_unset", "detailKind": "server_token"}));
        assert_eq!(loadshed_active_result(LoadshedActiveOutcome::Status(503)), json!({"code": 503, "body": null, "reason": "waiting", "detailKind": null}));
        assert_eq!(loadshed_active_result(LoadshedActiveOutcome::Status(418)), json!({"code": 418, "body": null, "reason": "http_error", "detailKind": null}));
    }

    #[test]
    fn outcome_maps_timeout_unreachable_bad_json_ok() {
        stop_if_ancestor_env();
        assert_eq!(loadshed_active_result(LoadshedActiveOutcome::ClientBuild)["reason"], "unreachable");
        assert_eq!(loadshed_active_result(LoadshedActiveOutcome::Send { timeout: true })["reason"], "timeout");
        assert_eq!(loadshed_active_result(LoadshedActiveOutcome::Send { timeout: false })["reason"], "unreachable");
        assert_eq!(loadshed_active_result(LoadshedActiveOutcome::BodyRead { timeout: true })["reason"], "timeout");
        assert_eq!(loadshed_active_result(LoadshedActiveOutcome::BodyRead { timeout: false }), json!({"code": 200, "body": null, "reason": "bad_json", "detailKind": null}));
        let body = json!({"active_n": 3});
        assert_eq!(loadshed_active_result(LoadshedActiveOutcome::Json(body.clone())), json!({"code": 200, "body": body, "reason": null, "detailKind": null}));
    }

    #[test]
    fn command_returns_token_unset_when_empty_no_network() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, F_OK);
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        std::env::set_var("MAGNETO_API_TOKEN", "");
        let v = call(&rt());
        assert_eq!(v, json!({"code": null, "body": null, "reason": "token_unset", "detailKind": null}));
        std::thread::sleep(Duration::from_millis(80));
        assert_eq!(log.lock().unwrap().len(), 0, "unset token sends no request");
        leak_free(&v);
    }

    #[test]
    fn loopback_200_multiple_active_passes_through_body() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, F_OK);
        env(&base);
        let v = call(&rt());
        assert_eq!(v["code"], 200);
        assert!(v["reason"].is_null());
        let parsed: serde_json::Value = serde_json::from_str(F_OK).unwrap();
        assert_eq!(v["body"], parsed);
        leak_free(&v);
        let got = log.lock().unwrap().clone();
        assert_eq!(got[0].0, "GET /loadshed/dryrun/active HTTP/1.1");
        assert!(got[0].1, "Authorization Bearer present upstream");
    }

    #[test]
    fn loopback_401_maps_unauthorized_no_raw_detail() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(401, F_401);
        env(&base);
        let v = call(&rt());
        assert_eq!(v["code"], 401);
        assert_eq!(v["reason"], "unauthorized");
        assert!(v["body"].is_null());
        leak_free(&v);
        assert!(!v.to_string().contains("Missing or invalid"));
    }

    #[test]
    fn loopback_404_500_503_map_without_leaking_body() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let rt = rt();
        let (base404, _) = serve(404, r#"{"detail":"Not Found"}"#);
        env(&base404);
        let n = call(&rt);
        assert_eq!(n["code"], 404);
        assert_eq!(n["reason"], "not_found");
        leak_free(&n);
        let (base500, _) = serve(500, r#"{"detail":"MAGNETO_API_TOKEN is not configured"}"#);
        env(&base500);
        let f = call(&rt);
        assert_eq!(f["code"], 500);
        assert_eq!(f["reason"], "token_unset");
        assert_eq!(f["detailKind"], "server_token");
        leak_free(&f);
        let (base503, _) = serve(503, r#"{"detail":"hostile-503-must-not-echo"}"#);
        env(&base503);
        let w = call(&rt);
        assert_eq!(w["code"], 503);
        assert_eq!(w["reason"], "waiting");
        leak_free(&w);
        assert!(!w.to_string().contains("hostile-503-must-not-echo"));
    }

    #[test]
    fn loopback_bad_json_maps_bad_json() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(200, "{");
        env(&base);
        let bad = call(&rt());
        assert_eq!(bad["code"], 200);
        assert_eq!(bad["reason"], "bad_json");
        leak_free(&bad);
        let _ = Instant::now();
        let _ = ErrorKind::TimedOut;
    }

    #[test]
    fn source_contract_zero_args_get_only_registered_no_qe() {
        stop_if_ancestor_env();
        let src = include_str!("lib.rs");
        assert!(src.lines().any(|l| l.trim() == "async fn fetch_loadshed_dryrun_active() -> Result<serde_json::Value, String> {"));
        assert!(src.contains("LOADSHED_DRYRUN_ACTIVE_PATH: &str = \"/loadshed/dryrun/active\""));
        let gh = src.find("generate_handler!").expect("handler");
        let block = &src[gh..src[gh..].find(']').unwrap() + gh];
        let mp = block.find("fetch_mystique_energy_pending").expect("mystique pending");
        let la = block.find("fetch_loadshed_dryrun_active").expect("loadshed active");
        assert!(la > mp, "command registered after fetch_mystique_energy_pending");
        let cmds: Vec<_> = block.split(|c: char| !c.is_ascii_alphanumeric() && c != '_').filter(|s| s.starts_with("fetch_")).collect();
        assert_eq!(cmds.len(), 47);
        let cmd = src.find("async fn fetch_loadshed_dryrun_active()").expect("command");
        let cmd_body = &src[cmd..src[cmd..].find("mod loadshed_dryrun_active_tests").unwrap() + cmd];
        assert!(cmd_body.contains("token_unset"));
        assert!(cmd_body.contains(".get("));
        assert!(!cmd_body.contains(".post("));
        assert!(!cmd_body.contains(".put("));
        assert!(!cmd_body.contains(".patch("));
        assert!(!cmd_body.contains(".delete("));
        assert!(!cmd_body.contains("/control/"));
        assert!(!LOADSHED_DRYRUN_ACTIVE_PATH.contains('?'));
        let topic = ["q", "e/"].concat();
        assert!(!src.contains(&topic));
    }
}

// v1.142: GET /telemetry/sabretooth/link-health/sessions?window_s=N&limit=M
// (magneto-api 0.137.0). Two bounded arguments. Closed camelCase
// {code, body, reason, detailKind} envelope. Rust is transport + status mapper;
// the JSON body is passed through. Strict schema validation lives in
// src/link-health-sessions.js. token() is checked before the 60..=86400 /
// 1..=500 range. GET only. Never echoes raw upstream detail. Zero clamping.
const LINK_HEALTH_SESSIONS_PATH: &str = "/telemetry/sabretooth/link-health/sessions";

fn link_health_sessions_window_ok(window_s: i64) -> bool { (60..=86400).contains(&window_s) }

fn link_health_sessions_limit_ok(limit: i64) -> bool { (1..=500).contains(&limit) }

fn link_health_sessions_pack(
    code: Option<u16>,
    body: Option<serde_json::Value>,
    reason: Option<&str>,
    detail_kind: Option<&str>,
) -> serde_json::Value {
    serde_json::json!({ "code": code, "body": body, "reason": reason, "detailKind": detail_kind })
}

enum LinkHealthSessionsOutcome {
    ClientBuild,
    Send { timeout: bool },
    Status(u16),
    BodyRead { timeout: bool },
    Json(serde_json::Value),
}

fn link_health_sessions_result(outcome: LinkHealthSessionsOutcome) -> serde_json::Value {
    match outcome {
        LinkHealthSessionsOutcome::ClientBuild => link_health_sessions_pack(None, None, Some("unreachable"), None),
        LinkHealthSessionsOutcome::Send { timeout: true } => link_health_sessions_pack(None, None, Some("timeout"), None),
        LinkHealthSessionsOutcome::Send { timeout: false } => link_health_sessions_pack(None, None, Some("unreachable"), None),
        LinkHealthSessionsOutcome::Status(401) | LinkHealthSessionsOutcome::Status(403) => {
            link_health_sessions_pack(Some(401), None, Some("unauthorized"), None)
        }
        LinkHealthSessionsOutcome::Status(404) => link_health_sessions_pack(Some(404), None, Some("not_found"), None),
        LinkHealthSessionsOutcome::Status(422) => link_health_sessions_pack(Some(422), None, Some("invalid_query"), None),
        LinkHealthSessionsOutcome::Status(500) => link_health_sessions_pack(Some(500), None, Some("token_unset"), Some("server_token")),
        LinkHealthSessionsOutcome::Status(503) => link_health_sessions_pack(Some(503), None, Some("waiting"), None),
        LinkHealthSessionsOutcome::Status(code) => link_health_sessions_pack(Some(code), None, Some("http_error"), None),
        LinkHealthSessionsOutcome::BodyRead { timeout: true } => link_health_sessions_pack(None, None, Some("timeout"), None),
        LinkHealthSessionsOutcome::BodyRead { timeout: false } => link_health_sessions_pack(Some(200), None, Some("bad_json"), None),
        LinkHealthSessionsOutcome::Json(body) => link_health_sessions_pack(Some(200), Some(body), None, None),
    }
}

#[tauri::command]
async fn fetch_sabretooth_link_health_sessions(window_s: i64, limit: i64) -> Result<serde_json::Value, String> {
    load_env();
    let Ok(tok) = token() else {
        return Ok(link_health_sessions_pack(None, None, Some("token_unset"), None));
    };
    if !link_health_sessions_window_ok(window_s) {
        return Ok(link_health_sessions_pack(None, None, Some("invalid_window"), None));
    }
    if !link_health_sessions_limit_ok(limit) {
        return Ok(link_health_sessions_pack(None, None, Some("invalid_limit"), None));
    }
    let Ok(client) = http() else {
        return Ok(link_health_sessions_result(LinkHealthSessionsOutcome::ClientBuild));
    };
    let Ok(auth) = weeks_bearer(&tok) else {
        return Ok(link_health_sessions_result(LinkHealthSessionsOutcome::ClientBuild));
    };
    let url = base_url() + LINK_HEALTH_SESSIONS_PATH + "?window_s=" + &window_s.to_string() + "&limit=" + &limit.to_string();
    let res = match client.get(url).header(reqwest::header::AUTHORIZATION, auth).send().await {
        Ok(r) => r,
        Err(e) => return Ok(link_health_sessions_result(LinkHealthSessionsOutcome::Send { timeout: e.is_timeout() })),
    };
    let code = res.status().as_u16();
    if code != 200 {
        return Ok(link_health_sessions_result(LinkHealthSessionsOutcome::Status(code)));
    }
    match res.json::<serde_json::Value>().await {
        Ok(body) => Ok(link_health_sessions_result(LinkHealthSessionsOutcome::Json(body))),
        Err(e) => Ok(link_health_sessions_result(LinkHealthSessionsOutcome::BodyRead { timeout: e.is_timeout() })),
    }
}

#[cfg(test)]
mod link_health_sessions_tests {
    use super::*;
    use serde_json::json;
    use std::io::{ErrorKind, Read, Write};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    const TOKEN: &str = "t-link-health-sessions";
    const F03: &str = include_str!("../../scripts/fixtures/link-health-sessions-bodies/03_three_sessions_newest_first.json");
    const F04: &str = include_str!("../../scripts/fixtures/link-health-sessions-bodies/04_limit_truncated.json");
    const F05: &str = include_str!("../../scripts/fixtures/link-health-sessions-bodies/05_narrow_window.json");
    const F09: &str = include_str!("../../scripts/fixtures/link-health-sessions-bodies/09_unauthorized_missing_header.json");
    const F10: &str = include_str!("../../scripts/fixtures/link-health-sessions-bodies/10_unauthorized_invalid_token.json");

    fn stop_if_ancestor_env() {
        let mut dir = std::env::current_dir().expect("cwd");
        loop {
            if dir.join(".env").exists() {
                panic!("STOP: ancestor .env present");
            }
            if !dir.pop() {
                break;
            }
        }
    }

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    fn read_head(s: &mut std::net::TcpStream) -> String {
        let mut buf = Vec::new();
        let mut b = [0u8; 2048];
        let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
        while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
            match s.read(&mut b) {
                Ok(0) | Err(_) => break,
                Ok(n) => buf.extend_from_slice(&b[..n]),
            }
        }
        String::from_utf8_lossy(&buf).to_string()
    }

    fn env(base: &str) {
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        std::env::set_var("MAGNETO_API_TOKEN", TOKEN);
    }

    fn call(rt: &tokio::runtime::Runtime, window_s: i64, limit: i64) -> serde_json::Value {
        rt.block_on(async { fetch_sabretooth_link_health_sessions(window_s, limit).await.expect("Ok") })
    }

    fn serve(code: u16, body: &str) -> (String, Arc<Mutex<Vec<(String, bool)>>>) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                let auth = req.lines().any(|h| h.to_ascii_lowercase() == format!("authorization: bearer {TOKEN}"));
                lg.lock().unwrap().push((line, auth));
                let _ = write!(
                    s,
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (format!("http://{addr}"), log)
    }

    fn serve_slow(delay: Duration, body: &str) -> String {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let _ = read_head(&mut s);
                std::thread::sleep(delay);
                let _ = write!(
                    s,
                    "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        format!("http://{addr}")
    }

    fn leak_free(v: &serde_json::Value) {
        let text = v.to_string();
        for leaked in [TOKEN, "Bearer", "http://", "Missing or invalid", "Invalid token", "Not Found", "not configured"] {
            assert!(!text.contains(leaked), "{leaked}");
        }
        assert!(v.get("code").is_some() && v.get("body").is_some() && v.get("reason").is_some() && v.get("detailKind").is_some());
        assert_eq!(v.as_object().map(|o| o.len()), Some(4));
    }

    #[test]
    fn token_unset_sends_nothing() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, F03);
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        std::env::set_var("MAGNETO_API_TOKEN", "");
        let v = call(&rt(), 86400, 200);
        assert_eq!(v, json!({"code": null, "body": null, "reason": "token_unset", "detailKind": null}));
        std::thread::sleep(Duration::from_millis(80));
        assert_eq!(log.lock().unwrap().len(), 0, "unset token sends no request");
        leak_free(&v);
    }

    #[test]
    fn token_checked_before_range() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, F03);
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        std::env::set_var("MAGNETO_API_TOKEN", "");
        let v = call(&rt(), 0, 200);
        assert_eq!(v["reason"], "token_unset");
        std::thread::sleep(Duration::from_millis(80));
        assert_eq!(log.lock().unwrap().len(), 0, "unset token sends no request");
        leak_free(&v);
    }

    #[test]
    fn invalid_window_sends_nothing() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, F03);
        env(&base);
        let rt = rt();
        for w in [59, 0, -1, 86401] {
            let n = log.lock().unwrap().len();
            let v = call(&rt, w, 200);
            assert_eq!(v["reason"], "invalid_window");
            std::thread::sleep(Duration::from_millis(40));
            assert_eq!(log.lock().unwrap().len(), n, "rejected window sends nothing");
        }
        assert_eq!(call(&rt, 60, 200)["code"], 200);
        assert_eq!(call(&rt, 86400, 200)["code"], 200);
    }

    #[test]
    fn invalid_limit_sends_nothing() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, F03);
        env(&base);
        let rt = rt();
        for l in [0, -5, 501] {
            let n = log.lock().unwrap().len();
            let v = call(&rt, 86400, l);
            assert_eq!(v["reason"], "invalid_limit");
            std::thread::sleep(Duration::from_millis(40));
            assert_eq!(log.lock().unwrap().len(), n, "rejected limit sends nothing");
        }
        assert_eq!(call(&rt, 86400, 1)["code"], 200);
        assert_eq!(call(&rt, 86400, 500)["code"], 200);
    }

    #[test]
    fn ok_passes_valid_200_and_exact_query() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, F03);
        env(&base);
        let v = call(&rt(), 86400, 200);
        assert_eq!(v["code"], 200);
        assert!(v["reason"].is_null());
        let parsed: serde_json::Value = serde_json::from_str(F03).unwrap();
        assert_eq!(v["body"], parsed);
        leak_free(&v);
        let got = log.lock().unwrap().clone();
        assert_eq!(got[0].0, "GET /telemetry/sabretooth/link-health/sessions?window_s=86400&limit=200 HTTP/1.1");
        assert!(got[0].1, "Authorization Bearer present upstream");
    }

    #[test]
    fn ok_bounded_args_fixtures_04_and_05() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let rt = rt();
        let (base04, log04) = serve(200, F04);
        env(&base04);
        let v04 = call(&rt, 86400, 2);
        assert_eq!(v04["code"], 200);
        leak_free(&v04);
        let got04 = log04.lock().unwrap().clone();
        assert_eq!(got04[0].0, "GET /telemetry/sabretooth/link-health/sessions?window_s=86400&limit=2 HTTP/1.1");
        let (base05, log05) = serve(200, F05);
        env(&base05);
        let v05 = call(&rt, 100, 200);
        assert_eq!(v05["code"], 200);
        leak_free(&v05);
        let got05 = log05.lock().unwrap().clone();
        assert_eq!(got05[0].0, "GET /telemetry/sabretooth/link-health/sessions?window_s=100&limit=200 HTTP/1.1");
    }

    #[test]
    fn status_401_and_403_map_to_unauthorized() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let rt = rt();
        let (base09, _) = serve(401, F09);
        env(&base09);
        let a = call(&rt, 86400, 200);
        assert_eq!(a["code"], 401);
        assert_eq!(a["reason"], "unauthorized");
        assert!(a["body"].is_null());
        leak_free(&a);
        assert!(!a.to_string().contains("Missing or invalid"));
        let (base10, _) = serve(401, F10);
        env(&base10);
        let b = call(&rt, 86400, 200);
        assert_eq!(b["code"], 401);
        assert_eq!(b["reason"], "unauthorized");
        leak_free(&b);
        assert!(!b.to_string().contains("Invalid token"));
        let (base403, _) = serve(403, r#"{"detail":"Forbidden"}"#);
        env(&base403);
        let c = call(&rt, 86400, 200);
        assert_eq!(c["code"], 401);
        assert_eq!(c["reason"], "unauthorized");
        leak_free(&c);
    }

    #[test]
    fn status_404_422_500_503_and_other() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let rt = rt();
        let (base404, _) = serve(404, r#"{"detail":"Not Found"}"#);
        env(&base404);
        let n = call(&rt, 86400, 200);
        assert_eq!(n["code"], 404);
        assert_eq!(n["reason"], "not_found");
        leak_free(&n);
        let (base422, _) = serve(422, r#"{"detail":"query rejected"}"#);
        env(&base422);
        let q = call(&rt, 86400, 200);
        assert_eq!(q["code"], 422);
        assert_eq!(q["reason"], "invalid_query");
        leak_free(&q);
        let (base500, _) = serve(500, r#"{"detail":"MAGNETO_API_TOKEN is not configured"}"#);
        env(&base500);
        let f = call(&rt, 86400, 200);
        assert_eq!(f["code"], 500);
        assert_eq!(f["reason"], "token_unset");
        assert_eq!(f["detailKind"], "server_token");
        leak_free(&f);
        let (base503, _) = serve(503, r#"{"detail":"hostile-503-must-not-echo"}"#);
        env(&base503);
        let w = call(&rt, 86400, 200);
        assert_eq!(w["code"], 503);
        assert_eq!(w["reason"], "waiting");
        leak_free(&w);
        assert!(!w.to_string().contains("hostile-503-must-not-echo"));
        let (base502, _) = serve(502, r#"{"detail":"bad gateway"}"#);
        env(&base502);
        let o = call(&rt, 86400, 200);
        assert_eq!(o["code"], 502);
        assert_eq!(o["reason"], "http_error");
        leak_free(&o);
    }

    #[test]
    fn bad_json_maps_to_bad_json() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(200, "{");
        env(&base);
        let bad = call(&rt(), 86400, 200);
        assert_eq!(bad["code"], 200);
        assert_eq!(bad["reason"], "bad_json");
        leak_free(&bad);
        let _ = Instant::now();
        let _ = ErrorKind::TimedOut;
    }

    #[test]
    fn unreachable_and_timeout_map_cleanly() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        drop(listener);
        env(&format!("http://{addr}"));
        let down = call(&rt(), 86400, 200);
        assert_eq!(down["reason"], "unreachable");
        leak_free(&down);
        let mapped_send = link_health_sessions_result(LinkHealthSessionsOutcome::Send { timeout: true });
        assert_eq!(mapped_send["reason"], "timeout");
        let mapped_body = link_health_sessions_result(LinkHealthSessionsOutcome::BodyRead { timeout: true });
        assert_eq!(mapped_body["reason"], "timeout");
        let base = serve_slow(Duration::from_millis(6500), F03);
        env(&base);
        let timed = call(&rt(), 86400, 200);
        assert_eq!(timed["reason"], "timeout");
        leak_free(&timed);
    }

    #[test]
    fn token_never_leaks_in_envelope() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let rt = rt();
        let (base, _) = serve(200, F03);
        env(&base);
        leak_free(&call(&rt, 86400, 200));
        let (base401, _) = serve(401, F09);
        env(&base401);
        leak_free(&call(&rt, 86400, 200));
        let (base500, _) = serve(500, r#"{"detail":"MAGNETO_API_TOKEN is not configured"}"#);
        env(&base500);
        leak_free(&call(&rt, 86400, 200));
        std::env::set_var("MAGNETO_API_TOKEN", "");
        leak_free(&call(&rt, 86400, 200));
        env(&base);
        leak_free(&call(&rt, 59, 200));
    }

    #[test]
    fn command_signature_and_registration() {
        stop_if_ancestor_env();
        let src = include_str!("lib.rs");
        assert!(src.lines().any(|l| l.trim() == "async fn fetch_sabretooth_link_health_sessions(window_s: i64, limit: i64) -> Result<serde_json::Value, String> {"));
        assert!(src.contains("LINK_HEALTH_SESSIONS_PATH: &str = \"/telemetry/sabretooth/link-health/sessions\""));
        let gh = src.find("generate_handler!").expect("handler");
        let block = &src[gh..src[gh..].find(']').unwrap() + gh];
        let la = block.find("fetch_loadshed_dryrun_active").expect("loadshed active");
        let ls = block.find("fetch_sabretooth_link_health_sessions").expect("link health sessions");
        assert!(ls > la, "command registered after fetch_loadshed_dryrun_active");
        let cmds: Vec<_> = block.split(|c: char| !c.is_ascii_alphanumeric() && c != '_').filter(|s| s.starts_with("fetch_")).collect();
        assert_eq!(cmds.len(), 47);
        let cmd = src.find("async fn fetch_sabretooth_link_health_sessions").expect("command");
        let cmd_body = &src[cmd..src[cmd..].find("mod link_health_sessions_tests").unwrap() + cmd];
        assert!(cmd_body.contains("token_unset"));
        assert!(cmd_body.contains(".get("));
        assert!(!cmd_body.contains(".post("));
        assert!(!cmd_body.contains(".put("));
        assert!(!cmd_body.contains(".patch("));
        assert!(!cmd_body.contains(".delete("));
        assert!(!cmd_body.contains("/control/"));
        assert!(!LINK_HEALTH_SESSIONS_PATH.contains('?'));
        let topic = ["q", "e/"].concat();
        assert!(!src.contains(&topic));
        let tok_at = cmd_body.find("token()").expect("token");
        let win_at = cmd_body.find("link_health_sessions_window_ok").expect("window");
        assert!(tok_at < win_at, "token presence is checked before the window range");
    }

    fn ipc_invoke(app: &tauri::App<tauri::test::MockRuntime>, body: serde_json::Value) -> Result<serde_json::Value, serde_json::Value> {
        let webview = tauri::WebviewWindowBuilder::new(app, "main", Default::default())
            .build()
            .expect("webview");
        tauri::test::get_ipc_response(
            &webview,
            tauri::webview::InvokeRequest {
                cmd: "fetch_sabretooth_link_health_sessions".into(),
                callback: tauri::ipc::CallbackFn(0),
                error: tauri::ipc::CallbackFn(1),
                url: if cfg!(windows) { "http://tauri.localhost" } else { "tauri://localhost" }.parse().unwrap(),
                body: tauri::ipc::InvokeBody::Json(body),
                headers: Default::default(),
                invoke_key: tauri::test::INVOKE_KEY.to_string(),
            },
        )
        .map(|b| b.deserialize::<serde_json::Value>().expect("json"))
    }

    fn mock_sessions_app() -> tauri::App<tauri::test::MockRuntime> {
        tauri::test::mock_builder()
            .invoke_handler(tauri::generate_handler![fetch_sabretooth_link_health_sessions])
            .build(tauri::generate_context!())
            .expect("mock app")
    }

    #[test]
    fn ipc_camel_case_args_reach_loopback_fake() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, F03);
        env(&base);
        let app = mock_sessions_app();
        let got = ipc_invoke(&app, json!({"windowS": 86400, "limit": 200}));
        let v = got.expect("Ok");
        assert_eq!(v["code"], 200);
        leak_free(&v);
        let seen = log.lock().unwrap().clone();
        assert_eq!(seen.len(), 1, "camelCase IPC sends one request");
        assert_eq!(seen[0].0, "GET /telemetry/sabretooth/link-health/sessions?window_s=86400&limit=200 HTTP/1.1");
        assert!(seen[0].1, "Authorization Bearer present upstream");
    }

    #[test]
    fn ipc_snake_case_args_are_rejected_and_send_nothing() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, F03);
        env(&base);
        let app = mock_sessions_app();
        let got = ipc_invoke(&app, json!({"window_s": 86400, "limit": 200}));
        let err = got.expect_err("snake_case window_s must be rejected by IPC");
        let err_text = err.to_string();
        assert!(err_text.contains("windowS") || err_text.contains("missing required key"), "IPC reject names the camelCase key, got {err_text}");
        assert!(!err_text.contains("not allowed"), "reject is argument parsing, not ACL");
        std::thread::sleep(Duration::from_millis(80));
        assert_eq!(log.lock().unwrap().len(), 0, "rejected IPC sends no request");
    }
}

// v1.146: GET /loadshed/dryrun/trigger (magneto-api 0.138.0).
// Zero arguments. Closed camelCase {code, body, reason, detailKind} envelope.
// Rust is transport + status mapper; the JSON body is passed through. Strict
// schema validation lives in src/loadshed-dryrun-trigger.js. token() is checked first.
// GET only. Never echoes raw upstream detail.
const LOADSHED_DRYRUN_TRIGGER_PATH: &str = "/loadshed/dryrun/trigger";

fn loadshed_trigger_pack(
    code: Option<u16>,
    body: Option<serde_json::Value>,
    reason: Option<&str>,
    detail_kind: Option<&str>,
) -> serde_json::Value {
    serde_json::json!({ "code": code, "body": body, "reason": reason, "detailKind": detail_kind })
}

enum LoadshedTriggerOutcome {
    ClientBuild,
    Send { timeout: bool },
    Status(u16),
    BodyRead { timeout: bool },
    Json(serde_json::Value),
}

fn loadshed_trigger_result(outcome: LoadshedTriggerOutcome) -> serde_json::Value {
    match outcome {
        LoadshedTriggerOutcome::ClientBuild => loadshed_trigger_pack(None, None, Some("unreachable"), None),
        LoadshedTriggerOutcome::Send { timeout: true } => loadshed_trigger_pack(None, None, Some("timeout"), None),
        LoadshedTriggerOutcome::Send { timeout: false } => loadshed_trigger_pack(None, None, Some("unreachable"), None),
        LoadshedTriggerOutcome::Status(401) => loadshed_trigger_pack(Some(401), None, Some("unauthorized"), None),
        LoadshedTriggerOutcome::Status(403) => loadshed_trigger_pack(Some(401), None, Some("unauthorized"), None),
        LoadshedTriggerOutcome::Status(404) => loadshed_trigger_pack(Some(404), None, Some("not_found"), None),
        LoadshedTriggerOutcome::Status(500) => loadshed_trigger_pack(Some(500), None, Some("token_unset"), Some("server_token")),
        LoadshedTriggerOutcome::Status(503) => loadshed_trigger_pack(Some(503), None, Some("waiting"), None),
        LoadshedTriggerOutcome::Status(code) => loadshed_trigger_pack(Some(code), None, Some("http_error"), None),
        LoadshedTriggerOutcome::BodyRead { timeout: true } => loadshed_trigger_pack(None, None, Some("timeout"), None),
        LoadshedTriggerOutcome::BodyRead { timeout: false } => loadshed_trigger_pack(Some(200), None, Some("bad_json"), None),
        LoadshedTriggerOutcome::Json(body) => loadshed_trigger_pack(Some(200), Some(body), None, None),
    }
}

#[tauri::command]
async fn fetch_loadshed_dryrun_trigger() -> Result<serde_json::Value, String> {
    load_env();
    let Ok(tok) = token() else {
        return Ok(loadshed_trigger_pack(None, None, Some("token_unset"), None));
    };
    let Ok(client) = http() else {
        return Ok(loadshed_trigger_result(LoadshedTriggerOutcome::ClientBuild));
    };
    let Ok(auth) = weeks_bearer(&tok) else {
        return Ok(loadshed_trigger_result(LoadshedTriggerOutcome::ClientBuild));
    };
    let res = match client
        .get(base_url() + LOADSHED_DRYRUN_TRIGGER_PATH)
        .header(reqwest::header::AUTHORIZATION, auth)
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => return Ok(loadshed_trigger_result(LoadshedTriggerOutcome::Send { timeout: e.is_timeout() })),
    };
    let code = res.status().as_u16();
    if code != 200 {
        return Ok(loadshed_trigger_result(LoadshedTriggerOutcome::Status(code)));
    }
    match res.json::<serde_json::Value>().await {
        Ok(body) => Ok(loadshed_trigger_result(LoadshedTriggerOutcome::Json(body))),
        Err(e) => Ok(loadshed_trigger_result(LoadshedTriggerOutcome::BodyRead { timeout: e.is_timeout() })),
    }
}

#[cfg(test)]
mod loadshed_dryrun_trigger_tests {
    use super::*;
    use serde_json::json;
    use std::io::{ErrorKind, Read, Write};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    const TOKEN: &str = "t-loadshed-trigger";
    const F_OK: &str = include_str!("../../scripts/fixtures/loadshed-dryrun-trigger-bodies/03_warn_run_in_progress.json");
    const F_401: &str = include_str!("../../scripts/fixtures/loadshed-dryrun-trigger-bodies/09_unauthorized_missing_header.json");

    fn stop_if_ancestor_env() {
        let mut dir = std::env::current_dir().expect("cwd");
        loop {
            if dir.join(".env").exists() {
                panic!("STOP: ancestor .env present");
            }
            if !dir.pop() {
                break;
            }
        }
    }

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap()
    }

    fn read_head(s: &mut std::net::TcpStream) -> String {
        let mut buf = Vec::new();
        let mut b = [0u8; 2048];
        let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
        while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
            match s.read(&mut b) {
                Ok(0) | Err(_) => break,
                Ok(n) => buf.extend_from_slice(&b[..n]),
            }
        }
        String::from_utf8_lossy(&buf).to_string()
    }

    fn env(base: &str) {
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        std::env::set_var("MAGNETO_API_TOKEN", TOKEN);
    }

    fn call(rt: &tokio::runtime::Runtime) -> serde_json::Value {
        rt.block_on(async { fetch_loadshed_dryrun_trigger().await.expect("Ok") })
    }

    fn serve(code: u16, body: &str) -> (String, Arc<Mutex<Vec<(String, bool)>>>) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                let auth = req.lines().any(|h| h.to_ascii_lowercase() == format!("authorization: bearer {TOKEN}"));
                lg.lock().unwrap().push((line, auth));
                let _ = write!(
                    s,
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (format!("http://{addr}"), log)
    }

    fn leak_free(v: &serde_json::Value) {
        let text = v.to_string();
        for leaked in [TOKEN, "Bearer", "http://", "Missing or invalid", "Invalid token", "Not Found", "not configured"] {
            assert!(!text.contains(leaked), "{leaked}");
        }
        assert!(v.get("code").is_some() && v.get("body").is_some() && v.get("reason").is_some() && v.get("detailKind").is_some());
        assert_eq!(v.as_object().map(|o| o.len()), Some(4));
    }

    #[test]
    fn path_is_fixed_get_no_query() {
        stop_if_ancestor_env();
        assert_eq!(LOADSHED_DRYRUN_TRIGGER_PATH, "/loadshed/dryrun/trigger");
        assert!(!LOADSHED_DRYRUN_TRIGGER_PATH.contains('?'));
    }

    #[test]
    fn envelope_keys_closed_camel_case() {
        stop_if_ancestor_env();
        let v = loadshed_trigger_pack(Some(200), Some(json!({"ok": true})), None, None);
        assert_eq!(v.as_object().map(|o| o.len()), Some(4));
        assert!(v.get("code").is_some() && v.get("body").is_some() && v.get("reason").is_some() && v.get("detailKind").is_some());
        assert!(v.get("detail_kind").is_none());
    }

    #[test]
    fn outcome_maps_401_403_404_500_503_other() {
        stop_if_ancestor_env();
        assert_eq!(loadshed_trigger_result(LoadshedTriggerOutcome::Status(401)), json!({"code": 401, "body": null, "reason": "unauthorized", "detailKind": null}));
        assert_eq!(loadshed_trigger_result(LoadshedTriggerOutcome::Status(403)), json!({"code": 401, "body": null, "reason": "unauthorized", "detailKind": null}));
        assert_eq!(loadshed_trigger_result(LoadshedTriggerOutcome::Status(404)), json!({"code": 404, "body": null, "reason": "not_found", "detailKind": null}));
        assert_eq!(loadshed_trigger_result(LoadshedTriggerOutcome::Status(500)), json!({"code": 500, "body": null, "reason": "token_unset", "detailKind": "server_token"}));
        assert_eq!(loadshed_trigger_result(LoadshedTriggerOutcome::Status(503)), json!({"code": 503, "body": null, "reason": "waiting", "detailKind": null}));
        assert_eq!(loadshed_trigger_result(LoadshedTriggerOutcome::Status(418)), json!({"code": 418, "body": null, "reason": "http_error", "detailKind": null}));
    }

    #[test]
    fn outcome_maps_timeout_unreachable_bad_json_ok() {
        stop_if_ancestor_env();
        assert_eq!(loadshed_trigger_result(LoadshedTriggerOutcome::ClientBuild)["reason"], "unreachable");
        assert_eq!(loadshed_trigger_result(LoadshedTriggerOutcome::Send { timeout: true })["reason"], "timeout");
        assert_eq!(loadshed_trigger_result(LoadshedTriggerOutcome::Send { timeout: false })["reason"], "unreachable");
        assert_eq!(loadshed_trigger_result(LoadshedTriggerOutcome::BodyRead { timeout: true })["reason"], "timeout");
        assert_eq!(loadshed_trigger_result(LoadshedTriggerOutcome::BodyRead { timeout: false }), json!({"code": 200, "body": null, "reason": "bad_json", "detailKind": null}));
        let body = json!({"active_n": 3});
        assert_eq!(loadshed_trigger_result(LoadshedTriggerOutcome::Json(body.clone())), json!({"code": 200, "body": body, "reason": null, "detailKind": null}));
    }

    #[test]
    fn command_returns_token_unset_when_empty_no_network() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, F_OK);
        std::env::set_var("MAGNETO_API_BASE_URL", &base);
        std::env::set_var("MAGNETO_API_TOKEN", "");
        let v = call(&rt());
        assert_eq!(v, json!({"code": null, "body": null, "reason": "token_unset", "detailKind": null}));
        std::thread::sleep(Duration::from_millis(80));
        assert_eq!(log.lock().unwrap().len(), 0, "unset token sends no request");
        leak_free(&v);
    }

    #[test]
    fn loopback_200_warn_run_passes_through_body() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, F_OK);
        env(&base);
        let v = call(&rt());
        assert_eq!(v["code"], 200);
        assert!(v["reason"].is_null());
        let parsed: serde_json::Value = serde_json::from_str(F_OK).unwrap();
        assert_eq!(v["body"], parsed);
        leak_free(&v);
        let got = log.lock().unwrap().clone();
        assert_eq!(got[0].0, "GET /loadshed/dryrun/trigger HTTP/1.1");
        assert!(got[0].1, "Authorization Bearer present upstream");
    }

    #[test]
    fn loopback_401_maps_unauthorized_no_raw_detail() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(401, F_401);
        env(&base);
        let v = call(&rt());
        assert_eq!(v["code"], 401);
        assert_eq!(v["reason"], "unauthorized");
        assert!(v["body"].is_null());
        leak_free(&v);
        assert!(!v.to_string().contains("Missing or invalid"));
    }

    #[test]
    fn loopback_404_500_503_map_without_leaking_body() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let rt = rt();
        let (base404, _) = serve(404, r#"{"detail":"Not Found"}"#);
        env(&base404);
        let n = call(&rt);
        assert_eq!(n["code"], 404);
        assert_eq!(n["reason"], "not_found");
        leak_free(&n);
        let (base500, _) = serve(500, r#"{"detail":"MAGNETO_API_TOKEN is not configured"}"#);
        env(&base500);
        let f = call(&rt);
        assert_eq!(f["code"], 500);
        assert_eq!(f["reason"], "token_unset");
        assert_eq!(f["detailKind"], "server_token");
        leak_free(&f);
        let (base503, _) = serve(503, r#"{"detail":"hostile-503-must-not-echo"}"#);
        env(&base503);
        let w = call(&rt);
        assert_eq!(w["code"], 503);
        assert_eq!(w["reason"], "waiting");
        leak_free(&w);
        assert!(!w.to_string().contains("hostile-503-must-not-echo"));
    }

    #[test]
    fn loopback_bad_json_maps_bad_json() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, _) = serve(200, "{");
        env(&base);
        let bad = call(&rt());
        assert_eq!(bad["code"], 200);
        assert_eq!(bad["reason"], "bad_json");
        leak_free(&bad);
        let _ = Instant::now();
        let _ = ErrorKind::TimedOut;
    }

    #[test]
    fn source_contract_zero_args_get_only_registered_no_qe() {
        stop_if_ancestor_env();
        let src = include_str!("lib.rs");
        assert!(src.lines().any(|l| l.trim() == "async fn fetch_loadshed_dryrun_trigger() -> Result<serde_json::Value, String> {"));
        assert!(src.contains("LOADSHED_DRYRUN_TRIGGER_PATH: &str = \"/loadshed/dryrun/trigger\""));
        let gh = src.find("generate_handler!").expect("handler");
        let block = &src[gh..src[gh..].find(']').unwrap() + gh];
        let ls = block.find("fetch_sabretooth_link_health_sessions").expect("link health sessions");
        let lt = block.find("fetch_loadshed_dryrun_trigger").expect("loadshed trigger");
        assert!(lt > ls, "command registered after fetch_sabretooth_link_health_sessions");
        let cmds: Vec<_> = block.split(|c: char| !c.is_ascii_alphanumeric() && c != '_').filter(|s| s.starts_with("fetch_")).collect();
        assert_eq!(cmds.len(), 47);
        let cmd = src.find("async fn fetch_loadshed_dryrun_trigger()").expect("command");
        let cmd_body = &src[cmd..src[cmd..].find("mod loadshed_dryrun_trigger_tests").unwrap() + cmd];
        assert!(cmd_body.contains("token_unset"));
        assert!(cmd_body.contains(".get("));
        assert!(!cmd_body.contains(".post("));
        assert!(!cmd_body.contains(".put("));
        assert!(!cmd_body.contains(".patch("));
        assert!(!cmd_body.contains(".delete("));
        assert!(!cmd_body.contains("/control/"));
        assert!(!LOADSHED_DRYRUN_TRIGGER_PATH.contains('?'));
        let topic = ["q", "e/"].concat();
        assert!(!src.contains(&topic));
    }
}

// v1.146 revision: real IPC chain. The page payload is extracted from src/main.js,
// sent through tauri::test::get_ipc_response into the registered command, and the
// command talks to a 127.0.0.1 fake. Nothing here is hand-typed from the page.
#[cfg(test)]
mod loadshed_dryrun_trigger_ipc_tests {
    use super::*;
    use serde_json::json;
    use std::io::{Read, Write};
    use std::sync::{Arc, Mutex};
    use std::time::Duration;

    const TOKEN: &str = "t-loadshed-trigger-ipc";
    const F_OK: &str = include_str!("../../scripts/fixtures/loadshed-dryrun-trigger-bodies/03_warn_run_in_progress.json");
    const PAGE: &str = include_str!("../../src/main.js");

    fn stop_if_ancestor_env() {
        let mut dir = std::env::current_dir().expect("cwd");
        loop {
            if dir.join(".env").exists() {
                panic!("STOP: ancestor .env present");
            }
            if !dir.pop() {
                break;
            }
        }
    }

    /// Every `invoke(` call in the page whose command string mentions "trigger",
    /// case-insensitively. Returns (command, text between the command and the closing paren).
    fn page_trigger_invokes() -> Vec<(String, String)> {
        let mut out = Vec::new();
        let mut from = 0;
        while let Some(rel) = PAGE[from..].find("invoke(") {
            let at = from + rel + "invoke(".len();
            from = at;
            let rest = PAGE[at..].trim_start();
            let Some(q) = rest.chars().next() else { continue };
            if q != '"' && q != '\'' {
                continue;
            }
            let body = &rest[1..];
            let Some(end) = body.find(q) else { continue };
            let cmd = &body[..end];
            if !cmd.to_ascii_lowercase().contains("trigger") {
                continue;
            }
            let after = &body[end + 1..];
            let close = after.find(')').expect("invoke call closes");
            out.push((cmd.to_string(), after[..close].to_string()));
        }
        out
    }

    /// The command name and IPC body the page really sends. Tauri 2.12.1 core.js
    /// declares `function (cmd, payload = {}, options)`, so a call with no second
    /// argument sends the empty object {}.
    fn page_call() -> (String, serde_json::Value) {
        let calls = page_trigger_invokes();
        assert_eq!(calls.len(), 1, "page trigger invoke count");
        let (cmd, tail) = calls[0].clone();
        let tail = tail.trim();
        let payload = if tail.is_empty() {
            json!({})
        } else {
            let arg = tail.strip_prefix(',').expect("second invoke argument starts with a comma").trim();
            serde_json::from_str(arg).expect("second invoke argument is a JSON object literal")
        };
        (cmd, payload)
    }

    #[derive(Clone, Debug)]
    struct Seen {
        line: String,
        auth: bool,
    }

    fn read_head(s: &mut std::net::TcpStream) -> String {
        let mut buf = Vec::new();
        let mut b = [0u8; 2048];
        let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
        while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
            match s.read(&mut b) {
                Ok(0) | Err(_) => break,
                Ok(n) => buf.extend_from_slice(&b[..n]),
            }
        }
        String::from_utf8_lossy(&buf).to_string()
    }

    fn serve(code: u16, body: &str) -> (String, Arc<Mutex<Vec<Seen>>>) {
        let body = body.to_string();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                let auth = req
                    .lines()
                    .any(|h| h.to_ascii_lowercase() == format!("authorization: bearer {TOKEN}"));
                lg.lock().unwrap().push(Seen { line, auth });
                let _ = write!(
                    s,
                    "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (format!("http://{addr}"), log)
    }

    /// Network down: accept the connection and close it before any HTTP response.
    /// The port stays bound, so no other listener can take it (unlike bind-and-drop).
    fn serve_close() -> (String, Arc<Mutex<Vec<Seen>>>) {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let req = read_head(&mut s);
                let line = req.lines().next().unwrap_or("").to_string();
                let auth = req
                    .lines()
                    .any(|h| h.to_ascii_lowercase() == format!("authorization: bearer {TOKEN}"));
                lg.lock().unwrap().push(Seen { line, auth });
                drop(s);
            }
        });
        (format!("http://{addr}"), log)
    }

    fn env(base: &str) {
        std::env::set_var("MAGNETO_API_BASE_URL", base);
        std::env::set_var("MAGNETO_API_TOKEN", TOKEN);
    }

    fn mock_app() -> tauri::App<tauri::test::MockRuntime> {
        tauri::test::mock_builder()
            .invoke_handler(tauri::generate_handler![fetch_loadshed_dryrun_trigger])
            .build(tauri::generate_context!())
            .expect("mock app")
    }

    fn ipc(
        webview: &tauri::WebviewWindow<tauri::test::MockRuntime>,
        cmd: &str,
        body: serde_json::Value,
    ) -> Result<serde_json::Value, serde_json::Value> {
        tauri::test::get_ipc_response(
            webview,
            tauri::webview::InvokeRequest {
                cmd: cmd.into(),
                callback: tauri::ipc::CallbackFn(0),
                error: tauri::ipc::CallbackFn(1),
                url: if cfg!(windows) { "http://tauri.localhost" } else { "tauri://localhost" }.parse().unwrap(),
                body: tauri::ipc::InvokeBody::Json(body),
                headers: Default::default(),
                invoke_key: tauri::test::INVOKE_KEY.to_string(),
            },
        )
        .map(|b| b.deserialize::<serde_json::Value>().expect("json"))
    }

    fn assert_request(log: &Arc<Mutex<Vec<Seen>>>) {
        let seen = log.lock().unwrap().clone();
        assert_eq!(seen.len(), 1, "exactly one upstream request, got {seen:?}");
        assert_eq!(seen[0].line, "GET /loadshed/dryrun/trigger HTTP/1.1", "method, exact path, no query");
        assert!(!seen[0].line.contains('?'), "no query string");
        assert!(seen[0].auth, "Authorization: Bearer <dummy token> present");
    }

    fn leak_free(v: &serde_json::Value) {
        let text = v.to_string();
        for leaked in [TOKEN, "Bearer", "http://", "Missing or invalid", "Invalid token", "Not Found", "hostile"] {
            assert!(!text.contains(leaked), "{leaked}");
        }
        assert_eq!(v.as_object().map(|o| o.len()), Some(4));
    }

    fn page_invoke_status(code: u16, body: &str) -> serde_json::Value {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(code, body);
        env(&base);
        let (cmd, payload) = page_call();
        assert_eq!(cmd, "fetch_loadshed_dryrun_trigger", "page command name");
        assert_eq!(payload, json!({}), "page sends no argument object");
        let app = mock_app();
        let webview = tauri::WebviewWindowBuilder::new(&app, "main", Default::default()).build().expect("webview");
        let v = ipc(&webview, &cmd, payload).expect("IPC Ok");
        assert_request(&log);
        leak_free(&v);
        v
    }

    #[test]
    fn ipc_page_payload_is_extracted_from_main_js() {
        stop_if_ancestor_env();
        let (cmd, payload) = page_call();
        assert_eq!(cmd, "fetch_loadshed_dryrun_trigger");
        assert_eq!(payload, json!({}));
        let core = tauri_core_js();
        assert!(
            core.contains("function (cmd, payload = {}, options)"),
            "tauri default payload is the empty object"
        );
    }

    /// Locate tauri 2.12.1 `scripts/core.js` from CARGO_HOME, HOME, or USERPROFILE.
    /// Missing file is a test failure, never a skip.
    fn tauri_core_js() -> String {
        let mut homes: Vec<std::path::PathBuf> = Vec::new();
        if let Some(h) = std::env::var_os("CARGO_HOME") {
            homes.push(std::path::PathBuf::from(h));
        }
        if let Some(h) = std::env::var_os("HOME") {
            homes.push(std::path::PathBuf::from(h).join(".cargo"));
        }
        if let Some(h) = std::env::var_os("USERPROFILE") {
            homes.push(std::path::PathBuf::from(h).join(".cargo"));
        }
        for home in &homes {
            let src = home.join("registry").join("src");
            let Ok(indexes) = std::fs::read_dir(&src) else { continue };
            for index in indexes.flatten() {
                let candidate = index.path().join("tauri-2.12.1").join("scripts").join("core.js");
                if candidate.is_file() {
                    return std::fs::read_to_string(&candidate).unwrap_or_else(|e| {
                        panic!("read {}: {e}", candidate.display());
                    });
                }
            }
        }
        panic!(
            "tauri 2.12.1 scripts/core.js not found under CARGO_HOME/registry/src (searched {:?})",
            homes
        );
    }

    #[test]
    fn ipc_200_passes_body_through() {
        let v = page_invoke_status(200, F_OK);
        let parsed: serde_json::Value = serde_json::from_str(F_OK).unwrap();
        assert_eq!(v, json!({"code": 200, "body": parsed, "reason": null, "detailKind": null}));
    }

    #[test]
    fn ipc_401_maps_unauthorized() {
        let v = page_invoke_status(401, r#"{"detail":"Missing or invalid Authorization header"}"#);
        assert_eq!(v, json!({"code": 401, "body": null, "reason": "unauthorized", "detailKind": null}));
    }

    #[test]
    fn ipc_404_maps_not_found() {
        let v = page_invoke_status(404, r#"{"detail":"Not Found"}"#);
        assert_eq!(v, json!({"code": 404, "body": null, "reason": "not_found", "detailKind": null}));
    }

    #[test]
    fn ipc_503_maps_waiting() {
        let v = page_invoke_status(503, r#"{"detail":"hostile-503"}"#);
        assert_eq!(v, json!({"code": 503, "body": null, "reason": "waiting", "detailKind": null}));
    }

    #[test]
    fn ipc_network_down_maps_unreachable() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve_close();
        env(&base);
        let (cmd, payload) = page_call();
        let app = mock_app();
        let webview = tauri::WebviewWindowBuilder::new(&app, "main", Default::default()).build().expect("webview");
        let v = ipc(&webview, &cmd, payload).expect("IPC Ok");
        assert_eq!(v, json!({"code": null, "body": null, "reason": "unreachable", "detailKind": null}));
        leak_free(&v);
        let seen = log.lock().unwrap().clone();
        assert_eq!(seen.len(), 1, "the command did try the loopback fake");
        assert_eq!(seen[0].line, "GET /loadshed/dryrun/trigger HTTP/1.1");
        assert!(seen[0].auth);
    }

    #[test]
    fn ipc_wrong_command_name_or_case_is_rejected_and_sends_nothing() {
        stop_if_ancestor_env();
        let _g = env_lock();
        let (base, log) = serve(200, F_OK);
        env(&base);
        let (_, payload) = page_call();
        let app = mock_app();
        let webview = tauri::WebviewWindowBuilder::new(&app, "main", Default::default()).build().expect("webview");
        for bad in ["fetch_loadshed_dryrun_Trigger", "fetchLoadshedDryrunTrigger", "fetch_loadshed_dryrun_triggers"] {
            let got = ipc(&webview, bad, payload.clone());
            assert!(got.is_err(), "{bad} must not resolve");
        }
        std::thread::sleep(Duration::from_millis(80));
        assert_eq!(log.lock().unwrap().len(), 0, "unknown command sends no request");
    }
}
