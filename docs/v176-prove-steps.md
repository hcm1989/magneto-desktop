# v1.76 Windows prove steps

Helder runs these on Windows, one stage per message. There is no live stage and no call to the Pi. The loopback fake is `scripts/fake-magneto-api-v175.mjs` on 127.0.0.1:8765 in mode `ok`. The dev server is 127.0.0.1:1430. The only token is the dummy `dummy-v175-not-a-token` from that script. Shots stay in `%USERPROFILE%\Pictures\magneto-v176\` and are not committed.

Contract: v1.76 paper r2, sha256 0fc313d1ff71d838235e4a5b8d6823a7bfa7fd0c7224b2168d4caa5c6fc77fed. The tab title, the h1 and the native window title are `Magneto — v0.16.0`. The subtitle is `Tauri → FastAPI only (desktop v0.16.0)`. The api and web labels and the freeze cites are no longer in the header. Base b3181397b7bc06bd843719d4294db247185abdd9, tree cb085e1300824f51ecfea59d321f11488bcdc336.

The PowerShell blocks are the accepted paper's section 7.4 (P0, P1, P2pr, P3, P4, P6pre, P5chk, P5F, P5A, P5L, P5W, P6, P7, P7n). This file is the step list those blocks follow. Every block requires Windows PowerShell 5.1 Desktop (`powershell.exe`, not `pwsh`). Paste each block whole. A STOP line ends the stage. A STOP is harmless: fix the cause it names and re-paste the same block. Never edit a block by hand.

## Rules

- Every block (P0 through P7n) requires Windows PowerShell 5.1 Desktop, in every window (W7, F, A, L, New). P0, P1, P6pre, P5F, P5A, P5L, P5W, P6 and P7n STOP in any other edition. P2pr, P3, P4, P5chk and P7 have no edition gate of their own, so run them only in the same Windows PowerShell 5.1 window W7.
- Git in every block uses `git -c core.autocrlf=false -c core.eol=lf -c core.fsmonitor=false --no-optional-locks -C <path>`.
- Ctrl+C only in Window F (fake) or Window A (app). No block kills a process.
- P5A always sets the base URL to `http://127.0.0.1:8765`. A non-loopback base URL is a STOP.
- Do not read `.env` or `.env.local`. Blocks only Test-Path them.
- P6pre must run in W7 just before P5chk and again just before P6. Each of those blocks consumes the P6pre OK. A STOPped P5chk or P6 needs a fresh P6pre.
- The fake stays in mode `ok`. The only token is the dummy. Do not switch modes.
- P5W (the native window title) runs in Window L, right after P5L in that same window. It consumes the P5L OK and STOPs with `no fresh P5L OK` anywhere else. Its OK line must come before the two shots and before P6.

## Message order

| msg | window | block | needs |
|---|---|---|---|
| M0 | W7 | P0 | Snapshot of the main clone. Send the `[P0] PIN` lines. |
| M1 | W7 | P1 | Main clone equals the P0 pins. |
| M2 | W7 | P2pr | PR head and tree match the pins. Base b3181397b7bc06bd843719d4294db247185abdd9 has tree cb085e1300824f51ecfea59d321f11488bcdc336 and is an ancestor of the head. |
| M3 | W7 | P3 | Detached LF worktree at the head. No env file. |
| M4 | W7 | P4 | `npm install --no-package-lock`. Tauri CLI 2.x. |
| M4a | W7 | P6pre | Read-only scan. |
| M5 | W7 | P5chk | P6pre OK just before. All 41 node checks, `node --check src/main.js`, `node scripts/check-continuity-sessions.mjs --base` with `CONT_SES_NO_FETCH=1` expecting BASE-PIN, BASE-SANITY and `BASE-FAIL OK 5/5`, and `node scripts/check-title-version.mjs --base` with `TITLE_VER_NO_FETCH=1` expecting `BASE-FAIL OK 4/4 title rows fail on b3181397 (stale v1.73 labels)`. |
| M6 | F | P5F | Fake on 127.0.0.1:8765, mode `ok`. |
| M6a | A | P5A | `npm run tauri dev` with the dummy token. Window A stays busy until Ctrl+C. |
| M6b | L | P5L, then P5W | Listener check, then the native window title. After the `[P5W] OK` line, save `header.png` and `full.png` in `%USERPROFILE%\Pictures\magneto-v176\`, then Ctrl+C in A and F. |
| M8 | W7 | P6pre | Read-only scan, just before P6. |
| M8a | W7 | P6 | Both shots present, non-empty, and distinct. Worktree removed. |
| M9 | W7 or new | P7 or P7n | Main clone unchanged. The PR worktree is gone. |

## Header

Shots go in `%USERPROFILE%\Pictures\magneto-v176\`. One launch, mode `ok` only.

1. M6: P5F `ok` in Window F. M6a: P5A `dummy` in Window A. Wait for the app window.
2. M6b: in Window L, paste P5L, then P5W in the same window. P5W must print `[P5W] OK native window title is Magneto (em dash) v0.16.0`.
3. Only after that OK line, save `header.png`: the OS title bar, the h1 `Magneto — v0.16.0` and the subtitle `Tauri → FastAPI only (desktop v0.16.0)`.
4. Save `full.png` of the whole window, still on that same screen.
5. Then Ctrl+C A and Ctrl+C F. Then M8 P6pre and M8a P6 in W7.

## After the PR

The r3 pin revision pins this PR head and the PR head tree into the blocks. Those blocks STOP until that revision is accepted. G-7: Helder merges. Do not mark the PR ready and do not merge from a bot.
