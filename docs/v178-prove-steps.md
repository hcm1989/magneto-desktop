# v1.78 Windows prove steps

Helder runs these on Windows, one stage per message. There is no live stage and no call to the Pi. Nothing is sent to 192.168.68.109. The loopback fake is `scripts/fake-magneto-api-v178.mjs` on 127.0.0.1:8765. The dev server is 127.0.0.1:1430. The only token is the dummy `dummy-v178-not-a-token` from that script. Shots stay in `%USERPROFILE%\Pictures\magneto-v178\` and are not committed.

Contract: v1.78 paper r1.1, sha256 8b6a2879a97dbb971fec239b295f776c30116e4ed070c708bcc8346ed17b25cb. The desktop link-health card shows `bad status payloads ignored: N since API start` when `totals.rejected_payloads` is an integer N ≥ 1, the same text as web v1.77. A value of 0, or a missing key, shows no line. An invalid value makes the whole card `link health unavailable (bad payload)`. Frontend only (`src/link-health.js`). Version 0.16.0. Rust is unchanged. Base 53692e1ed8682717995a0fac10ba912678cfd0b5, tree 7dde766c7d25e103854b248ae075badcf84d1c6f.

The PowerShell blocks below are the accepted paper's section 7.3 (P0, P1, P2, P2r, P3, P4, P5A, P5F, P5L, P6, P7, P7n, P8, P8pre), in that order. This file is the step list those blocks follow. Every block requires Windows PowerShell 5.1 Desktop (`powershell.exe`, not `pwsh`). Paste each block whole. A STOP line ends the stage. A STOP is harmless: fix the cause it names and re-paste the same block. Never edit a block by hand. `PASTE_*` literals stay as written until Nadinho fills them and Teca checks them, before Helder pastes.

Windows: **W7** (P0, P1, P2, P2r, P3, P4, P6, P7, P8pre, P8), **Window F** (P5F fake), **Window A** (P5A app), **Window L** (P5L, any time), **new window** (P7n). Main clone `D:\JetBrains\RiderProjects\magneto-desktop`. Worktree `D:\JetBrains\RiderProjects\magneto-desktop-v178-pr`. Evidence `%TEMP%\magneto-v178-evidence\p0.txt`. Gate `%TEMP%\magneto-v178-gate.txt`. Shots `%USERPROFILE%\Pictures\magneto-v178\`.

Literal fills: `PASTE_P0_HEAD`, `PASTE_P0_BRANCH`, `PASTE_P0_STATUS`, `PASTE_P0_DIFF` and `PASTE_P0_UNTRACKED` from the five P0 lines go into P1, P7 and P7n. `PASTE_PR_HEAD` and `PASTE_PR_TREE` from the PR head go into P1, P2r and P8.

## Rules

- P0, P5F, P5A, P5L, P6, P7, P7n, P8 and P8pre require Windows PowerShell 5.1 Desktop and STOP in any other edition. P1, P2, P2r, P3 and P4 have no edition gate of their own, so run them only in the same Windows PowerShell 5.1 window W7 after P0.
- Git in every block uses `git -c core.autocrlf=false -c core.eol=lf -c core.fsmonitor=false --no-optional-locks -C <path>`.
- Ctrl+C only in Window F (fake) or Window A (app). No block kills a process. Never hand-delete the worktree.
- P5A always sets the base URL to `http://127.0.0.1:8765`. A non-loopback base URL is a STOP.
- Do not read `.env` or `.env.local`. Blocks only Test-Path them.
- P0 is write-once. A second paste STOPs and points at `p0.txt`. P1 may be re-pasted: it re-checks main against the literals first and resets the P2–P4 flags. P2 re-pasted after `worktree add` succeeded STOPs at "worktree dir exists": then paste **P2r** (only if P1 is OK in this window, P2 is not OK, the dir exists, `PASTE_PR_HEAD` equals P1's head, and `worktree list --porcelain` shows that worktree exactly once, detached, at that head). P3 and P4 may be re-pasted. P5F and P5A are restartable (Ctrl+C, then paste again). If W7 is lost after P4, P6, P7 and P8 STOP; report that. P7n still works in a new window.
- P5L runs in Window L once after P5A first opens the app window, and again after every F start or restart: after S1 (`bad`), S2, S3, S4 and S5 (five runs; each 8765 pid must equal that F banner's pid), and after S6's Ctrl+C in F (6th run: 8765 has no listener and T78 is `refused`; P5L accepts 0 listeners on 8765 only in that case; 1430 must still be `open`). P5L is read-only.
- The fake's only edit is `$f8Mode`, one of `ok`, `rejected`, `absent`, `bad`, `401`, `404`. The only token is the dummy. Do not point the app at a non-loopback host.
- P8pre and P8 run only after Helder's own words on Q3. P8 removes the worktree. `--force` is allowed only when the sole status line is `?? src-tauri/gen/`.

## Message order

The fenced copies at the bottom stay in section 7.3 order. Run them in this order.

| msg | window | block | needs |
|---|---|---|---|
| M0 | W7 | P0 | Write-once snapshot of the main clone. Send the `[P0] PIN` lines. Refuses if `p0.txt` exists or P0 already ran. |
| M1 | W7 | P1 | Main clone equals the P0 literals before any fetch. Then `fetch --no-tags origin <PR head>`. Commit, tree, base tree `7dde766c`, merge-base `53692e1e`, the 10 files. |
| M2 | W7 | P2 | `worktree add --detach` at `D:\JetBrains\RiderProjects\magneto-desktop-v178-pr`. LF only. No env file. |
| M2r | W7 | P2r | Recovery only, when M2 stopped because the worktree dir already exists. |
| M3 | W7 | P3 | `npm install --no-package-lock` in the worktree. Node, npm, Tauri CLI 2.x. No lockfile. |
| M4 | W7 | P4 | 42 node checks, `node --check src/main.js`, and the three `--base` steps with `CONT_SES_NO_FETCH=1`, `TITLE_VER_NO_FETCH=1` and `LINK_REJ_NO_FETCH=1`. Writes the gate `V4OK <head>`. |
| M5 | F | P5F | Gate matches the worktree HEAD. 127.0.0.1:8765 was refused and is free. `$f8Mode` is the row's mode. Fake stays in the foreground. |
| M5a | A | P5A | Type the dummy by hand (see Header). Gate matches. 8765 is `open`, 1430 is `refused` and free. `TAURI_CLI_PORT=1430`. `npm run tauri dev`. Window A stays busy until Ctrl+C. |
| M5b | L | P5L | Listeners are loopback-only. Repeat on the cadence in Rules. |
| M6 | W7 | P6 | After Ctrl+C in A and in F. 8765 and 1430 are `refused`. Six shots present, non-empty, and distinct. Worktree status is only `?? src-tauri/gen/`. Gate removed. |
| M7 | W7 | P7 | Main clone equals the P0 literals. |
| M7n | new | P7n | Same check in a new window. Stage `pr` (later `post-merge`). |
| M8 | W7 | P8pre | Read-only reparse and long-path scan. Only after Q3. |
| M8a | W7 | P8 | Removes the worktree. Only after Q3, and only after P8pre. |

## Header

Shots go in `%USERPROFILE%\Pictures\magneto-v178\`. Window F's last log line must be visible in every shot. Never press F5, Ctrl+R or Ctrl+F5, and never reload, in any row. Never minimise the app. A Window A restart counts as a reload: in S2–S6 do not restart A. S1 is the only row that wants a fresh app start. "Switch F" means Ctrl+C in Window F, set `$f8Mode`, and re-paste P5F at once (within about 30 s, at most 2 missed polls). Polls run while the window is not hidden. Do not cover the app in a way that hides it; whether WebView2 reports hidden when the window is merely covered is unknown, so keep the app in front.

Before pasting P5A: clear the clipboard (copy a single space). After pasting P5A, click the window title bar to focus. Never right-click and never press Ctrl+V at the token prompt. Type `dummy-v178-not-a-token` by hand (22 characters), then Enter. The pasted block is itself on the clipboard, so copy the space again right after the paste lands. The P5A prompt waits. If P5A prints `STOP [P5A] typed token is not the v1.78 dummy: length=N (want 22) other=K`, only those counts appear. Length 0 means a stray Enter from the paste: re-paste P5A, wait for the prompt, and type by hand. If a real token or password was on the clipboard at any point, tell Benje so it can be revoked.

1. S1, `shot-bad.png`. P5F `bad` before P5A, then P5A (fresh app start, no last good). Fresh start only. Shoot after the first `mode=bad GET /telemetry/sabretooth/link-health` line. Must show `link health unavailable (bad payload)`, no data. Then P5L in Window L.
2. S2, `shot-absent.png`. Switch F to `absent`. A keeps running. No reload. Do not restart A. Shoot after the next `mode=absent GET …` line, card not dimmed. Normal card, no `bad status payloads ignored` line. Then P5L.
3. S3, `shot-ok.png`. Switch F to `ok`. No reload. Do not restart A. Shoot after `mode=ok GET …`, not dimmed. Normal card, no line (value 0). Then P5L.
4. S4, `shot-rejected.png`. Switch F to `rejected`. No reload. Do not restart A. Shoot after `mode=rejected GET …`, not dimmed. Must show `bad status payloads ignored: 2 since API start`. Then P5L.
5. S5, `shot-keep.png`. From S4, switch F to `401` within about 30 s of Ctrl+C. No reload (Ctrl+F5 forbidden). Do not restart A. A reload discards keep-last-good. Shoot as soon as the first `mode=401 GET /telemetry/sabretooth/link-health` line appears (the next poll, at most 30 s). If more than 60 s have passed since Ctrl+C in F: Ctrl+C, switch F back to `rejected`, wait for one undimmed poll, and redo S5. Must show the dimmed card with the line, footer `unauthorized (check MAGNETO_API_TOKEN) · last update 23:41`. Then P5L.
6. S6, `shot-down.png`. Ctrl+C in F and do not restart it. No reload. Do not restart A. Start a stopwatch at Ctrl+C in F and shoot at 130 s or later. The last good poll was the last `mode=rejected` line. The `mode=401` lines are failures, so this is more than 90 s after the last good poll, and the 4th failed poll has landed. Must show `link health unreachable` alone, no rows, no line, no kept card. Then P5L: 8765 has no listener and is `refused`; 1430 is still `open`.

Keep-last-good, in the words the paper records: "Do not reload or Ctrl+F5. Restart F with the error mode within about 30 s of Ctrl+C (at most 2 missed polls). Shoot after the next poll (<= 30 s)." The down row: "Ctrl+C F, then wait more than 90 s after the last good poll (more than KEEP_FAILS=3 failed polls), with no reload. Expect the error alone, with no rows and no rejected line." Polls run whenever the window is not hidden. A reload or a Window A restart starts empty, and the 4th consecutive failure drops the data.

Then Ctrl+C in A, run P6, P7 and P7n. P8pre and P8 only after Q3.

## After the PR

Do not mark this PR ready and do not merge from a bot. Helder merges. DO NOT MERGE without Helder.

## P0

Write-once snapshot of the main clone. OK line `[P0] OK written once …`.

```powershell
. { $p0Ev = Join-Path $env:TEMP 'magneto-v178-evidence'; $p0Out = Join-Path $p0Ev 'p0.txt'
  if ($P78Ok -or ($null -ne (Get-Variable -Name P78_HEAD -Scope Global -ErrorAction SilentlyContinue))) { echo ('STOP [P0] P0 already ran in this window: never overwritten; send the earlier [P0] lines to Benje from ' + $p0Out) } elseif (Test-Path -LiteralPath $p0Out) { echo ('STOP [P0] P0 output already exists: never overwritten; send its five lines to Benje: ' + $p0Out) } else {
    $p0Eap = $ErrorActionPreference; $p0Main = 'D:\JetBrains\RiderProjects\magneto-desktop'; $p0Wt = 'D:\JetBrains\RiderProjects\magneto-desktop-v178-pr'; $p0WtF = 'D:/JetBrains/RiderProjects/magneto-desktop-v178-pr'; $p0Gate = Join-Path $env:TEMP 'magneto-v178-gate.txt'
    $g = @('-c', 'core.autocrlf=false', '-c', 'core.eol=lf', '-c', 'core.fsmonitor=false', '--no-optional-locks')
    function H78 { param($x) $s = [string]::Join("`n", @($x | ForEach-Object { [string]$_ })); $a = [System.Security.Cryptography.SHA256]::Create(); try { -join ($a.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($s)) | ForEach-Object { $_.ToString('X2') }) } finally { $a.Dispose() } }
    function T78 { param([int]$p) $st = 'error'; $c = New-Object System.Net.Sockets.TcpClient; try { $c.Connect('127.0.0.1', $p); if ($c.Connected) { $st = 'open' } } catch { $e = $_.Exception; while ($null -ne $e) { if ($e -is [System.Net.Sockets.SocketException]) { if ($e.SocketErrorCode -eq [System.Net.Sockets.SocketError]::ConnectionRefused) { $st = 'refused' }; break }; $e = $e.InnerException } } finally { $c.Close() }; $st }
    $p0Ps51 = ($PSVersionTable.PSVersion.Major -eq 5) -and ([string]$PSVersionTable.PSEdition -ceq 'Desktop'); $p0NoNet = $null -eq (Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue)
    echo ('[P0] PS ' + [string]$PSVersionTable.PSVersion + ' edition=' + [string]$PSVersionTable.PSEdition + '; token set=' + ($null -ne $env:MAGNETO_API_TOKEN) + ' base url set=' + ($null -ne $env:MAGNETO_API_BASE_URL) + ' tauri port set=' + ($null -ne $env:TAURI_CLI_PORT) + ' (booleans only; all cleared now)')
    Remove-Item Env:MAGNETO_API_TOKEN -ErrorAction SilentlyContinue; Remove-Item Env:MAGNETO_API_BASE_URL -ErrorAction SilentlyContinue; Remove-Item Env:FAKE_MODE -ErrorAction SilentlyContinue; Remove-Item Env:TAURI_CLI_PORT -ErrorAction SilentlyContinue; Remove-Item -LiteralPath $p0Gate -ErrorAction SilentlyContinue
    $p0C = @(1, 1, 1, 1, 1, 1); $p0H = @(); $p0B = @(); $p0S = @(); $p0D = @(); $p0U = @(); $p0W = @(); $p0Ap = $env:GIT_ATTR_NOSYSTEM
    if (-not $p0Ps51) { echo 'STOP [P0] not Windows PowerShell 5.x Desktop' } elseif ($p0NoNet) { echo 'STOP [P0] Get-NetTCPConnection not found: the 8765/1430 listener checks would fail open' } elseif (-not (Test-Path -LiteralPath $p0Main -PathType Container)) { echo 'STOP [P0] main clone folder not found' } else {
      try { $ErrorActionPreference = 'Continue'; $env:GIT_ATTR_NOSYSTEM = '1'
        $p0H = @(git -C $p0Main @g rev-parse HEAD 2>&1); $p0C[0] = $LASTEXITCODE
        $p0B = @(git -C $p0Main @g rev-parse --abbrev-ref HEAD 2>&1); $p0C[1] = $LASTEXITCODE
        $p0S = @(git -C $p0Main @g status --porcelain=v1 --untracked-files=all 2>&1); $p0C[2] = $LASTEXITCODE
        $p0D = @(git -C $p0Main @g diff --no-ext-diff --no-textconv --no-color 2>&1); $p0C[3] = $LASTEXITCODE
        $p0U = @(git -C $p0Main @g ls-files --others --exclude-standard 2>&1); $p0C[4] = $LASTEXITCODE
        $p0W = @(git -C $p0Main @g worktree list --porcelain 2>&1); $p0C[5] = $LASTEXITCODE
      } finally { $ErrorActionPreference = $p0Eap; if ($null -eq $p0Ap) { Remove-Item Env:GIT_ATTR_NOSYSTEM -ErrorAction SilentlyContinue } else { $env:GIT_ATTR_NOSYSTEM = $p0Ap } }
      $p0Reg = @($p0W | Where-Object { [string]$_ -ceq ('worktree ' + $p0WtF) })
      $p0L = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -eq 8765 -or $_.LocalPort -eq 1430 }); $p0T8 = T78 8765; $p0T14 = T78 1430
      echo ('[P0] probe 8765=' + $p0T8 + ' 1430=' + $p0T14 + ' listeners=' + $p0L.Count + ' (both must be refused and 0)')
      if (@($p0C | Where-Object { $_ -ne 0 }).Count -ne 0) { echo ('STOP [P0] git exit ' + ($p0C -join ',')) } elseif ([string]$p0H[0] -cnotmatch '^[0-9a-f]{40}$') { echo 'STOP [P0] head' } elseif ([string]$p0B[0] -cnotmatch '^[A-Za-z0-9._/-]{1,100}$') { echo 'STOP [P0] branch' } elseif (Test-Path -LiteralPath $p0Gate) { echo 'STOP [P0] gate file could not be removed' } elseif (Test-Path -LiteralPath $p0Wt) { echo 'STOP [P0] worktree dir exists' } elseif ($p0Reg.Count -ne 0) { echo 'STOP [P0] a v178 worktree is still registered: report' } elseif ($p0L.Count -ne 0 -or $p0T8 -cne 'refused' -or $p0T14 -cne 'refused') { echo 'STOP [P0] port 8765 or 1430 in use or not cleanly refused (T7 guard)' } else {
        $p0Lines = @(('[P0] head=' + [string]$p0H[0]), ('[P0] branch=' + [string]$p0B[0]), ('[P0] status=' + (H78 $p0S)), ('[P0] diff=' + (H78 $p0D)), ('[P0] untracked=' + (H78 $p0U)))
        $null = New-Item -ItemType Directory -Path $p0Ev -Force -ErrorAction SilentlyContinue
        if (Test-Path -LiteralPath $p0Out) { echo 'STOP [P0] P0 output appeared during this run: never overwritten' } else { Set-Content -LiteralPath $p0Out -Value $p0Lines -Encoding Ascii
          if (-not (Test-Path -LiteralPath $p0Out -PathType Leaf)) { echo 'STOP [P0] P0 output not written' } else { $global:P78_HEAD = [string]$p0H[0]; $global:P78Ok = $true; $p0Lines | ForEach-Object { echo $_ }; echo ('[P0] OK written once to ' + $p0Out + ' (send the five lines to Benje)') } }
      } } } }
