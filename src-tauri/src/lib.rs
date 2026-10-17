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
pub struct PowerOk {
    pub power_w: f64,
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

#[derive(Serialize)]
pub struct DoorOk {
    pub door: String,
}

#[derive(Serialize)]
pub struct ManualOk {
    pub manual: String,
}

#[derive(Serialize)]
pub struct AutoOk {
    pub auto: String,
}

#[derive(Serialize)]
pub struct Cmd230vOk {
    pub cmd_230v: String,
}

#[derive(Serialize)]
pub struct VoltageOk {
    pub voltage_v: f64,
}

#[derive(Serialize)]
pub struct CurrentOk {
    pub current_a: f64,
}

#[derive(Serialize)]
pub struct FrequencyOk {
    pub frequency_hz: f64,
}

#[derive(Serialize)]
pub struct EnergyOk {
    pub energy_kwh: f64,
    pub energy_wh: f64,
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

#[derive(Serialize)]
pub struct SentinelD1Ok {
    pub d1: String,
}

#[derive(Serialize)]
pub struct SentinelD2Ok {
    pub d2: String,
}

#[derive(Serialize)]
pub struct SentinelD3Ok {
    pub d3: String,
}

#[derive(Serialize)]
pub struct SentinelD4Ok {
    pub d4: String,
}

#[derive(Serialize)]
pub struct SentinelD5Ok {
    pub d5: String,
}

#[derive(Serialize)]
pub struct SentinelD6Ok {
    pub d6: String,
}

#[derive(Serialize)]
pub struct SentinelD7Ok {
    pub d7: String,
}

#[derive(Serialize)]
pub struct SentinelD8Ok {
    pub d8: String,
}

#[derive(Serialize)]
pub struct SentinelD9Ok {
    pub d9: String,
}

#[derive(Serialize)]
pub struct SentinelKbOk {
    pub kb: String,
}

#[derive(Serialize)]
pub struct SentinelK1Ok {
    pub k1: String,
}

#[derive(Serialize)]
pub struct SentinelK2Ok {
    pub k2: String,
}

#[derive(Serialize)]
pub struct SentinelK3Ok {
    pub k3: String,
}

#[derive(Serialize)]
pub struct SentinelK4Ok {
    pub k4: String,
}

#[derive(Serialize)]
pub struct SentinelK5Ok {
    pub k5: String,
}

#[derive(Serialize)]
pub struct SentinelK6Ok {
    pub k6: String,
}

#[derive(Serialize)]
pub struct SentinelK7Ok {
    pub k7: String,
}

#[derive(Serialize)]
pub struct SentinelK8Ok {
    pub k8: String,
}

#[derive(Serialize)]
pub struct SentinelK9Ok {
    pub k9: String,
}

#[derive(Serialize)]
pub struct SentinelId1Ok {
    pub id1: String,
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

static CLIENT: OnceLock<Result<reqwest::Client, String>> = OnceLock::new();

fn http() -> Result<&'static reqwest::Client, String> {
    CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .connect_timeout(CONNECT_TIMEOUT)
                .timeout(TOTAL_TIMEOUT)
                .pool_idle_timeout(POOL_IDLE_TIMEOUT)
                .build()
                .map_err(|e| format!("http client init failed: {e}"))
        })
        .as_ref()
        .map_err(Clone::clone)
}

