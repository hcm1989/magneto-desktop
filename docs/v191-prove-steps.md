# v1.91 Windows prove steps

Helder runs these on Windows himself, one block per paste. There is no live stage and no call to the Pi. The API is the loopback fake `scripts/fake-magneto-api-v191.mjs` on `127.0.0.1:8765`. The only token is the dummy `dummy-v191-not-a-token`. The dev server is `127.0.0.1:1430`. Shots stay in `%USERPROFILE%\Pictures\magneto-v191\` and are never committed (hashes only).

The PowerShell 5.1 blocks are not in this commit. They are written after this slice is accepted, reviewed, and pinned by their own `SHA256SUMS`, the same way v1.85's blocks live outside the repo. This file is the operator list. A failure prints `STOP [Pn] …` before the OK arm. No block uses `exit` and none kills a process. Ctrl+C is Helder's, in F or A only.

Pending, named only, for Helder later: **P4** (Windows build) and **P6** (WebView2 zone line).

## Windows

- **W** (work): P0 through P4, then P6, P7, and a new window for P8.
- **F** (fake): P5F, one `FAKE_MODE` at a time.
- **A** (app): P5A `tauri dev` against `http://127.0.0.1:8765` and the dummy token, set in that window only.

## Rules carried from v1.82 and v1.85

PowerShell 5.1 Desktop only. Every port check is the three-state guard (open / refused / error) and STOPs if `Get-NetTCPConnection` is missing. P0 evidence folder is write-once (STOP if present). Git calls use `-c core.autocrlf=false -c core.eol=lf -c core.fsmonitor=false --no-optional-locks` against an LF worktree detached at the merged sha. `.env*` files are only `Test-Path`'d, never read. The base URL STOPs on any `192.168.` prefix. Never minimise the app. Never F5 or Ctrl+R; an app restart is the reload. No `&&` / `||`, no `?.`, no `??`, no ternary. Files are written as UTF-8 without BOM.

## Stages

| Stage | Window | Does |
|---|---|---|
| P0–P4 | W | Snapshot, merged sha, LF worktree, `npm install --no-package-lock`, the reviewed `node scripts/check-*.mjs` lines from `ci.yml` one by one (including `check-energy-window` plain and `TZ=America/Los_Angeles`), `cargo test --locked energy_window_tests -- --test-threads=1` (16 passed). P4 is the Windows compile. |
| P5F / P5A | F, A | Fake in one mode at a time. `tauri dev` against it. |
| P6 | W | Per mode: the fake's request log (count, exact request lines, which connection closed early) and the Lisbon date from PowerShell next to the range the card shows. The printed line, typed in the devtools console and pasted, is `navigator.userAgent`, `Intl.DateTimeFormat().resolvedOptions().timeZone`, and the en-GB Europe/Lisbon `format` of `new Date()`, next to the PowerShell Lisbon date. The two dates must be equal. |
| P7 | W | The 14 shots present, non-empty, distinct sha256, each newer than its P6 file. `cargo build`. `check-energy-window --post-build` (binary fresh, dummy hits 0). |
| P8 | new window | Main clone unchanged (hashes of status, diff, untracked). |

Fake modes: `ok`, `partial`, `pending`, `unknown`, `decreased`, `wait`, `tz`, `401`, `404`, `422`, `500`, `badjson`, `badshape`, `echo`, `hostile`, `slow`, `slowbody`, `stall`.

Named shots (14): `ew-01-last-month-ok`, `ew-02-yesterday-pending`, `ew-03-partial`, `ew-04-unknown-missing`, `ew-05-unknown-decreased`, `ew-06-custom-ok`, `ew-07-invalid-range`, `ew-08-unauth`, `ew-09-422-fixed-text`, `ew-10-wait-503`, `ew-11-timeout`, `ew-12-superseded`, `ew-13-echo-bad-payload`, `ew-14-hostile-text-only`.

Version stays 0.16.0. The app title, h1 and window title still read `Magneto — v0.16.0`.
