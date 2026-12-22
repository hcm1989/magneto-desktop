# v1.106 Windows prove steps

Helder runs these on Windows himself. There is no live stage required: magneto-api 0.126.0 already serves `GET /telemetry/mystique/energy/daily?days=N`. The loopback fake is `scripts/fake-magneto-api-v1106.mjs` on `127.0.0.1:8765`. The only token is the dummy `dummy-v1106-not-a-token`. The dev server is `127.0.0.1:1430`. Shots stay in `%USERPROFILE%\Pictures\magneto-v1106\` and are never committed (hashes only).

The PowerShell 5.1 blocks are not in this commit. They are written separately, after this slice, and are not part of this pull request. This file is the operator list.

The prove runs in the main clone, not in a detached worktree.

Upstream: `GET /telemetry/mystique/energy/daily?days=N` (magneto-api 0.126.0). Auth is `Depends(require_bearer_token)` at `api:app/main.py:606`. Query `days` default 31, range 1..399 at `api:app/main.py:605`. The 503 order is `timezone unavailable` before `no energy snapshots yet` at `api:app/main.py:619-630`. Builder: `api:app/energy_daily.py:1-109`. Yesterday pending when today's midnight snapshot is absent: `api:app/energy_daily.py:41-42`. CSP `connect-src: ipc: http://ipc.localhost` stays on `src-tauri/tauri.conf.json:30`.

## Rules

PowerShell 5.1 Desktop only. Every port check is the three-state guard (listen / free / error) on 3000, 3001, 1430 and 8765, and stops if `Get-NetTCPConnection` is missing. `.env*` names are only tested for presence, never opened. The base URL must be exactly `http://127.0.0.1:8765`; any RFC1918 LAN IPv4 prefixes are a stop. Never F5 or Ctrl+R; an app restart is the reload. No `&&` / `||`, no `?.`, no `??`, no ternary. Version is 0.20.0.

## Stages

| Stage | Does |
|---|---|
| D0 | Read-only preflight. A Process-scope variable from this list stops the block before any git, node, cargo or npm call: the 14 fixed names `MAGNETO_API_BASE_URL`, `MAGNETO_API_TOKEN`, `MAGNETO_TZ`, `FAKE_MODE`, `NODE_OPTIONS`, `GIT_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE`, `GIT_COMMON_DIR`, `GIT_OBJECT_DIRECTORY`, `GIT_ALTERNATE_OBJECT_DIRECTORIES`, `GIT_CEILING_DIRECTORIES`, `GIT_CONFIG_PARAMETERS`, `GIT_CONFIG_COUNT`, and any other name that matches `MAGNETO_*` or `GIT_CONFIG*`. Other `GIT_*` names (for example `GIT_SSH`, `GIT_ASKPASS`) are not stops. User and Machine scope are only named, never changed. |
| D1 | `git fetch origin refs/heads/feat/v1106-desktop-energy-daily`. `FETCH_HEAD` must equal the pinned head sha that is written into the block. Then `git checkout --detach` that sha. The clone stays detached for the whole prove. Record the Cargo.lock sha. |
| D2 | `npm.cmd install --no-package-lock --ignore-scripts --no-audit --no-fund`. Stop if `package-lock.json` appears. Cargo.lock unchanged. |
| D3 | `node --check src/main.js`, `check-energy-daily` plain and with `TZ=America/Los_Angeles`, `check-title-version`, `check-csp`, `check-no-raw-html`, and `cargo test --locked energy_daily_tests -- --test-threads=1` (10 passed). Cargo.lock unchanged. |
| D4 | The fake (`FAKE_MODE`) plus `npm.cmd run tauri dev` with `MAGNETO_API_BASE_URL=http://127.0.0.1:8765` and the dummy token, both set only for that window's children. Record PID and StartTime. |
| D4M | Restart only the fake with the next mode of a fixed list (after D4's ok): `partial`, `pending`, `yesterday-pending`, `decreased`, `401`, `404`, `wait`, `slow`; one mode per run, a new window each time. |
| Shots | S01 default 31d (`ok`), S02 7d (`ok7`), S03 partial badge (`partial`), S04 pending dash (`pending`), S05 yesterday pending (`yesterday-pending`), S06 unknown decreased (`decreased`), S07 401, S08 404 old API, S09 503 wait, S10 the 480 px window, S11 custom 1..399 Apply. Confirm measured `0.0 kWh` vs `—`, `(partial)` only on `partial` rows, `(Lisbon)` clocks, zero EUR fields. |
| D5 | Stop only the recorded PIDs whose StartTime still matches, plus descendants found by parent id. Then the port table. Confirm 0 listeners left on 8765. |
| D6 | The same environment gate, then `git status`. Local `.env`, `.idea/`, nested `magneto-desktop/`, `package-lock.json`, and `src-tauri/Cargo.lock.bak` stay untouched. |

Fake modes: `ok`, `ok7`, `pending`, `yesterday-pending`, `partial`, `missing`, `decreased`, `dst-spring`, `dst-fall`, `young`, `zero`, `wait`, `tz`, `401`, `404`, `422`, `500`, `502`, `503`, `badjson`, `badshape`, `schema2`, `slow`, `stall`.

Version is 0.20.0. The app title, h1 and window title read `Magneto — v0.20.0`.
