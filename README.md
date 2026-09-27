# magneto-desktop

QE CyberHome **Tauri desktop** (v0.25) — Windows desktop → Magneto FastAPI only (health + Mystique watts + Sabretooth status + DHT + Sentinel door / manual / auto / cmd_230v + Apocalypse status).

Architecture: [`asteroid-m@ceabf2b`](https://github.com/hcm1989/asteroid-m/blob/ceabf2b/contracts/architecture.md) · magneto-api **v0.23** @ [`de48dbe`](https://github.com/hcm1989/magneto-api/commit/de48dbe) · freeze [`6eed42b`](https://github.com/hcm1989/asteroid-m/commit/6eed42b) (Apocalypse status) · web **v0.24** @ [`a6f755d`](https://github.com/hcm1989/magneto-web/commit/a6f755d) · desktop **v0.21** (pattern v0.18 `995dc51` / v0.21 `f1f8906`). Clients never talk to MQTT, HA, or ESPs.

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
| Apocalypse status | `GET …/telemetry/apocalypse/status` → `status` online (green) \| offline (red) |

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

## Ready-when (v0.25)

Helder on Windows — the **Apocalypse status** card matches the Pi curl:

```powershell
git pull
copy .env.example .env    # only if .env does not exist yet; fill token
npm install
npm run dev
```

```bash
curl -sS -H "Authorization: Bearer $MAGNETO_API_TOKEN" \
  http://192.168.68.109:8000/telemetry/apocalypse/status   # card must match
```

Card states (match web v0.24):

| Case | Card shows |
| --- | --- |
| 200 `online` | `online` (green, class `ok`) |
| 200 `offline` (incl. LWT ~90 s after Jetson power loss) | `offline` (red, class `off`) |
| 503 | `no apocalypse status yet (FastAPI 503)` |
| 401 | `unauthorized (check MAGNETO_API_TOKEN)` |
| other HTTP | `apocalypse status HTTP <n>` |
| status not `online`/`offline` | `invalid apocalypse status payload` |
| non-JSON body | `apocalypse status JSON: <e>` |
| token missing | `MAGNETO_API_TOKEN is not set` |
| API unreachable | `apocalypse status fetch failed: <e>` |

- Wrong token: put a wrong `MAGNETO_API_TOKEN` in `.env` and **restart** `npm run dev` (`.env` is read at startup) → bearer cards show `unauthorized (check MAGNETO_API_TOKEN)`, health stays `ok`; restore the token.
- API stopped: `sudo systemctl stop magneto-api` on the Pi → click **Refresh** → every card shows its `… fetch failed: …` error; start it again → Refresh.
- Optional, non-blocking: on the Jetson `sudo systemctl stop apocalypse-status` (or pull power) → within ~90 s (LWT) Refresh shows `offline` (red), matching curl.
- Regression: all eight existing cards (health, Mystique watts, Sabretooth status + DHT, Sentinel door / manual / auto / cmd_230v) still match their Pi curls.

## Ready-when (v0.21)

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

## Out of scope (v0.25)

API changes, MQTT in client, new topics, writes, web changes, OpenClaw / Frigate / Ollama, bot install on Windows. Sabretooth status card unchanged (not aligned to web in this slice). Kept as-is: no reqwest timeout.

## Out of scope (v0.21)

Other 20 Sentinel leaves, new API routes, MQTT in client, HA, firmware, web changes, Apocalypse, bot Windows install.