```

## P1

Main clone equals the P0 literals, then the PR head pins. OK line `[P1] OK head=…`.

```powershell
. { $D78P1Ok = $false; $D78P2Ok = $false; $D78P3Ok = $false; $D78P4Ok = $false; $p1Eap = $ErrorActionPreference; $p1Main = 'D:\JetBrains\RiderProjects\magneto-desktop'; $p1Base = '53692e1ed8682717995a0fac10ba912678cfd0b5'; $p1BaseTree = '7dde766c7d25e103854b248ae075badcf84d1c6f'; $p1P0Out = Join-Path (Join-Path $env:TEMP 'magneto-v178-evidence') 'p0.txt'
  $g = @('-c', 'core.autocrlf=false', '-c', 'core.eol=lf', '-c', 'core.fsmonitor=false', '--no-optional-locks')
  function H78 { param($x) $s = [string]::Join("`n", @($x | ForEach-Object { [string]$_ })); $a = [System.Security.Cryptography.SHA256]::Create(); try { -join ($a.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($s)) | ForEach-Object { $_.ToString('X2') }) } finally { $a.Dispose() } }
  $p1PinH = 'PASTE_P0_HEAD'; $p1PinB = 'PASTE_P0_BRANCH'; $p1PinS = 'PASTE_P0_STATUS'; $p1PinD = 'PASTE_P0_DIFF'; $p1PinU = 'PASTE_P0_UNTRACKED'
  $p1Head = 'PASTE_PR_HEAD'; $p1Tree = 'PASTE_PR_TREE'
  $p1Files = @('.github/workflows/ci.yml', 'README.md', 'docs/v178-prove-steps.md', 'scripts/check-continuity-sessions.mjs', 'scripts/check-link-health.mjs', 'scripts/check-link-rejected.mjs', 'scripts/fake-magneto-api-v178.mjs', 'scripts/fixtures/link-health-golden.json', 'scripts/gen-link-health-golden.mjs', 'src/link-health.js')
  $p1PinsOk = ($p1PinH -cmatch '^[0-9a-f]{40}$') -and ($p1PinB -cmatch '^[A-Za-z0-9._/-]{1,100}$') -and -not ($p1PinB.StartsWith('PASTE_', [System.StringComparison]::Ordinal)) -and ($p1PinS -cmatch '^[0-9A-F]{64}$') -and ($p1PinD -cmatch '^[0-9A-F]{64}$') -and ($p1PinU -cmatch '^[0-9A-F]{64}$')
  $p1C = @(1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1); $p1T = @(); $p1R = @(); $p1BT = @(); $p1MB = @(); $p1F = @(); $p1H = @(); $p1B = @(); $p1S = @(); $p1D = @(); $p1U = @(); $p1Ap = $env:GIT_ATTR_NOSYSTEM; $p1Same = $false
  if (-not (Test-Path -LiteralPath $p1P0Out -PathType Leaf)) { echo 'STOP [P1] P0 output missing: P0 never OK' } elseif (-not $p1PinsOk) { echo 'STOP [P1] PASTE_P0_* literals not pasted or damaged' } elseif ($p1Head -cnotmatch '^[0-9a-f]{40}$') { echo 'STOP [P1] PR head literal not pasted or damaged' } elseif ($p1Tree -cnotmatch '^[0-9a-f]{40}$') { echo 'STOP [P1] PR tree literal not pasted or damaged' } else {
    try { $ErrorActionPreference = 'Continue'; $env:GIT_ATTR_NOSYSTEM = '1'
      $p1H = @(git -C $p1Main @g rev-parse HEAD 2>&1); $p1C[0] = $LASTEXITCODE
      $p1B = @(git -C $p1Main @g rev-parse --abbrev-ref HEAD 2>&1); $p1C[1] = $LASTEXITCODE
      $p1S = @(git -C $p1Main @g status --porcelain=v1 --untracked-files=all 2>&1); $p1C[2] = $LASTEXITCODE
      $p1D = @(git -C $p1Main @g diff --no-ext-diff --no-textconv --no-color 2>&1); $p1C[3] = $LASTEXITCODE
      $p1U = @(git -C $p1Main @g ls-files --others --exclude-standard 2>&1); $p1C[4] = $LASTEXITCODE
      $p1Same = ([string]$p1H[0] -ceq $p1PinH) -and ([string]$p1B[0] -ceq $p1PinB) -and ((H78 $p1S) -ceq $p1PinS) -and ((H78 $p1D) -ceq $p1PinD) -and ((H78 $p1U) -ceq $p1PinU)
      if ($p1Same -and @($p1C[0..4] | Where-Object { $_ -ne 0 }).Count -eq 0) {
        $null = @(git -C $p1Main @g -c gc.auto=0 -c maintenance.auto=false fetch --no-tags origin $p1Head 2>&1); $p1C[5] = $LASTEXITCODE
        $p1T = @(git -C $p1Main @g cat-file -t $p1Head 2>&1); $p1C[6] = $LASTEXITCODE
        $p1R = @(git -C $p1Main @g rev-parse ($p1Head + '^{tree}') 2>&1); $p1C[7] = $LASTEXITCODE
        $p1BT = @(git -C $p1Main @g rev-parse ($p1Base + '^{tree}') 2>&1); $p1C[8] = $LASTEXITCODE
        $p1MB = @(git -C $p1Main @g merge-base $p1Base $p1Head 2>&1); $p1C[9] = $LASTEXITCODE
        $p1F = @(git -C $p1Main @g diff --no-renames --name-only $p1Base $p1Head 2>&1); $p1C[10] = $LASTEXITCODE }
    } finally { $ErrorActionPreference = $p1Eap; if ($null -eq $p1Ap) { Remove-Item Env:GIT_ATTR_NOSYSTEM -ErrorAction SilentlyContinue } else { $env:GIT_ATTR_NOSYSTEM = $p1Ap } }
    $p1X = @(Compare-Object -CaseSensitive -ReferenceObject $p1Files -DifferenceObject @($p1F | ForEach-Object { [string]$_ }))
    if (@($p1C[0..4] | Where-Object { $_ -ne 0 }).Count -ne 0) { echo ('STOP [P1] git exit ' + ($p1C -join ',')) } elseif (-not $p1Same) { echo ('STOP [P1] main clone is not the P0 pin (nothing fetched): head pin=' + $p1PinH + ' now=' + [string]$p1H[0] + ' branch pin=' + $p1PinB + ' now=' + [string]$p1B[0]); echo ('[P1] status pin=' + $p1PinS + ' now=' + (H78 $p1S)); echo ('[P1] diff pin=' + $p1PinD + ' now=' + (H78 $p1D)); echo ('[P1] untracked pin=' + $p1PinU + ' now=' + (H78 $p1U)) } elseif (@($p1C[5..10] | Where-Object { $_ -ne 0 }).Count -ne 0) { echo ('STOP [P1] git exit ' + ($p1C -join ',')) } elseif ([string]$p1T[0] -cne 'commit') { echo 'STOP [P1] PR head is not a commit' } elseif ([string]$p1R[0] -cne $p1Tree) { echo ('STOP [P1] PR tree is ' + [string]$p1R[0]) } elseif ([string]$p1BT[0] -cne $p1BaseTree) { echo 'STOP [P1] base tree is not 7dde766c' } elseif ([string]$p1MB[0] -cne $p1Base) { echo 'STOP [P1] merge-base is not 53692e1e' } elseif ($p1F.Count -ne $p1Files.Count -or $p1X.Count -ne 0) { echo ('STOP [P1] files ' + $p1F.Count + ' (want ' + $p1Files.Count + ')') } else { $global:D78_HEAD = $p1Head; $D78P1Ok = $true; echo ('[P1] OK head=' + $p1Head + ' tree=' + $p1Tree + ' base=53692e1e files=' + $p1F.Count + '; main equals the P0 pins') }
  } }
