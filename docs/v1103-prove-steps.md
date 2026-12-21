# v1.103 Windows prove steps

Helder runs these on Windows himself. There is no live stage and no call to the Pi. The API is the loopback fake `scripts/fake-magneto-api-v1103.mjs` on `127.0.0.1:8765`. The only token is the dummy `dummy-v1103-not-a-token`. The dev server is `127.0.0.1:1430`. Shots stay in `%USERPROFILE%\Pictures\magneto-v1103\` and are never committed (hashes only).

The PowerShell 5.1 blocks are not in this commit. They are written separately, after this slice, and are not part of this pull request. This file is the operator list.

The prove runs in the main clone (`D:\JetBrains\RiderProjects\magneto-desktop`), not in a detached worktree.

Upstream: `GET /telemetry/mystique/energy/window/cost?start=YYYY-MM-DD&end=YYYY-MM-DD` (magneto-api 0.125.0). Auth is `Depends(require_bearer_token)` at `api:app/main.py:606`. The 503 order is `timezone unavailable` before `no energy snapshots yet` at `api:app/main.py:628-640`. Builder: `api:app/energy_window_cost.py:1-77`. Window body: `api:app/energy_window.py:35-133`.

## Rules

PowerShell 5.1 Desktop only. Every port check is the three-state guard (listen / free / error) on 3000, 3001, 1430 and 8765, and stops if `Get-NetTCPConnection` is missing. `.env*` names are only tested for presence, never opened. The base URL must be exactly `http://127.0.0.1:8765`; any `192.168.` prefix is a stop. Never F5 or Ctrl+R; an app restart is the reload. No `&&` / `||`, no `?.`, no `??`, no ternary. Version is 0.19.0.

## Stages

| Stage | Does |
|---|---|
| D0 | Read-only preflight. A Process-scope variable from this list stops the block before any git, node, cargo or npm call: the 14 fixed names `MAGNETO_API_BASE_URL`, `MAGNETO_API_TOKEN`, `MAGNETO_TZ`, `FAKE_MODE`, `NODE_OPTIONS`, `GIT_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE`, `GIT_COMMON_DIR`, `GIT_OBJECT_DIRECTORY`, `GIT_ALTERNATE_OBJECT_DIRECTORIES`, `GIT_CEILING_DIRECTORIES`, `GIT_CONFIG_PARAMETERS`, `GIT_CONFIG_COUNT`, and any other name that matches `MAGNETO_*` or `GIT_CONFIG*`. Other `GIT_*` names (for example `GIT_SSH`, `GIT_ASKPASS`) are not stops. User and Machine scope are only named, never changed. |
| D1 | `git fetch origin refs/heads/feat/v1103-desktop-window-cost`. `FETCH_HEAD` must equal the pinned head sha that is written into the block (there is no `want.txt`, and `main` is not pulled). Then `git checkout --detach` that sha. The clone stays detached for the whole prove. Record the Cargo.lock sha. |
| D2 | `npm.cmd install --no-package-lock --ignore-scripts --no-audit --no-fund`. Stop if `package-lock.json` appears. Cargo.lock unchanged. |
| D3 | `node --check src/main.js`, `check-window-cost` plain and with `TZ=America/Los_Angeles`, `check-title-version`, `check-csp`, `check-no-raw-html`, and `cargo test --locked window_cost_tests -- --test-threads=1` (10 passed). Cargo.lock unchanged. |
| D4 | The fake (`FAKE_MODE`) plus `npm.cmd run tauri dev` with `MAGNETO_API_BASE_URL=http://127.0.0.1:8765` and the dummy token, both set only for that window's children. Record PID and StartTime. |
| D4M | Restart only the fake with the next mode of a fixed list (after D4's ok-7d): `partial`, `pending`, `unknown-decreased`, `401`, `404`, `503-wait`, `slow`; one mode per run, a new window each time. The mode is the first one without a PASS evidence file (D4M-1 to D4M-7), so a run that FAILs restarts the same mode on the next run and the list is never skipped; when all seven have PASSed it prints ALREADY DONE. It stops only the last recorded fake (PID and StartTime), starts the next mode with `FAKE_MODE` set in this window only while the new fake starts, then removed, appends it to the PID list and leaves `tauri dev` running. D5 then stops every recorded fake that is still alive. A `D4M-n.txt` that exists without PASS, or a `pids.txt` out of step with the evidence, is a STOP. |
| Shots | S01 Last 7 days default (D4, `ok-7d`), S02 Yesterday (`ok-single-day` after a preset click if the fake still serves ok-7d, or a dedicated mode), S03 partial badge (`partial`), S04 pending dash (`pending`), S05 unknown decreased (`unknown-decreased`), S06 401, S07 404 old API, S08 503 wait, S09 the 480 px window (any mode, after S01), S10 custom range Apply. |
| D5 | Stop only the recorded PIDs whose StartTime still matches, plus descendants found by parent id. Then the port table. |
| D6 | The same environment gate, then `git status`. `src-tauri/gen/schemas/` is gitignored, so it is not a status line. Any tracked change or any other untracked path is a stop. Cargo.lock unchanged. HEAD is still the pinned head, detached (D6 never checks out anything). Returning the clone to `main` is Helder's own step after the merge. |

Fake modes: `ok-7d`, `ok-single-day`, `partial`, `pending`, `unknown-missing`, `unknown-decreased`, `dst-spring-23h`, `dst-fall-25h`, `half-cent-50d`, `401`, `404`, `503-wait`, `503-tz`, `500`, `422`, `badjson`, `badshape`, `echo`, `slow`, `stall`.

Version is 0.19.0. The app title, h1 and window title read `Magneto — v0.19.0`.