fn net_err(label: &str, stage: &str, e: reqwest::Error) -> String {
    if e.is_timeout() {
        if e.is_connect() {
            format!("{label} connect timeout")
        } else {
            format!("{label} timeout")
        }
    } else {
        format!("{label} {stage}: {e}")
    }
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
        return Err(format!("health HTTP {}", res.status().as_u16()));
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

#[tauri::command]
async fn fetch_mystique_power() -> Result<PowerOk, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/mystique/power", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("power", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no power_w yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if status.as_u16() == 504 {
        return Err(stale_text(res, "power_w").await);
    }
    if !status.is_success() {
        return Err(format!("power HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("power", "JSON", e))?;
    let power_w = body
        .get("power_w")
        .and_then(|v| v.as_f64())
        .ok_or_else(|| "invalid power payload".to_string())?;
    Ok(PowerOk { power_w })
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
        return Err(format!("events HTTP {}", status.as_u16()));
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
        return Err(format!("power history HTTP {}", status.as_u16()));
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
async fn fetch_sabretooth_status() -> Result<StatusOk, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/status", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("status", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no status yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(format!("status HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("status", "JSON", e))?;
    let st = body
        .get("status")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "online" || *s == "offline")
        .ok_or_else(|| "invalid status payload".to_string())?
        .to_string();
    Ok(StatusOk { status: st })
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
        return Err(format!("dht HTTP {}", status.as_u16()));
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
async fn fetch_sabretooth_sentinel_door() -> Result<DoorOk, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/sentinel/door", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("door", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no sentinel door yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(format!("door HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("door", "JSON", e))?;
    let door = body
        .get("door")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "OPEN" || *s == "CLOSED")
        .ok_or_else(|| "invalid door payload".to_string())?
        .to_string();
    Ok(DoorOk { door })
}

#[tauri::command]
async fn fetch_sabretooth_sentinel_manual() -> Result<ManualOk, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/sentinel/manual", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("manual", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no sentinel manual yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(format!("manual HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("manual", "JSON", e))?;
    let manual = body
        .get("manual")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "ON" || *s == "OFF")
        .ok_or_else(|| "invalid manual payload".to_string())?
        .to_string();
    Ok(ManualOk { manual })
}

#[tauri::command]
async fn fetch_sabretooth_sentinel_auto() -> Result<AutoOk, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/sentinel/auto", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("auto", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no sentinel auto yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(format!("auto HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("auto", "JSON", e))?;
    let auto = body
        .get("auto")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "ON" || *s == "OFF")
        .ok_or_else(|| "invalid auto payload".to_string())?
        .to_string();
    Ok(AutoOk { auto })
}

