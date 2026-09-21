# magneto-desktop

QE CyberHome **Tauri hello** (v0.15) — Windows desktop → Magneto FastAPI only.

Architecture: [`asteroid-m@ceabf2b`](https://github.com/hcm1989/asteroid-m/blob/ceabf2b/contracts/architecture.md) · FastAPI [`magneto-api@1358c73`](https://github.com/hcm1989/magneto-api/commit/1358c73) · web hello closed (magneto-web v0.12). Clients never talk to MQTT, HA, or ESPs.

## What it shows

| UI | Source |
| --- | --- |
| Health | `GET {MAGNETO_API_BASE_URL}/health` |
| Watts | `GET …/telemetry/mystique/power` (`power_w`) |

Fetches run in **Rust** (reqwest) so the webview has no CORS dependency. Token never enters git.

## Env

Copy `.env.example` → `.env` (gitignored), same token as Pi / magneto-web:

```
MAGNETO_API_BASE_URL=http://192.168.68.109:8000
MAGNETO_API_TOKEN=same-as-pi
```

## Run on Windows (Helder)

Requires Rust (MSVC), Node, WebView2 (usually present on Win10/11).

```powershell
copy .env.example .env
# edit .env — fill token
npm install
npm run dev
```

Release: `npm run build` (NSIS target). **Bots do not install on Windows.**

## Ready-when

Window shows health ok and a watt number matching:

1. magneto-web at http://localhost:3000  
2. `curl` health + bearer telemetry on the Pi (`192.168.68.109:8000`)

## Out of scope

MQTT, HA, Sentinel UI, Apocalypse, extra FastAPI routes, bot Windows install, token in git.
