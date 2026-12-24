# v1.118 Windows prove steps

Helder runs these on Windows himself. There is no live stage required: magneto-api 0.129.0 already serves `GET /telemetry/sabretooth/led/mode`. The loopback fake is `scripts/fake-magneto-api-v1118.mjs` on `127.0.0.1:8765`. The only token is the dummy `dummy-v1118-not-a-token`. Shots stay in `%USERPROFILE%\Pictures\magneto-v1118\` and are never committed (hashes only).

The prove runs in the main clone, not in a detached worktree.

Path: `D:\JetBrains\RiderProjects\magneto-desktop`. PowerShell 5.1 Desktop only. Each pasted block is wrapped in `. { ... }` so a STOP exits only the block. No `&&` / `||`. Native curl calls use `curl.exe`.

Upstream: `GET /telemetry/sabretooth/led/mode` (magneto-api 0.129.0). Auth is Bearer. GET only. Always 200 when authorized. CSP `connect-src: ipc: http://ipc.localhost` stays frozen.

## Rules

PowerShell 5.1 Desktop only. `.env*` names are only tested for presence, never opened. STOP if any ancestor directory above the checkout contains `.env` (dotenvy walks parents). Token-unset cases set `MAGNETO_API_TOKEN=""` (empty string, never delete or unset the variable). The base URL for scenario runs is exactly `http://127.0.0.1:8765`. Version is 0.23.0.

Install with `npm install` (the repo has no `package-lock.json`, so `npm ci` fails). There is no `npm start` script: use `npm run dev` (`tauri dev`). Do not add a lock file or a `start` script.

## Stages

| Stage | Does |
|---|---|
| D0 | Read-only preflight. STOP if any ancestor folder above the checkout contains `.env`. STOP if `MAGNETO_API_BASE_URL` is not the intended target; loopback fake `http://127.0.0.1:8765` for scenario runs. |
| D1 | `git pull` on `main`. Confirm `HEAD` is the merged v1.118 commit and version `0.23.0`. |
| D2 | `npm install`. Stop if `package-lock.json` appears. |
| D3 | `node --check src/main.js`, `node scripts/check-led-mode.mjs` plain and with `TZ=America/Los_Angeles`, `cargo test --locked led_mode_tests -- --test-threads=1` (8 passed). |
| D4 | `node scripts/fake-magneto-api-v1118.mjs` with `FAKE_MODE` cycling F1-F8 plus `401`, `403`, `404`, `500`, `badjson`, `slow`. Start the app with `npm run dev`. Dummy token only. Token-unset run sets `MAGNETO_API_TOKEN=""` (never unset). |
| D5 | Confirm the card sits in Sabretooth after DHT history and before Relays; exactly two rows; no controls; refresh cadence about 30 s, paused when minimized. |
| D6 | Optional live read: point at the live Pi magneto-api 0.129.0 and compare badges with the Home Assistant select states by reading only. If an HTTP probe of the API is wanted, use `curl.exe -sS -i` with the bearer header supplied from the environment without printing it. |
| Shots | One screenshot per scenario. Open every screenshot and build a contact sheet before reporting. |
| D7 | Stop only processes started by the prove, by recorded PID + StartTime. Zero live Pi, broker or HA writes throughout. |

Fake modes: `f1`, `f2`, `f3`, `f4`, `f5`, `f6`, `f7`, `f8`, `401`, `403`, `404`, `500`, `badjson`, `slow`.

Version is 0.23.0. The app title, h1 and window title read `Magneto — v0.23.0`.
