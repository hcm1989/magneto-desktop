# v1.82 Windows prove steps

Helder runs these on Windows, one stage per message. There is no live stage and no call to the Pi. Nothing is sent to `192.168.68.109`. The loopback fake is `scripts/fake-magneto-api-v182.mjs` on `127.0.0.1:8765`. The dev server is `127.0.0.1:1430`. The only token is the dummy `dummy-v182-not-a-token` (22 characters, sha256 `22661b7a74e41b94f0df79ec52c890a840a65f83791eff04fb712e0919679549`). Shots stay in `%USERPROFILE%\Pictures\magneto-v182\` and are not committed.

Contract: v1.82 paper r2, sha256 `3a625b04eee2501a41ea0aacebf79d61de7dbc482455c7f2872f4ccb622ff7c9`. Owner ACCEPT with the defaults: Q2 fetch and worktree only into `.git`, Q3 worktree removal only after Helder's words, Q5 version stays 0.16.0, Q10 mirror web D1/D2/D3 with a 30 s poll and `KEEP_FAILS` 3, Q11 run `cargo test state_persist_tests` on Windows. Teca's r2 delta (ACCEPT WITH NITS) is folded in below: the README does not quote the dummy (N-1), P2 states the `check-attr` assumptions (N-2), and the Q11 timing note is the 10-test box figure (N-3).

The PowerShell 5.1 blocks live outside this repo. They are written after this prove list and reviewed before Helder pastes them. This file is the operator list from paper r2 §7.3. Each block is one paste. A failure prints `STOP [Pn] …` and does not `exit`. No block kills a process.

Base: magneto-desktop main `e7d1fc8ff50b5778155449a75eba39a8a64bb8ed`. Package `0.16.0`.

## N-1 dummy token and DSP14

`scripts/check-state-persist.mjs` DSP14 allows the literal `dummy-v182-not-a-token` only under `scripts/` and `docs/`. This file is under `docs/`, so it may quote the dummy. `README.md` does not. It names the dummy by description only. A copy of the literal in `README.md`, `src/`, or `src-tauri/src/` fails DSP14. Do not widen the allow-list.

## N-2 P2 `check-attr` assumptions

P2 prints `git check-attr -a -- src/main.js src-tauri/src/lib.rs README.md` under `GIT_ATTR_NOSYSTEM=1`. The output must be empty. That also needs:

- no repo `.gitattributes` (none at `e7d1fc8f`; this PR adds none)
- no `.git/info/attributes`
- no global `core.attributesFile` on Helder's machine

A non-empty line is a STOP. Read it as "ask Teca", not as a `GIT_ATTR_NOSYSTEM` failure. The system attributes path is report-only and is never a STOP by itself.

## N-3 Q11 timing

Q11 is yes: P4 runs `cargo test --locked state_persist_tests -- --test-threads=1` on Windows and expects `10 passed`. Windows debug compile time is unknown until P4 (several minutes is precedented). Teca's box, not Windows and not Helder's evidence: unfiltered parallel `121 passed` in 62.25 s (the 111-test baseline was 52 s); serial `state_persist_tests` `10 passed` in 10.22 s. The older 72 s figure included four extra probe tests and is not the number to expect.

## Layout

- Main clone: `D:\JetBrains\RiderProjects\magneto-desktop` (untouched except `git fetch` and `git worktree`, which write only into `.git`).
- LF worktree: `D:\JetBrains\RiderProjects\magneto-desktop-v182-pr`, detached at the PR head.
- Evidence: `%TEMP%\magneto-v182-evidence\p0.txt`. Gate: `%TEMP%\magneto-v182-gate.txt`. Mode file: `%TEMP%\magneto-v182-mode.txt`.
- Shots: `%USERPROFILE%\Pictures\magneto-v182\`.
- Windows: **W** (P0, P1–P4, P7, P8pre/P8), **F** (P5F fake), **A** (P5A `tauri dev`), **L** (P5L, P6P), and a new window for P7n.

## Rules

- P0 is write-once. A second paste STOPs and points at `p0.txt`. P0R goes first in any new window and re-arms read-only.
- A failure prints `STOP [Pn] …` before the OK arm. A block never uses `exit` and never kills a process. Ctrl+C only in F or A.
- Every git call uses `-c core.autocrlf=false -c core.eol=lf -c core.fsmonitor=false --no-optional-locks`. The worktree is `worktree add --detach` under those flags.
- `GIT_ATTR_NOSYSTEM=1` is set in-process. The old value is restored in `finally`. Diffs use `diff --no-ext-diff --no-textconv --no-color`.
- P2 STOPs on any `ls-files --eol` line with `i/crlf`, `w/crlf`, `mixed`, or a non-empty `attr/`. The N-2 `check-attr -a` output must be empty.
- P0 does not require a clean main clone. It snapshots five lines: `HEAD`, `branch`, sha256 of `status --porcelain=v1 -z`, sha256 of `diff --binary --no-ext-diff --no-textconv`, and sha256 of `ls-files -o --exclude-standard -z`. P7 and P7n require all five to be equal. Main must be `e7d1fc8f` before and after. There is no pull.
- The PR head reaches the box only via `fetch --no-tags origin <PR_HEAD>` into `.git`.
- Do not read `.env` or `.env.local`. Blocks only `Test-Path` the names, walking up to `D:\`. `.env.example` is tracked and excluded by name.
- P5A sets the base to `http://127.0.0.1:8765` and STOPs on any `192.168.` prefix. `TAURI_CLI_PORT=1430`.
- Every port check uses the three-state TcpClient guard (`open` / `refused` / `error`, walking `.InnerException`), plus a STOP if `Get-NetTCPConnection` is missing.
- P5F reads the mode with `Read-Host`, case-sensitive, one of the 15: `ok`, `fresh`, `disabled`, `failed`, `recovered`, `hostile`, `badkind`, `missing`, `401`, `404`, `500`, `503`, `slow`, `stall`, `badjson`. It writes `MODE <mode>` (UTF-8, no BOM, no newline) and removes it in `finally`.
- P4 does not remove or overwrite `magneto-v182-gate.txt` until every check has passed. Then it writes `V4OK <head>`. A STOP leaves any earlier good gate and prints `gate kept: <content>` or `gate kept: none`.
- P5F requires the gate to equal the worktree HEAD and the worktree status to be empty or only `?? src-tauri/gen/`.
- Shots are saved by Helder by hand. No block saves them. P7 checks that all 11 are present, non-empty, and have 11 distinct SHA256 values.
- Never minimise the app. Never press F5, Ctrl+R, or Ctrl+F5. A Window A restart counts as a reload. "Switch F" means Ctrl+C in F, paste P5F again, and type the mode within about 30 s, then P5L and P6P in L.
- P8pre and P8 run only after Helder's own words on Q3. `--force` is allowed only for the lone `?? src-tauri/gen/`.

