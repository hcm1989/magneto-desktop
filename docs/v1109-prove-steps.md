# v1.109 Windows prove steps

Helder runs these on Windows himself. There is no live stage required: magneto-api 0.127.0 already serves `GET /telemetry/mystique/energy/daily/cost?days=N`. The loopback fake is `scripts/fake-magneto-api-v1109.mjs` on `127.0.0.1:8765`. The only token is the dummy `dummy-v1109-not-a-token`. The dev server is `127.0.0.1:1430`. Shots stay in `%USERPROFILE%\Pictures\magneto-v1109\` and are never committed (hashes only).

The PowerShell 5.1 blocks are not in this commit. They are written separately, after this slice, and are not part of this pull request. This file is the operator list.

The prove runs in the main clone, not in a detached worktree.

Upstream: `GET /telemetry/mystique/energy/daily/cost?days=N` (magneto-api 0.127.0). Auth is Bearer at `api:app/main.py:604-634`. Query `days` default 31, range 1..399. The 503 order is `timezone unavailable` before `no energy snapshots yet`. Builder: `api:app/energy_daily_cost.py:1-115`. CSP `connect-src: ipc: http://ipc.localhost` stays frozen.

## Rules

PowerShell 5.1 Desktop only. Every port check is the three-state guard (listen / free / error) on 3000, 3001, 1430 and 8765, and stops if `Get-NetTCPConnection` is missing. `.env*` names are only tested for presence, never opened. STOP if any ancestor directory above the worktree contains `.env` (dotenvy walks parents). Token-unset cases set `MAGNETO_API_TOKEN=""` (empty string, never delete or unset the variable). The base URL must be exactly `http://127.0.0.1:8765`; any RFC1918 LAN IPv4 prefixes are a stop. Never F5 or Ctrl+R; an app restart is the reload. No `&&` / `||`, no `?.`, no `??`, no ternary. Version is 0.21.0.

## Stages

| Stage | Does |
|---|---|
| D0 | Read-only preflight. A Process-scope variable from this list stops the block before any git, node, cargo or npm call: the 14 fixed names `MAGNETO_API_BASE_URL`, `MAGNETO_API_TOKEN`, `MAGNETO_TZ`, `FAKE_MODE`, `NODE_OPTIONS`, `GIT_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE`, `GIT_COMMON_DIR`, `GIT_OBJECT_DIRECTORY`, `GIT_ALTERNATE_OBJECT_DIRECTORIES`, `GIT_CEILING_DIRECTORIES`, `GIT_CONFIG_PARAMETERS`, `GIT_CONFIG_COUNT`, and any other name that matches `MAGNETO_*` or `GIT_CONFIG*`. Other `GIT_*` names (for example `GIT_SSH`, `GIT_ASKPASS`) are not stops. User and Machine scope are only named, never changed. Walk ancestors of the worktree and STOP if `.env` exists. |
| D1 | `git fetch origin refs/heads/feat/v1109-desktop-energy-daily-cost`. `FETCH_HEAD` must equal the pinned head sha that is written into the block. Then `git checkout --detach` that sha. The clone stays detached for the whole prove. Record the Cargo.lock sha. |
| D2 | `npm.cmd install --no-package-lock --ignore-scripts --no-audit --no-fund`. Stop if `package-lock.json` appears. Cargo.lock unchanged. |
| D3 | `node --check src/main.js`, `check-daily-cost` plain and with `TZ=America/Los_Angeles`, `check-title-version`, `check-csp`, `check-no-raw-html`, and `cargo test --locked daily_cost_tests -- --test-threads=1` (6 passed). Cargo.lock unchanged. |
| D4 | The fake (`FAKE_MODE`) plus `npm.cmd run tauri dev` with `MAGNETO_API_BASE_URL=http://127.0.0.1:8765` and the dummy token, both set only for that window's children. Record PID and StartTime. |
| D4M | Restart only the fake with the next mode of a fixed list (after D4's ok): `partial`, `pending`, `zero`, `decreased`, `401`, `404`, `wait`, `tz`, `slow`; one mode per run, a new window each time. Then a token-unset run with `MAGNETO_API_TOKEN=""` (empty string, never unset). |
| Shots | S01 default 31d (`ok`) with pt-PT EUR and `no VAT` sub-line, S02 7d (`ok7`), S03 90d, S04 399d, S05 custom 1..399 Apply, S06 partial badge (`partial`), S07 pending dash (`pending`) plus vacuously true note, S08 zero-kwh (`0,00` euro energy + daily power), S09 unknown decreased (`decreased`), S10 401 wipe, S11 404 old API, S12 503 wait, S13 503 tz, S14 token_unset with `MAGNETO_API_TOKEN=""`. Confirm measured `0,00` euro vs dash, `(partial)` only on `partial` rows, `(Lisbon)` clocks. |
| D5 | Stop only the recorded PIDs whose StartTime still matches, plus descendants found by parent id. Then the port table. Confirm 0 listeners left on 8765. |
| D6 | The same environment gate, then `git status`. Local `.env`, `.idea/`, nested `magneto-desktop/`, `package-lock.json`, and `src-tauri/Cargo.lock.bak` stay untouched. |

Fake modes: `ok`, `ok7`, `pending`, `partial`, `missing`, `decreased`, `dst-spring`, `dst-fall`, `young`, `zero`, `wait`, `tz`, `401`, `404`, `422`, `500`, `502`, `503`, `badjson`, `badshape`, `schema2`, `slow`, `stall`.

Version is 0.21.0. The app title, h1 and window title read `Magneto — v0.21.0`.
