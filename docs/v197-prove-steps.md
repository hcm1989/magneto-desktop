# v1.97 Windows prove steps

Helder runs these on Windows himself. There is no live stage and no call to the Pi. The API is the loopback fake `scripts/fake-magneto-api-v197.mjs` on `127.0.0.1:8765`. The only token is the dummy `dummy-v197-not-a-token`. The dev server is `127.0.0.1:1430`. Shots stay in `%USERPROFILE%\Pictures\magneto-v197\` and are never committed (hashes only).

The PowerShell 5.1 blocks are not in this commit. They are written separately, after this slice, and are not part of this pull request. This file is the operator list.

The prove runs in the main clone (`D:\JetBrains\RiderProjects\magneto-desktop`), not in a detached worktree.

## Rules

PowerShell 5.1 Desktop only. Every port check is the three-state guard (listen / free / error) on 3000, 3001, 1430 and 8765, and stops if `Get-NetTCPConnection` is missing. `.env*` names are only tested for presence, never opened. The base URL must be exactly `http://127.0.0.1:8765`; any `192.168.` prefix is a stop. Never F5 or Ctrl+R; an app restart is the reload. No `&&` / `||`, no `?.`, no `??`, no ternary. Version is 0.17.0.

## Stages

| Stage | Does |
|---|---|
| D0 | Read-only preflight. Process-scope `MAGNETO_*`, `FAKE_MODE`, `NODE_OPTIONS` and `GIT_*` names stop the block before any git, node, cargo or npm call. |
| D1 | `git pull --ff-only origin main`, then HEAD equals the sha Helder typed into `want.txt`. Record the Cargo.lock sha. |
| D2 | `npm.cmd install --no-package-lock --ignore-scripts --no-audit --no-fund`. Stop if `package-lock.json` appears. Cargo.lock unchanged. |
| D3 | `node --check src/main.js`, `check-energy-weeks` plain and with `TZ=America/Los_Angeles`, `check-title-version`, `check-csp`, `check-no-raw-html`, and `cargo test --locked energy_weeks_tests -- --test-threads=1` (8 passed). Cargo.lock unchanged. |
| D4 | The fake (`FAKE_MODE`) plus `npm.cmd run tauri dev` with `MAGNETO_API_BASE_URL=http://127.0.0.1:8765` and the dummy token, both set only for that window's children. Record PID and StartTime. |
| Shots | S01 the 8 default, S02 13, S03 57 folded, S04 57 with the details open, S05 W43 169 h, S06 401, S07 404 old API, S08 503 wait, S09 the 480 px window, S10 dimmed while switching. |
| D5 | Stop only the recorded PIDs whose StartTime still matches, plus descendants found by parent id. Then the port table. |
| D6 | The same environment gate, then `git status`. `src-tauri/gen/schemas/` is gitignored, so it is not a status line. Any tracked change or any other untracked path is a stop. Cargo.lock unchanged. HEAD unchanged. |

Fake modes: `ok-8`, `choice-13`, `young-57`, `full-57`, `partial`, `pending`, `unknown-decreased`, `stale`, `vacuous`, `w53`, `dst-oct-169h`, `dst-mar-167h`, `zero`, `401`, `404`, `503-wait`, `503-tz`, `500`, `badjson`, `badshape`, `echo`, `slow`, `stall`.

Version is 0.17.0. The app title, h1 and window title read `Magneto — v0.17.0`.