## Blocks

| Block | Win | Does | OK line |
|---|---|---|---|
| P0 | W | Write-once. PS 5.1 Desktop; `Get-NetTCPConnection` present; 8765 and 1430 `refused`; no v182 dir or registration; no gate or mode file; 5 snapshot lines; main = `e7d1fc8f` | `[P0] OK written once …` |
| P0R | any new | Read-only re-arm from `p0.txt`. STOP if the live main differs from the pins | `[P0R] OK …` |
| P1 | W | Main equals the P0 pins. `fetch --no-tags origin <PR_HEAD>`. Commit, tree, merge-base `e7d1fc8f`, the exact file list | `[P1] OK head=… files=N` |
| P2 / P2r | W | `worktree add --detach`. LF only. `attr/` empty. `check-attr -a` empty (N-2). Clean. Env names walk to `D:\` = 0. System-attributes path reported, not a STOP. P2r is recovery only | `[P2] OK …` |
| P3 | W | `npm install --no-package-lock` in the worktree. Prints the resolved `@tauri-apps/cli` version. STOP unless it is `2.x`. Status still empty | `[P3] OK cli=2.… …` |
| P4 | W | The node checks, `node --check`, and the `--base` modes with `*_NO_FETCH=1`, including `STATE_PERSIST_BASE` / `STATE_PERSIST_NO_FETCH`. `cargo test --locked state_persist_tests -- --test-threads=1` → `10 passed` (N-3). Gate written only after every check passes | `[P4] OK … state_persist_tests 10 passed` |
| P5F | F | Gate equals the worktree HEAD and the worktree is clean or only `?? src-tauri/gen/`. 8765 `refused`. No leftover mode file. `Read-Host` one of the 15 modes. Fake stays in the foreground | `fake-magneto-api-v182: pid=… mode=…` |
| P5A | A | Clipboard warning. Typed dummy hash equals the pin above. On a mismatch print counts only (`length=N (want 22) other=K`). Dotenv names walk. Base `http://127.0.0.1:8765` (STOP on `192.168.`). `TAURI_CLI_PORT=1430`. `npm run tauri dev` | `[P5A] token hash OK (dummy) …` |
| P5L | L | Every 8765 and 1430 listener is `127.0.0.1`. The 8765 owner is `fake-magneto-api-v182.mjs` | `[P5L] OK …` |
| P6P | L | Reads the mode file. Probes the fake with the dummy typed again. `HttpWebRequest` timeouts 5000. Markers below | `[P6P] fake OK mode=… marker=…` |
| P7 | W | Ctrl+C in A and F first. 8765 and 1430 `refused` (STOP, never kill). Gate and mode file removed. 11 shots present and distinct. Main equals the P0 pins. Leak scan = 0 | `[P7] OK …` |
| P7n | new | The same main snapshot check in a fresh window | `V82 desktop main snapshot unchanged (new window)` |
| P8pre / P8 | W | Only after Helder's own words. Read-only reparse and long-path scan, then `worktree remove` | `[P8] OK …` |