```

## P2

Detached worktree, LF only, no env file. OK line `[P2] OK …`.

```powershell
. { $D78P2Ok = $false; $D78P3Ok = $false; $D78P4Ok = $false; $p2Eap = $ErrorActionPreference; $p2Main = 'D:\JetBrains\RiderProjects\magneto-desktop'; $p2Wt = 'D:\JetBrains\RiderProjects\magneto-desktop-v178-pr'
  $g = @('-c', 'core.autocrlf=false', '-c', 'core.eol=lf', '-c', 'core.fsmonitor=false', '--no-optional-locks')
  $p2Env = @('.env', '.env.local', '.env.development', '.env.development.local', '.env.production', '.env.production.local', '.env.test', '.env.test.local')
  function DW78 { param($start) $hit = @(); $p = [System.IO.Path]::GetFullPath($start); while (-not [string]::IsNullOrEmpty($p)) { foreach ($n in @('.env', '.env.local')) { if (Test-Path -LiteralPath (Join-Path $p $n)) { $hit += (Join-Path $p $n) } }; $u = [System.IO.Path]::GetDirectoryName($p); if ([string]::IsNullOrEmpty($u) -or $u -ceq $p) { $p = $null } else { $p = $u } }; $hit }
  $p2C = @(1, 1, 1, 1, 1); $p2VC = 1; $p2H = @(); $p2E = @(); $p2S = @(); $p2T = @(); $p2V = @(); $p2Ap = $env:GIT_ATTR_NOSYSTEM
  if (-not $D78P1Ok -or $null -eq $D78_HEAD) { echo 'STOP [P2] P1 not OK in this window' } elseif (Test-Path -LiteralPath $p2Wt) { echo 'STOP [P2] worktree dir exists (a re-paste after OK: use P2r, never remove by hand)' } else {
    try { $ErrorActionPreference = 'Continue'; $p2V = @(git -C $p2Main @g var GIT_ATTR_SYSTEM 2>&1); $p2VC = $LASTEXITCODE; $env:GIT_ATTR_NOSYSTEM = '1'
      $null = @(git -C $p2Main @g worktree add --detach $p2Wt $D78_HEAD 2>&1); $p2C[0] = $LASTEXITCODE
      if ($p2C[0] -eq 0) { $p2H = @(git -C $p2Wt @g rev-parse HEAD 2>&1); $p2C[1] = $LASTEXITCODE; $p2E = @(git -C $p2Wt @g ls-files --eol 2>&1); $p2C[2] = $LASTEXITCODE; $p2S = @(git -C $p2Wt @g status --porcelain=v1 2>&1); $p2C[3] = $LASTEXITCODE; $p2T = @(git -C $p2Wt @g ls-files -- @p2Env 2>&1); $p2C[4] = $LASTEXITCODE }
    } finally { $ErrorActionPreference = $p2Eap; if ($null -eq $p2Ap) { Remove-Item Env:GIT_ATTR_NOSYSTEM -ErrorAction SilentlyContinue } else { $env:GIT_ATTR_NOSYSTEM = $p2Ap } }
    $p2Crlf = @($p2E | Where-Object { [string]$_ -cmatch '(^|\s)(i|w)/(crlf|mixed)' }); $p2Attr = @($p2E | Where-Object { [string]$_ -cmatch '(^|\s)attr/[^\s]' })
    $p2N = @($p2Env | Where-Object { (Test-Path -LiteralPath (Join-Path $p2Wt $_)) -or (Test-Path -LiteralPath (Join-Path (Join-Path $p2Wt 'src-tauri') $_)) }); $p2Dw = @(DW78 (Join-Path $p2Wt 'src-tauri'))
    $p2Sys = [string]$p2V[0]; $p2SysP = $false; if ($p2VC -eq 0 -and $p2Sys.Length -gt 0) { $p2SysP = Test-Path -LiteralPath $p2Sys -PathType Leaf }
    echo ('[P2] report-only: git var GIT_ATTR_SYSTEM exit=' + $p2VC + ' path=' + $p2Sys + ' present=' + $p2SysP + ' (never read; the worktree git calls here run with GIT_ATTR_NOSYSTEM=1, this block only)')
    if (@($p2C | Where-Object { $_ -ne 0 }).Count -ne 0) { echo ('STOP [P2] git exit ' + ($p2C -join ',')) } elseif ([string]$p2H[0] -cne $D78_HEAD) { echo 'STOP [P2] worktree HEAD' } elseif ($p2E.Count -eq 0) { echo 'STOP [P2] ls-files --eol printed nothing' } elseif ($p2Crlf.Count -ne 0) { echo ('STOP [P2] CRLF or mixed files: ' + $p2Crlf.Count) } elseif ($p2Attr.Count -ne 0) { echo ('STOP [P2] text/eol attributes in effect on ' + $p2Attr.Count + ' files (repo-scoped check): report') } elseif ($p2S.Count -ne 0) { echo 'STOP [P2] worktree not clean' } elseif ($p2T.Count -ne 0) { echo 'STOP [P2] tracked env file name' } elseif ($p2N.Count -ne 0) { echo ('STOP [P2] env file name present: ' + ($p2N -join ',')) } elseif ($p2Dw.Count -ne 0) { echo ('STOP [P2] dotenv file on the src-tauri ancestor walk: ' + ($p2Dw -join ', ') + ' (names only; never read)') } else { $D78P2Ok = $true; echo ('[P2] OK ' + $p2Wt + ' at ' + $D78_HEAD + ' LF only, attr/ empty, clean, env names=0') }
  } }
