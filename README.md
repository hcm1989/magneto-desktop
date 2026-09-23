# magneto-desktop

QE CyberHome **Tauri desktop** (v0.21) — Windows desktop → Magneto FastAPI only (health + Mystique watts + Sabretooth status + DHT + Sentinel door / manual / auto / cmd_230v).

Architecture: [`asteroid-m@ceabf2b`](https://github.com/hcm1989/asteroid-m/blob/ceabf2b/contracts/architecture.md) · magneto-api **v0.19** @ [`f395fec`](https://github.com/hcm1989/magneto-api/commit/f395fec) · freeze [`44702c4`](https://github.com/hcm1989/asteroid-m/commit/44702c4) · web @ [`735c3f1`](https://github.com/hcm1989/magneto-web/commit/735c3f1) · desktop **v0.18**. Clients never talk to MQTT, HA, or ESPs.

## What it shows

| UI | Source |
| --- | --- |
| Health | `GET {MAGNETO_API_BASE_URL}/health` |
| Watts | `GET …/telemetry/mystique/power` (`power_w`) |
| Sabretooth status | `GET …/telemetry/sabretooth/status` (`online` \| `offline`) |
| Sabretooth DHT | `GET …/telemetry/sabretooth/dht` (`temperature_c`, `humidity_pct`) |
| Sentinel door | `GET …/telemetry/sabretooth/sentinel/door` → `door` OPEN\|CLOSED |
| Sentinel manual | `GET …/telemetry/sabretooth/sentinel/manual` → `manual` ON\|OFF |
| Sentinel auto | `GET …/telemetry/sabretooth/sentinel/auto` → `auto` ON\|OFF |
| Sentinel cmd_230v | `GET …/telemetry/sabretooth/sentinel/cmd-230v` → `cmd_230v` ON\|OFF (URL hyphen; JSON underscore) |

Fetches run in **Rust** (reqwest) so the webview has no CORS dependency. Token never enters git or the webview. Error handling mirrors existing bearer commands (power / status / dht) and magneto-web: 503 → friendly “no sentinel … yet”; 401 → check token; invalid payload errors.

## Env

Copy `.env.example` → `.env` (gitignored), same token as Pi / magneto-web / desktop v0.18:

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

Helder runs `npm run dev` on Windows; window matches Pi curls for Sentinel + prior cards still ok:

```bash
curl -sS -H "Authorization: Bearer $MAGNETO_API_TOKEN" \
  http://192.168.68.109:8000/telemetry/sabretooth/sentinel/door
curl -sS -H "Authorization: Bearer $MAGNETO_API_TOKEN" \
  http://192.168.68.109:8000/telemetry/sabretooth/sentinel/manual
curl -sS -H "Authorization: Bearer $MAGNETO_API_TOKEN" \
  http://192.168.68.109:8000/telemetry/sabretooth/sentinel/auto
curl -sS -H "Authorization: Bearer $MAGNETO_API_TOKEN" \
  http://192.168.68.109:8000/telemetry/sabretooth/sentinel/cmd-230v
```

Existing cards still ok — health, Mystique watts, Sabretooth status + DHT match prior Pi curls / desktop v0.18.

## Out of scope

Other 20 Sentinel leaves, new API routes, MQTT in client, HA, firmware, web changes, Apocalypse, bot Windows install.
