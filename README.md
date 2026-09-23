# magneto-desktop

QE CyberHome **Tauri desktop** (v0.18) — Windows desktop → Magneto FastAPI only (health + Mystique watts + Sabretooth status + DHT).

Architecture: [`asteroid-m@ceabf2b`](https://github.com/hcm1989/asteroid-m/blob/ceabf2b/contracts/architecture.md) · FastAPI **magneto-api v0.16** · web **magneto-web v0.17**. Clients never talk to MQTT, HA, or ESPs.

## What it shows

| UI | Source |
| --- | --- |
| Health | `GET {MAGNETO_API_BASE_URL}/health` |
| Watts | `GET …/telemetry/mystique/power` (`power_w`) |
| Sabretooth status | `GET …/telemetry/sabretooth/status` (`online` \| `offline`) |
| Sabretooth DHT | `GET …/telemetry/sabretooth/dht` (`temperature_c`, `humidity_pct`) |

Fetches run in **Rust** (reqwest) so the webview has no CORS dependency. Token never enters git. Error handling mirrors magneto-web v0.17: 503 → friendly “no … yet”; 401 → check token; invalid payload errors.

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

Helder runs `npm run dev` on Windows; window matches Pi curls for status + DHT + power (watts still ok):

1. magneto-web at http://localhost:3000  
2. `curl` health + bearer telemetry on the Pi (`192.168.68.109:8000`) — `/telemetry/sabretooth/status`, `/telemetry/sabretooth/dht`, `/telemetry/mystique/power`

## Out of scope

New API routes, MQTT in client, Sentinel dump/UI, HA/firmware, Apocalypse, bot Windows install, `NEXT_PUBLIC_*`, token in git.