```

## P2r

Recovery when P2 stopped because the worktree directory already exists. OK line `[P2r] OK …`.

```powershell
. { $p2rEap = $ErrorActionPreference; $p2rMain = 'D:\JetBrains\RiderProjects\magneto-desktop'; $p2rWt = 'D:\JetBrains\RiderProjects\magneto-desktop-v178-pr'; $p2rWtF = 'D:/JetBrains/RiderProjects/magneto-desktop-v178-pr'; $p2rPin = 'PASTE_PR_HEAD'
  $g = @('-c', 'core.autocrlf=false', '-c', 'core.eol=lf', '-c', 'core.fsmonitor=false', '--no-optional-locks')
  $p2Env = @('.env', '.env.local', '.env.development', '.env.development.local', '.env.production', '.env.production.local', '.env.test', '.env.test.local')
  function DW78 { param($start) $hit = @(); $p = [System.IO.Path]::GetFullPath($start); while (-not [string]::IsNullOrEmpty($p)) { foreach ($n in @('.env', '.env.local')) { if (Test-Path -LiteralPath (Join-Path $p $n)) { $hit += (Join-Path $p $n) } }; $u = [System.IO.Path]::GetDirectoryName($p); if ([string]::IsNullOrEmpty($u) -or $u -ceq $p) { $p = $null } else { $p = $u } }; $hit }
  $p2rC = @(1, 1, 1, 1, 1); $p2rL = @(); $p2rH = @(); $p2rE = @(); $p2rS = @(); $p2rT = @(); $p2rAp = $env:GIT_ATTR_NOSYSTEM
  if (-not $D78P1Ok) { echo 'STOP [P2r] P1 not OK in this window' } elseif ($D78P2Ok) { echo 'STOP [P2r] P2 already OK: recovery not needed' } elseif ($p2rPin -cnotmatch '^[0-9a-f]{40}$') { echo 'STOP [P2r] PR head literal not pasted or damaged' } elseif (-not (Test-Path -LiteralPath $p2rWt -PathType Container)) { echo 'STOP [P2r] worktree dir missing: use P2' } elseif ([string]$D78_HEAD -cne $p2rPin) { echo ('STOP [P2r] P1 head is not the pinned literal: ' + [string]$D78_HEAD) } else {
    try { $ErrorActionPreference = 'Continue'; $env:GIT_ATTR_NOSYSTEM = '1'
      $p2rL = @(git -C $p2rMain @g worktree list --porcelain 2>&1); $p2rC[0] = $LASTEXITCODE
      $p2rH = @(git -C $p2rWt @g rev-parse HEAD 2>&1); $p2rC[1] = $LASTEXITCODE
      $p2rE = @(git -C $p2rWt @g ls-files --eol 2>&1); $p2rC[2] = $LASTEXITCODE
      $p2rS = @(git -C $p2rWt @g status --porcelain=v1 2>&1); $p2rC[3] = $LASTEXITCODE
      $p2rT = @(git -C $p2rWt @g ls-files -- @p2Env 2>&1); $p2rC[4] = $LASTEXITCODE
    } finally { $ErrorActionPreference = $p2rEap; if ($null -eq $p2rAp) { Remove-Item Env:GIT_ATTR_NOSYSTEM -ErrorAction SilentlyContinue } else { $env:GIT_ATTR_NOSYSTEM = $p2rAp } }
    $p2rIn = $false; $p2rReg = 0; $p2rHd = $false; $p2rDt = $false
    foreach ($p2rX in $p2rL) { $p2rLn = [string]$p2rX
      if ($p2rLn -ceq ('worktree ' + $p2rWtF)) { $p2rIn = $true; $p2rReg = $p2rReg + 1 } elseif ($p2rLn -ceq '' -or $p2rLn.StartsWith('worktree ', [System.StringComparison]::Ordinal)) { $p2rIn = $false } elseif ($p2rIn -and $p2rLn -ceq ('HEAD ' + $p2rPin)) { $p2rHd = $true } elseif ($p2rIn -and $p2rLn -ceq 'detached') { $p2rDt = $true } }
    $p2rCrlf = @($p2rE | Where-Object { [string]$_ -cmatch '(^|\s)(i|w)/(crlf|mixed)' }); $p2rAttr = @($p2rE | Where-Object { [string]$_ -cmatch '(^|\s)attr/[^\s]' })
    $p2rN = @($p2Env | Where-Object { (Test-Path -LiteralPath (Join-Path $p2rWt $_)) -or (Test-Path -LiteralPath (Join-Path (Join-Path $p2rWt 'src-tauri') $_)) }); $p2rDw = @(DW78 (Join-Path $p2rWt 'src-tauri'))
    if (@($p2rC | Where-Object { $_ -ne 0 }).Count -ne 0) { echo ('STOP [P2r] git exit ' + ($p2rC -join ',')) } elseif ($p2rReg -ne 1 -or -not $p2rHd -or -not $p2rDt) { echo ('STOP [P2r] worktree not registered as ' + $p2rWtF + ' HEAD ' + $p2rPin + ' detached: entries=' + $p2rReg + ' head=' + $p2rHd + ' detached=' + $p2rDt) } elseif ([string]$p2rH[0] -cne $p2rPin) { echo ('STOP [P2r] worktree HEAD ' + [string]$p2rH[0]) } elseif ($p2rE.Count -eq 0) { echo 'STOP [P2r] ls-files --eol printed nothing' } elseif ($p2rCrlf.Count -ne 0) { echo ('STOP [P2r] CRLF or mixed files: ' + $p2rCrlf.Count) } elseif ($p2rAttr.Count -ne 0) { echo ('STOP [P2r] text/eol attributes in effect on ' + $p2rAttr.Count + ' files (repo-scoped check): report') } elseif ($p2rS.Count -ne 0) { echo 'STOP [P2r] worktree not clean' } elseif ($p2rT.Count -ne 0) { echo 'STOP [P2r] tracked env file name' } elseif ($p2rN.Count -ne 0) { echo ('STOP [P2r] env file name present: ' + ($p2rN -join ',')) } elseif ($p2rDw.Count -ne 0) { echo ('STOP [P2r] dotenv file on the src-tauri ancestor walk: ' + ($p2rDw -join ', ') + ' (names only; never read)') } else { $D78P2Ok = $true; echo ('[P2r] OK ' + $p2rWt + ' at ' + $p2rPin + ' LF only, attr/ empty, clean, env names=0, registered') }
  } }
```

## P3

`npm install --no-package-lock` in the worktree. OK line `[P3] OK …`.

```powershell
. { $D78P3Ok = $false; $D78P4Ok = $false; $p3Eap = $ErrorActionPreference; $p3Wt = 'D:\JetBrains\RiderProjects\magneto-desktop-v178-pr'; $p3Here = Get-Location; $p3O = @(); $p3S = @(); $p3Nv = @(); $p3Mv = @(); $p3Tv = @(); $p3C = @(1, 1, 1, 1, 1); $p3Ap = $env:GIT_ATTR_NOSYSTEM
  $g = @('-c', 'core.autocrlf=false', '-c', 'core.eol=lf', '-c', 'core.fsmonitor=false', '--no-optional-locks')
  if (-not $D78P2Ok) { echo 'STOP [P3] P2 (or P2r) not OK in this window' } elseif (Test-Path -LiteralPath (Join-Path $p3Wt 'package-lock.json')) { echo 'STOP [P3] package-lock.json exists in the worktree: desktop has no lock; report' } else {
    try { $ErrorActionPreference = 'Continue'; Set-Location -LiteralPath $p3Wt; $p3O = @(npm install --no-package-lock 2>&1); $p3C[0] = $LASTEXITCODE; $p3Nv = @(node --version 2>&1); $p3C[1] = $LASTEXITCODE; $p3Mv = @(npm --version 2>&1); $p3C[2] = $LASTEXITCODE; $p3Tv = @(npx --no-install tauri --version 2>&1); $p3C[3] = $LASTEXITCODE
      $env:GIT_ATTR_NOSYSTEM = '1'; $p3S = @(git -C $p3Wt @g status --porcelain=v1 2>&1); $p3C[4] = $LASTEXITCODE
    } finally { $ErrorActionPreference = $p3Eap; Set-Location -LiteralPath $p3Here; if ($null -eq $p3Ap) { Remove-Item Env:GIT_ATTR_NOSYSTEM -ErrorAction SilentlyContinue } else { $env:GIT_ATTR_NOSYSTEM = $p3Ap } }
    $p3O | Select-Object -Last 4 | ForEach-Object { echo ([string]$_) }
    echo ('[P3] node ' + [string]$p3Nv[0] + ' npm ' + [string]$p3Mv[0] + ' tauri ' + [string]$p3Tv[0])
    if ($p3C[0] -ne 0) { echo ('STOP [P3] npm install exit ' + $p3C[0]) } elseif ($p3C[1] -ne 0 -or $p3C[2] -ne 0 -or $p3C[3] -ne 0) { echo ('STOP [P3] version print exit ' + ($p3C -join ',')) } elseif ([string]$p3Tv[0] -cnotmatch '(^|[^0-9])2\.[0-9]+\.[0-9]+') { echo 'STOP [P3] tauri CLI is not 2.x' } elseif (Test-Path -LiteralPath (Join-Path $p3Wt 'package-lock.json')) { echo 'STOP [P3] npm wrote package-lock.json: report; do not delete it' } elseif ($p3C[4] -ne 0 -or $p3S.Count -ne 0) { echo 'STOP [P3] worktree changed after npm install' } else { $D78P3Ok = $true; echo '[P3] OK npm install --no-package-lock in the worktree only; worktree status empty' }
  } }
```

## P4

42 checks, `node --check`, three `--base` steps, then the gate. OK line `[P4] OK 42/42 …`.

```powershell
. { $D78P4Ok = $false; $p4Eap = $ErrorActionPreference; $p4Wt = 'D:\JetBrains\RiderProjects\magneto-desktop-v178-pr'; $p4Gate = Join-Path $env:TEMP 'magneto-v178-gate.txt'; $p4Here = Get-Location; $p4Ap = $env:GIT_ATTR_NOSYSTEM
  $g = @('-c', 'core.autocrlf=false', '-c', 'core.eol=lf', '-c', 'core.fsmonitor=false', '--no-optional-locks')
  $p4List = @('eurh', 'billcard', 'groups', 'hours', 'ingest', 'days', 'days-range', 'days-catchup', 'offline', 'banner-top', 'peak', 'nearlimit', 'nearlimit-card', 'inputs', 'inputs-batch', 'loadshed', 'loadshed-summary', 'bus', 'energy-polish', 'dst-offset', 'sr-dst', 'sr-axis', 'sr-week', 'bar-sr', 'snapshot', 'mystique-snapshot', 'energy-snapshot', 'relays', 'link-health', 'csp', 'no-raw-html', 'friendly-errors', 'leaves-age', 'dht-stats', 'energy-cost', 'continuity', 'power-stats', 'energy-months', 'integrity-card', 'continuity-sessions', 'title-version', 'link-rejected')
  $p4Bad = @(); $p4Ck = 1; $p4B1 = @(); $p4B2 = @(); $p4B3 = @(); $p4BC = @(1, 1, 1); $p4S = @(); $p4SC = 1; $p4H = @(); $p4HC = 1
  if (-not $D78P3Ok) { echo 'STOP [P4] P3 not OK in this window' } elseif ($null -eq $D78_HEAD) { echo 'STOP [P4] no P1 head in this window' } else {
    Remove-Item -LiteralPath $p4Gate -ErrorAction SilentlyContinue
    try { $ErrorActionPreference = 'Continue'; Set-Location -LiteralPath $p4Wt; $env:GIT_ATTR_NOSYSTEM = '1'
      foreach ($p4N in $p4List) { $p4O = @(node ('scripts/check-' + $p4N + '.mjs') 2>&1); $p4X = $LASTEXITCODE; echo ('[P4] check-' + $p4N + ' exit=' + $p4X + ' last=' + [string]($p4O | Select-Object -Last 1)); if ($p4X -ne 0) { $p4Bad += $p4N } }
      $null = @(node --check src/main.js 2>&1); $p4Ck = $LASTEXITCODE
      $env:CONT_SES_BASE = '7e60f08ef1ef8cb029663cfd527f2788781377fc'; $env:CONT_SES_NO_FETCH = '1'; $p4B1 = @(node scripts/check-continuity-sessions.mjs --base 2>&1); $p4BC[0] = $LASTEXITCODE
      $env:TITLE_VER_BASE = 'b3181397b7bc06bd843719d4294db247185abdd9'; $env:TITLE_VER_NO_FETCH = '1'; $p4B2 = @(node scripts/check-title-version.mjs --base 2>&1); $p4BC[1] = $LASTEXITCODE
      $env:LINK_REJ_BASE = '53692e1ed8682717995a0fac10ba912678cfd0b5'; $env:LINK_REJ_NO_FETCH = '1'; $p4B3 = @(node scripts/check-link-rejected.mjs --base 2>&1); $p4BC[2] = $LASTEXITCODE
      $p4S = @(git -C $p4Wt @g status --porcelain=v1 2>&1); $p4SC = $LASTEXITCODE; $p4H = @(git -C $p4Wt @g rev-parse HEAD 2>&1); $p4HC = $LASTEXITCODE
    } finally { $ErrorActionPreference = $p4Eap; Set-Location -LiteralPath $p4Here; foreach ($p4V in @('CONT_SES_BASE', 'CONT_SES_NO_FETCH', 'TITLE_VER_BASE', 'TITLE_VER_NO_FETCH', 'LINK_REJ_BASE', 'LINK_REJ_NO_FETCH')) { Remove-Item -LiteralPath ('Env:' + $p4V) -ErrorAction SilentlyContinue }; if ($null -eq $p4Ap) { Remove-Item Env:GIT_ATTR_NOSYSTEM -ErrorAction SilentlyContinue } else { $env:GIT_ATTR_NOSYSTEM = $p4Ap } }
    $p4L1 = [string]($p4B1 | Select-Object -Last 1); $p4L2 = [string]($p4B2 | Select-Object -Last 1); $p4L3 = [string]($p4B3 | Select-Object -Last 1)
    echo ('[P4] base continuity exit=' + $p4BC[0] + ' last=' + $p4L1); echo ('[P4] base title exit=' + $p4BC[1] + ' last=' + $p4L2); echo ('[P4] base link-rejected exit=' + $p4BC[2] + ' last=' + $p4L3)
    if ($p4Bad.Count -ne 0) { echo ('STOP [P4] failing checks: ' + ($p4Bad -join ',')) } elseif ($p4List.Count -ne 42) { echo 'STOP [P4] check list is not 42' } elseif ($p4Ck -ne 0) { echo 'STOP [P4] node --check src/main.js' } elseif ($p4BC[0] -ne 0 -or -not $p4L1.StartsWith('BASE-FAIL OK 5/5 ', [System.StringComparison]::Ordinal)) { echo 'STOP [P4] continuity --base did not print BASE-FAIL OK 5/5' } elseif ($p4BC[1] -ne 0 -or -not $p4L2.StartsWith('BASE-FAIL OK 4/4 ', [System.StringComparison]::Ordinal)) { echo 'STOP [P4] title --base did not print BASE-FAIL OK 4/4' } elseif ($p4BC[2] -ne 0 -or $p4L3 -cne 'BASE-FAIL OK') { echo 'STOP [P4] link-rejected --base did not print BASE-FAIL OK' } elseif ($p4SC -ne 0 -or $p4S.Count -ne 0) { echo 'STOP [P4] worktree changed during checks' } elseif ($p4HC -ne 0 -or [string]$p4H[0] -cne $D78_HEAD) { echo 'STOP [P4] worktree HEAD moved' } else {
      Set-Content -LiteralPath $p4Gate -Value ('V4OK ' + $D78_HEAD) -Encoding Ascii
      $p4G = @(Get-Content -LiteralPath $p4Gate -ErrorAction SilentlyContinue)
      if ($p4G.Count -ne 1 -or [string]$p4G[0] -cne ('V4OK ' + $D78_HEAD)) { echo 'STOP [P4] gate file not written' } else { $D78P4Ok = $true; echo ('[P4] OK 42/42 checks, node --check, 3 base modes BASE-FAIL OK; gate V4OK ' + $D78_HEAD) } }
  } }