#[tauri::command]
async fn fetch_sabretooth_sentinel_cmd_230v() -> Result<Cmd230vOk, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/sentinel/cmd-230v", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("cmd-230v", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no sentinel cmd-230v yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(format!("cmd-230v HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("cmd-230v", "JSON", e))?;
    let cmd_230v = body
        .get("cmd_230v")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "ON" || *s == "OFF")
        .ok_or_else(|| "invalid cmd_230v payload".to_string())?
        .to_string();
    Ok(Cmd230vOk { cmd_230v })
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
        return Err(format!("apocalypse status HTTP {}", status.as_u16()));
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
async fn fetch_mystique_voltage() -> Result<VoltageOk, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/mystique/voltage", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("mystique voltage", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no voltage_v yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if status.as_u16() == 504 {
        return Err(stale_text(res, "voltage_v").await);
    }
    if !status.is_success() {
        return Err(format!("mystique voltage HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("mystique voltage", "JSON", e))?;
    let voltage_v = body
        .get("voltage_v")
        .and_then(|v| v.as_f64())
        .filter(|x| x.is_finite())
        .ok_or_else(|| "invalid mystique voltage payload".to_string())?;
    Ok(VoltageOk { voltage_v })
}

#[tauri::command]
async fn fetch_mystique_current() -> Result<CurrentOk, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/mystique/current", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("mystique current", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no current_a yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if status.as_u16() == 504 {
        return Err(stale_text(res, "current_a").await);
    }
    if !status.is_success() {
        return Err(format!("mystique current HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("mystique current", "JSON", e))?;
    let current_a = body
        .get("current_a")
        .and_then(|v| v.as_f64())
        .filter(|x| x.is_finite())
        .ok_or_else(|| "invalid mystique current payload".to_string())?;
    Ok(CurrentOk { current_a })
}

#[tauri::command]
async fn fetch_mystique_frequency() -> Result<FrequencyOk, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/mystique/frequency", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("mystique frequency", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no frequency_hz yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if status.as_u16() == 504 {
        return Err(stale_text(res, "frequency_hz").await);
    }
    if !status.is_success() {
        return Err(format!("mystique frequency HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("mystique frequency", "JSON", e))?;
    let frequency_hz = body
        .get("frequency_hz")
        .and_then(|v| v.as_f64())
        .filter(|x| x.is_finite())
        .ok_or_else(|| "invalid mystique frequency payload".to_string())?;
    Ok(FrequencyOk { frequency_hz })
}

#[tauri::command]
async fn fetch_mystique_energy() -> Result<EnergyOk, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/mystique/energy", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("mystique energy", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no energy_wh yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if status.as_u16() == 504 {
        return Err(stale_text(res, "energy_wh").await);
    }
    if !status.is_success() {
        return Err(format!("mystique energy HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("mystique energy", "JSON", e))?;
    let energy_kwh = body
        .get("energy_kwh")
        .and_then(|v| v.as_f64())
        .filter(|x| x.is_finite())
        .ok_or_else(|| "invalid mystique energy payload".to_string())?;
    let energy_wh = body
        .get("energy_wh")
        .and_then(|v| v.as_f64())
        .filter(|x| x.is_finite())
        .ok_or_else(|| "invalid mystique energy payload".to_string())?;
    Ok(EnergyOk {
        energy_kwh,
        energy_wh,
    })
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
        return Err(format!("mystique energy today HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("mystique energy today", "JSON", e))?;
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
        return Err(format!("mystique energy hours HTTP {}", status.as_u16()));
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

#[tauri::command]
async fn fetch_mystique_energy_days() -> Result<EnergyDaysOk, String> {
    load_env();
    let tok = token()?;
    let base = base_url();
    let res = http()?
        .get(format!("{base}/telemetry/mystique/energy/days?days=7"))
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
        return Err(format!("mystique energy days HTTP {}", status.as_u16()));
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
        return Err(format!("mystique ingest HTTP {}", status.as_u16()));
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
        return Err(format!("bill-check HTTP {}", status.as_u16()));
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

#[tauri::command]
async fn fetch_sabretooth_sentinel_d1() -> Result<SentinelD1Ok, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/sentinel/d1", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("d1", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no sentinel d1 yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(format!("d1 HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("d1", "JSON", e))?;
    let d1 = body
        .get("d1")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "ON" || *s == "OFF")
        .ok_or_else(|| "invalid d1 payload".to_string())?
        .to_string();
    Ok(SentinelD1Ok { d1 })
}

#[tauri::command]
async fn fetch_sabretooth_sentinel_d2() -> Result<SentinelD2Ok, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/sentinel/d2", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("d2", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no sentinel d2 yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(format!("d2 HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("d2", "JSON", e))?;
    let d2 = body
        .get("d2")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "ON" || *s == "OFF")
        .ok_or_else(|| "invalid d2 payload".to_string())?
        .to_string();
    Ok(SentinelD2Ok { d2 })
}

#[tauri::command]
async fn fetch_sabretooth_sentinel_d3() -> Result<SentinelD3Ok, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/sentinel/d3", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("d3", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no sentinel d3 yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(format!("d3 HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("d3", "JSON", e))?;
    let d3 = body
        .get("d3")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "ON" || *s == "OFF")
        .ok_or_else(|| "invalid d3 payload".to_string())?
        .to_string();
    Ok(SentinelD3Ok { d3 })
}

#[tauri::command]
async fn fetch_sabretooth_sentinel_d4() -> Result<SentinelD4Ok, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/sentinel/d4", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("d4", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no sentinel d4 yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(format!("d4 HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("d4", "JSON", e))?;
    let d4 = body
        .get("d4")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "ON" || *s == "OFF")
        .ok_or_else(|| "invalid d4 payload".to_string())?
        .to_string();
    Ok(SentinelD4Ok { d4 })
}

#[tauri::command]
async fn fetch_sabretooth_sentinel_d5() -> Result<SentinelD5Ok, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/sentinel/d5", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("d5", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no sentinel d5 yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(format!("d5 HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("d5", "JSON", e))?;
    let d5 = body
        .get("d5")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "ON" || *s == "OFF")
        .ok_or_else(|| "invalid d5 payload".to_string())?
        .to_string();
    Ok(SentinelD5Ok { d5 })
}

#[tauri::command]
async fn fetch_sabretooth_sentinel_d6() -> Result<SentinelD6Ok, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/sentinel/d6", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("d6", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no sentinel d6 yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(format!("d6 HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("d6", "JSON", e))?;
    let d6 = body
        .get("d6")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "ON" || *s == "OFF")
        .ok_or_else(|| "invalid d6 payload".to_string())?
        .to_string();
    Ok(SentinelD6Ok { d6 })
}

