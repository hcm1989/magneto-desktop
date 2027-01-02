# magneto-desktop

QE CyberHome **Tauri desktop** (v0.70) — Windows desktop → Magneto FastAPI only (health + Mystique watts / voltage / current / frequency / energy + Sabretooth status + DHT + Sentinel door / manual / auto / cmd_230v / d1–d4 / d5–d7 / d8–d9 / kb / k1–k4 / k5–k9 / id1 + Apocalypse status).

Architecture: [`asteroid-m@ceabf2b`](https://github.com/hcm1989/asteroid-m/blob/ceabf2b/contracts/architecture.md) · magneto-api **v0.54** @ [`c39cb6a`](https://github.com/hcm1989/magneto-api/commit/c39cb6a) · Sentinel freeze [`44702c4`](https://github.com/hcm1989/asteroid-m/commit/44702c4) · Mystique freeze [`08b1675`](https://github.com/hcm1989/asteroid-m/commit/08b1675) + energy_wh scale amend [`d54092c`](https://github.com/hcm1989/asteroid-m/commit/d54092c) · Apocalypse freeze [`6eed42b`](https://github.com/hcm1989/asteroid-m/commit/6eed42b) · Sabretooth producer [`56c4e62`](https://github.com/hcm1989/sabretooth/commit/56c4e62) · web **v0.44** @ [`bf1b42b`](https://github.com/hcm1989/magneto-web/commit/bf1b42b) · desktop **v0.70** (pattern v0.66 `a437c98` / v0.65 `02bad61` / v0.64 `6ebc3c0` / v0.63 `ff0737a` / v0.62 `a2de488` / v0.61 `cf1d420` / v0.60 `374a543` / v0.18 `995dc51` / v0.21 `f1f8906` / v0.25 `6a725a4` / v0.28 `14bc5b2` / v0.31 `8802e4e` / v0.34 `c8dde37` / v0.37 `d01e326` / v0.40 `95dc928` / v0.43 `9cde0fc` / v0.45 `f7c4360` / v0.46 `3f1e410` / v0.47 `b9ebb98` / v0.49 `711aa4d` / v0.51 `16e13ce` / v0.52 `ddabef6` / v0.55 `5193a8a` / v0.56 `cfb8435` / v0.57 `9c9d5b4` / v0.58 `4bcd330`). Clients never talk to MQTT, HA, or ESPs.

## What it shows

| UI | Source |
| --- | --- |
| Mission strip | MQTT · Mystique · Sabretooth · Sentinel · Apocalypse (order v0.64; same sources; no extra GETs) |
| Health | `GET {MAGNETO_API_BASE_URL}/health` |
| Events (timeline) | `GET …/events` (display-only group last) |
| Watts | `GET …/telemetry/mystique/power` (`power_w`) (amber stale on API 504 from v0.51) |
| Mystique voltage | `GET …/telemetry/mystique/voltage` → `voltage_v`, shown `toFixed(2)` V (amber stale on API 504 from v0.51) |
| Mystique current | `GET …/telemetry/mystique/current` → `current_a`, shown `toFixed(3)` A (amber stale on API 504 from v0.51) |
| Mystique frequency | `GET …/telemetry/mystique/frequency` → `frequency_hz`, shown `toFixed(2)` Hz (amber stale on API 504 from v0.51) |
| Mystique energy | `GET …/telemetry/mystique/energy` → `energy_kwh` (API: `round(energy_wh / 1000, 3)`), shown `toFixed(3)` kWh (amber stale on API 504 from v0.51) |
| Sabretooth status | `GET …/telemetry/sabretooth/status` → `status` online (green) \| offline (red) (strict from v0.49) |
| Sabretooth link health | `GET …/telemetry/sabretooth/link-health` (api 0.111.0; own 30 s chain; read-only) (v1.46) |
| Sabretooth DHT | `GET …/telemetry/sabretooth/dht` (`temperature_c`, `humidity_pct`) (amber stale on API 504 from v0.51) |
| Sentinel door | `GET …/telemetry/sabretooth/sentinel/door` → `door` OPEN\|CLOSED (strict from v0.46: CLOSED green, OPEN amber) |
| Sentinel manual | `GET …/telemetry/sabretooth/sentinel/manual` → `manual` ON\|OFF (strict from v0.46) |
| Sentinel auto | `GET …/telemetry/sabretooth/sentinel/auto` → `auto` ON\|OFF (strict from v0.46) |
| Sentinel cmd_230v | `GET …/telemetry/sabretooth/sentinel/cmd-230v` → `cmd_230v` ON\|OFF (URL hyphen; JSON underscore; strict from v0.46) |
| Sentinel d1 | `GET …/telemetry/sabretooth/sentinel/d1` → `d1` ON (green) \| OFF (red) |
| Sentinel d2 | `GET …/telemetry/sabretooth/sentinel/d2` → `d2` ON (green) \| OFF (red) |
| Sentinel d3 | `GET …/telemetry/sabretooth/sentinel/d3` → `d3` ON (green) \| OFF (red) |
| Sentinel d4 | `GET …/telemetry/sabretooth/sentinel/d4` → `d4` ON (green) \| OFF (red) |
| Sentinel d5 | `GET …/telemetry/sabretooth/sentinel/d5` → `d5` ON (green) \| OFF (red) |
| Sentinel d6 | `GET …/telemetry/sabretooth/sentinel/d6` → `d6` ON (green) \| OFF (red) |
| Sentinel d7 | `GET …/telemetry/sabretooth/sentinel/d7` → `d7` ON (green) \| OFF (red) |
| Sentinel d8 | `GET …/telemetry/sabretooth/sentinel/d8` → `d8` ON (green) \| OFF (red) |
| Sentinel d9 | `GET …/telemetry/sabretooth/sentinel/d9` → `d9` ON (green) \| OFF (red) |
| Sentinel kb | `GET …/telemetry/sabretooth/sentinel/kb` → `kb` ON (green) \| OFF (red) |
| Sentinel k1 | `GET …/telemetry/sabretooth/sentinel/k1` → `k1` ON (green) \| OFF (red) |
| Sentinel k2 | `GET …/telemetry/sabretooth/sentinel/k2` → `k2` ON (green) \| OFF (red) |
| Sentinel k3 | `GET …/telemetry/sabretooth/sentinel/k3` → `k3` ON (green) \| OFF (red) |
| Sentinel k4 | `GET …/telemetry/sabretooth/sentinel/k4` → `k4` ON (green) \| OFF (red) |
| Sentinel k5 | `GET …/telemetry/sabretooth/sentinel/k5` → `k5` ON (green) \| OFF (red) |
| Sentinel k6 | `GET …/telemetry/sabretooth/sentinel/k6` → `k6` ON (green) \| OFF (red) |
| Sentinel k7 | `GET …/telemetry/sabretooth/sentinel/k7` → `k7` ON (green) \| OFF (red) |
| Sentinel k8 | `GET …/telemetry/sabretooth/sentinel/k8` → `k8` ON (green) \| OFF (red) |
| Sentinel k9 | `GET …/telemetry/sabretooth/sentinel/k9` → `k9` ON (green) \| OFF (red) |
| Sentinel id1 | `GET …/telemetry/sabretooth/sentinel/id1` → `id1` ON (green) \| OFF (red) |
| Apocalypse status | `GET …/telemetry/apocalypse/status` → `status` online (green) \| offline (red) |
| Mystique power stats | `GET …/telemetry/mystique/power/stats?window_s=900` or `3600` (read-only; own 30 s scheduler; v1.63) |
| Mystique energy by month | `GET …/telemetry/mystique/energy/months?months=12` (read-only; own 300 s scheduler; v1.66) |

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

## v1.146 — Load-shed dry-run trigger disclosure

Read-only **Load-shed trigger** progressive disclosure directly after the Load-Shed Dry-Run Active card and before the Sentinel grid. It shows `GET /loadshed/dryrun/trigger` (magneto-api 0.138.0) through the zero-argument Rust command `fetch_loadshed_dryrun_trigger`. The `<details>` block is collapsed by default. Closed-gate Warn hold and Clear hold rows say holds are reset on every 5 s check while the gate is closed. Boot hold rows say holds are not evaluated until the first check. Errors keep the last data, dimmed. A 404 with no prior data says the trigger progress needs magneto-api 0.138.0. Version **0.32.0**. Surface: 47 Tauri commands, 43 shipped `src/*.js` files, 64 check scripts, 318 unfiltered Rust tests.

- `scripts/check-loadshed-dryrun-trigger.mjs` (LDT1–LDT16, LDT19–LDT23) runs in CI plain and under `TZ=America/Los_Angeles`, as `--mutants`, and as a `--root` base run against `e8746fcd` that must fail.
- Windows prove stays post-merge. No screenshots are committed.

## v1.145 — Link transitions and Link Sessions display fixes

Link transitions rows separate their fields with ` · `. The expanded Link Sessions card aligns its body with the summary inset, and narrow cards show each session as a two-column grid without horizontal scrolling. Version **0.31.2**. Surface: 46 Tauri commands, 42 shipped `src/*.js` files, 63 check scripts, 301 unfiltered Rust tests.

## 0.31.1 — Link Sessions invoke key

The Link Sessions card now passes `windowS` to `fetch_sabretooth_link_health_sessions`, matching Tauri's default camelCase IPC argument names. The Rust command parameters and the API query string stay `window_s`. `scripts/check-invoke-args.mjs` compares every Tauri `invoke` argument key in `src/` with the camelCase form of the matching command. Version **0.31.1**. Surface: 46 Tauri commands, 42 shipped `src/*.js` files, 62 check scripts, 301 unfiltered Rust tests.

## v1.142 — Sabretooth link sessions

Read-only **Sabretooth link sessions** progressive disclosure inside the Sabretooth group, after the link-health transitions card and before Sabretooth DHT. It shows completed online sessions from `GET /telemetry/sabretooth/link-health/sessions` (magneto-api 0.137.0) through the bounded-argument Rust command `fetch_sabretooth_link_health_sessions(window_s, limit)`. The `<details>` block is collapsed by default. The summary line reports completed-session count and last / median / max duration, plus truncated and open-session scent. Expanding it shows window coverage, summary stats, and a newest-first session table. Null values render as `—`. Timestamps use Europe/Lisbon with a `(Lisbon)` label. The view polls on its own 30 s chain, paused while the window is hidden. Rust checks that `MAGNETO_API_TOKEN` is present, validates `window_s` (`60..=86400`) and `limit` (`1..=500`) with zero clamping, and returns `{code, body, reason, detailKind}`. The renderer validates `schema_version === 1` fail-closed and writes values with `textContent` only. Last-known rows stay visible, dimmed, under an error. Version **0.31.0**. Surface: 46 Tauri commands, 42 shipped `src/*.js` files, 61 check scripts, 299 unfiltered Rust tests.

- `scripts/check-link-health-sessions.mjs` (DLSS1–DLSS22) runs in CI plain and under `TZ=America/Los_Angeles`, as `--fail-on-main` against `e2eeea8b`, and as `--post-build` after `cargo build`. A plain run skips the binary scan (DLSS22).
- The loopback fake is `scripts/fake-magneto-api-v1142.mjs` on 127.0.0.1. It is not in CI. The dummy token is named only in `scripts/`, never in this file.
- Fixture provenance is `scripts/fixtures/link-health-sessions-bodies/PROVENANCE.tsv` (10 rows, magneto-api@242b1cea).
- Windows prove stays post-merge. No screenshots are committed.

## v1.139 — Load-shed dry-run active

Read-only **Load-shed trigger (dry run, no relay moves)** disclosure immediately after the Load-Shed Dry-Run Active disclosure and above the Sentinel card grid. Collapsed by default. It shows GET /loadshed/dryrun/trigger through the zero-argument Rust command `fetch_loadshed_dryrun_trigger`, on its own 10 s chain paused while the window is hidden. Under a closed gate the Warn hold and Clear hold rows read `no hold progress · holds are reset on every 5 s check while this gate is closed`; under boot they read `no hold progress · holds are not evaluated until the first check`. The open body is padded, and each row separates its label and value with ` · `.

Read-only **Load-shed active (dry run)** progressive disclosure immediately after the Load-Shed Dry-Run Table disclosure and above the Sentinel card grid. It shows the current would-shed set from `GET /loadshed/dryrun/active` (magneto-api 0.136.0) through the zero-argument Rust command `fetch_loadshed_dryrun_active`. The `<details>` block is collapsed by default. The summary line reports the active count, next restore K, restore blockers, min-on blocked count, held reason, and gate. Expanding it shows dwell, min-off, and min-on rows. Null values render as `—`. The view polls on its own 60 s chain, paused while the window is hidden. Rust checks that `MAGNETO_API_TOKEN` is present and returns `{code, body, reason, detailKind}`. The renderer validates `schema_version === 1` fail-closed and writes values with `textContent` only. Last-known rows stay visible, dimmed, under an error. The view never sheds, restores, or commands a relay. Version **0.30.0**. Surface: 45 Tauri commands, 41 shipped `src/*.js` files, 60 check scripts, 287 unfiltered Rust tests.

- `scripts/check-loadshed-dryrun-active.mjs` (DLSA1–DLSA22) runs in CI plain and under `TZ=America/Los_Angeles`, as `--fail-on-main` against `dbe033c6`, and as `--post-build` after `cargo build`. A plain run skips the binary scan (DLSA22).
- The loopback fake is `scripts/fake-magneto-api-v1139.mjs` on 127.0.0.1. It is not in CI. The dummy token is named only in `scripts/`, never in this file.
- Windows prove stays post-merge. No screenshots are committed.

## v1.136 — Mystique energy pending

Read-only **Energy pending** progressive disclosure immediately after the Mystique group header and above the Mystique card grid. It shows the in-progress confirm-before-accept pending energy candidate from `GET /telemetry/mystique/energy/pending` (magneto-api 0.135.0) through the zero-argument Rust command `fetch_mystique_energy_pending`. The `<details>` block is collapsed by default. The summary line reports idle vs pending, `count/confirm_min_count`, direction and delta Wh, a masked-meter indicator, and an expired badge. Expanding it shows the candidate fields as a read-only definition list. Null values render as `—`. The view polls on its own 60 s chain, paused while the window is hidden. Rust checks that `MAGNETO_API_TOKEN` is present and returns `{code, body, reason, detailKind}`. The renderer validates `schema_version === 1` fail-closed and writes values with `textContent` only. Last-known rows stay visible, dimmed, under an error. The view never expires, clears, or accepts a candidate. Version **0.29.0**. Surface: 44 Tauri commands, 40 shipped `src/*.js` files, 59 check scripts, 277 unfiltered Rust tests.

- `scripts/check-mystique-energy-pending.mjs` (DMEP1–DMEP22) runs in CI plain and under `TZ=America/Los_Angeles`, as `--fail-on-main` against `14d7e59e`, and as `--post-build` after `cargo build`. A plain run skips the binary scan (DMEP22).
- The loopback fake is `scripts/fake-magneto-api-v1136.mjs` on 127.0.0.1. It is not in CI. The dummy token is named only in `scripts/`, never in this file.
- Windows prove stays post-merge. No screenshots are committed.

## v1.133 — Load-shed dry-run table

Read-only **Load-shed table (dry run)** progressive disclosure immediately after the v1.01 summary line inside Sentinel. It shows the currently loaded dry-run priority table from `GET /loadshed/dryrun/table` (magneto-api 0.134.0) through the zero-argument Rust command `fetch_loadshed_dryrun_table`. The `<details>` block is collapsed by default. The summary line reports load count and relay order, plus `held: …` when the engine is held. Expanding it shows mode, dry-run, loaded count, held reason, and the priority rows (`#`, Slot, Relay, Label, Min off, Min on). Empty labels render as `—`. The table polls on its own 60 s chain, paused while the window is hidden. Rust checks that `MAGNETO_API_TOKEN` is present and returns `{code, body, reason, detailKind}`. The renderer validates `dryrun: true` fail-closed and writes labels with `textContent` only. Last-known rows stay visible, dimmed, under an error. Version **0.28.0**. Surface: 43 Tauri commands, 39 shipped `src/*.js` files, 58 check scripts, 267 unfiltered Rust tests.

- `scripts/check-loadshed-dryrun-table.mjs` (DLT1–DLT22) runs in CI plain and under `TZ=America/Los_Angeles`, as `--fail-on-main` against `61f3ba24`, and as `--post-build` after `cargo build`. A plain run skips the binary scan (DLT22).
- The loopback fake is `scripts/fake-magneto-api-v1133.mjs` on 127.0.0.1. It is not in CI. The dummy token is named only in `scripts/`, never in this file.
- Windows prove stays post-merge. No screenshots are committed.

## v1.130 — Mystique energy hours cost

Read-only **Mystique energy hours cost · read-only** card immediately after Mystique energy Today and before MYSTIQUE // ENERGY INTEGRITY. It shows server-priced per-hour `energy_eur` from `GET /telemetry/mystique/energy/hours/cost` (magneto-api 0.133.0) through the zero-argument Rust command `fetch_mystique_energy_hours_cost`. Today is the primary view; Yesterday is a collapsed summary with progressive disclosure. Measured zeros render `€0.00`; unpriced past or empty hours render `—`. The card polls on its own 30 s chain, paused while the window is hidden. Rust checks that `MAGNETO_API_TOKEN` is present and returns `{code, body, reason, detailKind}`. The renderer validates the body strictly at four object levels and displays server `energy_eur` and `prices` verbatim. Last-known rows stay visible, dimmed, under an error, waiting, or stale banner. Version **0.27.0**. Surface: 42 Tauri commands, 38 shipped `src/*.js` files, 57 check scripts, 257 unfiltered Rust tests.

- `scripts/check-hours-cost.mjs` (DHC1–DHC22) runs in CI plain and under `TZ=America/Los_Angeles`, as `--fail-on-main` against `02e5c6c5`, and as `--post-build` after `cargo build`. A plain run skips the binary scan (DHC22).
- The loopback fake is `scripts/fake-magneto-api-v1130.mjs` on 127.0.0.1:8765. It is not in CI. The dummy token is named only in `scripts/` and `docs/v1130-prove-steps.md`, never in this file.
- Helder's Windows prove is `docs/v1130-prove-steps.md`. No screenshots are committed.

## v1.127 — Sabretooth DHT continuity

Read-only **Sabretooth DHT · continuity · read-only** card immediately after Sabretooth DHT history and before Sabretooth LED mode. It shows classified DHT temperature and humidity receive holes from `GET /telemetry/sabretooth/dht/continuity?window_s=N&limit=M` (magneto-api 0.132.0) through the Rust command `fetch_sabretooth_dht_continuity`. Window presets are 15 min, 1 h, 6 h and 24 h; limit presets are 50, 200 and 500. The card polls on its own 30 s chain, paused while the window is hidden. Rust checks that `MAGNETO_API_TOKEN` is present, then re-validates the window and limit, and returns `{code, body, reason}`. The renderer validates the body strictly at eight object levels. Last-known rows stay visible, dimmed, under an error or waiting banner. Version **0.26.0**. Surface: 41 Tauri commands, 37 shipped `src/*.js` files, 56 check scripts, 247 unfiltered Rust tests.

- `scripts/check-dht-continuity.mjs` (DDC1–DDC22) runs in CI plain and under `TZ=America/Los_Angeles`, as `--fail-on-main` against `dac09315`, and as `--post-build` after `cargo build`. A plain run skips the binary scan (DDC22).
- The loopback fake is `scripts/fake-magneto-api-v1127.mjs` on 127.0.0.1:8765. It is not in CI. The dummy token is named only in `scripts/` and `docs/v1127-prove-steps.md`, never in this file.
- Helder's Windows prove is `docs/v1127-prove-steps.md`. No screenshots are committed.

## v1.124 — Mystique power continuity gaps

Read-only **Mystique continuity · gaps · read-only** card immediately after Mystique power stats and before Mystique bill check. It shows classified `power_w` receive holes from `GET /telemetry/mystique/power/continuity/gaps?window_s=N&limit=M` (magneto-api 0.131.0) through the Rust command `fetch_mystique_power_continuity_gaps`. Window presets are 5m, 15m, 30m and 1h; limit presets are 50, 200 and 500. The card polls on its own 30 s chain, paused while the window is hidden. Rust checks that `MAGNETO_API_TOKEN` is present, then re-validates the window and limit, and returns `{code, body, reason}`. The renderer validates the body strictly at seven object levels. Last-known rows stay visible, dimmed, under an error or waiting banner. Version **0.25.0**. Surface: 40 Tauri commands, 36 shipped `src/*.js` files, 55 check scripts, 237 unfiltered Rust tests.

- `scripts/check-power-continuity-gaps.mjs` (DCG1–DCG22) runs in CI plain and under `TZ=America/Los_Angeles`, as `--fail-on-main` against `cdd86114`, and as `--post-build` after `cargo build`. A plain run skips the binary scan (DCG22).
- The loopback fake is `scripts/fake-magneto-api-v1124.mjs` on 127.0.0.1:8765. It is not in CI. The dummy token is named only in `scripts/` and `docs/v1124-prove-steps.md`, never in this file.
- Helder's Windows prove is `docs/v1124-prove-steps.md`. No screenshots are committed.

## v1.121 — Sabretooth link-health transitions

Read-only **Sabretooth link · transitions · read-only** card in the Sabretooth group, after Sabretooth link and before Sabretooth DHT. It shows the API's own in-memory link ring from `GET /telemetry/sabretooth/link-health/transitions?window_s=N&limit=M` (magneto-api 0.130.0) through the Rust command `fetch_sabretooth_link_health_transitions`. Window presets are 15m, 1h, 6h and 24h; limit presets are 50, 200 and 500. The card polls on its own 30 s chain, paused while the window is hidden. Rust checks that `MAGNETO_API_TOKEN` is present, then re-validates the window and limit, and returns `{code, body, reason}`. The renderer validates the body strictly. Last-known rows stay visible, dimmed, under an error banner. Version **0.24.0**.

- `scripts/check-link-health-transitions.mjs` (DLT1–DLT22) runs in CI plain and under `TZ=America/Los_Angeles`, as `--fail-on-main` against `24b054fc`, and as `--post-build` after `cargo build`. A plain run skips the binary scan (DLT22).
- The loopback fake is `scripts/fake-magneto-api-v1121.mjs` on 127.0.0.1:8765. It is not in CI. The dummy token is named only in `scripts/` and `docs/v1121-prove-steps.md`, never in this file.
- Helder's Windows prove is `docs/v1121-prove-steps.md`. No screenshots are committed.

## v1.118 — Sabretooth LED mode

Read-only **Sabretooth LED · mode · read-only** card in the Sabretooth group, after Sabretooth DHT history and before Relays. It shows the API's own LED strip modes from `GET /telemetry/sabretooth/led/mode` (magneto-api 0.129.0) through the zero-argument Rust command `fetch_sabretooth_led_mode`. Exactly two rows: LED Asteroid M and LED Outdoor. Home Assistant owns mode writes. The card polls on its own 30 s chain, paused while the window is hidden. Rust returns `{code, body, reason}`; the renderer validates the body strictly. Last-known values stay visible, dimmed, under an error banner. Version **0.23.0**.

- `scripts/check-led-mode.mjs` (DLM1–DLM22) runs in CI plain and under `TZ=America/Los_Angeles`, as `--fail-on-main` against `2b414c5d`, and as `--post-build` after `cargo build`. A plain run skips the binary scan (DLM22).
- The loopback fake is `scripts/fake-magneto-api-v1118.mjs` on 127.0.0.1:8765. It is not in CI. The dummy token is named only in `scripts/` and `docs/v1118-prove-steps.md`, never in this file.
- Helder's Windows prove is `docs/v1118-prove-steps.md`. No screenshots are committed.

## v1.112 — Sabretooth DHT history

Read-only **Sabretooth DHT · history · read-only** card in the Sabretooth group, directly after Sabretooth DHT · 1 h / 24 h. It shows the API's own DHT11 samples from `GET /telemetry/sabretooth/dht/history?window_s=N` (magneto-api 0.128.0) through the Rust command `fetch_sabretooth_dht_history`. Presets are 15 min, 1 h, 6 h and 24 h, plus a collapsed custom 60..86400 s input. The card auto-loads 1 h once on mount and is on-demand only: no poll. Rust checks that `MAGNETO_API_TOKEN` is present, then re-validates the window, aborts an older in-flight request when the sequence is higher, and returns `{code, body, reason}` with a closed reason set. Displayed temperatures, humidities, counts and clocks are the API values; an empty window says `no samples in this window` and never draws 0. Axis labels, sample rows and the `as_of` footer use Europe/Lisbon and the suffix `(Lisbon)`. Version **0.22.0**.

- `scripts/check-dht-history.mjs` (DDH1–DDH20) runs in CI plain and under `TZ=America/Los_Angeles`, as `--fail-on-main` against `dd968631`, and as `--post-build` after `cargo build`. A plain run skips the binary scan (DDH20).
- The loopback fake is `scripts/fake-magneto-api-v1112.mjs` on 127.0.0.1:8765. It is not in CI. The dummy token is named only in `scripts/` and `docs/v1112-prove-steps.md`, never in this file.
- Helder's Windows prove is `docs/v1112-prove-steps.md`. No screenshots are committed.

## v1.109 — Daily energy cost (EUR)

Read-only **Daily energy cost (EUR)** card in the Mystique group, directly after Daily energy (kWh). It shows the API's own EUR per Lisbon calendar day from `GET /telemetry/mystique/energy/daily/cost?days=N` (magneto-api 0.127.0, `api:app/main.py:604-634`, `api:app/energy_daily_cost.py:1-115`) through the Rust command `fetch_energy_daily_cost`. Presets are 7d, 31d, 90d and 399d, plus a collapsed custom 1..399 input. The card auto-loads 31d once on mount and is on-demand only: no poll. Rust re-validates days, aborts an older in-flight request when the sequence is higher, and returns `{code, body, reason}` with a closed reason set. Displayed euros and `prices` metadata are the API values plus `no VAT`; pending and unknown show a dash, never 0,00 €. Measured `0 Wh` stays priced (`0,00 €` energy + daily power). When `days_priced === 0` the headline is a dash with a vacuously true note. Version **0.21.0**.

- `scripts/check-daily-cost.mjs` (DDC1–DDC18) runs in CI plain and under `TZ=America/Los_Angeles`, as `--fail-on-main` against `8d147442`, and as `--post-build` after `cargo build`. A plain run skips the binary scan (DDC16).
- The loopback fake is `scripts/fake-magneto-api-v1109.mjs` on 127.0.0.1:8765. It is not in CI. The dummy token is named only in `scripts/` and `docs/v1109-prove-steps.md`, never in this file.
- Helder's Windows prove is `docs/v1109-prove-steps.md`. No screenshots are committed.

## v1.106 — Daily energy (kWh)

Read-only **Daily energy (kWh)** card in the Mystique group, directly after Energy cost in a date range. It shows the API's own kWh per Lisbon calendar day from `GET /telemetry/mystique/energy/daily?days=N` (magneto-api 0.126.0, `api:app/main.py:603-631`, `api:app/energy_daily.py:1-109`) through the Rust command `fetch_energy_daily`. Presets are 7d, 31d, 90d and 399d, plus a collapsed custom 1..399 input. The card auto-loads 31d once on mount and is on-demand only: no poll. Rust re-validates days, aborts an older in-flight request when the sequence is higher, and returns `{code, body, reason}` with a closed reason set. Displayed kWh are the API values; pending and unknown show a dash, never 0. Measured `0.0 kWh` stays distinct from a dash. Version **0.20.0**.

- `scripts/check-energy-daily.mjs` (DED1–DED18) runs in CI plain and under `TZ=America/Los_Angeles`, as `--fail-on-main` against `07ac131c`, and as `--post-build` after `cargo build`. A plain run skips the binary scan (DED16).
- The loopback fake is `scripts/fake-magneto-api-v1106.mjs` on 127.0.0.1:8765. It is not in CI. The dummy token is named only in `scripts/` and `docs/v1106-prove-steps.md`, never in this file.
- Helder's Windows prove is `docs/v1106-prove-steps.md`. No screenshots are committed.

## v1.103 — Energy cost in a date range

Read-only **Energy cost in a date range** card in the Mystique group, directly after Energy in a date range. It shows the API's own EUR for a Lisbon window from `GET /telemetry/mystique/energy/window/cost?start=YYYY-MM-DD&end=YYYY-MM-DD` (magneto-api 0.125.0, `api:app/main.py:606`, `api:app/main.py:628-640`, `api:app/energy_window_cost.py:1-77`, `api:app/energy_window.py:35-133`) through the Rust command `fetch_energy_window_cost`. Presets are Yesterday, Last 7 days, This month so far, and Last month. The card auto-loads Last 7 days once on mount and is on-demand only: no poll. Rust re-validates the range, aborts an older in-flight request when the sequence is higher, and returns `{code, body, reason}` with a closed reason set. Displayed euros are the API values; pending and unknown show a dash, never 0. Version **0.19.0**.

- `scripts/check-window-cost.mjs` (DWNC1–DWNC17) runs in CI plain and under `TZ=America/Los_Angeles`, as `--fail-on-main` against `15d063b6`, and as `--post-build` after `cargo build`. A plain run skips the binary scan (DWNC16).
- The loopback fake is `scripts/fake-magneto-api-v1103.mjs` on 127.0.0.1:8765. It is not in CI. The dummy token is named only in `scripts/` and `docs/v1103-prove-steps.md`, never in this file.
- Helder's Windows prove is `docs/v1103-prove-steps.md`. No screenshots are committed.

## v1.100 — Energy cost by ISO week

Read-only **Energy cost by week** card in the Mystique group, directly after Energy cost by month and before Midnight meter readings. It shows the API's own EUR per ISO week from `GET /telemetry/mystique/energy/weeks/cost?weeks=N` (magneto-api 0.124.0, `api:app/main.py:601-631`, `api:app/energy_weeks_cost.py:1-109`) through the Rust command `fetch_energy_weeks_cost`. Chips are 8, 13, 26 and 57 (max). The choice is not saved. Rust accepts only those four values and aborts an older in-flight request when the sequence is higher. The card has its own 300 s scheduler. Displayed euros are the API values; pending, unknown and Monday `days_covered === 0` rows show a dash, never 0. It is not part of the Mystique summary. Version **0.18.0**.

- `scripts/check-weeks-cost.mjs` (WKC1–WKC16) runs in CI plain and under `TZ=America/Los_Angeles`, as `--fail-on-main` against `446ec4b9`, and as `--post-build` after `cargo build`. A plain run skips the binary scan (WKC16).
- The loopback fake is `scripts/fake-magneto-api-v1100.mjs` on 127.0.0.1:8765. It is not in CI. The dummy token is named only in `scripts/` and `docs/v1100-prove-steps.md`, never in this file.
- Helder's Windows prove is `docs/v1100-prove-steps.md`. No screenshots are committed.

## v1.97 — Mystique energy by ISO week

Read-only **Mystique energy by ISO week** card in the Mystique group, directly after Mystique energy by month and before Energy cost by month. It shows kWh per ISO week (Monday 00:00 to Monday 00:00, Europe/Lisbon) from `GET /telemetry/mystique/energy/weeks?weeks=N` (magneto-api 0.123.0) through the Rust command `fetch_energy_weeks`. Chips are 8, 13, 26 and 57 (max). The choice is not saved. Rust accepts only those four values and aborts an older in-flight request when the sequence is higher. The card has its own 300 s scheduler. No totals, no euros, no writes. It is not part of the Mystique summary. Version **0.17.0**.

- `scripts/check-energy-weeks.mjs` (EK1–EK20) runs in CI plain and under `TZ=America/Los_Angeles`, as `--fail-on-main` against `6732ca1c`, and as `--post-build` after `cargo build`. A plain run skips the binary scan (EK20).
- The loopback fake is `scripts/fake-magneto-api-v197.mjs` on 127.0.0.1:8765. It is not in CI. The dummy token is named only in `scripts/` and `docs/v197-prove-steps.md`, never in this file.
- Helder's Windows prove is `docs/v197-prove-steps.md`. No screenshots are committed. `src-tauri/gen/schemas/` is gitignored; nothing else under `gen/` is.

## v1.94 — desktop energy window nits (frontend and CI only, version 0.16.0)

Frontend and test only: `src/energy-window.js`, `scripts/check-energy-window.mjs`, `.github/workflows/ci.yml` and the `BASE_CI_SHA` re-pin in `scripts/check-continuity-sessions.mjs`. No Rust, no `tauri.conf.json`, no CSP or capability change. Version stays **0.16.0**.

- N-140: the wire seq base is capped 2^32 below 2^53, so `base + id` stays an exact integer (a regression lock: the edge is the year 2248). EW26.
- N-141: a Lisbon day whose four presets are not all inside 2020-01-01..2100-12-31 (a dead RTC, 1970, or after 2100; in practice before 2020-02-01 or after 2101-01-01) is clock-down, the same card as a clock that throws: `energy window: Lisbon calendar unavailable`, presets off, no request, custom Apply still works. EW25.
- N-142: EW23 (a non-number clock is null) and EW24 (the clock dies with a request in flight; the stale reply is dropped). EW21 restores `formatToParts` in a `finally`.
- `check-energy-window.mjs --fail-on-main --root=<tree>` runs EW25 and EW26 only. CI runs it on f53233cf and expects both to fail.

## v1.91 — desktop energy window card

Read-only **Energy in a date range · read-only** card, last in the Mystique group, after Midnight meter readings. It asks `GET /telemetry/mystique/energy/window?start=YYYY-MM-DD&end=YYYY-MM-DD` (magneto-api 0.122.0) through the new Rust command `fetch_energy_window` and shows the kWh between two Europe/Lisbon calendar days, both inclusive. Presets are Yesterday, Last 7 days, This month so far, and Last month. Pending and unknown show an em dash, never 0.0. Rust re-validates the range, aborts an older in-flight request (headers and body) only when the new sequence is higher, and returns `{code, body, reason}` with a closed reason set. The API's `detail` is never shown. No poll, no timer, not on the 12 s tick or Refresh. Version stays **0.16.0**. v1.91 is this section and the PR label. v1.88 added no README section and no prove doc; this slice adds both.

- `scripts/check-energy-window.mjs` (EW1–EW26) runs in CI plain and under `TZ=America/Los_Angeles`, and as `--post-build` after `cargo build`. A plain run skips the binary scan (EW16). The golden `scripts/fixtures/energy-window-golden.json` is generated from magneto-web `70fe70b3` by `scripts/gen-energy-window-golden.mjs`; do not hand-edit it.
- The loopback fake is `scripts/fake-magneto-api-v191.mjs` on 127.0.0.1:8765. It is not in CI. The dummy token is named only in `scripts/` and `docs/v191-prove-steps.md`, never in this file.
- Helder's Windows prove is `docs/v191-prove-steps.md`. P4 (Windows build) and P6 (WebView2 zone line) are his. No screenshots are committed.

## v1.85 — desktop midnight meter readings card

Read-only **Midnight meter readings** card in the Mystique group, directly after the monthly card. It shows the API's stored Lisbon-midnight meter readings from `GET /telemetry/mystique/energy/midnights?days=31` (magneto-api v1.83) with the same states and the same wording as the web v1.84 card (magneto-web `b1a53858`, `lib/midnights.mjs`). Readings only: no daily use, no totals, no euros. Rust command `fetch_midnights` returns `{code, body, reason}` only: the consumed keys (source, tz, as_of_t, retention_days and any extra key are dropped), and the two fixed 503 answers become the reason ids `wait` and `tz`. A path, an env value, a token or an API error string never reaches the WebView. The card has its own 300 s chain, paused while hidden; it does not feed the Mystique summary, the 12 s tick or the Refresh button. Last good rows stay for 3 failed polls (timeout, unreachable, 502/503/504), then the error with the last good time. A 401 drops them at once. The waiting 503, the timezone 503, a bad payload and an unset token are not kept. Version stays **0.16.0**.

- `scripts/check-midnights.mjs` (DM1-DM13) runs in CI under UTC, Europe/Lisbon and America/Los_Angeles, as `--base` (fail-on-main) and as `--post-build` after `cargo build` (the only run that scans the app binary; a plain run never scans build output). It splits text on CRLF or LF and re-runs its line-based rows on a CRLF twin.
- The loopback fake is `scripts/fake-magneto-api-v185.mjs` on 127.0.0.1:8765. The dummy token is named only in `scripts/` and `docs/v185-prove-steps.md`, never in this file. The golden `scripts/fixtures/midnights-golden.json` is generated from the web model by `scripts/gen-midnights-golden.mjs`; do not hand-edit it.
- Helder's Windows prove is `docs/v185-prove-steps.md`. No screenshots are committed.

## v1.82 — desktop state-saving card

Read-only **State saving** card in the Health group, directly after the leaf-age card. It shows the saver counters from `GET /state/persist` (magneto-api 0.119.0) with the same states and the same wording as the web v1.81 card (magneto-web `d7161d93`, `lib/state-persist.mjs`). Rust command `fetch_state_persist` returns `{code, body, reason}` only. `last_error` is a category id before it can reach the WebView. A path, an env value, a token or an API error string does not. The card has its own 30 s chain, paused while hidden, and it does not feed the Health summary or the 12 s tick. Last good data stays for 3 failed polls, then the error. A 401 drops the last good data at once. An unset token is not kept. Version stays **0.16.0**.

- The loopback fake is `scripts/fake-magneto-api-v182.mjs` on 127.0.0.1:8765. It is not in CI except the in-process listen used by `scripts/check-state-persist.mjs`. The dummy token is named only in `scripts/` and `docs/v182-prove-steps.md`, never in this file.
- Helder's Windows prove is `docs/v182-prove-steps.md`. No screenshots are committed.

## v1.78 — desktop link-health shows "bad status payloads ignored: N since API start", mirroring web v1.77, frontend only, version 0.16.0.
## v1.76 — header follows the package version

The tab title, the h1 and the window title read the `package.json` version, `Magneto — v0.16.0`, instead of the old slice label `Magneto — v1.73`. The subtitle is `Tauri → FastAPI only (desktop v0.16.0)`. The api and web labels and the freeze cites are no longer in the header. `scripts/check-title-version.mjs` keeps `src/index.html` (title, h1, subtitle), `src-tauri/tauri.conf.json` (window title and version), `src-tauri/Cargo.toml` and the `magneto-desktop` entry of `src-tauri/Cargo.lock` equal to `package.json`. Its `--base` step must fail on desktop main b3181397.

- Package, Tauri and Cargo versions stay 0.16.0. The title no longer moves per slice; the slice number lives in this section and in the PR.
- The earlier "Titles are" lines in older sections are their slices' record and stay as written.
- 34 check scripts now assert `Magneto — v0.16.0`. `scripts/check-continuity-sessions.mjs` re-pins only `BASE_CI_SHA` (:32) and the `src/index.html` sha256 (:40).
- Desktop only: no API, web, MQTT, or firmware change. Helder's Windows prove is `docs/v176-prove-steps.md`. No screenshots are committed.

## v1.73 — Mystique energy integrity card (read-only)

Desktop mirror of the v1.72 web card. Contract: v172 paper r3c, sha256 a871b43d8c626536161f9f1b54f8bcd98a519a545050768c047a7ef29aa34c6a. The card is its own section after Mystique energy Today (`src/index.html`, `aria-label="Mystique energy integrity"`). Its only data path is `invoke("fetch_mystique_integrity")`, a read-only GET of `/telemetry/mystique/ingest`. The command returns `{code, body, reason}`. `reason` is one of `token_unset`, `timeout`, `unreachable`, `unauthorized`, `not_found`, `http_error`, `bad_json`, `bad_payload`, or null when the body is a 200 object with numeric `uptime_s`. The existing `fetch_mystique_ingest` command and `parse_ingest_health_body` are unchanged. No API, web, or MQTT change.

- v1.72 web merge: 2ee61c140701e5ec561b71028bd6e14e3d25563d
- Version 0.16.0 unchanged (Q-4); the title identifies the build.
- Own 30 s chain, paused while hidden, one fetch when shown again. Not on the 12 s tick and not on Refresh. Last good card stays dimmed for 3 failed polls, then the error only. Text nodes only (`createElement` / `textContent`).
- Titles are `Magneto — v1.73`. The subtitle cite `web v1.51` stays.
- Helder's Windows prove is `docs/v173-prove-steps.md`. The loopback fake `scripts/fake-magneto-api-v173.mjs` is not in CI. No screenshots are committed.

## v1.69 — Sabretooth link-health time rows (read-only)

Desktop port of the web v1.68 link-health time rows (magneto-web `80244f7f`, `lib/link-health.mjs` lines 9–368). The Sabretooth link card (`src/index.html` `#sabretooth-link`) is still the one Rust command `fetch_sabretooth_link_health`. No API, web, MQTT, or Rust change. Package, Cargo and Tauri versions stay **0.16.0**.

- The MODEL block in `src/link-health.js` is a verbatim, de-indented copy of that web range, with one shim line before the marker defining `TOKEN_UNSET`. Rows are `Time 1 h`, `Time 24 h`, `1 h`, `24 h`, then Sessions (min, median, max, last) and the API broker link. A sum that misses the window by more than `0.1 + 1e-9` adds the sum-check note. A bad time field or a window other than 3600 / 86400 is `link health unavailable (bad payload)`.
- Titles are `Magneto — v1.69`. The subtitle cite `web v1.51` stays. When the token is unset the card still says `link health unreachable`.
- Text nodes only (`createElement` / `textContent`, no `innerHTML`). No screenshots are committed. Helder's Windows prove is `docs/v169-prove-steps.md`. The loopback fake `scripts/fake-magneto-api-v169.mjs` is not in CI.
- The v1.46 section below is the record of the original card and stays.

## v1.66 — Mystique energy by month (read-only)

Desktop port of the v1.65 web energy-months card (magneto-web main `91306f30`, `lib/energy-months.mjs` blob `3613130692e33c50c8064c71e2b07908304a18a5`). A read-only card in the Mystique group, after bill check (`src/index.html` `#mystique-energy-months`). Rust command `fetch_mystique_energy_months` does `GET {MAGNETO_API_BASE_URL}/telemetry/mystique/energy/months?months=12` (magneto-api 0.117.0, schema_version 1). The path is a constant. The token stays in Rust. Version is **0.16.0**.

- The card has its own scheduler: one request at a time, one 300 s timer, paused while hidden or offline. It is not on the 12 s tick and it does not feed the group summary or the mission strip. There is no keep-last-good. There is no months toggle and no cross-month kWh sum and no euros.
- Caption: `Calendar-month kWh from the API's Lisbon-midnight energy_wh snapshots. The current month runs to the last midnight, not live. No totals, no euros.` A snapshot with no newer accepted reply and no error for 600 s (monotonic) dims and shows `snapshot older than 600 s (monotonic, this app)`.
- Text nodes only (`replaceChildren`, no `innerHTML`). Titles `Magneto — v1.66`. Package, Cargo and Tauri versions are 0.16.0.
- The Mystique group can auto-collapse while this card is red. That limitation is recorded and not wired.
- On-bar value labels from web `lib/energy-months-labels.mjs` are not in this slice (r3 scope).
- Teca r1.1 nits carried in the prove doc: the web checker block difference is 42 of 43 lines; `generate_handler!` includes `fetch_mystique_power_stats,`; branch protection on magneto-desktop main was `protected=false` when Teca read it (doc text only).

## v1.63 — Mystique power stats (read-only)

Desktop port of the v1.62 web power-stats card (magneto-web #76, head `bd69437e`). A read-only card in the Mystique group, after continuity (`src/index.html` `#mystique-power-stats`). Rust command `fetch_mystique_power_stats` does `GET {MAGNETO_API_BASE_URL}/telemetry/mystique/power/stats?window_s=900` or `3600` (magneto-api 0.116.0, schema_version 1). The two paths are constants. Any other window fails before the token or the client is touched. The token stays in Rust.

- The card has its own scheduler: one request at a time, one 30 s timer, paused while hidden or offline. It is not on the 12 s tick and it does not feed the group summary or the mission strip. There is no keep-last-good. The window toggle is `15 min` or `1 h` (default 1 h) and is not stored.
- Caption: `Sample stats of received power_w readings in watts, not energy (kWh) and not time-weighted. May include readings restored after an API restart; the origin of the latest reading is not known.` A snapshot with no newer accepted reply and no error for 60 s (monotonic) dims and shows `snapshot older than 60 s (monotonic, this app)`.
- Text nodes only (`replaceChildren`, no `innerHTML`). Titles `Magneto — v1.63`; package, Cargo and Tauri versions stay 0.15.0.

## v1.60 — Mystique receive continuity (read-only)

Desktop port of the web continuity card (magneto-web #75, paper r4). A read-only card in the Mystique group, after energy cost (`src/index.html` `#mystique-continuity`). Rust command `fetch_mystique_power_continuity` does `GET {MAGNETO_API_BASE_URL}/telemetry/mystique/power/continuity?window_s=3600` (magneto-api 0.115.0, schema_version 1) with the bearer token and the usual timeouts (3 s connect, 5 s total). The path is a constant. The token stays in Rust. The card runs on its **own 30 s chain** (`setTimeout`, one fetch at a time, stale replies dropped), paused while `document.hidden`. It is not on the 12 s tick.

- Caption: `Receive continuity, not Mystique uptime.` The N1 note is `A link blip under the 15 s grace can still count as a disconnect (API N1).` API-side gaps are labelled `API-side — not Mystique’s fault`. `source` is shown verbatim (`magneto-api live receive of power_w`).
- A 503 `no power_w history yet` is grey waiting with no numbers and is not kept. Any other 503 is red. 504 is red and is not kept. A `schema_version` other than 1 clears at once (red, class `err`, no numbers, Mystique group stays open). Transport errors keep the last good card dimmed for 3 polls and clear on the 4th. A sum drift above `0.1 + 1e-9` is a soft muted note only.
- Text nodes only (`replaceChildren`, no `innerHTML`). Titles v1.60; version stays 0.15.0. The energy-cost card is unchanged.

## v1.46 — Sabretooth link-health card (read-only)

Desktop port of web v1.45. A read-only card in the Sabretooth group, right after "Sabretooth status" (`src/index.html` `#sabretooth-link`). Rust command `fetch_sabretooth_link_health` does `GET {MAGNETO_API_BASE_URL}/telemetry/sabretooth/link-health` (magneto-api 0.111.0, schema_version 1) with the bearer token and the usual timeouts (3 s connect, 5 s total), and returns only `{code, body, timeout}`; the token stays in Rust. The card runs on its **own 30 s chain** (`setTimeout`, one fetch at a time, stale replies dropped), paused while `document.hidden`. It is not on the 12 s tick: no strip, ticker or summary change, and no control of any kind.

- The model is a **verbatim copy** of web `lib/link-health.mjs` (web 0910773) inside `src/link-health.js`, between `// ---- MODEL` markers. `scripts/check-link-health.mjs` (CI) pins it by sha and checks it against a golden recorded from the real web module (`scripts/gen-link-health-golden.mjs`, `scripts/fixtures/link-health-golden.json`) using the 12 web fixture bodies recorded from the real magneto-api 0.111.0 tracker. Card texts are therefore identical to web v1.45.
- Shows: ONLINE / OFFLINE `since HH:MM` (or `seen since HH:MM · start not known` after a baseline), STALE (`API broker link down N s` / `waiting for first status after API reconnect`, with `last known …`), UNKNOWN (`no status seen since API start HH:MM`); 1 h and 24 h `on→off` / `off→on` counts with `since HH:MM, building …`, or `at least (memory cap reached)` when the ring truncated (checked first); complete sessions (median / max); the API broker link line; `changed across an API gap: at least N` when > 0; `memory only · since HH:MM`.
- Consumed but not shown as a field: `as_of` (the time in `last update HH:MM`, and the day compare). Not consumed: `as_of_t`. Not shown on purpose: `last_live_message_at` / `_t`, `repeat_*`, `topic`.
- Errors are fixed muted texts with no API detail: `unauthorized (check MAGNETO_API_TOKEN)` (401), `link health needs magneto-api 0.111.0` (404), `link health unavailable (HTTP n)`, `link health timeout`, `link health unreachable` (also when the token is unset), `link health unavailable (bad payload)`, `link health: unsupported schema`. After a good reply, a failed poll keeps the last card dimmed with `last update HH:MM` for up to 3 polls, then the error only.
- Text nodes only (`replaceChildren`, no `innerHTML`), styles in the one `<style>` block (no inline style attributes added). Titles v1.46; version stays 0.15.0. Shots (MOCK DATA, real Tauri under Xvfb): `docs/shots/v1.46/`.
- **Windows minimise caveat:** on Linux WebKitGTK a minimised window sets `document.hidden` (box: 0 GETs in 70 s minimised, one GET about 1 s after restore). On Windows, WebView2 probably does **not** report a minimised window as hidden (Tauri #9246 was reverted by #9465; WebView2Feedback #4879 is open), so the card likely keeps polling while minimised: 2 GETs/min on the LAN, the same as every existing chain. Not verified on Windows yet (prove step [V4]).

## Ready-when (v0.70)

**Black-box event timeline.** New `fetch_events` command → api `GET /events`. Quiet `Events` group last (after Apocalypse). Same pairing / Lisbon time / summary as web. Display-only vs groupSum/strip/ticker/collapse/silent. Titles → v0.70; package stays 0.15.0.

## Out of scope (v0.70)

API surface beyond the new command; web; counting Events in collapse; breath; version bumps (still 0.15.0); bot install or touching the Pi.

## Ready-when (v0.69)

**Mystique power sparkline.** New `fetch_mystique_power_history` command → api `/telemetry/mystique/power/history`. SVG polyline under power (gap >30 s; grey when power not ok). Display-only vs groupSum/strip/ticker/collapse. Titles → v0.69; package stays 0.15.0.

```bash
npm run tauri dev
```

- Empty history → grey waiting on the trend line; Mystique header unchanged by the sparkline.
- Rollback: revert the v0.69 merge, or redeploy the previous (v0.68) build.

## Out of scope (v0.69)

API surface beyond the new command; web; counting sparkline in collapse; breath; version bumps (still 0.15.0); bot install or touching the Pi.

## Ready-when (v0.68)

**Group header summaries via `groupSum`.** Precedence err/stale > waiting > ok. Multi-card / Apocalypse / Health rules match web. Tone classes on `.mg-sum` (`sum-grey` / `sum-amber` / `sum-red`). Collapse unchanged. `lib.rs` untouched. API untouched (v0.54 @ c39cb6a).

Window title, tab title and h1 read `Magneto — v0.68`. Versions stay 0.15.0.

```bash
npm run tauri dev
```

- Empty start: Apocalypse `waiting` grey; multi-groups `0 ok · W waiting` grey.
- Mqtt-down: Mystique stale amber; others err red — matches strip.
- Rollback: revert the v0.68 merge, or redeploy the previous (v0.67) build.

## Out of scope (v0.68)

API / web / contract / MQTT / firmware / HA; changing `lib.rs`; breath on headers; versions (still 0.15.0); dependencies; bot install or touching the Pi.

## Ready-when (v0.67)

**Clickable fault ticker.** `#fault-ticker` builds flat `<button data-group>` items (v0.66 labels) with aria-hidden ` · ` separators. One delegated click listener calls `forceOpenGroup` (v0.63 strip jump; MQTT→Health). Grey waiting and `MQTT n/a` clickable. Skips DOM rebuild when the item list is unchanged; restores focus by `data-group`. `:focus-visible` ring on ticker buttons and strip lights. Ticker stays outside `#cockpit-cards`. `lib.rs` unchanged. API untouched (v0.54 @ c39cb6a).

Window title, tab title and h1 read `Magneto — v0.67`. Versions stay 0.15.0.

```bash
npm run tauri dev
```

- Faults / waiting: ticker buttons jump; Tab shows focus ring; unchanged rebuild keeps focus.
- All green: ticker hidden; silent on. Strip click still jumps. Token leak 0.
- Rollback: revert the v0.67 merge, or redeploy the previous (v0.66) build.

## Out of scope (v0.67)

API / web / contract / MQTT / firmware / HA; changing `lib.rs`; aria-live; coloured ticker buttons; `tauri.conf.json` beyond the window title; versions (still 0.15.0); dependencies; bot install or touching the Pi.

## Ready-when (v0.66)

**Grey waiting for FastAPI 503.** Error strings matching `/^no .+ yet \(FastAPI 503\)$/` (from `lib.rs`, unchanged — includes `no status yet`) get class `.waiting` (grey `#6b7280`), not `.err`. Strip precedence err > waiting > ok. Sentinel: all 24 ok green; any hard err → amber `N ok · M err` (red `0 ok` only if all 24 err); no err but some waiting → grey `N ok · W waiting`, ticker `Sentinel W waiting`. `cardOk` excludes waiting (groups stay open). Grey breaks silent; no breath on grey. Ticker lists `Name waiting`. 504 stale stays amber; 401/other stay red. `lib.rs` unchanged. API untouched (v0.54 @ c39cb6a).

Window title, tab title and h1 read `Magneto — v0.66`. Versions stay 0.15.0.

```bash
npm run tauri dev
```

- Empty broker+API: lights/cards grey waiting; ticker lists waiting; silent off; no breath.
- Partial Sentinel → grey `N ok · W waiting`; all publish → green + silent + collapse.
- Wrong token → 401 red. mqtt-down → 504 amber/red + dim. Token leak 0.
- Rollback: revert the v0.66 merge, or redeploy the previous (v0.65) build.

## Out of scope (v0.66)

API / web / contract / MQTT / firmware / HA; changing `lib.rs`; new GETs/topics/fields; treating 504 as waiting; `tauri.conf.json` beyond the window title; versions (still 0.15.0); dependencies; bot install or touching the Pi.

## Ready-when (v0.65)

**Fault ticker.** `#fault-ticker` under `#mission` (outside `#cockpit-cards`) lists non-green strip lights as `Name shortValue` joined by ` · `. Hidden when all five are green, and hidden while any light still shows loading `…` (no first-load flash). Grey `n/a` is listed. Sentinel partial → short `Sentinel N err` (tip keeps full `23 ok · 1 err`); Sentinel fully red → **`Sentinel 0 ok`** (matches strip short value). Muted text, no pulse; stays full brightness under MQTT-down dim. Silent / breath / dim / collapse / jump unchanged. `lib.rs` unchanged. API untouched (v0.54 @ c39cb6a).

Window title, tab title and h1 read `Magneto — v0.65`. Versions stay 0.15.0.

```bash
npm run tauri dev
```

- All green: no ticker; silent on. First load: no ticker flash.
- Sabretooth offline → `Sabretooth offline`; one Sentinel err → `Sentinel 1 err`; mqtt-down → `MQTT down Ns` (+ `Sentinel 0 ok` when 24 fail); recover → gone. Token leak 0.
- Rollback: revert the v0.65 merge, or redeploy the previous (v0.64) build.

## Out of scope (v0.65)

API / web / contract / MQTT / firmware / HA; colored/pulsing ticker; ticker inside `#cockpit-cards`; new GETs/topics/fields; changing strip tip text; `lib.rs`; `tauri.conf.json` beyond the window title; versions (still 0.15.0); dependencies; bot install or touching the Pi.

## Ready-when (v0.64)

**Strip order matches card stack.** `#mission` lights render as MQTT · Mystique · Sabretooth · Sentinel · Apocalypse (`#ms-mqtt` · `#ms-myst` · `#ms-sabre` · `#ms-sent` · `#ms-apo`). Order only — no spacing/divider CSS changes. Ids, colors, `title=`, breath, `role="button"`, and jump map unchanged. Silent / dim / collapse / pin unchanged. `lib.rs` unchanged. API untouched (v0.54 @ c39cb6a).

Window title, tab title and h1 read `Magneto — v0.64`. Versions stay 0.15.0.

```bash
npm run tauri dev
```

- Visual order MQTT·Mystique·Sabretooth·Sentinel·Apocalypse on all-green and fault.
- Click each light → correct group; tips/silent/breath/dim/collapse still pass. Token leak 0.
- Rollback: revert the v0.64 merge, or redeploy the previous (v0.63) build.

## Out of scope (v0.64)

API / web / contract / MQTT / firmware / HA; spacing/divider redesign; renumbering DOM ids; new GETs/topics/fields; `lib.rs`; strip/silent/dim/breath/jump logic changes beyond order; `tauri.conf.json` beyond the window title; versions (still 0.15.0); dependencies; bot install or touching the Pi.

## Ready-when (v0.63)

**Strip click → group.** Each `#ms-*` light is `role="button"` / `tabindex="0"` / `cursor:pointer`. Activate (click or Enter/Space) force-opens the matching `.mg-group` (`ms-mqtt`→Health; others by name) and `scrollIntoView({ block: "nearest" })`. Never toggles closed. `pinnedOpen` keeps clear groups open across refresh until the user closes the summary. Native `title=` tips unchanged. Silent / breath / dim / auto-collapse unchanged. `lib.rs` unchanged. API untouched (v0.54 @ c39cb6a).

Window title, tab title and h1 read `Magneto — v0.63`. Versions stay 0.15.0.

```bash
npm run tauri dev
```

- All-green collapsed: click each of 5 lights → correct group opens and scrolls into view; `title=` still set.
- Keyboard: focus light, Enter/Space opens the same group.
- Fault scene: click still force-opens; breath/dim/silent unchanged. Token leak 0.
- Rollback: revert the v0.63 merge, or redeploy the previous (v0.62) build.

## Out of scope (v0.63)

API / web / contract / MQTT / firmware / HA; toggling groups closed from the strip; removing `title=`; new GETs/topics/fields; `lib.rs`; strip/silent/dim/breath redesign; pins persist across app restart; `tauri.conf.json` beyond the window title; versions (still 0.15.0); dependencies; bot install or touching the Pi.

## Ready-when (v0.62)

**Sentinel strip rollup.** Fifth mission-strip light `#ms-sent` **Sentinel** (after Apocalypse) from the same 24 `cardOk` counts used by the Sentinel group. Color A: green 24 ok, amber 1…23 ok, red 0 ok, grey loading `…`. Value and `title=` are `24 ok` / `N ok · M err` / `0 ok`. ON/OFF/OPEN/CLOSED are not faults. `stripColor` + `updateSilentCockpit` include `ms-sent` — silent needs all **five** green. Dim still mqtt-only. Sentinel clear stays 24 ok. `lib.rs` unchanged. API untouched (v0.54 @ c39cb6a).

Window title, tab title and h1 read `Magneto — v0.62`. Versions stay 0.15.0.

```bash
npm run tauri dev
```

- All 24 ok + other four green: Sentinel `title=24 ok`, silent on, five groups collapsed.
- One leaf fail: Sentinel amber `23 ok · 1 err`, Sentinel group open, silent off.
- All 24 fail / mqtt-down 504s: Sentinel red `0 ok`. Breath/dim/collapse else unchanged. Token leak 0.
- Rollback: revert the v0.62 merge, or redeploy the previous (v0.61) build.

## Out of scope (v0.62)

API / web / contract / MQTT / firmware / HA; new GETs/topics/fields; counting ON/OFF as faults; custom popover; `lib.rs`; strip/silent/dim/breath redesign beyond the 5th light; pins; last-updated; `tauri.conf.json` beyond the window title; versions (still 0.15.0); dependencies; bot install or touching the Pi.

## Ready-when (v0.61)

**Strip tooltips.** Each of the four mission-strip `.light` nodes (`#ms-mqtt` / `#ms-sabre` / `#ms-myst` / `#ms-apo`) gets a native HTML `title=` one-liner via `setMissionLight(..., title)`. Happy-path tip equals the strip value (`up` / `online` / `fresh` / `offline` / `down Ns` / `n/a`). Fault tips use the fuller existing error string from the invoke catch (`String(e)`, including HTTP / stale detail). No custom popover, no click overlay (hover or long-press). No Sentinel light. Breath / dim / silent-cockpit / collapse unchanged. `src-tauri/src/lib.rs` unchanged. API untouched (v0.54 @ c39cb6a).

Window title, tab title and h1 read `Magneto — v0.61`. Versions stay 0.15.0.

```bash
npm run tauri dev
```

- All green: MQTT `title=up`, Sabretooth/Apocalypse `title=online`, Mystique `title=fresh`.
- Prove: Sabretooth offline → Sabretooth `title=offline`; mystique 504 → Mystique title includes `stale`; mqtt down → MQTT `title=down Ns` or `down`; HTTP/err → title shows error/HTTP string. Breath/dim/collapse still pass. Token leak 0.
- Rollback: revert the v0.61 merge, or redeploy the previous (v0.60) build.

## Out of scope (v0.61)

API / web / contract / MQTT / firmware / HA; custom popover; click-to-show overlay; power_w in Mystique tip; Sentinel strip light; new GETs/topics/fields; strip/silent/dim/breath/collapse logic changes; pins; last-updated; `tauri.conf.json` beyond the window title; versions (still 0.15.0); dependencies; bot install or touching the Pi.

## Ready-when (v0.60)

**Collapse green groups.** Each of the five `.mg-group` blocks is a `<details>` with summary chrome. After the same 33 invokes, `updateGroupCollapse()` sets `open={!clear}` and the summary text. Clear rules: Health ok + mqtt up|n/a; Mystique strip green + all 5 ok; Sabretooth strip green + status+dht ok; Sentinel all 24 ok; Apocalypse strip green + ok. Summary: `{n} ok · strip value` (e.g. `5 ok · fresh`, `24 ok`, `ok · mqtt up`). Loading leaves groups open until first paint. Manual toggle via summary; next load re-applies clear (no sticky pin). Strip, silent, dim, breath unchanged. `lib.rs` unchanged.

Window title, tab title and h1 read `Magneto — v0.60`. Versions stay 0.15.0.

```bash
npm run tauri dev
```

- All green: five groups collapsed + silent-cockpit.
- Prove: Sabretooth offline → only Sabretooth open; mqtt relay cut → fault groups open + dim + breath; restore → all collapsed. Click summary toggles.
- Rollback: revert the v0.60 merge, or redeploy the previous (v0.59) build.

## Out of scope (v0.60)

API / web / contract / MQTT / firmware / HA; strip/silent/dim/breath changes; tooltips; pins; last-updated; sticky pin persist; `tauri.conf.json` beyond the window title; versions (still 0.15.0); dependencies; bot install or touching the Pi.

## Ready-when (v0.59)

**Fault-only breath on strip lights.** `setMissionLight` toggles `.breath` on each `.dot` only for amber `#f0d78c` or red `#f0a8a8`. Green / grey `n/a` / loading stay static. CSS: `mission-breath` 1.8s opacity 1↔0.4; `prefers-reduced-motion` disables it. Silent-cockpit + dim unchanged. `src-tauri/src/lib.rs` unchanged.

Window title, tab title and h1 read `Magneto — v0.59`. Versions stay 0.15.0.

```powershell
npm install
npm run dev
```

- All green: strip static.
- Prove: v0.54 relay cut → fault dots breathe; restore → static. Optional: Sabretooth `offline` → only that light breathes. OS reduced-motion → no pulse.
- Rollback: `git revert` the merge and rebuild, or reinstall the previous (v0.58) build.

## Out of scope (v0.59)

API / web / contract / MQTT / firmware / HA; group collapse; tooltips; pins; last-updated; pulse grey/loading; pulse whole strip; card animations; `tauri.conf.json` beyond the window title; versions (still 0.15.0); dependencies; bot install or touching the Pi.

## Ready-when (v0.58)

**Silent cockpit — color only on fault.** When all four mission-strip lights are pure green, `<main>` gets `silent-cockpit` and CSS applies `filter: saturate(0.22)` to `.mission` + `#cockpit-cards` (subtitle + Refresh toolbar stay outside the filter). Any non-green strip light clears silence → full chroma. v0.57 dim still applies when `mqtt==="down"` and stacks with full color. `src-tauri/src/lib.rs` unchanged.

Window title, tab title and h1 read `Magneto — v0.58`. Versions stay 0.15.0.

```powershell
npm install
npm run dev
```

- All green: calm desaturated strip + cards; no `.dim`.
- Prove: v0.54 relay cut → full color + `.dim`. Restore → silent. Optional: Sabretooth `offline` → full color, no dim. Wrong token → full color.
- Rollback: `git revert` the merge and rebuild, or reinstall the previous (v0.57) build.

## Out of scope (v0.58)

API / web / contract / MQTT / firmware / HA; group collapse; breath; strip tooltips; last-updated; api pins; new GETs/topics/commands; `tauri.conf.json` beyond the window title; versions (still 0.15.0); dependencies; bot install or touching the Pi.

## Ready-when (v0.57)

**Dim cockpit when MQTT is down.** When `health.mqtt === "down"`, `#cockpit-cards` (all five `.mg-group` blocks, including Health) gets class `dim` → `opacity: 0.45`. The mission strip and Refresh toolbar stay outside the wrapper at full brightness. Dim clears when mqtt is `up`, absent (grace ≤ 0 → grey `n/a`), on health error, or at load start. Wrong-token leaves mqtt `up` so cards stay bright with 401. No new GETs, topics, commands or API fields — reuses the v0.56 health parse. `src-tauri/src/lib.rs` unchanged.

Window title, tab title and h1 read `Magneto — v0.57`. Versions stay 0.15.0.

```powershell
npm install
npm run dev
```

- Normal: strip green, cards full brightness (no `.dim`).
- Prove: v0.54 relay cut. Within one refresh: MQTT red `down Ns`, `#cockpit-cards` has `.dim`. Restore → bright. Wrong token: cards bright with 401.
- Rollback: `git revert` the merge and rebuild, or reinstall the previous (v0.56) build.

## Out of scope (v0.57)

API / web / contract / MQTT / firmware / HA; strip tooltips; last-updated; api pins; dim on mqtt missing / health err; new GETs, topics, commands; card text beyond opacity; `tauri.conf.json` beyond the window title; versions (still 0.15.0); dependencies; bot install or touching the Pi.

## Ready-when (v0.56)

**Mission strip: MQTT · Sabretooth · Mystique · Apocalypse.** A row of four status lights under the subtitle (above Refresh), derived from four of the existing 33 invokes (no new requests, topics, commands or API change). `fetch_health` keeps api v0.54 `mqtt` / `mqtt_down_for_s` when present. Colours: green `#6ee7a8`, amber `#f0d78c`, red `#f0a8a8`, grey `#6b7280`.

| Light | Source | Green | Amber | Red | Grey |
| --- | --- | --- | --- | --- | --- |
| MQTT | `fetch_health` ← `GET /health` | `up` | — | `down Ns` / err | `n/a` when grace ≤ 0; `…` while loading |
| Sabretooth | `fetch_sentinel_snapshot` → `status` (v1.12; was `fetch_sabretooth_status`) | `online` | `offline` | 401 / 503 / 504 / net | `…` loading |
| Mystique | `fetch_mystique_snapshot` → `power` (v1.14+) | `fresh` | `stale` (504) | else | `…` loading |
| Apocalypse | `fetch_apocalypse_status` | `online` | `offline` | 401 / 503 / 504 / net | `…` loading |

Cards unchanged. Window title, tab title and h1 read `Magneto — v0.56`. Versions stay 0.15.0.

```powershell
npm install
npm run dev          # optional release build: npm run build
```

- Window title, tab title and h1 read `Magneto — v0.56`; normal: strip all green.
- Prove (Helder, zero Pi touch beyond the existing API): cut MQTT with the v0.54 relay (magneto-api README). Within one refresh: MQTT red `down Ns`; past grace Mystique amber `stale`, Sabretooth + Apocalypse red. Restore: green. Optional: Sabretooth status `offline` → amber.
- Rollback: `git revert` the v0.56 merge and rebuild, or reinstall the previous (v0.55) build.

## Out of scope (v0.56)

API / web / contract / MQTT / firmware / HA changes; dim UI on link-down; last-updated indicator; api requirement pins; new GETs, topics, commands or capabilities; card markup beyond the strip; `tauri.conf.json` beyond the window title; versions (still 0.15.0); dependencies, lockfiles; bot install on Windows or touching the Pi.

## Ready-when (v0.55)

**Every card's HTTP error reads `<label> HTTP <code>`, with no reason phrase.** Six commands in `src-tauri/src/lib.rs` formatted the reqwest `StatusCode` with Display, which appends the reason phrase (`status HTTP 504 Gateway Timeout`): `fetch_health`, Sabretooth status, and Sentinel door / manual / auto / cmd_230v. They now print `status.as_u16()` like the other 27 cards and magneto-web (`${label} HTTP ${res.status}`). Six lines change; there is no new command, request, dependency or capability. Window title, tab title and h1 read `Magneto — v0.55`; the subtitle cites api v0.54 @c39cb6a and desktop v0.55. Versions stay 0.15.0.

| Situation | Before (v0.52) | After (v0.55) |
| --- | --- | --- |
| magneto-api v0.54 MQTT link down past grace (504) | `status HTTP 504 Gateway Timeout` (also door / manual / auto / cmd-230v) | `status HTTP 504` |
| Pi server token unset (500) | `status HTTP 500 Internal Server Error` (same 5 cards) | `status HTTP 500` |
| URL is not the API (404) | `health HTTP 404 Not Found` (+ the same 5 cards) | `health HTTP 404` |
| Wrong token (401), empty cache (503), amber stale (v0.50 TTL / v0.54 link down), timeouts, connect / JSON errors, token not set | unchanged | unchanged |

```powershell
npm install
npm run dev          # optional release build: npm run build
```

- Window title, tab title and h1 read `Magneto — v0.55`; normal: all 33 cards as before.
- Prove (Helder, zero Pi touch): in `.env` set `MAGNETO_API_BASE_URL=http://192.168.68.109:8000/nope` and restart the app. All 33 cards read `<label> HTTP 404` (`health HTTP 404`, `status HTTP 404`, `door HTTP 404`, … `apocalypse status HTTP 404`), and **none** shows `Not Found`. Restore `MAGNETO_API_BASE_URL=http://192.168.68.109:8000` and restart: all cards go green again.
- Optional: the v0.54 relay cut (see magneto-api README). Past the grace period, status / door / manual / auto / cmd-230v read `… HTTP 504` without `Gateway Timeout`, and the 6 amber cards keep `…stale: mqtt link down N s (grace G s)`.
- Rollback: `git revert` the v0.55 merge commit and rebuild, or reinstall the previous (v0.52) build.

## Out of scope (v0.55)

API / web / contract / MQTT / firmware / HA changes; the 503 texts (desktop `no status yet` vs web `no sabretooth status yet`); timeout / connect / JSON error texts (`net_err`); amber stale texts; `src/main.js`, card markup, classes, layout; `tauri.conf.json` beyond the window title; versions (still 0.15.0); dependencies, lockfiles, capabilities; bot install on Windows or touching the Pi.

## Ready-when (v0.52)

**12 s auto-refresh, never overlapping, paused when hidden.** `src/main.js` wraps the unchanged v0.47 `load()` (33 parallel invokes, `Promise.allSettled`) in `refresh()`. A `loading` flag allows one load at a time: a **Refresh click while a load is running is ignored** (that load is already fetching fresh data; the button is not greyed out). Before v0.52 every click started a full extra load, so several clicks during a slow load ran several loads at the same time. After each load finishes, the next automatic load is scheduled **12 s later** (`setTimeout` chain, never `setInterval`), so loads never overlap and a slow load (at most the v0.47 5 s timeout) simply makes that period longer. A Refresh click while idle loads at once and the 12 s count starts again after it. While the window is hidden (`document.hidden`) nothing is scheduled; when it becomes visible again it loads at once and the chain resumes. Whether WebView2 reports a minimised window as hidden was not verified on the box; if it does not, auto-refresh simply continues while minimised. The interval is a fixed constant (`AUTO_REFRESH_MS = 12000`). Why 12 s: Mystique/DHT publish about every 10 s and magneto-api v0.50 marks a value stale after `MAGNETO_STALE_TTL_S` (default 30 s); 12 s is under half the TTL and not a multiple of the 10 s publish cadence. Each load is 33 GETs to the Pi (about 2.75 requests/s per open window). Card text, classes and colours are byte-identical to v0.51 for any single load; Rust (`src-tauri/src/lib.rs`), commands and capabilities are unchanged. Window title, tab title and h1 read `Magneto — v0.52`; the subtitle cites web v0.52 and desktop v0.52.

| Situation | Behaviour |
| --- | --- |
| Idle | next load 12 s after the previous one finished |
| Load running (normally ms; at most 5 s) | no timer armed; Refresh click ignored |
| Refresh click while idle | loads at once; the 12 s count restarts after it |
| Window hidden | paused; visible again → load at once, then every 12 s (v1.46 note: on Windows a **minimised** window probably does not count as hidden in WebView2, so this chain and the v1.46 link-health chain likely keep polling while minimised; see "v1.46") |
| Pi API slow or down | cards show the existing timeout / error texts; auto-refresh continues |

```powershell
npm install
npm run dev          # .env unchanged; optional release build: npm run build
```

- Window title, tab title and h1 read `Magneto — v0.52`; press Refresh once while idle: it loads at once.
- Stale (Helder, temporary, on the Pi): add `MAGNETO_STALE_TTL_S=5` to `/etc/magneto-api.env` and restart magneto-api. **Without pressing Refresh**, watch for 1–2 minutes: the 6 Mystique/DHT cards switch between values and amber `…stale: last update N s ago (ttl 5 s)` on their own, roughly every 12 s. The other 27 cards do not change. Optional: minimise for about 30 s and restore. Then **remove the line** and restart magneto-api again: without any click, all values return within about 10–25 s.

## Out of scope (v0.52)

API / web / contract / MQTT / firmware / HA changes; `src-tauri/src/lib.rs`, commands, capabilities; card markup, texts, classes, layout, window size; greying out the Refresh button; queuing a click made during a load; an "auto-refresh · last updated" indicator; a configurable interval; retries or backoff; `tauri.conf.json` beyond the window title; versions (still 0.15.0); dependencies, lockfiles; bot install on Windows or touching the Pi.

## Ready-when (v0.51)

**Amber stale display on the 6 periodic cards.** magneto-api v0.50 @ [`0d6f48d`](https://github.com/hcm1989/magneto-api/commit/0d6f48d) answers **HTTP 504** `{"detail":"<leaf> stale: …"}` when a periodic value is older than `MAGNETO_STALE_TTL_S` (default 30 s) or has only been seen as a retained value since the API started. This applies only to Mystique power / voltage / current / frequency / energy and Sabretooth DHT. Before v0.51 these cards showed a red `… HTTP 504`, and power / DHT added the reason phrase (`power HTTP 504 Gateway Timeout`, because `format!("… {status}")` prints the reason). Now Rust (`stale_text` in `src-tauri/src/lib.rs`) reads the 504 body and returns the API `detail` verbatim, only if it is a string that starts with `<leaf> stale: ` and is at most 160 characters. Otherwise it returns `<leaf> stale (HTTP 504)`. `main.js` (`errClass`) gives exactly those texts the new `.stale` class (amber `#f0d78c`, the `.warn` colour, at the 0.95rem error size); every other error keeps `.err`. Leaves: `power_w`, `voltage_v`, `current_a`, `frequency_hz`, `energy_wh`, `dht`. Other non-OK answers on power / DHT now read `power HTTP 500` / `dht HTTP 500`, like voltage / current / frequency / energy and web. Reading the body is bounded by the v0.47 5 s total timeout. Window title, tab title and h1 read `Magneto — v0.51`; the subtitle cites api v0.50 @0d6f48d, web v0.51 and desktop v0.51. No dependency, capability or command change.

| API answer on the 6 periodic routes | Card text | Class / colour |
| --- | --- | --- |
| 200 | value (unchanged) | `watts` / `dht` (unchanged) |
| 504 with a valid detail | verbatim, e.g. `power_w stale: last update 42 s ago (ttl 30 s)`, `dht stale: retained value, age unknown (ttl 30 s)` | `stale` amber `#f0d78c` |
| 504 with a non-JSON / empty body, non-string detail, wrong leaf, > 160 chars, or body read timed out | `<leaf> stale (HTTP 504)`, e.g. `power_w stale (HTTP 504)` | `stale` amber |
| other HTTP | power / DHT: `power HTTP 500`, `dht HTTP 500` (was `… Internal Server Error`); voltage / current / frequency / energy unchanged | `err` red |
| 503 / 401 / invalid payload / timeout / connect timeout / fetch failed | unchanged | `err` red |

The other 27 cards (health, Sabretooth status, the 24 Sentinel cards, Apocalypse status) are unchanged, including their texts for a 504 and the reason phrase on health / status / door / manual / auto / cmd-230v. The detail is set with `textContent`, never as HTML.

```powershell
npm install
npm run dev          # .env unchanged; optional release build: npm run build
curl.exe -sS -H "Authorization: Bearer $env:MAGNETO_API_TOKEN" http://192.168.68.109:8000/telemetry/mystique/power
```

- Window title, tab title and h1 read `Magneto — v0.51`; normal: all 33 cards as before.
- Stale (Helder, temporary, on the Pi): add `MAGNETO_STALE_TTL_S=5` to `/etc/magneto-api.env` and restart magneto-api. Press **Refresh** right away: the 6 periodic cards show amber `…stale: retained value, age unknown (ttl 5 s)`, the same text as the curl (HTTP 504). Refreshing over the next minute alternates between values and amber `…stale: last update N s ago (ttl 5 s)`. The other 27 cards do not change. Then **remove the line** and restart again: all values return after about 10 s.

## Out of scope (v0.51)

API / web / contract / MQTT / firmware / HA changes; the other 27 cards, including removing the reason phrase from health / status / door / manual / auto / cmd-230v; layout, window size, groups, order; showing the last value next to the stale text; auto-refresh; `tauri.conf.json` beyond the window title; capabilities; versions (still 0.15.0); dependencies, lockfiles; bot install on Windows or touching the Pi.

## Ready-when (v0.49)

**Strict Sabretooth status.** The Sabretooth status card now accepts only the values frozen at `asteroid-m@44702c4` `contracts/mqtt.md` L11: `qe/asteroid-m/sabretooth/status` `online` \| `offline` (retain yes, QoS 1, birth `online`, LWT `offline`). Rust (`fetch_sabretooth_status`) rejects anything else with `invalid status payload`, the same filter as Apocalypse status and the v0.46 Sentinel cards. `main.js` colours the card like web v0.48 @ `2661d3d` (`app/page.tsx` L245: online `#6ee7a8`, otherwise `#f0a8a8`) using the existing classes, so there is no CSS change. Before v0.49 the card accepted any string and was always green, including `offline`. magneto-api v0.41 @ `20ce21c` already drops other payloads at intake (`app/mqtt_cache.py` L475 strip, L485–L489 filter), so the Rust check is defence in depth. Window title, tab title and h1 read `Magneto — v0.49`; the subtitle cites web v0.48 @2661d3d and desktop v0.49. The other 32 cards, layout, Refresh and window size are unchanged.

| API answer | Shown | Class / colour |
| --- | --- | --- |
| `{"status":"online"}` | `online` | `ok` green `#6ee7a8` |
| `{"status":"offline"}` | `offline` | `off` red `#f0a8a8` (as web; was green) |
| any other value (`ONLINE`, `online `, `""`, `degraded`, …), missing field, `null`, number | `invalid status payload` | `err` red (never green) |
| 503 (nothing cached yet) | `no status yet (FastAPI 503)` (unchanged) | `err` |
| 401 / other HTTP / timeout / connect timeout / refused | unchanged (`unauthorized (check MAGNETO_API_TOKEN)`, `status HTTP …`, `status timeout`, `status connect timeout`, `status fetch failed: …`) | `err` |

```powershell
npm install
npm run dev          # .env unchanged
curl.exe -sS -H "Authorization: Bearer $env:MAGNETO_API_TOKEN" http://192.168.68.109:8000/telemetry/sabretooth/status
# Web v0.48 side by side: npm run dev in magneto-web → http://localhost:3000
```

- Window title, tab title and h1 read `Magneto — v0.49`.
- The Sabretooth status card shows `online` in green, equal to the curl and the web v0.48 card.
- **Optional, only if Helder chooses:** power Sabretooth off, wait for the broker's LWT (`offline`, about 1.5× the MQTT keepalive), press **Refresh** → the card shows `offline` in red, equal to the curl and web; power it back on, Refresh → `online` green.
- An invalid value **cannot be shown on Windows**: the API ignores anything but `online` / `offline` at intake, so it never reaches the desktop. It is covered by the box checks only.
- Regression: the other 32 cards, layout, groups, Refresh and window size are unchanged.

## Out of scope (v0.49)

API / web / contract / MQTT / firmware / HA changes; layout, window size, groups, order; CSS; other cards; aligning the status error texts with web (`no status yet (FastAPI 503)` vs web `no sabretooth status yet (FastAPI 503)`; `status HTTP 500 Internal Server Error` vs web `status HTTP 500`); `tauri.conf.json` beyond the window title; capabilities; versions (still 0.15.0); dependencies, lockfiles; auto-refresh; staleness TTL; bot install on Windows or touching the Pi.

## Ready-when (v0.47)

**Bounded fetches + parallel card loads.** All 33 Rust fetches now use one shared reqwest client (built once in a `std::sync::OnceLock`) with **3 s connect timeout, 5 s total timeout** and a 4 s pool idle timeout. The API is LAN-only and answers from its cache in milliseconds; 3 s still covers ARP, Wi-Fi wake-up and one retried SYN, and 5 s is the worst case for any card. The pool idle timeout is below uvicorn's default 5 s keep-alive, so a pooled connection is never reused after the server closed it. `main.js` now starts all 33 `invoke`s at once (each existing try/catch block wrapped unchanged in its own async function, then `Promise.allSettled`), so one slow card no longer holds up the others; Tauri already runs async commands concurrently. Rendering, card text, classes, layout and the window size are unchanged. Window title, tab title and h1 read `Magneto — v0.47`. No dependency or feature change (`ClientBuilder::connect_timeout` / `timeout` / `pool_idle_timeout` are core reqwest 0.12).

Needs **rustc ≥ 1.70** (`OnceLock`). Helder: please run `rustc --version` on Windows and note it on the PR.

| Situation | Card text | Class |
| --- | --- | --- |
| API connected but no full answer within 5 s (slow response or stalled body) | `<label> timeout`, e.g. `door timeout`, `mystique voltage timeout`, `k3 timeout` | `err` red |
| No TCP connection within 3 s (wrong IP, host off, silent drop) | `<label> connect timeout`, e.g. `door connect timeout` | `err` red |
| Connection refused / ICMP unreachable | unchanged: `<label> fetch failed: error sending request for url (…)` | `err` red |
| 503 / 401 / HTTP / invalid payload / JSON / token not set | unchanged | unchanged |

`<label>` is the command's existing error prefix (`health`, `power`, `status`, `dht`, `door`, `manual`, `auto`, `cmd-230v`, `apocalypse status`, `mystique voltage` / `current` / `frequency` / `energy`, `d1`–`d9`, `kb`, `k1`–`k9`, `id1`). No card can stay on `loading…` longer than about 5 s.

```powershell
npm install
npm run dev          # .env read at startup; restart after every .env edit
```

- Normal `.env`: all 33 cards match the Pi curls exactly as in v0.46; title, tab title and h1 read `Magneto — v0.47`.
- Wrong IP: set `MAGNETO_API_BASE_URL=http://192.0.2.1:8000` (TEST-NET, never answers) and restart → within about 3 s all 33 cards turn red at the same time with `… connect timeout` (if the router answers with ICMP unreachable instead, they show the unchanged `… fetch failed: …`, still red and quick). Press **Refresh** → the same again in about 3 s.
- Refused port: set `MAGNETO_API_BASE_URL=http://192.168.68.109:8001` and restart → all 33 red at once with `… fetch failed: error sending request for url (…)` (a firewall that drops instead of refusing gives `… connect timeout` after 3 s).
- Restore `MAGNETO_API_BASE_URL=http://192.168.68.109:8000`, restart → all 33 cards back to normal.
- The slow single-card case (one route slower than 5 s) is covered by the box checks, not on Windows. No Pi change is needed for any of these steps.

## Out of scope (v0.47)

API / web / contract / MQTT / firmware / HA changes; layout, window size, groups, order; card states, texts and classes other than the two new timeout texts; `tauri.conf.json` beyond the window title; capabilities, CSP; `Cargo.toml` / `package.json` (versions still 0.15.0), dependencies, lockfiles; retries; timeouts configurable through `.env`; disabling Refresh while a load runs (a late result from an earlier load can still overwrite a newer one, at most 5 s later, as before); aligning the error texts (`door HTTP 500 Internal Server Error` vs `k1 HTTP 500`; `cmd-230v` vs `cmd_230v`); auto-refresh; staleness TTL; bot install on Windows or touching the Pi.

## Ready-when (v0.46)

**Strict v0.21 Sentinel cards.** Sentinel door / manual / auto / cmd_230v now accept only the values frozen at `asteroid-m@44702c4` `contracts/mqtt.md` L114–L117 (Rust rejects anything else with `invalid <leaf> payload`, as the k1–k9 cards and web do) and get a colour per value, matching web v0.44 @ `bf1b42b`. Previously they were always green and accepted any string. Window title, tab title and h1 read `Magneto — v0.46`. Everything else (other 29 cards, layout, groups, Refresh, window size) is unchanged.

| Card (JSON key) | Value | Shown | Class / colour |
| --- | --- | --- | --- |
| Sentinel door (`door`) | `CLOSED` | `CLOSED` | `ok` green `#6ee7a8` |
| Sentinel door | `OPEN` | `OPEN` | `warn` amber `#f0d78c` (as web) |
| Sentinel manual (`manual`) | `ON` / `OFF` | same | `ok` green / `off` red `#f0a8a8` |
| Sentinel auto (`auto`) | `ON` / `OFF` | same | `ok` green / `off` red |
| Sentinel cmd_230v (`cmd_230v`) | `ON` / `OFF` | same | `ok` green / `off` red |
| any of the four | any other value / missing key | `invalid door payload` / `invalid manual payload` / `invalid auto payload` / `invalid cmd_230v payload` | `err` red (never green) |

Other errors are unchanged: 503 `no sentinel <leaf> yet (FastAPI 503)` (cmd uses `cmd-230v`), 401 `unauthorized (check MAGNETO_API_TOKEN)`, `<leaf> HTTP <status>`, `<leaf> JSON: …`, `MAGNETO_API_TOKEN is not set`, `<leaf> fetch failed: …`. magneto-api v0.41 @ `20ce21c` already drops other payloads at intake (`app/mqtt_cache.py` L507–L530), so the Rust check is defence in depth.

**Door polarity note.** The door wording matches the contract (`OPEN` | `CLOSED`, L114). The sense follows the firmware: `sabretooth@56c4e62` bench invert (#12, `3d55829` / `9d4cfe3`, 21 Sep 2026) publishes asserted (active-LOW) → `OPEN`, released → `CLOSED`. Contract L106 still says "door asserted → `CLOSED`" — pending Teca. The desktop shows exactly what is published.

Pins (chip B 0x21): auto P21 (B3), manual P22 (B4), cmd-230v P23 (B5), door P24 (B6).

```bash
for n in door manual auto cmd-230v; do
  curl -sS -H "Authorization: Bearer $MAGNETO_API_TOKEN" \
    http://192.168.68.109:8000/telemetry/sabretooth/sentinel/$n; echo
done
# Source check on the Pi:
#   mosquitto_sub -h 192.168.68.109 -p 1883 -v -t 'qe/asteroid-m/sabretooth/sentinel/door' -C 1   (and manual, auto, cmd-230v)
#   (add -u "$MQTT_USER" -P "$MQTT_PASSWORD" if the broker needs auth; placeholders)
# Web v0.44 side by side: npm run dev in magneto-web → http://localhost:3000
```

- Window title, tab title and h1 read `Magneto — v0.46`.
- Each of the four cards equals its curl, its `mosquitto_sub` payload and the web v0.44 card: door `CLOSED` green / `OPEN` amber; manual / auto / cmd_230v `ON` green / `OFF` red.
- Optional flips, only where safe: open / close the door (P24) → **Refresh** → amber ↔ green; manual (P22) / auto (P21) only if harmless.
- **cmd_230v (P23) is observe-only: do NOT toggle it for this test** (it may be tied to mains). Just check the card equals the curl.
- Unexpected-value test: not done on Windows (the API drops bad payloads; covered by the box checks).
- 401: wrong token in `.env` + restart `npm run dev` → all 32 bearer cards show `unauthorized (check MAGNETO_API_TOKEN)`, health stays `ok`; restore it.
- Regression: the other 29 cards, layout, groups, Refresh and window size are unchanged.

## Out of scope (v0.46)

API / web / contract / MQTT / firmware / HA changes; door polarity (contract L106 vs firmware — Teca); layout, window size, groups, order; `tauri.conf.json` beyond the window title; capabilities; other cards (incl. Sabretooth status, which still has no `online`\|`offline` filter); physical meaning of manual / auto / cmd-230v; aligning the v0.21 error texts (`door HTTP 500 Internal Server Error` vs `k1 HTTP 500`; `cmd-230v` vs `cmd_230v`); versions (still 0.15.0); dependencies, lockfiles; reqwest timeout; auto-refresh; staleness TTL; bot install on Windows or touching the Pi.

## Ready-when (v0.45)

**Layout only.** Bigger window plus the same five-group grid as web v0.44 @ `bf1b42b`; Refresh moves to a sticky toolbar at the top. Data, Rust commands, handlers (`lib.rs`), `main.js`, capabilities, card text, classes and colours (incl. the v0.21 cards) are unchanged; every card `<section>` is byte-identical to v0.43 @ `9cde0fc`.

| `tauri.conf.json` window | Value |
| --- | --- |
| `title` | `Magneto — v0.45` (was `Magneto — v0.15 hello`) |
| `width` × `height` | 1080 × 640 (was 480 × 440) |
| `minWidth` × `minHeight` | 480 × 440 |
| `resizable` / `center` | `true` / `true` |

Sizes are logical pixels; the CSS breakpoints measure the webview width in the same units.

| Webview width | Columns per group | Reached on 1920×1080 at |
| --- | --- | --- |
| 480–639 (min) | 1 | all scalings |
| 640–1023 | 2 | all scalings |
| 1024–1439 (default 1080) | 3 | all scalings (150 % maximised = 1280) |
| 1440–1919 | 4 | 100 % / 125 % (125 % maximised = 1536) |
| ≥ 1920 | 6 | 100 % maximised / fullscreen |

| Group | Cards (unchanged order) |
| --- | --- |
| Health | #1 FastAPI /health |
| Mystique | #2 power, #3 voltage, #4 current, #5 frequency, #6 energy |
| Sabretooth | #7 status, #8 DHT |
| Sentinel | #9 door, #10 manual, #11 auto, #12 cmd_230v, #13–#21 d1 … d9, #22 kb, #23–#31 k1 … k9, #32 id1 |
| Apocalypse | #33 Apocalypse status |

Prior evidence: Helder v0.41 Pi prove, 1 Oct 2026 (incl. ID1 P25 flip); Helder v0.43 desktop and v0.44 web Windows proves (33 cards). v0.45 changes layout only.

```powershell
git pull
npm install
npm run dev          # .env unchanged; or npm run build + NSIS installer
# Web v0.44 side by side: npm run dev in magneto-web → http://localhost:3000
```

- Window opens centred at ~1080×640 with title `Magneto — v0.45` (taskbar too), 3 columns.
- Drag smaller → it stops at 480×440 (1 column).
- Resize → columns step 1 → 2 → 3 → 4 (maximised at 125 % / 100 %) → 6 (maximised at 100 % on 1920 px); no overlap, no horizontal scroll.
- Scroll to the bottom → **Refresh** stays visible at the top; clicking it updates the cards.
- Five group titles, 33 cards in order; h1 `Magneto — v0.45`; every card equals web v0.44 and the Pi curls.
- 401: wrong token in `.env` + restart `npm run dev` → all 32 bearer cards show `unauthorized (check MAGNETO_API_TOKEN)`, health stays `ok`; restore it.
- Regression: every prior card is unchanged, incl. the v0.21 door / manual / auto / cmd_230v cards (still green text; strict from v0.46).

## Out of scope (v0.45)

Data, Rust commands, handlers, `lib.rs`, `main.js`; API / web / MQTT / contract / HA / firmware changes; card text, states, colours or labels; the v0.21 cards; reordering; capabilities (still `core:default`, window label still the default `main`), CSP, icons, bundle; `Cargo.toml` / `package.json` / `tauri.conf.json` `version` (still 0.15.0); dependencies, lockfiles; reqwest timeout; auto-refresh; staleness TTL; remembering window size or position; themes; bot install on Windows or touching the Pi. Kept as-is: group titles are `<div>`s with `aria-label` (exactly 33 `<h2>`); `main.js` invoke order vs DOM order; capability description still says "hello".

## Ready-when (v0.43)

Helder on Windows — the **Sentinel k5 / k6 / k7 / k8 / k9 / id1** cards (right after Sentinel k4, before Apocalypse status, matching web v0.42 `73cecda`; 33 cards total) match the Pi curls, `mosquitto_sub` and the web v0.42 cards. The leaves are frozen at `asteroid-m@44702c4` `contracts/mqtt.md` L112 `qe/asteroid-m/sabretooth/sentinel/k1 … k9` and L113 `qe/asteroid-m/sabretooth/sentinel/id1` (pub only, `ON`\|`OFF`, retain yes, QoS 1). The producer is `sabretooth@56c4e62` (live16, `ENABLE_SENTINEL=1`). The routes are served by magneto-api v0.41 @ `20ce21c`. Labels are neutral because the contract does not say what K5–K9 / ID1 physically are. With v0.43 every Sentinel leaf in the freeze has a desktop card.

k5–k9 and id1 bench-proven by Helder 21 Sep 2026 on live16 (P10–P25 matched silk; chip B silk P18–P25 per sabretooth `6556a1e`; sabretooth#11 `ac73420`, #12 `9d4cfe3`) and Helder v0.41 Pi prove, 1 Oct 2026 (incl. ID1 P25 flip); served by the API from v0.41, web from v0.42, desktop from v0.43.

| Card | PCF8575 pin (all moved by `ac73420`) |
| --- | --- |
| Sentinel k5 | chip A 0x20 P11 (A9) |
| Sentinel k6 | chip A 0x20 P10 (A8) |
| Sentinel k7 | chip B 0x21 P18 (B0) |
| Sentinel k8 | chip B 0x21 P19 (B1) |
| Sentinel k9 | chip B 0x21 P20 (B2) |
| Sentinel id1 | chip B 0x21 P25 (B7) |

Inputs are active-LOW (asserted → `ON`). The chip B cards (k7, k8, k9, id1) show `no sentinel <leaf> yet (FastAPI 503)` if 0x21 is absent (firmware soft-fail).

**Compile check:** the full Tauri compile check for v0.43 is Helder's Windows build (`npm run dev` / NSIS). The bot box lacks the GTK / WebKit libs, so on the box only the command code was compiled and tested standalone (no Tauri macros), plus a wiring count and a stubbed-`invoke` render check.

```powershell
git pull
npm install
npm run dev          # .env unchanged (read at startup); or npm run build + run the NSIS installer
```

```bash
# Git Bash, or curl.exe in PowerShell:
for n in k5 k6 k7 k8 k9 id1; do
  curl -sS -H "Authorization: Bearer $MAGNETO_API_TOKEN" \
    http://192.168.68.109:8000/telemetry/sabretooth/sentinel/$n; echo
done
# Source check on the Pi:
#   mosquitto_sub -h 192.168.68.109 -p 1883 -v -t 'qe/asteroid-m/sabretooth/sentinel/k5' -C 1   (and k6 … k9, id1)
#   (add -u "$MQTT_USER" -P "$MQTT_PASSWORD" if the broker needs auth; placeholders)
# Web v0.42 side by side: npm run dev in magneto-web → http://localhost:3000
```

Rust commands (last in `generate_handler!`, after k4; 33 entries): `fetch_sabretooth_sentinel_k5` → `SentinelK5Ok { k5 }` … `fetch_sabretooth_sentinel_k9` → `SentinelK9Ok { k9 }`, and `fetch_sabretooth_sentinel_id1` → `SentinelId1Ok { id1 }`. Each is a copy of the k4 command; card states are the same as k1–k4:

| Case | Card shows (k5; k6–k9 same with the name changed) | Sentinel id1 |
| --- | --- | --- |
| before the first fetch | `loading…` (red, class `err`) | same |
| 200 `ON` | `ON` (green, class `ok`) | same |
| 200 `OFF` | `OFF` (red, class `off`) | same |
| 503 | `no sentinel k5 yet (FastAPI 503)` | `no sentinel id1 yet (FastAPI 503)` |
| 401 | `unauthorized (check MAGNETO_API_TOKEN)` | same |
| other HTTP (incl. 500 if the Pi's token is unset) | `k5 HTTP <n>` (numeric only) | `id1 HTTP <n>` |
| not exactly `ON`/`OFF`, missing, non-string | `invalid k5 payload` | `invalid id1 payload` |
| non-JSON body | `k5 JSON: <e>` | `id1 JSON: <e>` |
| token missing / blank | `MAGNETO_API_TOKEN is not set` | same |
| API unreachable | `k5 fetch failed: <e>` | `id1 fetch failed: <e>` |

Errors use class `err` (red). One failing card never blocks the others.

- 33 cards, in this order: FastAPI /health, Mystique power / voltage / current / frequency / energy, Sabretooth status, Sabretooth DHT, Sentinel door / manual / auto / cmd_230v, Sentinel d1 … d9, Sentinel kb (#22), Sentinel k1 … k4 (#23–#26), **Sentinel k5 (#27)**, **Sentinel k6 (#28)**, **Sentinel k7 (#29)**, **Sentinel k8 (#30)**, **Sentinel k9 (#31)**, **Sentinel id1 (#32)**, Apocalypse status (#33, last); Refresh at the bottom.
- Title and h1 read `Magneto — v0.43`; the subtitle cites api v0.41 @20ce21c and web v0.42 @73cecda.
- Each new card equals its curl, its `mosquitto_sub` payload and the web v0.42 card (text and colour).
- Optional one-at-a-time flips: K5 (P11), K6 (P10), K7 (P18), K8 (P19), K9 (P20), ID1 (P25), clicking **Refresh** (scroll to the bottom) after each → only that card flips on desktop, web, curl and `mosquitto_sub`.
- Wrong token: put a wrong `MAGNETO_API_TOKEN` in `.env` and **restart** `npm run dev` → all 32 bearer cards show `unauthorized (check MAGNETO_API_TOKEN)`, health stays `ok`; restore the token.
- Regression: the 27 existing cards are unchanged, including the v0.21 Sentinel cards (door / manual / auto / cmd_230v), which still show every value green and accept any string (strict from v0.46).

## Ready-when (v0.40)

Helder on Windows — the **Sentinel k1 / k2 / k3 / k4** cards (right after Sentinel kb, before Apocalypse status, matching web v0.39 `b861de8`; 27 cards total) match the Pi curls, `mosquitto_sub` and the web v0.39 cards. The leaves are frozen at `asteroid-m@44702c4` under the `qe/asteroid-m/sabretooth/sentinel/k1 … k9` row (pub only, `ON`\|`OFF`, retain yes, QoS 1). The producer is `sabretooth@56c4e62` (live16, `ENABLE_SENTINEL=1`). The routes are served by magneto-api v0.38 @ `878df87`. Labels are neutral because the contract does not say what K1–K4 physically are.

k1–k4 bench-proven by Helder 21 Sep 2026 on live16 (P10–P25 matched silk; sabretooth#11 `ac73420`, #12 `9d4cfe3`); served by the API from v0.38, web from v0.39, desktop from v0.40.

| Card | PCF8575 chip A 0x20 pin (remapped by `ac73420`) |
| --- | --- |
| Sentinel k1 | P15 (A13) |
| Sentinel k2 | P14 (A12) |
| Sentinel k3 | P13 (A11) |
| Sentinel k4 | P12 (A10) |

Inputs are active-LOW (asserted → `ON`).

**Compile check:** the full Tauri compile check for v0.40 is Helder's Windows build (`npm run dev` / NSIS). The bot box lacks the GTK / WebKit libs, so on the box only the command code was compiled and tested standalone (no Tauri macros), plus a wiring count and a stubbed-`invoke` render check.

```powershell
git pull
npm install
npm run dev          # .env unchanged (read at startup); or npm run build + run the NSIS installer
```

```bash
# Git Bash, or curl.exe in PowerShell:
for n in k1 k2 k3 k4; do
  curl -sS -H "Authorization: Bearer $MAGNETO_API_TOKEN" \
    http://192.168.68.109:8000/telemetry/sabretooth/sentinel/$n; echo
done
# Source check on the Pi:
#   mosquitto_sub -h 192.168.68.109 -p 1883 -v -t 'qe/asteroid-m/sabretooth/sentinel/k1' -C 1   (and k2, k3, k4)
#   (add -u "$MQTT_USER" -P "$MQTT_PASSWORD" if the broker needs auth; placeholders)
# Web v0.39 side by side: npm run dev in magneto-web → http://localhost:3000
```

Rust commands (last in `generate_handler!`, after kb; 27 entries): `fetch_sabretooth_sentinel_k1` → `SentinelK1Ok { k1 }`, `fetch_sabretooth_sentinel_k2` → `SentinelK2Ok { k2 }`, `fetch_sabretooth_sentinel_k3` → `SentinelK3Ok { k3 }`, `fetch_sabretooth_sentinel_k4` → `SentinelK4Ok { k4 }`. Each is a copy of the d8 / d9 / kb command; card states are the same as d1–d9 / kb:

| Case | Card shows (k1; k2–k4 same with the name changed) |
| --- | --- |
| before the first fetch | `loading…` (red, class `err`) |
| 200 `ON` | `ON` (green, class `ok`) |
| 200 `OFF` | `OFF` (red, class `off`) |
| 503 | `no sentinel k1 yet (FastAPI 503)` |
| 401 | `unauthorized (check MAGNETO_API_TOKEN)` |
| other HTTP | `k1 HTTP <n>` (numeric only) |
| not exactly `ON`/`OFF`, missing, non-string | `invalid k1 payload` |
| non-JSON body | `k1 JSON: <e>` |
| token missing / blank | `MAGNETO_API_TOKEN is not set` |
| API unreachable | `k1 fetch failed: <e>` |

Errors use class `err` (red). One failing card never blocks the others.

- 27 cards, in this order: FastAPI /health, Mystique power / voltage / current / frequency / energy, Sabretooth status, Sabretooth DHT, Sentinel door / manual / auto / cmd_230v, Sentinel d1 … d9 (d8 #20, d9 #21), Sentinel kb (#22), **Sentinel k1 (#23)**, **Sentinel k2 (#24)**, **Sentinel k3 (#25)**, **Sentinel k4 (#26)**, Apocalypse status (#27, last); Refresh at the bottom.
- Title and h1 read `Magneto — v0.40`; the subtitle cites api v0.38 @878df87 and web v0.39 @b861de8.
- Each new card equals its curl, its `mosquitto_sub` payload and the web `Sentinel k1` … `k4` card (text and colour).
- Optional one-at-a-time K flip: assert K1 (P15), then K2 (P14), K3 (P13), K4 (P12) on the panel, clicking **Refresh** (scroll to the bottom) after each → only that card flips on desktop, web, curl and `mosquitto_sub` (re-checks the `ac73420` remap).
- Wrong token: put a wrong `MAGNETO_API_TOKEN` in `.env` and **restart** `npm run dev` → all 26 bearer cards show `unauthorized (check MAGNETO_API_TOKEN)`, health stays `ok`; restore the token.
- Regression: the 23 existing cards are unchanged, including the v0.21 Sentinel cards (door / manual / auto / cmd_230v), which still show every value green and accept any string (strict from v0.46).

## Ready-when (v0.37)

Helder on Windows — the **Sentinel d8 / d9** cards (right after Sentinel d7, before Sentinel kb, matching web v0.36 `d41d4b5`; 23 cards total) match the Pi curls, `mosquitto_sub` and the web v0.36 cards. The leaves are frozen at `asteroid-m@44702c4` under the `qe/asteroid-m/sabretooth/sentinel/d1 … d9` row (pub only, `ON`\|`OFF`, retain yes, QoS 1). The producer is `sabretooth@56c4e62`: d8 = PCF8575 chip A P17 (A15), d9 = chip A P16 (A14), bench-proven by Helder 21 Sep 2026 on live16 (sabretooth#11 `ac73420`, #12 `9d4cfe3`). The routes are served by magneto-api v0.35 @ `9cfda1d`. Labels are neutral because the contract does not say what D8 / D9 physically are.

**Compile check:** the full Tauri compile check for v0.37 is Helder's Windows build (`npm run dev` / NSIS). The bot box lacked the GTK / WebKit libs, so on the box only the command code was compiled and tested standalone (no Tauri macros).

```powershell
git pull
npm install
npm run dev          # .env unchanged (read at startup); or npm run build + run the NSIS installer
```

```bash
# Git Bash, or curl.exe in PowerShell:
for n in d8 d9; do
  curl -sS -H "Authorization: Bearer $MAGNETO_API_TOKEN" \
    http://192.168.68.109:8000/telemetry/sabretooth/sentinel/$n; echo
done
# Source check on the Pi:
#   mosquitto_sub -h 192.168.68.109 -p 1883 -v -t 'qe/asteroid-m/sabretooth/sentinel/d8' -C 1   (and d9)
#   (add -u "$MQTT_USER" -P "$MQTT_PASSWORD" if the broker needs auth; placeholders)
# Web v0.36 side by side: npm run dev in magneto-web → http://localhost:3000
```

Rust commands (in `generate_handler!` after d7, before kb; 23 entries): `fetch_sabretooth_sentinel_d8` → `SentinelD8Ok { d8 }`, `fetch_sabretooth_sentinel_d9` → `SentinelD9Ok { d9 }`. Each is a copy of the v0.34 d7 command; card states are the same as d1–d7 / kb:

| Case | Card shows (d8; d9 same with the name changed) |
| --- | --- |
| before the first fetch | `loading…` (red, class `err`) |
| 200 `ON` | `ON` (green, class `ok`) |
| 200 `OFF` | `OFF` (red, class `off`) |
| 503 | `no sentinel d8 yet (FastAPI 503)` |
| 401 | `unauthorized (check MAGNETO_API_TOKEN)` |
| other HTTP | `d8 HTTP <n>` (numeric only) |
| not exactly `ON`/`OFF`, missing, non-string | `invalid d8 payload` |
| non-JSON body | `d8 JSON: <e>` |
| token missing / blank | `MAGNETO_API_TOKEN is not set` |
| API unreachable | `d8 fetch failed: <e>` |

Errors use class `err` (red). One failing card never blocks the others.

- 23 cards, in this order: FastAPI /health, Mystique power / voltage / current / frequency / energy, Sabretooth status, Sabretooth DHT, Sentinel door / manual / auto / cmd_230v, Sentinel d1 … d7, **Sentinel d8 (#20)**, **Sentinel d9 (#21)**, Sentinel kb, Apocalypse status (last); Refresh at the bottom.
- Title and h1 read `Magneto — v0.37`; the subtitle cites api v0.35 @9cfda1d and web v0.36 @d41d4b5.
- Each new card equals its curl, its `mosquitto_sub` payload and the web `Sentinel d8` / `d9` card (text and colour).
- Optional flip test: change D8 (P17) / D9 (P16) on the panel → click **Refresh** (scroll to the bottom) → desktop, web, curl and `mosquitto_sub` flip together.
- Wrong token: put a wrong `MAGNETO_API_TOKEN` in `.env` and **restart** `npm run dev` → all 22 bearer cards show `unauthorized (check MAGNETO_API_TOKEN)`, health stays `ok`; restore the token.
- Regression: the 21 existing cards are unchanged, including the v0.21 Sentinel cards (door / manual / auto / cmd_230v), which still show every value green and accept any string (strict from v0.46).

## Ready-when (v0.34)

Helder on Windows — the **Sentinel d5 / d6 / d7 / kb** cards (right after Sentinel d4, before Apocalypse; 21 cards total) match the Pi curls and the web v0.33 cards (`08bf665`). The leaves are frozen at `asteroid-m@44702c4`: `d5`–`d7` fall under the `qe/asteroid-m/sabretooth/sentinel/d1 … d9` row, and `kb` has its own row. Both are pub only, `ON`\|`OFF`, retain yes, QoS 1. The producer is `sabretooth@56c4e62` (chip A P05 / P06 / P07 / P04), and the routes are served by magneto-api v0.32 @ `9792ae9`. Labels are neutral because the contract does not say what D5–D7 / KB physically are.

```powershell
git pull
npm install
npm run dev          # .env unchanged (read at startup); or npm run build + run the NSIS installer
```

```bash
# Git Bash, or curl.exe in PowerShell:
for n in d5 d6 d7 kb; do
  curl -sS -H "Authorization: Bearer $MAGNETO_API_TOKEN" \
    http://192.168.68.109:8000/telemetry/sabretooth/sentinel/$n; echo
done
# Web v0.33 side by side: npm run dev in magneto-web → http://localhost:3000
```

Rust commands (last in `generate_handler!`, after d1–d4): `fetch_sabretooth_sentinel_d5` → `SentinelD5Ok { d5 }`, `fetch_sabretooth_sentinel_d6` → `SentinelD6Ok { d6 }`, `fetch_sabretooth_sentinel_d7` → `SentinelD7Ok { d7 }`, `fetch_sabretooth_sentinel_kb` → `SentinelKbOk { kb }`. Each is a copy of the v0.31 d4 command; card states are the same as d1–d4:

| Case | Card shows (d5; d6 / d7 / kb same with the name changed) |
| --- | --- |
| before the first fetch | `loading…` (red, class `err`) |
| 200 `ON` | `ON` (green, class `ok`) |
| 200 `OFF` | `OFF` (red, class `off`) |
| 503 | `no sentinel d5 yet (FastAPI 503)` |
| 401 | `unauthorized (check MAGNETO_API_TOKEN)` |
| other HTTP | `d5 HTTP <n>` (numeric only) |
| not exactly `ON`/`OFF`, missing, non-string | `invalid d5 payload` |
| non-JSON body | `d5 JSON: <e>` |
| token missing / blank | `MAGNETO_API_TOKEN is not set` |
| API unreachable | `d5 fetch failed: <e>` |

Errors use class `err` (red). One failing card never blocks the others.

- Each desktop card equals its curl and the web `Sentinel d5` / `d6` / `d7` / `kb` card (text and colour).
- Optional flip test: change D5 / D6 / D7 / KB on the panel → click **Refresh** (scroll to the bottom) on the desktop and refresh the web page → desktop, web and curl flip together.
- Wrong token: put a wrong `MAGNETO_API_TOKEN` in `.env` and **restart** `npm run dev` → all 20 bearer cards show `unauthorized (check MAGNETO_API_TOKEN)`, health stays `ok`; restore the token.
- Regression: the 17 existing cards still match their Pi curls; 21 cards total, Apocalypse last; title and h1 read `Magneto — v0.34`.
- The v0.21 Sentinel cards (door / manual / auto / cmd_230v) are unchanged: they still show every value green and accept any string (strict from v0.46).

## Ready-when (v0.31)

Helder on Windows — the **Sentinel d1 / d2 / d3 / d4** cards (right after Sentinel cmd_230v, before Apocalypse) match the Pi curls and the web v0.30 cards (`b64463b`). Leaves are frozen at `asteroid-m@44702c4` (`qe/asteroid-m/sabretooth/sentinel/d1 … d9`, pub only, `ON`\|`OFF`, retain yes, QoS 1) and served by magneto-api v0.29 @ `140d5b4`. Labels are neutral because the contract does not say what D1–D4 physically are.

```powershell
git pull
npm install
npm run dev          # .env unchanged (read at startup); or npm run build + run the NSIS installer
```

```bash
# Git Bash, or curl.exe in PowerShell:
for n in d1 d2 d3 d4; do
  curl -sS -H "Authorization: Bearer $MAGNETO_API_TOKEN" \
    http://192.168.68.109:8000/telemetry/sabretooth/sentinel/$n; echo
done
# Web v0.30 side by side: npm run dev in magneto-web → http://localhost:3000
```

Rust commands (last in `generate_handler!`): `fetch_sabretooth_sentinel_d1` → `SentinelD1Ok { d1 }`, `fetch_sabretooth_sentinel_d2` → `SentinelD2Ok { d2 }`, `fetch_sabretooth_sentinel_d3` → `SentinelD3Ok { d3 }`, `fetch_sabretooth_sentinel_d4` → `SentinelD4Ok { d4 }`. Card states match web v0.30, plus the desktop's Rust-only `JSON:` / `fetch failed:` forms:

| Case | Card shows (d1; d2–d4 same with the number changed) |
| --- | --- |
| 200 `ON` | `ON` (green, class `ok`) |
| 200 `OFF` | `OFF` (red, class `off`) |
| 503 | `no sentinel d1 yet (FastAPI 503)` |
| 401 | `unauthorized (check MAGNETO_API_TOKEN)` |
| other HTTP | `d1 HTTP <n>` (numeric only) |
| not exactly `ON`/`OFF`, missing, non-string | `invalid d1 payload` |
| non-JSON body | `d1 JSON: <e>` |
| token missing / blank | `MAGNETO_API_TOKEN is not set` |
| API unreachable | `d1 fetch failed: <e>` |

Errors use class `err` (red). One failing card never blocks the others.

- Each desktop card equals its curl and the web `Sentinel dN` card (text and colour).
- Optional flip test: change one of D1–D4 on the panel → click **Refresh** (scroll to the bottom) on the desktop and refresh the web page → desktop, web and curl flip together. Source check: `mosquitto_sub -h 192.168.68.109 -p 1883 -t 'qe/asteroid-m/sabretooth/sentinel/dN' -C 1 -v` (add `-u "$MQTT_USER" -P "$MQTT_PASSWORD"` if the broker needs auth; placeholders).
- Wrong token: put a wrong `MAGNETO_API_TOKEN` in `.env` and **restart** `npm run dev` → all 16 bearer cards show `unauthorized (check MAGNETO_API_TOKEN)`, health stays `ok`; restore the token.
- Regression: the 13 existing cards still match their Pi curls; 17 cards total, Apocalypse last; title and h1 read `Magneto — v0.31`.
- 503 is only visible briefly after an API restart, before the retained value arrives (covered by the box test).
- The v0.21 Sentinel cards (door / manual / auto / cmd_230v) are unchanged: they still show every value green and accept any string (strict from v0.46). Aligning them to web is a later slice.

## Ready-when (v0.28)

Helder on Windows — the **Mystique voltage / current / frequency / energy** cards (right after Mystique power) match the Pi curls:

```powershell
git pull
copy .env.example .env    # only if .env does not exist yet; fill token
npm install
npm run dev
```

```bash
for p in voltage current frequency energy; do
  curl -sS -H "Authorization: Bearer $MAGNETO_API_TOKEN" \
    http://192.168.68.109:8000/telemetry/mystique/$p; echo; done
```

Rust commands (history: removed in v1.15) (last in `generate_handler!`): `fetch_mystique_voltage` → `VoltageOk { voltage_v }`, `fetch_mystique_current` → `CurrentOk { current_a }`, `fetch_mystique_frequency` → `FrequencyOk { frequency_hz }`, `fetch_mystique_energy` → `EnergyOk { energy_kwh, energy_wh }`. Card states match web v0.27 (`a6fdaef`):

| Case | Card shows (voltage; others alike) |
| --- | --- |
| 200 | `230.10 V` · `1.200 A` · `50.00 Hz` · `6120.800 kWh` (`toFixed` 2 / 3 / 2 / 3; energy shows `energy_kwh`) |
| 503 | `no voltage_v yet (FastAPI 503)` · `no current_a yet (FastAPI 503)` · `no frequency_hz yet (FastAPI 503)` · `no energy_wh yet (FastAPI 503)` |
| 401 | `unauthorized (check MAGNETO_API_TOKEN)` |
| other HTTP | `mystique voltage HTTP <n>` (numeric only) |
| missing / `null` / string / non-finite (energy needs both fields) | `invalid mystique voltage payload` |
| non-JSON body | `mystique voltage JSON: <e>` |
| API unreachable | `mystique voltage fetch failed: <e>` |
| token missing | `MAGNETO_API_TOKEN is not set` |

- Each card equals its curl (readings refresh ~10 s — allow one update).
- Wrong token: put a wrong `MAGNETO_API_TOKEN` in `.env` and **restart** `npm run dev` (`.env` is read at startup) → bearer cards show `unauthorized (check MAGNETO_API_TOKEN)`, health stays `ok`; restore the token.
- API stopped: Helder runs `sudo systemctl stop magneto-api` on the Pi → click **Refresh** → every card shows its `… fetch failed: …` error; start it again → Refresh.
- Regression: the nine existing cards (health, Mystique watts, Sabretooth status + DHT, Sentinel door / manual / auto / cmd_230v, Apocalypse status) still match their Pi curls.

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

## Out of scope (v0.43)

API / contract / MQTT / web / HA / firmware changes; K-contactors; changes to the v0.21 Sentinel cards (door / manual / auto / cmd_230v); window size / layout; icons, `tauri.conf.json` (480×440 window — 33 cards scroll, Refresh at the bottom; window title still v0.15) (window + grid from v0.45), `Cargo.toml` version, `Cargo.lock`, `package.json`, capabilities, `.env.example`, dependencies; reqwest timeout; auto-refresh; staleness TTL; physical label meanings (what K5–K9 / ID1 are is undocumented); telling a chip-B-absent 503 apart from "not yet published"; `main.js` invoke order vs DOM order; bot install on Windows or touching the Pi. Correction to the v0.40 note below: if the Pi's own token is unset the API answers **500** `MAGNETO_API_TOKEN is not configured` (not 503), so cards show `<leaf> HTTP 500`.

## Out of scope (v0.40)

API / contract / MQTT / web / HA / firmware changes; other Sentinel leaves (k5–k9, id1; shown from v0.43), K-contactors; changes to the v0.21 Sentinel cards (door / manual / auto / cmd_230v); window size / layout; icons, `tauri.conf.json` (480×440 window — 27 cards scroll, Refresh at the bottom; window title still v0.15) (window + grid from v0.45), `Cargo.toml` version, `Cargo.lock`, `package.json`, capabilities, `.env.example`, dependencies; reqwest timeout; auto-refresh; staleness TTL; physical label meanings (what K1–K4 drive is undocumented); `main.js` invoke order vs DOM order; API-side `MAGNETO_API_TOKEN is not configured` 503 shown as "no sentinel … yet"; bot install on Windows or touching the Pi.

## Out of scope (v0.37)

API / contract / MQTT / web / HA / firmware changes; other Sentinel leaves (k1–k9, id1; k1–k4 served from v0.40, k5–k9 / id1 shown from v0.43), K-contactors; changes to the v0.21 Sentinel cards (door / manual / auto / cmd_230v); window size / layout; icons, `tauri.conf.json` (480×440 window — 23 cards scroll, Refresh at the bottom; window title still v0.15) (window + grid from v0.45), `Cargo.toml` version, `Cargo.lock`, `package.json`, capabilities, `.env.example`, dependencies; reqwest timeout; auto-refresh; staleness TTL; bot install on Windows or touching the Pi.

## Out of scope (v0.34)

API / contract / MQTT / web / HA / firmware changes; other Sentinel leaves (d8, d9, k1–k9, id1; d8/d9 served from v0.37, k1–k4 from v0.40, k5–k9 / id1 shown from v0.43); changes to the v0.21 Sentinel cards (door / manual / auto / cmd_230v); window size / layout; icons, `tauri.conf.json` (480×440 window — 21 cards scroll, Refresh at the bottom; window title still v0.15) (window + grid from v0.45), `Cargo.toml` version, `package.json`, capabilities, `.env.example`, dependencies; reqwest timeout; auto-refresh; staleness TTL; bot install on Windows or touching the Pi.

## Out of scope (v0.31)

API / contract / MQTT / web / HA / firmware changes; other Sentinel leaves (d5–d9, kb, k1–k9, id1; d5–d9/kb since served, k1–k4 from v0.40, k5–k9 / id1 shown from v0.43); changes to the v0.21 Sentinel cards; icons, `tauri.conf.json` (480×440 window — 17 cards scroll, Refresh at the bottom; window title still v0.15) (window + grid from v0.45), `Cargo.toml`, `package.json`, capabilities, `.env.example`, dependencies; reqwest timeout; auto-refresh; bot install on Windows or touching the Pi. No staleness: the API returns 503 only when nothing is cached.

## Out of scope (v0.28)

API / web / HA / firmware changes, new topics, writes, MQTT in client, bot install on Windows. Sabretooth status card, icons, `tauri.conf.json` (480×440 window — 13 cards scroll) (window + grid from v0.45), `Cargo.toml`, `package.json`, capabilities, `.env.example` unchanged. Kept as-is: no reqwest timeout. Energy card only displays the API's `energy_kwh`; any source-scale issue is fixed outside magneto-desktop.

## Out of scope (v0.25)

API changes, MQTT in client, new topics, writes, web changes, OpenClaw / Frigate / Ollama, bot install on Windows. Sabretooth status card unchanged (not aligned to web in this slice). Kept as-is: no reqwest timeout.

## Out of scope (v0.21)

Other 20 Sentinel leaves, new API routes, MQTT in client, HA, firmware, web changes, Apocalypse, bot Windows install.

## v0.99 — read-only load-shed dry-run line

A grey line, **`Load-shed (dry run) · …`**, now sits directly under the v0.93 Inputs line in the Sentinel group (`#sentinel-loadshed`, `src/loadshed.js`, `window.SentinelLoadshed`). The model and wording are the same as magneto-web v0.99. It reads the existing magneto-api `GET /loadshed/dryrun` (v0.98a) through the new GET-only Rust command `fetch_loadshed_dryrun`.

- **Display only:** no button or toggle, no write, no command path. live16 on Sabretooth is unconfirmed.
- **Polling:** its own 5 s `setTimeout` chain, which matches the API's 5 s events tick. It never runs on the 12 s tick or the Refresh button. It pauses while hidden and fetches once on visible.
- **Rendering:** textContent only; innerHTML is never used.
- **Colours:** greys only.
- **Wording:**
  - `off (MAGNETO_LOADSHED off)`
  - `held: <reason>` (flap_cap is inferred from `raised && sheds_last_hour >= 6`)
  - `ready · nothing would shed`
  - `would shed K3, K5 · by W 3,240 W · 2 this hour`
  - `would restore K5`: shown for 30 s or until the next state change.
- **Connection states:**
  - stale: `· last update N s ago`, from 15 s to 60 s without a reply
  - offline after 60 s
  - 401 / 503 / 500 each have their own wording.
- **Unchanged:** API, package 0.15.0, no new deps.
- **CI:** `scripts/check-loadshed.mjs` (state-to-text, cadence, innerHTML ban, no-command-path grep, no-red) and `cargo test loadshed_result_parse`.

## v1.01 — read-only load-shed dry-run summary line

A grey text line, **`Load-shed summary (dry run) · Today: …`**, sits directly under the v0.99 dry-run line in the Sentinel group (`src/loadshed-summary.js`, `#sentinel-loadshed-summary`). It reads the existing magneto-api `GET /loadshed/dryrun/summary` (v0.100) through the GET-only Rust command `fetch_loadshed_summary`. That command uses the same status mapping as `loadshed_result`, plus 404 → `unavailable (summary needs magneto-api v0.100)`.

The line is display only: rendering is textContent only, there is nothing to press, and there is no command path. The API is unchanged and there are no new deps.

- **Wording:** same as web v1.01.
  - Today: shed/restore counts, the last K and its local time (taken as-is from the API, plus the offset on 23 h / 25 h days), and total held time.
  - Yesterday: shown only when non-empty, with ` (partial)` when coverage is short.
  - Flags: `partial (clock reset)`, `off now`.
- **Tooltip:** per-reason held time, per-K counts and coverage.
- **Cadence:** its own 60 s chain. It is not the 12 s tick, not Refresh and not the 5 s dry-run chain. It pauses while hidden.
- **Transport:**
  - a failed poll keeps the last text up to 180 s;
  - then it shows ` · last update N min ago` (greyed) up to 12 min;
  - then it shows offline.
  - 401, 500, 503 and 404 show at once.
- **Colours:** greys only.
- **CI:** `scripts/check-loadshed-summary.mjs` and `cargo test loadshed_summary_result_parse`.

## v1.03 — "today partly covered" note on the dry-run summary line

Same rule as web v1.03.

- **Flag:** when `today_elapsed_s − clamp(covered_s, 0, elapsed)` is over 300 s, the Today part ends in ` (partial)`.
  - It is left out while `· partial (clock reset)` shows.
  - Yesterday's ` (partial)` is independent.
  - No flag in the first 5 min after midnight, or after a backward clock jump.
  - DST-safe: elapsed comes from the API.
  - While stale, the flag stays frozen at the last reply.
- **Hover:** `covered X of Y`.
- **Older API:** without `today_elapsed_s`, the line renders exactly as v1.01.

Display only, rendered with textContent. No Rust or API change; same own 60 s chain. Checked in CI by `scripts/check-loadshed-summary.mjs` (tests a–l).

## v1.04 — screen-reader axis on the hourly energy bars

The visible `00 06 12 18` axis row under "Today by hour" is now `aria-hidden`. The strip's `role="group"` gets `aria-describedby="energy-hours-axis-desc"`, which points to one `aria-hidden` sr-only span. That sentence is announced once, as the group description, and is not read again as content:

- normal day: `Hour marks 00, 06, 12 and 18; 24 bars, one per hour from 00:00.`
- 28 Mar 2027 (23 h): `…; 23 bars, 01:00 skipped (clocks forward).`
- 25 Oct 2026 (25 h): `…; 25 bars, 01:00 twice (+01:00, then +00:00).`

The sentence is built from the day's hour frame (`axisDescFor`, `src/hours.js`) and written with `textContent` / `setAttribute` only. Marks are still placed by local clock label.

Unchanged and byte-identical to v1.03: the per-bar `title` / `aria-label`, `list` / `listitem`, the group label with peaks, `textAlt`, and the axis positions. Display and accessibility only: no API change, no new timers, and the own 60 s chain is untouched. The week strip is unchanged. Checked in CI by `scripts/check-sr-axis.mjs`.

## v1.05 — screen-reader labels on the week energy strip

- The visible weekday row (`Sat … Fri`) is now `aria-hidden`; each bar already names its weekday and date.
- The group keeps its label and gets `aria-describedby="energy-days-desc"`, pointing to one `aria-hidden` sr-only sentence:
  - `7 days, Sat 10 Oct to Fri 16 Oct; Fri 16 Oct is today, in progress.`
  - On a DST week it adds `; Sun 25 Oct had 25 hours (clocks back).` or `…23 hours (clocks forward).`
- Today is taken from the API flag, not from position.
- Today reads `· today · 3.2 kWh so far`; DST bars read `(clocks back)` / `(clocks forward)`. Other bars are unchanged.
- Top days (Benje): screen readers hear `Mon 12 Oct`. The ISO text node stays byte-identical but is `aria-hidden`.
- The error path removes `aria-describedby` (with `role` and `aria-label`) from the reused host.
- `textContent` / `setAttribute` only; the 300 s days chain and `main.js` are unchanged. Checked by `scripts/check-sr-week.mjs`.

## v1.07 — Sentinel inputs line uses one batch request

The `fetch_sentinel_inputs` command now makes one request per 5 s tick, `GET /telemetry/sabretooth/sentinel/inputs` (magneto-api 0.102.0 / v1.06), instead of 12. It returns the same result as before, and the line looks the same.

- **401** → "inputs unavailable". A network error or bad JSON also gives "inputs unavailable", with no fallback.
- **404** (the API is older than 0.102.0) → falls back to the v0.93 12-call path, kept verbatim as `fetch_sentinel_inputs_fanout`. The 404 is remembered for 60 s (same idea as v1.01's `notfound` precedent).
- **Any other status** (5xx, proxy 504) → looks exactly as if all 12 calls had returned that status.
- `main.js` and `src/inputs.js` are unchanged; the line is written with `textContent` only. Not tied to the 12 s tick. Checked by `cargo test --locked inputs_batch` (5 tests, including an end-to-end test against a local fake API with goldens recorded on main bd6bc88) and `scripts/check-inputs-batch.mjs`.

## v1.08 — inputs line: no 12-call fallback

The v1.07 compatibility path is gone. `fetch_sentinel_inputs` always makes exactly one `GET /telemetry/sabretooth/sentinel/inputs` per 5 s tick. `fetch_sentinel_inputs_fanout`, the 60 s 404 memo and `InputsBatch::Fallback` are removed. Helder's v1.06 Pi proof showed the Pi serving magneto-api 0.102.0.

- **404** → plain "inputs unavailable", the same as 401, a network error or bad JSON.
- Every other state renders exactly as on main b14d9b0.
- I07 and P504 are fake-only states, kept as golden checks.
- Checked by `cargo test --locked inputs_batch` (5 tests; `inputs_parse` stays at 4) and `scripts/check-inputs-batch.mjs`.

## v1.09 — bar tooltips read once

Each bar on the hourly and weekly energy strips had both `bar.title` and an `aria-label` with the same tooltip text, so it was announced as name + description. `renderStrip` in `src/hours.js` and `src/days.js` now sets only `bar.title`: the hover tooltip is unchanged and it is the accessible name. No bar gets a Tab stop; the strips still write `textContent` only.

- Visible text, every tooltip, the group label and its description are byte-identical to main 0e73c02 (golden `scripts/fixtures/bar-sr-golden.json`).
- Checked in CI by `scripts/check-bar-sr.mjs`.
- Merging waits for Helder's re-listen with Orca: one answer (once / twice / silent).

## v1.11 — Sentinel cards read one snapshot invoke

`load()` now feeds Sabretooth status and the 24 Sentinel cards from one `fetch_sentinel_snapshot` invoke, `GET /telemetry/sabretooth/sentinel/snapshot` (magneto-api 0.103.0), instead of 25 invokes. That makes 13 invokes per render instead of 37. Each card gets exactly the Ok/Err its single-route command gives, so card text and class, the mission strip and the fault ticker are unchanged.

- A `null` reading listed in `link_down` → `L HTTP 504`. A `null` not listed → `no sentinel L yet (FastAPI 503)`. Status keeps `no status yet (FastAPI 503)`.
- A failure of the whole request is labelled per card, as `net_err` does. There is no fallback, also on 404.
- **Accepted, pinned:** on a network error the reqwest text names the snapshot URL instead of the card's own route.
- The 25 single commands stay registered, but the render no longer invokes them. `textContent` only. DHT and `/inputs` are unchanged.
- Checked by `cargo test --locked snapshot_` (6 passed), which compares against the 25 real single commands live, and by `scripts/check-snapshot.mjs`, against a DOM golden recorded on f0e7ef9.

## v1.12 — per-leaf Sentinel commands removed

The 25 single-route Tauri commands (`fetch_sabretooth_status` and `fetch_sabretooth_sentinel_*`) are removed from `lib.rs`, together with their 25 `generate_handler!` entries and their 24 `*Ok` structs. `load()` stopped invoking them in v1.11. The Sabretooth status and Sentinel cards come only from `fetch_sentinel_snapshot`, which is still 13 invokes per render. Nothing visible changes.

- `StatusOk` stays because `fetch_apocalypse_status` still returns it. The offline banner (`fetch_offline_status`, which makes its own status GET) and `/inputs` are unchanged.
- `cargo test --locked snapshot_` still runs 6 tests. The end-to-end test now compares against the frozen `scripts/fixtures/snapshot-results.json` "singles", recorded by f0e7ef9's real commands; there is no `SNAPSHOT_GEN`. Both fixtures are pinned by sha256 in `scripts/check-snapshot.mjs`.

## v1.14 — Mystique cards read one snapshot invoke

`load()` now reads the five Mystique cards (power, voltage, current, frequency, energy) from one command, `fetch_mystique_snapshot` → `GET /telemetry/mystique/snapshot` (magneto-api 0.104.0), instead of five. Invokes per render: 9 instead of 13.

- Every card, the €/h line, the Mystique strip light, the fault ticker, the peak / sparkline muting and the near-limit inputs are what the five single commands gave. `stale[leaf]` is the route's own 504 text; a `null` leaf in neither list is `no <leaf> yet (FastAPI 503)`.
- Accepted changes: V1 the link-down text is `<leaf> stale: mqtt link down N s`, without `(grace G s)`; V2 a transport error names the snapshot URL (as in v1.11).
- A failure of the whole request → every card shows what its own command would have shown. There is no per-leaf fallback.
- `fetch_mystique_power / voltage / current / frequency / energy` were left registered but uninvoked here; they are removed in v1.15. No new timer or listener.
- Checked by `cargo test --locked mystique_snap_` (real snapshot vs real single commands, M01–M14) and `scripts/check-mystique-snapshot.mjs` (real `main.js`, DOM golden recorded on 567a95a).

## v1.15 — the five per-reading Mystique commands removed

`fetch_mystique_power / voltage / current / frequency / energy` (not invoked since v1.14) and their `PowerOk / VoltageOk / CurrentOk / FrequencyOk / EnergyOk` structs are deleted from `src-tauri/src/lib.rs` and from `generate_handler!`. Screens and invokes are unchanged (9 per render, one `fetch_mystique_snapshot`); only the titles read v1.15.

- Stays: `stale_text`, `net_err` and every other command (`fetch_mystique_power_history`, energy today / hours / days, peak, bill-check, ingest, `fetch_offline_status`); near-limit is still computed in `load()`.
- `cargo test --locked mystique_snap_` (5 tests) and `scripts/check-mystique-snapshot.mjs` compare the snapshot with the single-command results frozen in `scripts/fixtures/mystique-results.json` (recorded live by v1.14 on 567a95a, sha-pinned), and pin that the five commands and structs are gone.