```

## P5A

App window. Type the dummy by hand. OK line `[P5A] token hash OK …`.

```powershell
. { $a8Eap = $ErrorActionPreference; $a8Wt = 'D:\JetBrains\RiderProjects\magneto-desktop-v178-pr'; $a8Gate = Join-Path $env:TEMP 'magneto-v178-gate.txt'; $a8Here = Get-Location; $a8Url = 'http://127.0.0.1:8765'; $a8Pin = '64B561CFE08DBDDE42788113AC4511B113B590F4EF9640BE711E9A14BB031626'; $a8G = @(); $a8H = @(); $a8HC = 1; $a8Ap = $env:GIT_ATTR_NOSYSTEM; $a8Sec = $null; $a8Ptr = [IntPtr]::Zero; $a8Ok = $false; $a8Ps51 = ($PSVersionTable.PSVersion.Major -eq 5) -and ([string]$PSVersionTable.PSEdition -ceq 'Desktop'); $a8Len = -1; $a8Odd = -1
  $g = @('-c', 'core.autocrlf=false', '-c', 'core.eol=lf', '-c', 'core.fsmonitor=false', '--no-optional-locks')
  function T78 { param([int]$p) $st = 'error'; $c = New-Object System.Net.Sockets.TcpClient; try { $c.Connect('127.0.0.1', $p); if ($c.Connected) { $st = 'open' } } catch { $e = $_.Exception; while ($null -ne $e) { if ($e -is [System.Net.Sockets.SocketException]) { if ($e.SocketErrorCode -eq [System.Net.Sockets.SocketError]::ConnectionRefused) { $st = 'refused' }; break }; $e = $e.InnerException } } finally { $c.Close() }; $st }
  function DW78 { param($start) $hit = @(); $p = [System.IO.Path]::GetFullPath($start); while (-not [string]::IsNullOrEmpty($p)) { foreach ($n in @('.env', '.env.local')) { if (Test-Path -LiteralPath (Join-Path $p $n)) { $hit += (Join-Path $p $n) } }; $u = [System.IO.Path]::GetDirectoryName($p); if ([string]::IsNullOrEmpty($u) -or $u -ceq $p) { $p = $null } else { $p = $u } }; $hit }
  try { if (-not $a8Ps51) { echo 'STOP [P5A] not Windows PowerShell 5.x Desktop' } elseif ($null -eq (Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue)) { echo 'STOP [P5A] Get-NetTCPConnection not found' } else {
    $a8G = @(Get-Content -LiteralPath $a8Gate -ErrorAction SilentlyContinue)
    try { $ErrorActionPreference = 'Continue'; $env:GIT_ATTR_NOSYSTEM = '1'; $a8H = @(git -C $a8Wt @g rev-parse HEAD 2>&1); $a8HC = $LASTEXITCODE } finally { $ErrorActionPreference = $a8Eap; if ($null -eq $a8Ap) { Remove-Item Env:GIT_ATTR_NOSYSTEM -ErrorAction SilentlyContinue } else { $env:GIT_ATTR_NOSYSTEM = $a8Ap } }
    $a8Dw = @(DW78 (Join-Path $a8Wt 'src-tauri')); $a8T8 = T78 8765; $a8T14 = T78 1430; $a8L14 = @(Get-NetTCPConnection -State Listen -LocalPort 1430 -ErrorAction SilentlyContinue)
    if ($a8HC -ne 0 -or [string]$a8H[0] -cnotmatch '^[0-9a-f]{40}$') { echo 'STOP [P5A] worktree HEAD unreadable' } elseif ($a8G.Count -ne 1 -or [string]$a8G[0] -cne ('V4OK ' + [string]$a8H[0])) { echo 'STOP [P5A] gate is not V4OK for the worktree HEAD' } elseif ($a8Dw.Count -ne 0) { echo ('STOP [P5A] dotenv file on the src-tauri ancestor walk: ' + ($a8Dw -join ', ') + ' (names only; never read)') } elseif ($a8T8 -cne 'open') { echo ('STOP [P5A] fake on 8765 not open (probe=' + $a8T8 + '): start P5F in Window F first') } elseif ($a8T14 -cne 'refused' -or $a8L14.Count -ne 0) { echo ('STOP [P5A] port 1430 not free: probe=' + $a8T14 + ' listeners=' + $a8L14.Count) } else {
      echo '[P5A] CLIPBOARD WARNING: copy one space now to clear the clipboard (the block you just pasted is still on it). Click this window by its title bar to focus it. Use no right-click and no Ctrl+V at the prompt. Type the 22 characters by hand, then Enter. If a real token or password was on the clipboard at any point, tell Benje so it can be revoked.'
      $a8Sec = Read-Host -AsSecureString -Prompt 'Clipboard cleared? Type dummy-v178-not-a-token by hand (22 chars; no right-click/Ctrl+V); not shown'
      try { $a8Ptr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($a8Sec); $a8Plain = [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($a8Ptr); $a8Len = $a8Plain.Length; $a8Odd = @($a8Plain.ToCharArray() | Where-Object { [string]$_ -cnotmatch '^[a-z0-9-]$' }).Count
        $a8Sha = [System.Security.Cryptography.SHA256]::Create(); try { $a8Hx = -join ($a8Sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($a8Plain)) | ForEach-Object { $_.ToString('X2') }) } finally { $a8Sha.Dispose() }
        if ($a8Hx -cne $a8Pin) { echo ('STOP [P5A] typed token is not the v1.78 dummy: length=' + $a8Len + ' (want 22) other=' + $a8Odd + ' (counts only; length 0 = a stray Enter from the paste: re-paste P5A, wait for the prompt, type by hand)') } else { $env:MAGNETO_API_TOKEN = $a8Plain; $a8Ok = $true }
        $a8Plain = $null
      } finally { $a8Plain = $null; if ($a8Ptr -ne [IntPtr]::Zero) { [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($a8Ptr) }; $a8Ptr = [IntPtr]::Zero }
      if ($a8Ok) {
        $env:MAGNETO_API_BASE_URL = $a8Url; $env:TAURI_CLI_PORT = '1430'
        if ([string]$env:MAGNETO_API_BASE_URL -cne 'http://127.0.0.1:8765') { echo 'STOP [P5A] base URL is not loopback' } elseif ([string]$env:MAGNETO_API_BASE_URL -cmatch '192\.168\.') { echo 'STOP [P5A] LAN address in base URL' } else {
          echo '[P5A] token hash OK (dummy); MAGNETO_API_BASE_URL=http://127.0.0.1:8765; TAURI_CLI_PORT=1430; starting npm run tauri dev (Ctrl+C stops it)'
          try { $ErrorActionPreference = 'Continue'; Set-Location -LiteralPath $a8Wt; npm run tauri dev 2>&1 } finally { $ErrorActionPreference = $a8Eap; Set-Location -LiteralPath $a8Here } }
      }
    } } } finally {
  Remove-Item Env:MAGNETO_API_TOKEN -ErrorAction SilentlyContinue; Remove-Item Env:MAGNETO_API_BASE_URL -ErrorAction SilentlyContinue; Remove-Item Env:TAURI_CLI_PORT -ErrorAction SilentlyContinue; $a8Sec = $null; echo '[P5A] env cleared (token, base URL, port)' } }
```

## P5F

Loopback fake. Banner `fake-magneto-api-v178: pid=… mode=…`.

```powershell
. { $f8Mode = 'bad'
  $f8Ps51 = ($PSVersionTable.PSVersion.Major -eq 5) -and ([string]$PSVersionTable.PSEdition -ceq 'Desktop'); $f8Eap = $ErrorActionPreference; $f8Wt = 'D:\JetBrains\RiderProjects\magneto-desktop-v178-pr'; $f8Gate = Join-Path $env:TEMP 'magneto-v178-gate.txt'; $f8Here = Get-Location; $f8G = @(); $f8H = @(); $f8HC = 1; $f8Ap = $env:GIT_ATTR_NOSYSTEM
  $g = @('-c', 'core.autocrlf=false', '-c', 'core.eol=lf', '-c', 'core.fsmonitor=false', '--no-optional-locks')
  function T78 { param([int]$p) $st = 'error'; $c = New-Object System.Net.Sockets.TcpClient; try { $c.Connect('127.0.0.1', $p); if ($c.Connected) { $st = 'open' } } catch { $e = $_.Exception; while ($null -ne $e) { if ($e -is [System.Net.Sockets.SocketException]) { if ($e.SocketErrorCode -eq [System.Net.Sockets.SocketError]::ConnectionRefused) { $st = 'refused' }; break }; $e = $e.InnerException } } finally { $c.Close() }; $st }
  if (-not $f8Ps51) { echo 'STOP [P5F] not Windows PowerShell 5.x Desktop' } elseif ($null -eq (Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue)) { echo 'STOP [P5F] Get-NetTCPConnection not found' } elseif (@('ok', 'rejected', 'absent', 'bad', '401', '404') -cnotcontains $f8Mode) { echo 'STOP [P5F] $f8Mode must be one of ok rejected absent bad 401 404' } else {
    $f8G = @(Get-Content -LiteralPath $f8Gate -ErrorAction SilentlyContinue)
    try { $ErrorActionPreference = 'Continue'; $env:GIT_ATTR_NOSYSTEM = '1'; $f8H = @(git -C $f8Wt @g rev-parse HEAD 2>&1); $f8HC = $LASTEXITCODE } finally { $ErrorActionPreference = $f8Eap; if ($null -eq $f8Ap) { Remove-Item Env:GIT_ATTR_NOSYSTEM -ErrorAction SilentlyContinue } else { $env:GIT_ATTR_NOSYSTEM = $f8Ap } }
    $f8L = @(Get-NetTCPConnection -State Listen -LocalPort 8765 -ErrorAction SilentlyContinue); $f8T = T78 8765
    if ($f8HC -ne 0 -or [string]$f8H[0] -cnotmatch '^[0-9a-f]{40}$') { echo 'STOP [P5F] worktree HEAD unreadable' } elseif ($f8G.Count -ne 1 -or [string]$f8G[0] -cne ('V4OK ' + [string]$f8H[0])) { echo 'STOP [P5F] gate is not V4OK for the worktree HEAD: run P4 in Window W7 first' } elseif ($f8L.Count -ne 0 -or $f8T -cne 'refused') { echo ('STOP [P5F] port 8765 not free: probe=' + $f8T + ' listeners=' + $f8L.Count + ' (stop the old fake with Ctrl+C first)') } else {
      echo ('[P5F] starting fake mode=' + $f8Mode + ' on 127.0.0.1:8765 (Ctrl+C stops it; keep this window visible in every shot)')
      try { $ErrorActionPreference = 'Continue'; Set-Location -LiteralPath $f8Wt; $env:FAKE_MODE = $f8Mode; node scripts/fake-magneto-api-v178.mjs 2>&1 } finally { $ErrorActionPreference = $f8Eap; Remove-Item Env:FAKE_MODE -ErrorAction SilentlyContinue; Set-Location -LiteralPath $f8Here; echo '[P5F] fake stopped' }
    } } }
```

## P5L

Listener check. OK line `[P5L] OK …`.

```powershell
. { $l8NoNet = $null -eq (Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue); $l8Ps51 = ($PSVersionTable.PSVersion.Major -eq 5) -and ([string]$PSVersionTable.PSEdition -ceq 'Desktop'); $D78LOk = $false; $l8All = @(); $l8Fcl = ''
  function T78 { param([int]$p) $st = 'error'; $c = New-Object System.Net.Sockets.TcpClient; try { $c.Connect('127.0.0.1', $p); if ($c.Connected) { $st = 'open' } } catch { $e = $_.Exception; while ($null -ne $e) { if ($e -is [System.Net.Sockets.SocketException]) { if ($e.SocketErrorCode -eq [System.Net.Sockets.SocketError]::ConnectionRefused) { $st = 'refused' }; break }; $e = $e.InnerException } } finally { $c.Close() }; $st }
  if (-not $l8NoNet) { $l8All = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue) }
  $l8L = @($l8All | Where-Object { $_.LocalPort -eq 8765 -or $_.LocalPort -eq 1430 }); $l8Near = @($l8All | Where-Object { $_.LocalPort -ge 1431 -and $_.LocalPort -le 1439 })
  $l8L | ForEach-Object { echo ('[P5L] listen ' + $_.LocalAddress + ':' + $_.LocalPort + ' pid=' + $_.OwningProcess) }
  $l8Near | ForEach-Object { echo ('[P5L] near (report-only unless owned by the 1430 pid) ' + $_.LocalAddress + ':' + $_.LocalPort + ' pid=' + $_.OwningProcess) }
  $l8Bad = @($l8L | Where-Object { [string]$_.LocalAddress -cne '127.0.0.1' }); $l8L8 = @($l8L | Where-Object { $_.LocalPort -eq 8765 }); $l8L14 = @($l8L | Where-Object { $_.LocalPort -eq 1430 })
  $l8P8 = @($l8L8 | ForEach-Object { $_.OwningProcess } | Sort-Object -Unique); $l8P14 = @($l8L14 | ForEach-Object { $_.OwningProcess } | Sort-Object -Unique); $l8NearOwn = @($l8Near | Where-Object { $l8P14 -contains $_.OwningProcess })
  if ($l8P8.Count -eq 1) { $l8Fp = Get-CimInstance Win32_Process -Filter ('ProcessId = ' + [int]$l8P8[0]) -ErrorAction SilentlyContinue; if ($null -ne $l8Fp) { $l8Fcl = [string]$l8Fp.CommandLine } }
  $l8T8 = T78 8765; $l8T14 = T78 1430; echo ('[P5L] probe 8765=' + $l8T8 + ' 1430=' + $l8T14)
  if (-not $l8Ps51) { echo 'STOP [P5L] not Windows PowerShell 5.x Desktop' } elseif ($l8NoNet) { echo 'STOP [P5L] Get-NetTCPConnection not found: the 8765/1430 listener checks would fail open' } elseif ($l8L14.Count -eq 0 -or $l8T14 -cne 'open') { echo 'STOP [P5L] nothing open on 1430 yet (wait for the app window, then rerun)' } elseif ($l8Bad.Count -ne 0) { echo 'STOP [P5L] non-loopback listener on 8765 or 1430: Ctrl+C in Window A and Window F now' } elseif ($l8P14.Count -ne 1) { echo ('STOP [P5L] 1430 owners: ' + ($l8P14 -join ',')) } elseif ($l8NearOwn.Count -ne 0) { echo 'STOP [P5L] the 1430 owner also listens on 1431-1439 (unpinned dev server?)' } elseif ($l8P8.Count -gt 1) { echo ('STOP [P5L] 8765 owners: ' + ($l8P8 -join ',')) } elseif ($l8P8.Count -eq 1 -and -not $l8Fcl.Contains('fake-magneto-api-v178.mjs')) { echo 'STOP [P5L] the 8765 owner is not the v178 fake' } elseif ($l8P8.Count -eq 1 -and $l8T8 -cne 'open') { echo ('STOP [P5L] 8765 has a listener but the probe is ' + $l8T8) } elseif ($l8P8.Count -eq 0 -and $l8T8 -cne 'refused') { echo ('STOP [P5L] no 8765 listener but the probe is ' + $l8T8) } else { $D78LOk = $true; echo ('[P5L] OK every listener is 127.0.0.1; 1430 pid=' + $l8P14[0] + ' (dev server); 8765 listeners=' + $l8L8.Count + ' pid=' + ($l8P8 -join ',') + ' (must equal the Window F banner pid; 0 is expected only in down)') } }
