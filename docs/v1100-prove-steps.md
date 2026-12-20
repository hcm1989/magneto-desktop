# v1.100 Windows prove steps

Helder runs these on Windows himself. There is no live stage and no call to the Pi. The API is the loopback fake `scripts/fake-magneto-api-v1100.mjs` on `127.0.0.1:8765`. The only token is the dummy `dummy-v1100-not-a-token`. The dev server is `127.0.0.1:1430`. Shots stay in `%USERPROFILE%\Pictures\magneto-v1100\` and are never committed (hashes only).

The PowerShell 5.1 blocks are not in this commit. They are written separately, after this slice, and are not part of this pull request. This file is the operator list.

The prove runs in the main clone (`D:\JetBrains\RiderProjects\magneto-desktop`), not in a detached worktree.

## Rules

PowerShell 5.1 Desktop only. Every port check is the three-state guard (listen / free / error) on 3000, 3001, 1430 and 8765, and stops if `Get-NetTCPConnection` is missing. `.env*` names are only tested for presence, never opened. The base URL must be exactly `http://127.0.0.1:8765`; any `192.168.` prefix is a stop. Never F5 or Ctrl+R; an app restart is the reload. No `&&` / `||`, no `?.`, no `??`, no ternary. Version is 0.18.0.

## Stages

| Stage | Does |
|---|---|
| D0 | Read-only preflight. A Process-scope variable from this list stops the block before any git, node, cargo or npm call: the 14 fixed names `MAGNETO_API_BASE_URL`, `MAGNETO_API_TOKEN`, `MAGNETO_TZ`, `FAKE_MODE`, `NODE_OPTIONS`, `GIT_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE`, `GIT_COMMON_DIR`, `GIT_OBJECT_DIRECTORY`, `GIT_ALTERNATE_OBJECT_DIRECTORIES`, `GIT_CEILING_DIRECTORIES`, `GIT_CONFIG_PARAMETERS`, `GIT_CONFIG_COUNT`, and any other name that matches `MAGNETO_*` or `GIT_CONFIG*`. Other `GIT_*` names (for example `GIT_SSH`, `GIT_ASKPASS`) are not stops. User and Machine scope are only named, never changed. |
| D1 | `git fetch origin refs/heads/feat/v1100-desktop-weeks-cost`. `FETCH_HEAD` must equal the pinned head sha that is written into the block (there is no `want.txt`, and `main` is not pulled). Then `git checkout --detach` that sha. The clone stays detached for the whole prove. Record the Cargo.lock sha. |
| D2 | `npm.cmd install --no-package-lock --ignore-scripts --no-audit --no-fund`. Stop if `package-lock.json` appears. Cargo.lock unchanged. |
| D3 | `node --check src/main.js`, `check-weeks-cost` plain and with `TZ=America/Los_Angeles`, `check-title-version`, `check-csp`, `check-no-raw-html`, and `cargo test --locked weeks_cost_tests -- --test-threads=1` (8 passed). Cargo.lock unchanged. |
| D4 | The fake (`FAKE_MODE`) plus `npm.cmd run tauri dev` with `MAGNETO_API_BASE_URL=http://127.0.0.1:8765` and the dummy token, both set only for that window's children. Record PID and StartTime. |
| D4M | Restart only the fake with the next mode of a fixed list (after D4's ok-8): `choice-13`, `young-57`, `dst-oct-169h`, `401`, `404`, `503-wait`, `slow`; one mode per run, a new window each time. The mode is the first one without a PASS evidence file (D4M-1 to D4M-7), so a run that FAILs restarts the same mode on the next run and the list is never skipped; when all seven have PASSed it prints ALREADY DONE. It stops only the last recorded fake (PID and StartTime), starts the next mode with `FAKE_MODE` set in this window only while the new fake starts, then removed, appends it to the PID list and leaves `tauri dev` running. D5 then stops every recorded fake that is still alive. A `D4M-n.txt` that exists without PASS, or a `pids.txt` out of step with the evidence, is a STOP. |
| Shots | S01 the 8 default (D4, `ok-8`), S02 13 (`choice-13`), S03 57 folded and S04 57 with the details open (`young-57`), S05 W43 169 h (`dst-oct-169h`), S06 401, S07 404 old API, S08 503 wait, S09 the 480 px window (any mode, after S01), S10 dimmed while switching (slow: wait for the first slow response, then switch weeks). |
| D5 | Stop only the recorded PIDs whose StartTime still matches, plus descendants found by parent id. Then the port table. |
| D6 | The same environment gate, then `git status`. `src-tauri/gen/schemas/` is gitignored, so it is not a status line. Any tracked change or any other untracked path is a stop. Cargo.lock unchanged. HEAD is still the pinned head, detached (D6 never checks out anything). Returning the clone to `main` is Helder's own step after the merge. |

Fake modes: `ok-8`, `choice-13`, `young-26`, `young-57`, `full-57`, `partial`, `pending`, `unknown-decreased`, `stale`, `vacuous`, `w53`, `dst-oct-169h`, `dst-mar-167h`, `zero`, `401`, `404`, `503-wait`, `503-tz`, `500`, `422`, `badjson`, `badshape`, `echo`, `slow`, `stall`.

Version is 0.18.0. The app title, h1 and window title read `Magneto — v0.18.0`.