#[tauri::command]
async fn fetch_sabretooth_sentinel_d7() -> Result<SentinelD7Ok, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/sentinel/d7", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("d7", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no sentinel d7 yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(format!("d7 HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("d7", "JSON", e))?;
    let d7 = body
        .get("d7")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "ON" || *s == "OFF")
        .ok_or_else(|| "invalid d7 payload".to_string())?
        .to_string();
    Ok(SentinelD7Ok { d7 })
}

#[tauri::command]
async fn fetch_sabretooth_sentinel_d8() -> Result<SentinelD8Ok, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/sentinel/d8", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("d8", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no sentinel d8 yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(format!("d8 HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("d8", "JSON", e))?;
    let d8 = body
        .get("d8")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "ON" || *s == "OFF")
        .ok_or_else(|| "invalid d8 payload".to_string())?
        .to_string();
    Ok(SentinelD8Ok { d8 })
}

#[tauri::command]
async fn fetch_sabretooth_sentinel_d9() -> Result<SentinelD9Ok, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/sentinel/d9", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("d9", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no sentinel d9 yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(format!("d9 HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("d9", "JSON", e))?;
    let d9 = body
        .get("d9")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "ON" || *s == "OFF")
        .ok_or_else(|| "invalid d9 payload".to_string())?
        .to_string();
    Ok(SentinelD9Ok { d9 })
}

#[tauri::command]
async fn fetch_sabretooth_sentinel_kb() -> Result<SentinelKbOk, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/sentinel/kb", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("kb", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no sentinel kb yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(format!("kb HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("kb", "JSON", e))?;
    let kb = body
        .get("kb")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "ON" || *s == "OFF")
        .ok_or_else(|| "invalid kb payload".to_string())?
        .to_string();
    Ok(SentinelKbOk { kb })
}

#[tauri::command]
async fn fetch_sabretooth_sentinel_k1() -> Result<SentinelK1Ok, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/sentinel/k1", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("k1", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no sentinel k1 yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(format!("k1 HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("k1", "JSON", e))?;
    let k1 = body
        .get("k1")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "ON" || *s == "OFF")
        .ok_or_else(|| "invalid k1 payload".to_string())?
        .to_string();
    Ok(SentinelK1Ok { k1 })
}

#[tauri::command]
async fn fetch_sabretooth_sentinel_k2() -> Result<SentinelK2Ok, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/sentinel/k2", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("k2", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no sentinel k2 yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(format!("k2 HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("k2", "JSON", e))?;
    let k2 = body
        .get("k2")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "ON" || *s == "OFF")
        .ok_or_else(|| "invalid k2 payload".to_string())?
        .to_string();
    Ok(SentinelK2Ok { k2 })
}

#[tauri::command]
async fn fetch_sabretooth_sentinel_k3() -> Result<SentinelK3Ok, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/sentinel/k3", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("k3", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no sentinel k3 yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(format!("k3 HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("k3", "JSON", e))?;
    let k3 = body
        .get("k3")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "ON" || *s == "OFF")
        .ok_or_else(|| "invalid k3 payload".to_string())?
        .to_string();
    Ok(SentinelK3Ok { k3 })
}

#[tauri::command]
async fn fetch_sabretooth_sentinel_k4() -> Result<SentinelK4Ok, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/sentinel/k4", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("k4", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no sentinel k4 yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(format!("k4 HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("k4", "JSON", e))?;
    let k4 = body
        .get("k4")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "ON" || *s == "OFF")
        .ok_or_else(|| "invalid k4 payload".to_string())?
        .to_string();
    Ok(SentinelK4Ok { k4 })
}

#[tauri::command]
async fn fetch_sabretooth_sentinel_k5() -> Result<SentinelK5Ok, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/sentinel/k5", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("k5", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no sentinel k5 yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(format!("k5 HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("k5", "JSON", e))?;
    let k5 = body
        .get("k5")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "ON" || *s == "OFF")
        .ok_or_else(|| "invalid k5 payload".to_string())?
        .to_string();
    Ok(SentinelK5Ok { k5 })
}

