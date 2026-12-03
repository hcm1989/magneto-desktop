# v1.85 Windows prove steps

Helder runs these on Windows himself, one block per paste, in three windows. There is no live stage and no call to the Pi or to `192.168.68.109`. The API is the loopback fake `scripts/fake-magneto-api-v185.mjs` on `127.0.0.1:8765`. The only token is the dummy `dummy-v185-not-a-token`. The dev server is `127.0.0.1:1430`. Shots stay in `%USERPROFILE%\Pictures\magneto-v185\` and are never committed (hashes only). Do NOT create or pre-make the shots folder: D0 STOPs if it exists (even empty), and the first shot's save creates it after D0 OK. A folder left by an earlier attempt is what that STOP is for: move or rename it yourself (no block deletes anything).

The PowerShell 5.1 blocks live outside this repo, in a reviewed blocks folder pinned by its own `SHA256SUMS`. They prove the MERGED main. The merged sha is filled only by a new reviewed blocks folder, never by hand. A failure prints `STOP [Dn] ...` before the OK arm; no block uses `exit` and no block kills a process. Ctrl+C only in F or A, by Helder.

## Windows

- **W** (work): D0, D1, D2, D3, D4, D6 (probes), D7 (shots and leak scan), then a NEW window for D8.
- **F** (fake): D5F `node scripts/fake-magneto-api-v185.mjs` with one mode at a time.
- **A** (app): D5A `npx tauri dev` with `MAGNETO_API_BASE_URL=http://127.0.0.1:8765` and the dummy token, set in that window only.

## Layout

- Main clone `D:\JetBrains\RiderProjects\magneto-desktop`: read only (hashes of status, diff and untracked before and after). `git fetch` and `git worktree` write only into `.git`.
- LF worktree `D:\JetBrains\RiderProjects\magneto-desktop-v185-prove`, detached at the merged sha, `core.autocrlf=false`.
- Fresh evidence folder `%TEMP%\magneto-v185-evidence\` (D0 STOPs if it exists, and also if the shots folder exists). Gate `%TEMP%\magneto-v185-gate.txt`.

## Order

1. W: D0 (snapshot, env names only, ports 8765 and 1430 refused), D1 (merged sha, parent, tree, file list), D2 (worktree, LF only, no env file names), D3 (`npm install --no-package-lock`, as v1.82; `@tauri-apps/cli` 2.x), D4 (the explicit reviewed list of 45 node commands = the 44 plain `run: node` lines of ci.yml, line 66 holding two commands joined by `&&`, each run on its own with its own exit code, `check-midnights` among them; then `check-midnights` with `TZ` UTC and America/Los_Angeles; the five `--base` steps; `cargo test midnights_tests` 12 passed; writes the gate only when exactly 45 ran).
2. F: D5F with `$env:FAKE_MODE` = ok. A: D5A once (starts `tauri dev`; the app shows the card at once).
3. For each mode ok, fresh, empty, wait, tz, 401, badshape, hostile: Ctrl+C in A, Ctrl+C in F, D5F with that mode, D5A again (an app restart is the reload: the card fetches at start); W: D6 with the same mode, THEN take the shot (run D6 first, shoot second: D7 STOPs on a shot older than its `d6-<shot>.txt`; a retake is newer, which is fine); shot named ok, fresh, empty, wait, tz, unauth, bad, hostile. Never press F5 or Ctrl+R and never minimise the app (as v1.82).
4. down: Ctrl+C in A and F (no fake); D5A; W: D6 `down`; shot `down` ("midnights unreachable", no rows, no last good: a new app has none).
5. kept: Ctrl+C in A; D5F ok; D5A; wait for the rows; Ctrl+C in F; keep the window visible and wait up to 300 s (the next poll); the card dims with "midnights unreachable · last good HH:MM:SS · N s ago"; shot `kept`.
6. W: D7 (ten shots distinct and each at least as new as its d6 file, `cargo build`, `check-midnights --post-build`: binary fresh, dummy hits 0). New window: D8 (main clone unchanged).

## Reviewed blocks folder (r2) and notes

The blocks you paste come only from the reviewed blocks folder (never from this file). The reviewed pre-merge folder `blocks-draft-r2/` is pinned by its `SHA256SUMS`, sha256 `2e7efca3dbe9a62a18d6158acda0bc282c36e52156c188ed45c7154b20364e92`, 16 files. Its per-file sums:

```
3f3e712d6a4979b56be79a4e066cca95380824a5f8744d62d1f251808ab9107e  D0.ps1
7a82e09eecd8da9feae5a8604a2c94bda3c229e82eb013700763a58ac2475fbc  D0R.ps1
31ddc869e40f9de0ae8160136a4687b306967e04d2f255b7fb4cb0780070f969  D1.ps1
09e8083b22767e73fa28117b2cb4edb678fbe2d157c2fc5e8fca6fb8bb57b286  D2.ps1
ec407314abecb375773428863e8b20fe490062303f5d75b58adf144a167dfa18  D3.ps1
c4a9a24db55d0d188dc401fab6924fea6f78d1f4dda5a1b032aa73f34737452e  D4.ps1
f0b523f43714d0f3e82e8d6200e6287bb25b76c6735042a44b2d2ea4940c3f04  D5F.ps1
17855612c20f3f9c1a69fb8e27765bcb83b6e0fd7d579301ac9b10122d746d58  D5A.ps1
025bd9a94dc5a6f7b92068690366216baf0ee3a2ed4174c5c0b740bce4f5f074  D6.ps1
10917ec1cee6e698433508cc06bcbd9dcdbdd28be48c86d5068eda2b80b51dde  D7.ps1
0494bb88e3efb9ed56ddfce7b92400065ef8b1e5e4319ad8e1d836ca899769c5  D8.ps1
40b37d188cc49d79e5b4dd8602d54844571c29c3d220876ae7750379a21e442d  parse.ps1
7547f009afba46ac07d7cd8ab76ffa05239ca07ca74067b2f87f7b59a5630257  parse.out
70d87de774c90f142facff3a831fdb0b44ee5ed4a307ea6b4c1f96f56bbcab48  parse-negative.out
2930eb81bd34e9aa92b9c03f948b6eaaf385c7ddcdfd51fc5578102c7c1826fe  smoke.ps1
90c70b5ea1e3dc8ef447afa3c2d98748fa330419fad2d2e4771d9a56abbbc4cf  smoke.out
```

D1 in that folder holds a merged-sha placeholder and STOPs; the folder you run after the merge is a NEW reviewed folder whose D1 differs by that one line and has its own `SHA256SUMS`.

- D4 checks each ci.yml line for shell metacharacters (D4.ps1:7, defence in depth). Its class is `& | ; $ backtick < > " ' ( ) { }`: it has no backslash, `*`, `~`, `%` or `!`. The real gate is the exact in-order equality of the commands derived from ci.yml with the embedded list of 45, so any changed line STOPs anyway.
- D7 freshness proves "taken after the probe", not "shows the right state"; a silent in-place edit of a check script keeps exit 0 and is caught by D4's worktree-clean test, not by the count.
- The box checks ran on Linux (pwsh 7.4.6), not Windows PowerShell 5.1 and not as Helder's evidence.
