# v1.75 Windows prove steps

Helder runs these on Windows, one stage per message. There is no live stage and no call to the Pi. Nothing is sent to 192.168.68.109. The loopback fake is `scripts/fake-magneto-api-v175.mjs` on 127.0.0.1:8765. The dev server is 127.0.0.1:1430. The only token is the dummy `dummy-v175-not-a-token` from that script. Shots stay in `%USERPROFILE%\Pictures\magneto-v175\` and are not committed.

Contract: v1.75 paper r2, sha256 ea1c81b916fdc7804c4c1138d7d104c72829119af807db0ef5619ee85aa732ec. The desktop Mystique continuity card shows the receive-session stats the API already returns, with the same rules and texts as the v1.74 web card. The word on the card is `ended`. The API field and the view key stay `complete`.

The PowerShell blocks are the accepted paper's section 7 (P0 through P7n). This file is the step list those blocks follow. Paste each block whole. A STOP line ends the stage. A STOP is harmless: fix the cause it names and re-paste the same block. Never edit a block by hand.

## Rules

- Git in every block uses `git -c core.autocrlf=false -c core.eol=lf -c core.fsmonitor=false --no-optional-locks -C <path>`.
- Ctrl+C only in Window F (fake) or Window A (app). No block kills a process.
- P5A always sets the base URL to `http://127.0.0.1:8765`. A non-loopback base URL is a STOP.
- Do not read `.env` or `.env.local`. Blocks only Test-Path them.
- P6pre must run in W7 just before P5chk and again just before P6. Each of those blocks consumes the P6pre OK. A STOPped P5chk or P6 needs a fresh P6pre.
- Every mode change in M6 relaunches the app (Ctrl+C A, then P5A), so no mode starts with a kept good value. Only M7 uses keep-last-good on purpose.
- Keep the app window in front and uncovered for M7. A hidden window stops the 30 s poll.

## Message order

| msg | window | block | needs |
|---|---|---|---|
| M0 | W7 | P0 | Snapshot of the main clone. Send the `[P0] PIN` lines. |
| M1 | W7 | P1 | Main clone equals the P0 pins. |
| M2 | W7 | P2pr | PR head and tree match the pins. Base 7e60f08ef1ef8cb029663cfd527f2788781377fc has tree 64afc615e7b14c47afe339c5b4ccaf9b6394db96 and is an ancestor of the head. |
| M3 | W7 | P3 | Detached LF worktree at the head. No env file. |
| M4 | W7 | P4 | `npm install --no-package-lock`. Tauri CLI 2.x. |
| M4a | W7 | P6pre | Read-only scan. |
| M5 | W7 | P5chk | P6pre OK just before. Base pins, head pins, 40 node checks, `node --check src/main.js`, and `--base` with `CONT_SES_NO_FETCH=1`. |
| M6 | F, A, L | one mode at a time | P5F, then P5A `dummy`, then the shot in `%USERPROFILE%\Pictures\magneto-v175\`. |
| M6t | A | token unset | P5A `unset`. Save `tokenunset.png` in `%USERPROFILE%\Pictures\magneto-v175\`. |
| M7 | F, A | keep-last-good | Good card, then Ctrl+C F. Save `klg.png` and `down.png` in `%USERPROFILE%\Pictures\magneto-v175\`. |
| M8 | W7 | P6pre, then P6 | Six shots present, non-empty, and distinct. Worktree removed. |
| M9 | W7 or new | P7 or P7n | Main clone unchanged. The PR worktree is gone. |

## M6

Shots go in `%USERPROFILE%\Pictures\magneto-v175\`. Relaunch the app for each mode.

1. P5F `ok`, P5A `dummy`. Wait for the app window. Save `ok.png`. The Sessions line is `Sessions · 3 ended · min 41.2 s · median 10m 17s · max 30m 34s · last 10m 17s`.
2. Ctrl+C A and Ctrl+C F. P5F `zero`, P5A `dummy`. Save `zero.png`. The Sessions line is `none ended in this window`.
3. Ctrl+C A and F. P5F `nullmix`, P5A `dummy`. Save `partial.png`. The Sessions line is `session stats unavailable (bad payload)`, and every other line of the card is intact.
4. Optional, each with a relaunch: one, stale, missing, order, legacy, 401, 404, 500, 503, 503other, badjson, slow, with the texts in the table below.

## M6t

Ctrl+C A. P5A `unset` (the fake may stay up). The card says `MAGNETO_API_TOKEN is not set`. Save `tokenunset.png` in `%USERPROFILE%\Pictures\magneto-v175\`. Then Ctrl+C A.

## M7

P5F `ok`, P5A `dummy`. Wait until the good card shows the Sessions line. Keep the app window in front and uncovered. Do not minimise it.

Ctrl+C F (that is down). The poll is 30 s and re-arms only after each awaited load, and a refused connection can take up to the 3 s connect timeout, so the first failed poll is later than 30 s.

As soon as the card dims (`kept`, opacity 0.6) and the muted line `continuity unreachable · last update HH:MM` shows under it, with the Sessions line still there, save `klg.png` in `%USERPROFILE%\Pictures\magneto-v175\`. In the measured v1.73 run that was about 35 s to 80 s after Ctrl+C. Do not wait for a clock time. Expect it before about 90 s.

When the red `continuity unreachable` has replaced the dimmed card, the muted line is gone, and the Sessions line is gone, save `down.png` in `%USERPROFILE%\Pictures\magneto-v175\`. In the measured v1.73 run that was about 2.5 min after Ctrl+C. Expect 1.5 min to 2.5 min, sometimes more. If the card is still dimmed, wait for the next poll (30 s) and look again. The screen decides, not the clock.

Then Ctrl+C A.

## Card text by mode

| mode | card |
|---|---|
| ok | `Sessions · 3 ended · min 41.2 s · median 10m 17s · max 30m 34s · last 10m 17s`, then the ended note |
| zero | `Sessions · none ended in this window`, then the ended note |
| one | `Sessions · 1 ended · min 59.9 s · median 59.9 s · max 59.9 s · last 59.9 s` |
| stale | the ok Sessions value, footer `open 0` |
| nullmix, missing, order | `Sessions · session stats unavailable (bad payload)`. No note. The rest of the card stays. No red and no waiting grey. |
| legacy | `Sessions · 2 ended · min 2m 01s · median 6m 59s · max 7m 01s · last 6m 57s` |
| 401 | `unauthorized (check MAGNETO_API_TOKEN)` |
| 404 | `continuity unavailable (HTTP 404)` |
| 500 | `continuity unavailable (HTTP 500)` |
| 503 | `no power_w history yet (FastAPI 503)` (grey, waiting) |
| 503other | `continuity unavailable (HTTP 503)` |
| badjson | `continuity unavailable (bad payload)` |
| slow | `loading…`, then `continuity timeout` (the fake waits 8 s; the Rust total timeout is 5 s) |
| down | Ctrl+C Window F. Keep-last-good, then `continuity unreachable`. |
| token unset | `MAGNETO_API_TOKEN is not set` |

`P5P` runs only in ok mode, against the fake on 127.0.0.1:8765.

## After the PR

G-5b pins this PR head, the PR head tree, and the four head hashes into the blocks. Those blocks STOP until that revision is accepted. G-7: Helder merges. Do not mark the PR ready and do not merge from a bot.