#[tauri::command]
async fn fetch_sabretooth_sentinel_k6() -> Result<SentinelK6Ok, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/sentinel/k6", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("k6", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no sentinel k6 yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(format!("k6 HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("k6", "JSON", e))?;
    let k6 = body
        .get("k6")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "ON" || *s == "OFF")
        .ok_or_else(|| "invalid k6 payload".to_string())?
        .to_string();
    Ok(SentinelK6Ok { k6 })
}

#[tauri::command]
async fn fetch_sabretooth_sentinel_k7() -> Result<SentinelK7Ok, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/sentinel/k7", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("k7", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no sentinel k7 yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(format!("k7 HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("k7", "JSON", e))?;
    let k7 = body
        .get("k7")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "ON" || *s == "OFF")
        .ok_or_else(|| "invalid k7 payload".to_string())?
        .to_string();
    Ok(SentinelK7Ok { k7 })
}

#[tauri::command]
async fn fetch_sabretooth_sentinel_k8() -> Result<SentinelK8Ok, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/sentinel/k8", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("k8", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no sentinel k8 yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(format!("k8 HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("k8", "JSON", e))?;
    let k8 = body
        .get("k8")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "ON" || *s == "OFF")
        .ok_or_else(|| "invalid k8 payload".to_string())?
        .to_string();
    Ok(SentinelK8Ok { k8 })
}

#[tauri::command]
async fn fetch_sabretooth_sentinel_k9() -> Result<SentinelK9Ok, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/sentinel/k9", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("k9", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no sentinel k9 yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(format!("k9 HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("k9", "JSON", e))?;
    let k9 = body
        .get("k9")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "ON" || *s == "OFF")
        .ok_or_else(|| "invalid k9 payload".to_string())?
        .to_string();
    Ok(SentinelK9Ok { k9 })
}

#[tauri::command]
async fn fetch_sabretooth_sentinel_id1() -> Result<SentinelId1Ok, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/sabretooth/sentinel/id1", base_url());
    let client = http()?;
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| net_err("id1", "fetch failed", e))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no sentinel id1 yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(format!("id1 HTTP {}", status.as_u16()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| net_err("id1", "JSON", e))?;
    let id1 = body
        .get("id1")
        .and_then(|v| v.as_str())
        .filter(|s| *s == "ON" || *s == "OFF")
        .ok_or_else(|| "invalid id1 payload".to_string())?
        .to_string();
    Ok(SentinelId1Ok { id1 })
}

// v1.11: ONE GET /telemetry/sabretooth/sentinel/snapshot (magneto-api 0.103.0) feeds the 25 Sabretooth cards.
// Each card gets exactly the Ok / Err text its single-route command gives (the 25 commands stay registered).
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
            } else {
                format!("{n} HTTP {code}")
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
            let (to, co, msg) = (e.is_timeout(), e.is_connect(), e.to_string());
            return Ok(snapshot_fail(|n| net_text(n, "fetch failed", to, co, &msg)));
        }
    };
    let code = res.status().as_u16();
    if !(200..300).contains(&code) {
        return Ok(snapshot_texts(code, None));
    }
    match res.json::<serde_json::Value>().await {
        Ok(b) => Ok(snapshot_texts(code, Some(&b))),
        Err(e) => {
            let (to, co, msg) = (e.is_timeout(), e.is_connect(), e.to_string());
            Ok(snapshot_fail(|n| net_text(n, "JSON", to, co, &msg)))
        }
    }
}

