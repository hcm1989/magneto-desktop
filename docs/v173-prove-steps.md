# v1.73 Windows prove steps

Helder runs these on Windows, one stage per message. There is no live stage and no call to the Pi. The loopback fake is `scripts/fake-magneto-api-v173.mjs` on 127.0.0.1:8765. The only token is the dummy `dummy-v173-not-a-token` from that script. Shots stay in `%USERPROFILE%\Pictures\magneto-v173` and are not committed.

Contract: v1.72 paper r3c, sha256 a871b43d8c626536161f9f1b54f8bcd98a519a545050768c047a7ef29aa34c6a. The desktop card mirrors that web card. v1.72 web merge 2ee61c140701e5ec561b71028bd6e14e3d25563d (tree ea6f7ba4d0e9b303386db7697ca6f48189d6f1a3).

The PowerShell blocks are the accepted paper's section 7 (P0 through P7n). This file is the step list those blocks follow. Paste each block whole. A STOP line ends the stage.

## Rules

- Git in every block uses `git -c core.autocrlf=false -c core.eol=lf -c core.fsmonitor=false --no-optional-locks -C <path>`.
- Ctrl+C only in Window F (fake) or Window A (app). No block kills a process.
- Take the title shot before Ctrl+C in Window A.
- P5A always sets the base URL to `http://127.0.0.1:8765`. A non-loopback base URL is a STOP.
- Do not read `.env` or `.env.local`. P3, P5chk and P5A only Test-Path them.
- P6pre must run in W7 just before P5chk and again just before P6. Each of those blocks consumes the P6pre OK. A STOPped P5chk or P6 needs a fresh P6pre.
- Relaunch the app for each fake mode so keep-last-good from the previous mode does not mask the new state.

## Message order

| msg | window | block | needs |
|---|---|---|---|
| M1 | W7 | P1 | PR open. Main clone matches the P0 pins. |
| M2 | W7 | P2pr | Paste the PR head SHA. It must descend from 1bd10b0fdb35d26627d203ceff115e84b4d18708 (tree 82a93225847565be77685c02668211e32134ea26). |
| M3 | W7 | P3 | Detached worktree, LF, clean, no env file. |
| M4 | W7 | P4 | `npm install --no-package-lock`. Tauri CLI 2.x. No package-lock.json. |
| M4a | W7 | P6pre | Read-only scan. No reparse point. Longest path under 248. |
| M5 | W7 | P5chk | P6pre OK just before. 39 node checks, `node --check src/main.js`, cargo `integrity_tests` 11 passed, unfiltered cargo 111 passed. |
| M6 | F, A, L | one mode at a time | P5F, then P5A dummy, then P5L, then the shot. |
| M6t | F, A, L | token unset | P5F ok, P5A unset. Card says `MAGNETO_API_TOKEN is not set`. The fake logs no request. |
| M7 | F, A, L | keep-last-good | ok mode, `title.png` and `ok.png`, then Ctrl+C F. Then the three steps below. |
| M8 | W7 | P6pre, then P6 | Worktree removed only in this W7. |
| M9 | W7 | P7 | Main clone unchanged versus P1. |

M7 keep-last-good, after Ctrl+C F:

- keep the app window in front (not minimized; a hidden webview pauses the poll);
- take `klg.png` once the card shows the dimmed numbers **and** `ingest integrity unreachable` under them, from 35 s up to about 80 s after Ctrl+C F;
- take `down.png` once the card shows only `ingest integrity unreachable` (no numbers), about 2.5 min after Ctrl+C F, or later.

## Card text by mode

| mode | card |
|---|---|
| ok | `CLEAN`, cells 0, `REBASELINE 0`, `COARSE HOLD 0 msg / 0 ep`, `rEa+ FINE seen`, absorb line, footer |
| fresh | `CLEAN` and `no events since API start (up 42 s)` |
| events | `EVENTS` amber. P 2, Wh 1. Rebaseline decrease. Coarse hold 3 msg / 1 ep. |
| partial | `PARTIAL`. Missing or bad counters are `--`. No crash. |
| boundary | `EVENTS`. P `999999+`. V and A `--`. `REBASELINE 3 . last other +0 Wh (12345 -> 12345 Wh) 1 h ago`. Absorb gap `--` and ago `--`. Footer `up 9 d 3 h`. No raw API string. |
| 401 | `unauthorized (check MAGNETO_API_TOKEN)` |
| 404 | `ingest integrity: needs a newer magneto-api` |
| 503other, 503bare, 503html | `ingest integrity unavailable (HTTP 503)`. No HTML and no detail text. |
| 500 | `ingest integrity unavailable (HTTP 500)` |
| badjson | `ingest integrity unavailable (bad payload)` |
| slow | `loading...` for about 3 s, then the ok card |
| drop | `ingest integrity timeout` after 5 s |
| reset | `ingest integrity unreachable` |
| down | Ctrl+C Window F and do not restart it. Same unreachable text. P5L shows 8765 count 0. |

`P5P` runs only in ok mode: HTTP 200, body has `uptime_s`, `nonfinite_rejects` and `last_absorb`, and does not carry the dummy token.

## After the PR

G-5b pins this PR head and the PR-head hashes of `scripts/check-ingest.mjs` and `scripts/check-bus.mjs` into P5chk. P5chk STOPs until that revision is accepted. G-7: Helder merges. Do not mark the PR ready and do not merge from a bot.
