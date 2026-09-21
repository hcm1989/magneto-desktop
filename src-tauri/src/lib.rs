use serde::Serialize;
use std::env;

#[derive(Serialize)]
pub struct HealthOk {
    pub status: String,
}

#[derive(Serialize)]
pub struct PowerOk {
    pub power_w: f64,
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

#[tauri::command]
async fn fetch_health() -> Result<HealthOk, String> {
    load_env();
    let url = format!("{}/health", base_url());
    let client = reqwest::Client::new();
    let res = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("health fetch failed: {e}"))?;
    if !res.status().is_success() {
        return Err(format!("health HTTP {}", res.status()));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| format!("health JSON: {e}"))?;
    let status = body
        .get("status")
        .and_then(|v| v.as_str())
        .unwrap_or("ok")
        .to_string();
    Ok(HealthOk { status })
}

#[tauri::command]
async fn fetch_mystique_power() -> Result<PowerOk, String> {
    load_env();
    let tok = token()?;
    let url = format!("{}/telemetry/mystique/power", base_url());
    let client = reqwest::Client::new();
    let res = client
        .get(&url)
        .header("Authorization", format!("Bearer {tok}"))
        .send()
        .await
        .map_err(|e| format!("power fetch failed: {e}"))?;
    let status = res.status();
    if status.as_u16() == 503 {
        return Err("no power_w yet (FastAPI 503)".to_string());
    }
    if status.as_u16() == 401 {
        return Err("unauthorized (check MAGNETO_API_TOKEN)".to_string());
    }
    if !status.is_success() {
        return Err(format!("power HTTP {status}"));
    }
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| format!("power JSON: {e}"))?;
    let power_w = body
        .get("power_w")
        .and_then(|v| v.as_f64())
        .ok_or_else(|| "invalid power payload".to_string())?;
    Ok(PowerOk { power_w })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    load_env();
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![fetch_health, fetch_mystique_power])
        .run(tauri::generate_context!())
        .expect("error while running Magneto Desktop");
}