```

## P6

Shots present and distinct. Worktree still there except `?? src-tauri/gen/`. OK line `[P6] OK …`.

```powershell
. { $D78P6Ok = $false; $s8Ps51 = ($PSVersionTable.PSVersion.Major -eq 5) -and ([string]$PSVersionTable.PSEdition -ceq 'Desktop'); $s8Eap = $ErrorActionPreference; $s8Wt = 'D:\JetBrains\RiderProjects\magneto-desktop-v178-pr'; $s8Gate = Join-Path $env:TEMP 'magneto-v178-gate.txt'; $s8Dir = Join-Path $env:USERPROFILE 'Pictures\magneto-v178'; $s8Names = @('shot-bad.png', 'shot-absent.png', 'shot-ok.png', 'shot-rejected.png', 'shot-keep.png', 'shot-down.png'); $s8Ap = $env:GIT_ATTR_NOSYSTEM; $s8S = @(); $s8SC = 1
  $g = @('-c', 'core.autocrlf=false', '-c', 'core.eol=lf', '-c', 'core.fsmonitor=false', '--no-optional-locks')
  function T78 { param([int]$p) $st = 'error'; $c = New-Object System.Net.Sockets.TcpClient; try { $c.Connect('127.0.0.1', $p); if ($c.Connected) { $st = 'open' } } catch { $e = $_.Exception; while ($null -ne $e) { if ($e -is [System.Net.Sockets.SocketException]) { if ($e.SocketErrorCode -eq [System.Net.Sockets.SocketError]::ConnectionRefused) { $st = 'refused' }; break }; $e = $e.InnerException } } finally { $c.Close() }; $st }
  if (-not $s8Ps51) { echo 'STOP [P6] not Windows PowerShell 5.x Desktop' } elseif ($null -eq (Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue)) { echo 'STOP [P6] Get-NetTCPConnection not found' } elseif (-not $D78P4Ok) { echo 'STOP [P6] P4 not OK in this window (P6 runs in W7)' } else {
    $s8L = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -eq 8765 -or $_.LocalPort -eq 1430 }); $s8T8 = T78 8765; $s8T14 = T78 1430
    $s8Miss = @(); $s8Hs = @(); foreach ($s8N in $s8Names) { $s8P = Join-Path $s8Dir $s8N; if (-not (Test-Path -LiteralPath $s8P -PathType Leaf)) { $s8Miss += $s8N } elseif ((Get-Item -LiteralPath $s8P).Length -le 0) { $s8Miss += $s8N } else { $s8Hx = [string](Get-FileHash -LiteralPath $s8P -Algorithm SHA256).Hash; $s8Hs += $s8Hx; echo ('[P6] ' + $s8N + ' sha256=' + $s8Hx) } }
    $s8Dup = @($s8Hs | Sort-Object -Unique).Count -ne $s8Hs.Count
    try { $ErrorActionPreference = 'Continue'; $env:GIT_ATTR_NOSYSTEM = '1'; $s8S = @(git -C $s8Wt @g status --porcelain=v1 2>&1); $s8SC = $LASTEXITCODE } finally { $ErrorActionPreference = $s8Eap; if ($null -eq $s8Ap) { Remove-Item Env:GIT_ATTR_NOSYSTEM -ErrorAction SilentlyContinue } else { $env:GIT_ATTR_NOSYSTEM = $s8Ap } }
    $s8S | ForEach-Object { echo ('[P6] worktree status: ' + [string]$_) }; $s8Other = @($s8S | Where-Object { [string]$_ -cne '?? src-tauri/gen/' })
    echo ('[P6] probe 8765=' + $s8T8 + ' 1430=' + $s8T14 + ' listeners=' + $s8L.Count)
    if ($s8L.Count -ne 0 -or $s8T8 -cne 'refused' -or $s8T14 -cne 'refused') { echo 'STOP [P6] 8765 or 1430 still in use: Ctrl+C in Window A and Window F, then rerun' } elseif ($s8Miss.Count -ne 0) { echo ('STOP [P6] missing or empty shots: ' + ($s8Miss -join ',')) } elseif ($s8Dup) { echo 'STOP [P6] two shots are byte-identical' } elseif ($s8SC -ne 0) { echo 'STOP [P6] worktree status exit' } elseif ($s8Other.Count -ne 0) { echo 'STOP [P6] worktree changed beyond ?? src-tauri/gen/: report' } else {
      Remove-Item -LiteralPath $s8Gate -ErrorAction SilentlyContinue
      if (Test-Path -LiteralPath $s8Gate) { echo 'STOP [P6] gate file could not be removed' } else { $D78P6Ok = $true; echo '[P6] OK 6 shots present and distinct; 8765 and 1430 refused; gate removed; worktree status only ?? src-tauri/gen/ or empty' } }
  } }