/// net_err's text, from the parts of one reqwest::Error (so one error can be labelled for 25 cards).
fn net_text(label: &str, stage: &str, timeout: bool, connect: bool, msg: &str) -> String {
    if timeout {
        if connect { format!("{label} connect timeout") } else { format!("{label} timeout") }
    } else {
        format!("{label} {stage}: {msg}")
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    load_env();
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            fetch_health,
            fetch_mystique_power,
            fetch_mystique_power_history,
            fetch_events,
            fetch_sabretooth_status,
            fetch_sabretooth_dht,
            fetch_sabretooth_sentinel_door,
            fetch_sabretooth_sentinel_manual,
            fetch_sabretooth_sentinel_auto,
            fetch_sabretooth_sentinel_cmd_230v,
            fetch_apocalypse_status,
            fetch_mystique_voltage,
            fetch_mystique_current,
            fetch_mystique_frequency,
            fetch_mystique_energy,
            fetch_mystique_energy_today,
            fetch_mystique_energy_hours,
            fetch_mystique_energy_days,
            fetch_mystique_ingest,
            fetch_mystique_power_peak,
            fetch_offline_status,
            fetch_sentinel_inputs,
            fetch_loadshed_dryrun,
            fetch_loadshed_summary,
            fetch_mystique_bill_check,
            fetch_sabretooth_sentinel_d1,
            fetch_sabretooth_sentinel_d2,
            fetch_sabretooth_sentinel_d3,
            fetch_sabretooth_sentinel_d4,
            fetch_sabretooth_sentinel_d5,
            fetch_sabretooth_sentinel_d6,
            fetch_sabretooth_sentinel_d7,
            fetch_sabretooth_sentinel_d8,
            fetch_sabretooth_sentinel_d9,
            fetch_sabretooth_sentinel_kb,
            fetch_sabretooth_sentinel_k1,
            fetch_sabretooth_sentinel_k2,
            fetch_sabretooth_sentinel_k3,
            fetch_sabretooth_sentinel_k4,
            fetch_sabretooth_sentinel_k5,
            fetch_sabretooth_sentinel_k6,
            fetch_sabretooth_sentinel_k7,
            fetch_sabretooth_sentinel_k8,
            fetch_sabretooth_sentinel_k9,
            fetch_sabretooth_sentinel_id1,
            fetch_sentinel_snapshot
        ])
        .run(tauri::generate_context!())
        .expect("error while running Magneto Desktop");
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
        assert_eq!(snapshot_texts(404, None)["id1"]["err"], "id1 HTTP 404", "no fallback on 404");
        assert_eq!(snapshot_texts(504, None)["status"]["err"], "status HTTP 504");
        assert_eq!(snapshot_texts(500, None)["k9"]["err"], "k9 HTTP 500");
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
        assert_eq!(net_text("door", "fetch failed", true, false, "x"), "door timeout");
        assert_eq!(net_text("door", "fetch failed", true, true, "x"), "door connect timeout");
        assert_eq!(net_text("k1", "JSON", false, false, "error decoding response body"), "k1 JSON: error decoding response body");
        let v = snapshot_fail(|n| format!("{n} timeout"));
        assert_eq!(v["status"]["err"], "status timeout");
        assert_eq!(v.as_object().unwrap().len(), 25);
    }
}