P6P markers: `ok` / `fresh` / `disabled` / `failed` / `recovered` / `hostile` / `badkind` / `missing` → 200 plus a body. `401` → 401. `404` / `500` / `503` → that code. `badjson` → 200 non-JSON. `slow` → the 5 s probe times out between 4.5 s and 6 s, then a second probe with a 10 s bound returns 200 and 11 keys after at least 5.5 s. `stall` → headers in under 1 s, then the body read times out. The F log shows `client_closed=yes` for a probe bounded at 5 s and `client_closed=no` for the 10 s probe.

`404`, `500`, `503`, `missing`, `badjson`, and `stall` are probe-only. They have no shot. A 503 is not `waiting` on this card. It is kept for up to 3 polls, then an error.

## What each shot must show

Eleven shots. The clock times below are the model's local `HH:MM:SS` for the fixture timestamps. On a clock set to UTC+0 (WET, which is Helder's zone in November) that time is `20:33:23`. DSP3's golden is generated in UTC and the node check re-executes under `TZ=UTC` when the process is not already on UTC, so P4 does not depend on the season. The app itself still shows local time.

The fake's `ok` and `recovered` modes adjust the display counts. `failed` and `hostile` send the class name or the path string; Rust replaces `last_error` with a category id before the WebView, so the card shows the fixed phrase, not the API string.
A token-unset error shows `MAGNETO_API_TOKEN is not set` with no rows; the last good time may still show, as on the web.

| # | file | how | must show |
|---|---|---|---|
| S1 | `ok.png` | F `ok` before P5A. Fresh app start | green pill `on`. `every 60 s`, `Writes 1,234 ok`, `· 0 failed`, `Skipped (unchanged) 0`, `Last size 12.3 kB`, `Written since API start 4.1 MB`, `Last write 20:33:23 (42 s ago at fetch)`, `Last error: none` |
| S2 | `fresh.png` | switch F `fresh` | `Last size none`, `Last write none`, `no write yet this run` |
| S3 | `disabled.png` | switch F `disabled` | grey pill `off`. `State saving is off on this API. Information only, not an error.` No counters |
| S4 | `failed.png` | switch F `failed` | amber pill `last write failed`. `Last error: permission denied`. `at 20:33:23` |
| S5 | `recovered.png` | switch F `recovered` | green. `· 3 failed since API start`. `recovered: last write ok`. `Last error: none` |
| S6 | `hostile.png` | switch F `hostile` | amber. `Last error: other error`. No path, no `Errno`, no `state.json` |
| S7 | `bad.png` | switch F `badkind` | `state saving unavailable (bad payload)`. No data |
| S8 | `slow.png` | switch F `ok`, wait for one good poll (not dimmed), then switch F `slow`. Shoot the first card whose footer starts `state saving timeout · last good`. Skip a switch-gap `state saving unreachable` keep. If the card is not dimmed, redo from `ok` | dimmed card. Footer starts `state saving timeout · last good`. F log: `mode=slow GET /state/persist -> 200 after_ms=` at least 6000 and `client_closed=yes` |
| S9 | `unauth.png` | switch F `ok`, one good poll, then switch F `401` | `unauthorized (check MAGNETO_API_TOKEN)` at once. Numbers gone |
| S10 | `kept.png` | switch F `ok`, one good poll, then Ctrl+C F. Shoot after the next poll (at most 30 s). The card stays kept through the 3rd failed poll, about 90 s after the last good poll | dimmed card. Footer `state saving unreachable · last good HH:MM:SS · N s ago` |
| S11 | `down.png` | no reload. Continue from S10. Shoot only when the card is not dimmed and shows `state saving unreachable` plus `last good HH:MM:SS` with no rows. That is the 4th failed poll, about 120 s after the last good poll | `state saving unreachable` and `last good HH:MM:SS`. No rows. Not dimmed |

## Leak check (P7)

The dummy's bytes, ASCII and UTF-16LE, occur 0 times in the worktree `src\`, `src-tauri\gen\`, and `src-tauri\target\debug\magneto-desktop.exe`. `192.168.` occurs 0 times in `src\state-persist.js`. CI row DSP14 is the static check and does not build.

## After the PR

Do not mark this PR ready and do not merge from a bot. Helder merges.
Helder's Windows prove record is docs/v182-prove-evidence.md.