```

## P7

Main clone unchanged, in W7. OK line `V78 desktop main snapshot unchanged (W7)`.

```powershell
. { $D78P7Ok = $false; $m8Ps51 = ($PSVersionTable.PSVersion.Major -eq 5) -and ([string]$PSVersionTable.PSEdition -ceq 'Desktop'); $m8Eap = $ErrorActionPreference; $m8Main = 'D:\JetBrains\RiderProjects\magneto-desktop'; $m8Ap = $env:GIT_ATTR_NOSYSTEM
  $g = @('-c', 'core.autocrlf=false', '-c', 'core.eol=lf', '-c', 'core.fsmonitor=false', '--no-optional-locks')
  function H78 { param($x) $s = [string]::Join("`n", @($x | ForEach-Object { [string]$_ })); $a = [System.Security.Cryptography.SHA256]::Create(); try { -join ($a.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($s)) | ForEach-Object { $_.ToString('X2') }) } finally { $a.Dispose() } }
  $m8PinH = 'PASTE_P0_HEAD'; $m8PinB = 'PASTE_P0_BRANCH'; $m8PinS = 'PASTE_P0_STATUS'; $m8PinD = 'PASTE_P0_DIFF'; $m8PinU = 'PASTE_P0_UNTRACKED'
  $m8PinsOk = ($m8PinH -cmatch '^[0-9a-f]{40}$') -and ($m8PinB -cmatch '^[A-Za-z0-9._/-]{1,100}$') -and -not ($m8PinB.StartsWith('PASTE_', [System.StringComparison]::Ordinal)) -and ($m8PinS -cmatch '^[0-9A-F]{64}$') -and ($m8PinD -cmatch '^[0-9A-F]{64}$') -and ($m8PinU -cmatch '^[0-9A-F]{64}$')
  $m8C = @(1, 1, 1, 1, 1); $m8H = @(); $m8B = @(); $m8S = @(); $m8D = @(); $m8U = @()
  if (-not $m8Ps51) { echo 'STOP [P7] not Windows PowerShell 5.x Desktop' } elseif (-not $D78P6Ok) { echo 'STOP [P7] P6 not OK in this window' } elseif (-not $m8PinsOk) { echo 'STOP [P7] PASTE_P0_* literals not pasted or damaged' } else {
    try { $ErrorActionPreference = 'Continue'; $env:GIT_ATTR_NOSYSTEM = '1'
      $m8H = @(git -C $m8Main @g rev-parse HEAD 2>&1); $m8C[0] = $LASTEXITCODE; $m8B = @(git -C $m8Main @g rev-parse --abbrev-ref HEAD 2>&1); $m8C[1] = $LASTEXITCODE
      $m8S = @(git -C $m8Main @g status --porcelain=v1 --untracked-files=all 2>&1); $m8C[2] = $LASTEXITCODE; $m8D = @(git -C $m8Main @g diff --no-ext-diff --no-textconv --no-color 2>&1); $m8C[3] = $LASTEXITCODE
      $m8U = @(git -C $m8Main @g ls-files --others --exclude-standard 2>&1); $m8C[4] = $LASTEXITCODE
    } finally { $ErrorActionPreference = $m8Eap; if ($null -eq $m8Ap) { Remove-Item Env:GIT_ATTR_NOSYSTEM -ErrorAction SilentlyContinue } else { $env:GIT_ATTR_NOSYSTEM = $m8Ap } }
    $m8NowS = H78 $m8S; $m8NowD = H78 $m8D; $m8NowU = H78 $m8U
    echo ('[P7] HEAD=' + [string]$m8H[0] + ' branch=' + [string]$m8B[0]); echo ('[P7] status pin=' + $m8PinS + ' now=' + $m8NowS); echo ('[P7] diff pin=' + $m8PinD + ' now=' + $m8NowD); echo ('[P7] untracked pin=' + $m8PinU + ' now=' + $m8NowU)
    if (@($m8C | Where-Object { $_ -ne 0 }).Count -ne 0) { echo ('STOP [P7] git exit ' + ($m8C -join ',')) } elseif ([string]$m8H[0] -cne $m8PinH) { echo 'STOP [P7] main HEAD is not the P0 pin' } elseif ([string]$m8B[0] -cne $m8PinB) { echo 'STOP [P7] branch is not the P0 pin' } elseif ($m8NowS -cne $m8PinS -or $m8NowD -cne $m8PinD -or $m8NowU -cne $m8PinU) { echo 'STOP [P7] main clone is not the P0 pin' } else { $D78P7Ok = $true; echo 'V78 desktop main snapshot unchanged (W7)' } } }
```

## P7n

Main clone unchanged, in a new window. OK line `V78 … (new window, stage pr)`.

```powershell
. { $D78fnOk = $false; $n8Ps51 = ($PSVersionTable.PSVersion.Major -eq 5) -and ([string]$PSVersionTable.PSEdition -ceq 'Desktop'); $n8Eap = $ErrorActionPreference; $n8Main = 'D:\JetBrains\RiderProjects\magneto-desktop'; $n8Wt = 'D:\JetBrains\RiderProjects\magneto-desktop-v178-pr'; $n8Gate = Join-Path $env:TEMP 'magneto-v178-gate.txt'; $n8P0Out = Join-Path (Join-Path $env:TEMP 'magneto-v178-evidence') 'p0.txt'; $n8Ap = $env:GIT_ATTR_NOSYSTEM
  $g = @('-c', 'core.autocrlf=false', '-c', 'core.eol=lf', '-c', 'core.fsmonitor=false', '--no-optional-locks')
  function H78 { param($x) $s = [string]::Join("`n", @($x | ForEach-Object { [string]$_ })); $a = [System.Security.Cryptography.SHA256]::Create(); try { -join ($a.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($s)) | ForEach-Object { $_.ToString('X2') }) } finally { $a.Dispose() } }
  $n8PinH = 'PASTE_P0_HEAD'; $n8PinB = 'PASTE_P0_BRANCH'; $n8PinS = 'PASTE_P0_STATUS'; $n8PinD = 'PASTE_P0_DIFF'; $n8PinU = 'PASTE_P0_UNTRACKED'
  $n8Stages = @('pr', 'post-merge'); $n8Stage = 'pr'
  $n8PinsOk = ($n8PinH -cmatch '^[0-9a-f]{40}$') -and ($n8PinB -cmatch '^[A-Za-z0-9._/-]{1,100}$') -and -not ($n8PinB.StartsWith('PASTE_', [System.StringComparison]::Ordinal)) -and ($n8PinS -cmatch '^[0-9A-F]{64}$') -and ($n8PinD -cmatch '^[0-9A-F]{64}$') -and ($n8PinU -cmatch '^[0-9A-F]{64}$')
  $n8TokSet = $null -ne $env:MAGNETO_API_TOKEN; $n8UrlSet = $null -ne $env:MAGNETO_API_BASE_URL
  echo ('[P7n] stage=' + $n8Stage + ' token set=' + $n8TokSet + ' base url set=' + $n8UrlSet + ' (booleans only; all cleared now)')
  Remove-Item Env:MAGNETO_API_TOKEN -ErrorAction SilentlyContinue; Remove-Item Env:MAGNETO_API_BASE_URL -ErrorAction SilentlyContinue; Remove-Item Env:FAKE_MODE -ErrorAction SilentlyContinue; Remove-Item Env:TAURI_CLI_PORT -ErrorAction SilentlyContinue
  echo ('[P7n] report-only: worktree folder present=' + (Test-Path -LiteralPath $n8Wt) + ' gate present=' + (Test-Path -LiteralPath $n8Gate) + ' (removal is P8, Helder own words)')
  $n8L = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -eq 8765 -or $_.LocalPort -eq 1430 })
  $n8C = @(1, 1, 1, 1, 1); $n8H = @(); $n8B = @(); $n8S = @(); $n8D = @(); $n8U = @()
  if (-not $n8Ps51) { echo 'STOP [P7n] not Windows PowerShell 5.x Desktop' } elseif ($null -eq (Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue)) { echo 'STOP [P7n] Get-NetTCPConnection not found' } elseif ($n8Stages -cnotcontains $n8Stage) { echo 'STOP [P7n] stage' } elseif (-not $n8PinsOk) { echo 'STOP [P7n] PASTE_P0_* literals not pasted or damaged' } elseif (-not (Test-Path -LiteralPath $n8P0Out -PathType Leaf)) { echo 'STOP [P7n] P0 output missing: P0 never OK' } elseif ($n8TokSet -or $n8UrlSet) { echo 'STOP [P7n] token or base url was set in this new window: report' } elseif ($n8L.Count -ne 0) { echo 'STOP [P7n] a listener on 8765 or 1430' } else {
    try { $ErrorActionPreference = 'Continue'; $env:GIT_ATTR_NOSYSTEM = '1'
      $n8H = @(git -C $n8Main @g rev-parse HEAD 2>&1); $n8C[0] = $LASTEXITCODE; $n8B = @(git -C $n8Main @g rev-parse --abbrev-ref HEAD 2>&1); $n8C[1] = $LASTEXITCODE
      $n8S = @(git -C $n8Main @g status --porcelain=v1 --untracked-files=all 2>&1); $n8C[2] = $LASTEXITCODE; $n8D = @(git -C $n8Main @g diff --no-ext-diff --no-textconv --no-color 2>&1); $n8C[3] = $LASTEXITCODE
      $n8U = @(git -C $n8Main @g ls-files --others --exclude-standard 2>&1); $n8C[4] = $LASTEXITCODE
    } finally { $ErrorActionPreference = $n8Eap; if ($null -eq $n8Ap) { Remove-Item Env:GIT_ATTR_NOSYSTEM -ErrorAction SilentlyContinue } else { $env:GIT_ATTR_NOSYSTEM = $n8Ap } }
    $n8NowS = H78 $n8S; $n8NowD = H78 $n8D; $n8NowU = H78 $n8U
    echo ('[P7n] HEAD=' + [string]$n8H[0] + ' branch=' + [string]$n8B[0]); echo ('[P7n] status pin=' + $n8PinS + ' now=' + $n8NowS); echo ('[P7n] diff pin=' + $n8PinD + ' now=' + $n8NowD); echo ('[P7n] untracked pin=' + $n8PinU + ' now=' + $n8NowU)
    if (@($n8C | Where-Object { $_ -ne 0 }).Count -ne 0) { echo ('STOP [P7n] git exit ' + ($n8C -join ',')) } elseif ([string]$n8H[0] -cne $n8PinH) { echo 'STOP [P7n] main HEAD is not the P0 pin (after a merge this is expected only if Helder pulled himself: report, a new pin needs a new paper)' } elseif ([string]$n8B[0] -cne $n8PinB) { echo 'STOP [P7n] branch is not the P0 pin' } elseif ($n8NowS -cne $n8PinS -or $n8NowD -cne $n8PinD -or $n8NowU -cne $n8PinU) { echo 'STOP [P7n] main clone is not the P0 pin' } else { $D78fnOk = $true; echo ('V78 desktop main snapshot unchanged (new window, stage ' + $n8Stage + ')') } } }