// v1.11 end-to-end: the REAL fetch_sentinel_snapshot vs the 25 REAL single-route commands (main f0e7ef9's code,
// unchanged) against a std TcpListener fake API that answers /snapshot and the 25 singles consistently, S01–S12.
// Every card must equal its single command's Ok/Err; only S12 (connection refused) may differ, and only by the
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

    fn j<T: serde::Serialize>(r: Result<T, String>) -> serde_json::Value {
        match r { Ok(v) => serde_json::json!({ "ok": v }), Err(e) => serde_json::json!({ "err": e }) }
    }

    async fn singles() -> serde_json::Value {
        serde_json::json!({
            "status": j(fetch_sabretooth_status().await), "door": j(fetch_sabretooth_sentinel_door().await),
            "manual": j(fetch_sabretooth_sentinel_manual().await), "auto": j(fetch_sabretooth_sentinel_auto().await),
            "cmd-230v": j(fetch_sabretooth_sentinel_cmd_230v().await),
            "d1": j(fetch_sabretooth_sentinel_d1().await), "d2": j(fetch_sabretooth_sentinel_d2().await),
            "d3": j(fetch_sabretooth_sentinel_d3().await), "d4": j(fetch_sabretooth_sentinel_d4().await),
            "d5": j(fetch_sabretooth_sentinel_d5().await), "d6": j(fetch_sabretooth_sentinel_d6().await),
            "d7": j(fetch_sabretooth_sentinel_d7().await), "d8": j(fetch_sabretooth_sentinel_d8().await),
            "d9": j(fetch_sabretooth_sentinel_d9().await), "kb": j(fetch_sabretooth_sentinel_kb().await),
            "k1": j(fetch_sabretooth_sentinel_k1().await), "k2": j(fetch_sabretooth_sentinel_k2().await),
            "k3": j(fetch_sabretooth_sentinel_k3().await), "k4": j(fetch_sabretooth_sentinel_k4().await),
            "k5": j(fetch_sabretooth_sentinel_k5().await), "k6": j(fetch_sabretooth_sentinel_k6().await),
            "k7": j(fetch_sabretooth_sentinel_k7().await), "k8": j(fetch_sabretooth_sentinel_k8().await),
            "k9": j(fetch_sabretooth_sentinel_k9().await), "id1": j(fetch_sabretooth_sentinel_id1().await),
        })
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn snapshot_e2e_equals_25_single_commands_with_one_request() {
        let sc = Arc::new(Mutex::new(Sc::default()));
        let log = Arc::new(Mutex::new(Vec::new()));
        let url = serve(sc.clone(), log.clone());
        std::env::set_var("MAGNETO_API_TOKEN", "check-dummy-token");
        let mut fails = Vec::new();
        let fpath = concat!(env!("CARGO_MANIFEST_DIR"), "/../scripts/fixtures/snapshot-results.json");
        let fx: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(fpath).unwrap_or_default()).unwrap_or_default();
        let mut rec = serde_json::Map::new();
        for (id, s) in scenarios() {
            let net = s.net;
            *sc.lock().unwrap() = s;
            std::env::set_var("MAGNETO_API_BASE_URL", if net { "http://127.0.0.1:1".to_string() } else { url.clone() });
            let want = singles().await;
            log.lock().unwrap().clear();
            let got = match fetch_sentinel_snapshot().await { Ok(v) => v, Err(e) => { fails.push(format!("{id} Err {e}")); continue } };
            let calls = log.lock().unwrap().clone();
            rec.insert(id.into(), serde_json::json!({ "singles": want, "snapshot": got }));
            if fx["cases"][id] != rec[id] { fails.push(format!("{id}: scripts/fixtures/snapshot-results.json is stale (SNAPSHOT_GEN=1)")); }
            let n_want = if net { 0 } else { 1 };
            if calls.len() != n_want || (n_want == 1 && calls[0] != "/telemetry/sabretooth/sentinel/snapshot") {
                fails.push(format!("{id} requests {calls:?} want {n_want} × snapshot"));
            }
            for (k, w) in want.as_object().unwrap() {
                let g = &got[k];
                let (gs, ws) = (g.to_string(), w.to_string());
                let same = if net {
                    let leaf = if k == "status" { "/telemetry/sabretooth/status".to_string() } else { format!("/telemetry/sabretooth/sentinel/{k}") };
                    gs == ws.replace(&leaf, "/telemetry/sabretooth/sentinel/snapshot") && gs.contains(&format!("\"{k} fetch failed: "))
                } else { gs == ws };
                if !same { fails.push(format!("{id} {k}: got {gs} want {ws}")); }
            }
        }
        if std::env::var("SNAPSHOT_GEN").as_deref() == Ok("1") {
            let v = serde_json::json!({"_source": "magneto-desktop SNAPSHOT_GEN=1: singles = the 25 single-route commands (main f0e7ef9 code, unchanged); snapshot = fetch_sentinel_snapshot", "cases": rec});
            std::fs::write(fpath, serde_json::to_string_pretty(&v).unwrap() + "\n").unwrap();
            fails.retain(|f| !f.contains("is stale"));
        }
        std::env::set_var("MAGNETO_API_TOKEN", "");
        let r = fetch_sentinel_snapshot().await;
        if r.as_ref().err().map(String::as_str) != Some("MAGNETO_API_TOKEN is not set") { fails.push(format!("missing token: {r:?}")); }
        std::env::set_var("MAGNETO_API_TOKEN", "check-dummy-token");
        assert!(fails.is_empty(), "snapshot e2e: {} failed:\n{}", fails.len(), fails.join("\n"));
    }
}