```

## P8

Removes the worktree, only after Q3. Restores the starting folder. OK line `[P8] OK …`.

```powershell
. { $D78P8Ok = $false; $e8NoNet = $null -eq (Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue); $e8Eap = $ErrorActionPreference; $e8Main = 'D:\JetBrains\RiderProjects\magneto-desktop'; $e8Parent = 'D:\JetBrains\RiderProjects'; $e8Lit = 'D:\JetBrains\RiderProjects\magneto-desktop-v178-pr'; $e8Pin = 'PASTE_PR_HEAD'; $e8Ap = $env:GIT_ATTR_NOSYSTEM
  $g = @('-c', 'core.autocrlf=false', '-c', 'core.eol=lf', '-c', 'core.fsmonitor=false', '--no-optional-locks')
  function T78 { param([int]$p) $st = 'error'; $c = New-Object System.Net.Sockets.TcpClient; try { $c.Connect('127.0.0.1', $p); if ($c.Connected) { $st = 'open' } } catch { $e = $_.Exception; while ($null -ne $e) { if ($e -is [System.Net.Sockets.SocketException]) { if ($e.SocketErrorCode -eq [System.Net.Sockets.SocketError]::ConnectionRefused) { $st = 'refused' }; break }; $e = $e.InnerException } } finally { $c.Close() }; $st }
  $e8ScanIn = $D78scanOk; $D78scanOk = $false; $e8Wb = @(); $e8Wa = @(); $e8S = @(); $e8H = @(); $e8C = @(1, 1, 1); $e8Rc = 1; $e8Ac = 1
  Remove-Item Env:MAGNETO_API_TOKEN -ErrorAction SilentlyContinue; Remove-Item Env:MAGNETO_API_BASE_URL -ErrorAction SilentlyContinue; Remove-Item Env:FAKE_MODE -ErrorAction SilentlyContinue; Remove-Item Env:TAURI_CLI_PORT -ErrorAction SilentlyContinue
  $e8Here = Get-Location; $e8HereP = [string]$e8Here.Path
  try { Set-Location -LiteralPath $e8Parent
  $e8WtFull = [System.IO.Path]::GetFullPath($e8Lit).TrimEnd('\'); $e8MainFull = [System.IO.Path]::GetFullPath($e8Main).TrimEnd('\')
  if ($e8NoNet) { echo 'STOP [P8] Get-NetTCPConnection not found' } elseif ($e8Pin -cnotmatch '^[0-9a-f]{40}$') { echo 'STOP [P8] PR head literal not pasted or damaged' } elseif (-not $D78P7Ok -or [string]$D78_HEAD -cne $e8Pin) { echo 'STOP [P8] this is not the W7 that ran P1..P7 at the pinned head: the worktree is kept; report it' } elseif ($e8ScanIn -ne $true) { echo 'STOP [P8] P8pre not OK in this window just before P8: run P8pre first; P8 consumes its OK' } elseif ($e8WtFull -cne $e8Lit -or (Split-Path -Parent $e8WtFull) -cne $e8Parent -or $e8WtFull.Equals($e8MainFull, [System.StringComparison]::OrdinalIgnoreCase)) { echo 'STOP [P8] path guard' } else {
    $e8L = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -eq 8765 -or $_.LocalPort -eq 1430 }); $e8T8 = T78 8765; $e8T14 = T78 1430
    $e8Run = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $e8Pp = [string]$_.Path; $e8Pp -ne '' -and $e8Pp.StartsWith($e8Lit + '\', [System.StringComparison]::OrdinalIgnoreCase) })
    $e8Ep = @(@('.env', '.env.local') | Where-Object { Test-Path -LiteralPath (Join-Path $e8Lit $_) })
    if ($e8L.Count -ne 0 -or $e8T8 -cne 'refused' -or $e8T14 -cne 'refused') { echo 'STOP [P8] 8765 or 1430 still in use: Ctrl+C in Window A and Window F first' } elseif ($e8Run.Count -ne 0) { echo ('STOP [P8] a process under the worktree still runs (pids ' + (@($e8Run | ForEach-Object { $_.Id }) -join ',') + '): close it yourself; this block never stops a process') } elseif ($e8Ep.Count -ne 0) { echo 'STOP [P8] .env or .env.local present in the worktree: report; do not delete it' } else {
      try { $ErrorActionPreference = 'Continue'; $env:GIT_ATTR_NOSYSTEM = '1'; $e8Wb = @(git -C $e8Main @g worktree list --porcelain 2>&1); $e8C[0] = $LASTEXITCODE } finally { $ErrorActionPreference = $e8Eap; if ($null -eq $e8Ap) { Remove-Item Env:GIT_ATTR_NOSYSTEM -ErrorAction SilentlyContinue } else { $env:GIT_ATTR_NOSYSTEM = $e8Ap } }
      $e8Has = @($e8Wb | Where-Object { ([string]$_).StartsWith('worktree ', [System.StringComparison]::Ordinal) -and (([string]$_).Substring(9).Replace('/', '\').TrimEnd('\')).Equals($e8WtFull, [System.StringComparison]::OrdinalIgnoreCase) })
      if ($e8C[0] -ne 0) { echo ('STOP [P8] worktree list ' + $e8C[0]) } elseif ($e8Has.Count -eq 0 -and -not (Test-Path -LiteralPath $e8WtFull)) { $D78P8Ok = $true; echo '[P8] OK nothing to remove (not listed, no folder)' } elseif ($e8Has.Count -ne 1) { echo ('STOP [P8] worktree listed ' + $e8Has.Count + ' times, folder present=' + (Test-Path -LiteralPath $e8WtFull) + ': report; do not hand-delete') } else {
        try { $ErrorActionPreference = 'Continue'; $env:GIT_ATTR_NOSYSTEM = '1'; $e8S = @(git -C $e8WtFull @g status --porcelain=v1 2>&1); $e8C[1] = $LASTEXITCODE; $e8H = @(git -C $e8WtFull @g rev-parse HEAD 2>&1); $e8C[2] = $LASTEXITCODE } finally { $ErrorActionPreference = $e8Eap; if ($null -eq $e8Ap) { Remove-Item Env:GIT_ATTR_NOSYSTEM -ErrorAction SilentlyContinue } else { $env:GIT_ATTR_NOSYSTEM = $e8Ap } }
        $e8Allow = @($e8S | Where-Object { [string]$_ -ceq '?? src-tauri/gen/' }); $e8Other = @($e8S | Where-Object { [string]$_ -cne '?? src-tauri/gen/' })
        if ($e8C[1] -ne 0 -or $e8C[2] -ne 0) { echo ('STOP [P8] git exit ' + ($e8C -join ',')) } elseif ([string]$e8H[0] -cne $e8Pin) { echo 'STOP [P8] worktree HEAD is not the pinned sha' } elseif ($e8Other.Count -ne 0 -or $e8Allow.Count -gt 1) { echo 'STOP [P8] worktree status: only ?? src-tauri/gen/ may appear' } else {
          try { $ErrorActionPreference = 'Continue'; $env:GIT_ATTR_NOSYSTEM = '1'
            if ($e8Allow.Count -eq 1) { $null = @(git -C $e8Main @g worktree remove --force $e8WtFull 2>&1) } else { $null = @(git -C $e8Main @g worktree remove $e8WtFull 2>&1) }
            $e8Rc = $LASTEXITCODE; $e8Wa = @(git -C $e8Main @g worktree list --porcelain 2>&1); $e8Ac = $LASTEXITCODE
          } finally { $ErrorActionPreference = $e8Eap; if ($null -eq $e8Ap) { Remove-Item Env:GIT_ATTR_NOSYSTEM -ErrorAction SilentlyContinue } else { $env:GIT_ATTR_NOSYSTEM = $e8Ap } }
          $e8Still = @($e8Wa | Where-Object { ([string]$_).StartsWith('worktree ', [System.StringComparison]::Ordinal) -and (([string]$_).Substring(9).Replace('/', '\').TrimEnd('\')).Equals($e8WtFull, [System.StringComparison]::OrdinalIgnoreCase) }); $e8FolderP = Test-Path -LiteralPath $e8WtFull
          echo ('[P8] remove force=' + ($e8Allow.Count -eq 1) + ' exit=' + $e8Rc + ' listed after=' + $e8Still.Count + ' folder present=' + $e8FolderP)
          if ($e8Rc -ne 0) { echo 'STOP [P8] remove failed: report; do not hand-delete' } elseif ($e8Ac -ne 0) { echo 'STOP [P8] worktree list after: report; do not hand-delete' } elseif ($e8Still.Count -ne 0) { echo 'STOP [P8] worktree still listed: report; do not hand-delete' } elseif ($e8FolderP) { echo 'STOP [P8] folder left behind (unregistered): report; do not hand-delete' } else { $D78P8Ok = $true; echo '[P8] OK v178 worktree removed and unregistered (--force only for the lone ?? src-tauri/gen/ line)' } }
      } } } } finally { if (Test-Path -LiteralPath $e8HereP) { Set-Location -LiteralPath $e8HereP } } }
```

## P8pre

Read-only scan, immediately before P8. OK line `[P8pre] OK …`.

```powershell
. { $r8NoNet = $null -eq (Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue); $D78scanOk = $false; $r8Parent = 'D:\JetBrains\RiderProjects'; $r8Main = 'D:\JetBrains\RiderProjects\magneto-desktop'; $r8Lit = 'D:\JetBrains\RiderProjects\magneto-desktop-v178-pr'; $r8Max = 248; $r8Eap = $ErrorActionPreference; $r8ItemN = 0; $r8RpErr = New-Object System.Collections.ArrayList; $r8Q = New-Object System.Collections.Queue; $r8Long = 0; $r8LongN = 0; $r8RpIn = 0; $r8RootRp = $false
  $r8Ps51 = ($PSVersionTable.PSVersion.Major -eq 5) -and ([string]$PSVersionTable.PSEdition -ceq 'Desktop'); echo ('[P8pre] PS ' + [string]$PSVersionTable.PSVersion + ' edition=' + [string]$PSVersionTable.PSEdition + ' (read-only: no remove, no write; walks folder by folder, never enters a reparse point)')
  if ($r8NoNet) { echo 'STOP [P8pre] Get-NetTCPConnection not found' } elseif (-not $r8Ps51) { echo 'STOP [P8pre] not Windows PowerShell 5.x Desktop' } elseif (-not $D78P7Ok) { echo 'STOP [P8pre] P7 not OK in this window (P8pre runs in W7 after P7)' } else {
    $r8WtFull = [System.IO.Path]::GetFullPath($r8Lit).TrimEnd('\'); $r8MainFull = [System.IO.Path]::GetFullPath($r8Main).TrimEnd('\')
    if ($r8WtFull -cne $r8Lit -or (Split-Path -Parent $r8WtFull) -cne $r8Parent -or -not ([string](Split-Path -Leaf $r8WtFull)).StartsWith('magneto-desktop-v178-', [System.StringComparison]::Ordinal) -or $r8WtFull.Equals($r8MainFull, [System.StringComparison]::OrdinalIgnoreCase)) { echo 'STOP [P8pre] path guard' } elseif (-not (Test-Path -LiteralPath $r8WtFull -PathType Container)) { echo 'STOP [P8pre] worktree folder missing' } else {
      $r8RootRp = (([int](Get-Item -LiteralPath $r8WtFull -Force).Attributes) -band [int][System.IO.FileAttributes]::ReparsePoint) -ne 0
      if (-not $r8RootRp) { $r8Q.Enqueue($r8WtFull) }
      try { $ErrorActionPreference = 'Continue'
        while ($r8Q.Count -gt 0) { $r8Dir = [string]$r8Q.Dequeue()
          foreach ($r8I in @(Get-ChildItem -LiteralPath $r8Dir -Force -ErrorAction SilentlyContinue -ErrorVariable +r8RpErr)) { $r8ItemN++; $r8Len = ([string]$r8I.FullName).Length; if ($r8Len -gt $r8Long) { $r8Long = $r8Len }; if ($r8Len -ge $r8Max) { $r8LongN++ }
            if ((([int]$r8I.Attributes) -band [int][System.IO.FileAttributes]::ReparsePoint) -ne 0) { $r8RpIn++; if ($r8RpIn -le 5) { echo ('[P8pre] reparse point (recorded, not entered): ' + [string]$r8I.FullName) } } elseif ($r8I.PSIsContainer) { $r8Q.Enqueue([string]$r8I.FullName) }
          }
        }
      } finally { $ErrorActionPreference = $r8Eap }
      echo ('[P8pre] root reparse=' + $r8RootRp + ' reparse points inside=' + $r8RpIn + ' scan errors=' + @($r8RpErr).Count + ' items=' + $r8ItemN + ' longest path=' + $r8Long + ' paths at or over ' + $r8Max + '=' + $r8LongN)
      if ($r8RootRp -or $r8RpIn -ne 0) { echo 'STOP [P8pre] junction or reparse point in the worktree: report; do not run P8' } elseif (@($r8RpErr).Count -ne 0) { echo 'STOP [P8pre] scan errors (long path or access): report; do not run P8' } elseif ($r8LongN -ne 0 -or $r8Long -ge $r8Max) { echo ('STOP [P8pre] a full path is at or over ' + $r8Max + ' characters: report; do not run P8') } elseif ($r8ItemN -eq 0) { echo 'STOP [P8pre] scan found no items (P3 should have made node_modules): report' } else { $D78scanOk = $true; echo ('[P8pre] OK read-only scan clean: no reparse point, no scan error, longest path ' + $r8Long + ' < ' + $r8Max) }
    }
  } }
```
