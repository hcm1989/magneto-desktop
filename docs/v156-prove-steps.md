v1.56 Windows prove steps (paper r3). Clone is D:\JetBrains\RiderProjects\magneto-desktop. $PR_HEAD stays the sentinel until Helder pastes the PR head; the block STOPs if it is still the sentinel.

### 7.3 Windows prove (PowerShell; one block per paste; each with a [V]; `echo STOP` on failure; do not delete files; no angle-bracket placeholders; TcpClient not Get-NetTCPConnection)

Shared dotenvy parent guard (C3). `dotenvy` walks parents, so before any `tauri` / `npm` run that could load a token, STOP if `.env` exists in the worktree, in `src-tauri`, or in any parent up to `D:\`. **Test-Path only — never read the file.**

**Nit — paste once per new PowerShell window:** define `Test-DotenvAncestors` (the function below) at the top of every fresh shell before running [V2], [V5], [V7] or [V8]. A new window does not keep functions from an earlier paste.
```powershell
function Test-DotenvAncestors([string]$Start) {
  $p = (Resolve-Path $Start).Path
  while ($true) {
    if (Test-Path -LiteralPath (Join-Path $p '.env')) { return "found:$p\.env" }
    if (Test-Path -LiteralPath (Join-Path $p '.env.local')) { return "found:$p\.env.local" }
    $parent = Split-Path -Parent $p
    if ([string]::IsNullOrEmpty($parent) -or $parent -eq $p) { return 'clear' }
    if ($p -eq 'D:\') { return 'clear' }
    $p = $parent
    if ($p -eq 'D:') { $p = 'D:\' }
  }
}
```

[V1] Update the clone:
```powershell
Set-Location D:\JetBrains\RiderProjects
if (Test-Path .\magneto-desktop\.git) {
  git -C magneto-desktop pull --ff-only
  Write-Host "[V1] head:"
  git -C magneto-desktop log --oneline -1
} else {
  echo STOP
}
```

[V2] Pin PR head, add LF worktree, assert HEAD, C3 dotenv ancestors (n1, C3):
```powershell
$PR_HEAD = "PASTE_PR_HEAD_FULL_SHA_HERE"
if ([string]::IsNullOrWhiteSpace($PR_HEAD) -or $PR_HEAD -eq "PASTE_PR_HEAD_FULL_SHA_HERE") {
  echo STOP
} elseif (Test-Path D:\JetBrains\RiderProjects\magneto-desktop-v156-test) {
  echo STOP
} else {
  git -C D:\JetBrains\RiderProjects\magneto-desktop -c core.autocrlf=false -c core.eol=lf worktree add --detach D:\JetBrains\RiderProjects\magneto-desktop-v156-test $PR_HEAD
  if ($LASTEXITCODE -ne 0) {
    echo STOP
  } else {
    $got = (git -C D:\JetBrains\RiderProjects\magneto-desktop-v156-test rev-parse HEAD).Trim()
    if ($got -ne $PR_HEAD) {
      Write-Host "[V2] HEAD mismatch got=$got want=$PR_HEAD"
      echo STOP
    } else {
      $dot = Test-DotenvAncestors 'D:\JetBrains\RiderProjects\magneto-desktop-v156-test'
      $dot2 = Test-DotenvAncestors 'D:\JetBrains\RiderProjects\magneto-desktop-v156-test\src-tauri'
      Write-Host "[V2] dotenv-ancestors worktree=$dot src-tauri=$dot2"
      if ($dot -ne 'clear' -or $dot2 -ne 'clear') {
        echo STOP
      } else {
        Write-Host "[V2] OK worktree at $PR_HEAD, HEAD match, no .env ancestors"
      }
    }
  }
}
```

[V3] Install / checks / cargo (in the test worktree):
```powershell
Set-Location D:\JetBrains\RiderProjects\magneto-desktop-v156-test
npm ci
if ($LASTEXITCODE -ne 0) { echo STOP } else {
  node scripts/check-energy-cost.mjs
  if ($LASTEXITCODE -ne 0) { echo STOP } else {
    cargo test --manifest-path src-tauri/Cargo.toml energy_cost_tests -- --test-threads=1
    if ($LASTEXITCODE -ne 0) { echo STOP } else { Write-Host "[V3] OK" }
  }
}
```

[V4] Port free then start fake (TcpClient):
```powershell
Set-Location D:\JetBrains\RiderProjects\magneto-desktop-v156-test
$c = New-Object System.Net.Sockets.TcpClient
try { $c.Connect('127.0.0.1', 8765); $p = 'open' } catch { $p = 'closed' } finally { $c.Close() }
Write-Host "[V4] 8765=$p"
if ($p -ne 'closed') { echo STOP } else {
  $env:FAKE_MODE = "ok"
  node scripts/fake-magneto-api-v156.mjs
}
```

[V5] Base-URL guard, C3 dotenv ancestors, then Tauri dev. Dummy token must stay on 127.0.0.1:
```powershell
Set-Location D:\JetBrains\RiderProjects\magneto-desktop-v156-test
$dot = Test-DotenvAncestors 'D:\JetBrains\RiderProjects\magneto-desktop-v156-test'
$dot2 = Test-DotenvAncestors 'D:\JetBrains\RiderProjects\magneto-desktop-v156-test\src-tauri'
Write-Host "[V5] dotenv-ancestors worktree=$dot src-tauri=$dot2"
if ($dot -ne 'clear' -or $dot2 -ne 'clear') {
  echo STOP
} else {
  $env:MAGNETO_API_BASE_URL = "http://127.0.0.1:8765"
  $env:MAGNETO_API_TOKEN = "dummy-v156-not-a-token"
  Write-Host "[V5] MAGNETO_API_BASE_URL=$env:MAGNETO_API_BASE_URL"
  if ($env:MAGNETO_API_BASE_URL -ne "http://127.0.0.1:8765") {
    echo STOP
  } else {
    $c = New-Object System.Net.Sockets.TcpClient
    try { $c.Connect('127.0.0.1', 8765); $p = 'open' } catch { $p = 'closed' } finally { $c.Close() }
    if ($p -ne 'open') { echo STOP } else { npm run tauri dev }
  }
}
```
Title reads v1.56. Subtitle reads `web v1.51 · desktop v1.56`. Energy cost shows happy-7 line; prices `0.1638` / `0.2833`.

[V6] P-scenes with a **fake-restart block per mode** (n3). For each mode: stop the fake window (Ctrl+C), confirm 8765 closed via TcpClient, start the fake with that `FAKE_MODE`, confirm 8765 open, then read the card. Keep `MAGNETO_API_BASE_URL=http://127.0.0.1:8765`. Expected totals (n2, verified against fixtures):
- P1 `ok`: happy-7 `56.725 kWh · energy €9.28 · power €1.98 · total €11.26`; caption `incl. today so far`.
- P2 `missing`: total **€10.02** (energy €8.04 · power €1.98); lower-bound note with M.
- P3 `mixed`: total **€9.77** (energy €7.79 · power €1.98); lower-bound M/P.
- P4 `partial`: total **€11.26** (same euros as happy-7); lower-bound P.
- P5 toggle to 31 on `ok` fixture / `happy-31` mode: energy **€41.10**, total **€49.88**.
- P6 `schema2`: unsupported schema.
- P7 `504`: red `energy cost unavailable (HTTP 504)`.
- P8 `401`: unauthorized text.
- P9 `slow` then stop fake: timeout then unreachable.

Fake-restart template (paste once per mode, set `$mode` first):
```powershell
$mode = "missing"
# In the fake window: Ctrl+C, then in a free shell:
Set-Location D:\JetBrains\RiderProjects\magneto-desktop-v156-test
$c = New-Object System.Net.Sockets.TcpClient
try { $c.Connect('127.0.0.1', 8765); $p = 'open' } catch { $p = 'closed' } finally { $c.Close() }
Write-Host "[V6-$mode] before-restart 8765=$p"
if ($p -ne 'closed') { echo STOP } else {
  $env:FAKE_MODE = $mode
  node scripts/fake-magneto-api-v156.mjs
}
```
After it is listening, TcpClient-confirm open, then check the card. Optional screenshots from [V6] go under `D:\JetBrains\RiderProjects\magneto-desktop-v156-test\docs\shots` (create only if Helder wants shots; [V8] tolerates absence).

[V7] Token cleared, base-URL and C3 still guarded:
```powershell
Set-Location D:\JetBrains\RiderProjects\magneto-desktop-v156-test
$dot = Test-DotenvAncestors 'D:\JetBrains\RiderProjects\magneto-desktop-v156-test'
$dot2 = Test-DotenvAncestors 'D:\JetBrains\RiderProjects\magneto-desktop-v156-test\src-tauri'
Write-Host "[V7] dotenv-ancestors worktree=$dot src-tauri=$dot2"
if ($dot -ne 'clear' -or $dot2 -ne 'clear') {
  echo STOP
} else {
  $env:MAGNETO_API_TOKEN = $null
  $env:MAGNETO_API_BASE_URL = "http://127.0.0.1:8765"
  Write-Host "[V7] MAGNETO_API_BASE_URL=$env:MAGNETO_API_BASE_URL"
  if ($env:MAGNETO_API_TOKEN) { echo STOP }
  elseif ($env:MAGNETO_API_BASE_URL -ne "http://127.0.0.1:8765") { echo STOP }
  else { Write-Host "[V7] token cleared"; npm run tauri dev }
}
```
Card shows `MAGNETO_API_TOKEN is not set`.

[V8] Leak check (C1; v1.55 p1–p3). Save PREV first. Build the **test worktree** at `$PR_HEAD` with the **dummy** env (never the live token). Scan that build's frontend output plus `src-tauri\target\release` (exe and bundle) as the test-worktree count. `docs\shots`: if missing, print `shots=absent`; if present, include it in the build+shots scan. Expected line: `build+shots=0 test-worktree=0`. `$t` never echoed / never in argv. Whole token scan sits inside the else of the empty-PREV / missing-env guards:
```powershell
Set-Location D:\JetBrains\RiderProjects\magneto-desktop
$PREV = (Get-Content "$env:TEMP\v156-prev.txt" -ErrorAction SilentlyContinue | Select-Object -First 1)
if ([string]::IsNullOrEmpty($PREV)) {
  $PREV = (git rev-parse HEAD).Trim()
  if ([string]::IsNullOrEmpty($PREV)) {
    echo STOP
  } else {
    Set-Content -Path "$env:TEMP\v156-prev.txt" -Value $PREV
    Write-Host "[V8] PREV saved"
  }
}
if ([string]::IsNullOrEmpty($PREV)) {
  echo STOP
} elseif (-not (Test-Path -LiteralPath D:\JetBrains\RiderProjects\magneto-desktop\.env)) {
  Write-Host "[V8] STOP: clone .env absent (Test-Path), scan not run"
  echo STOP
} else {
  $t = "$((Get-Content D:\JetBrains\RiderProjects\magneto-desktop\.env | Where-Object { $_ -match '^\s*MAGNETO_API_TOKEN=' } | Select-Object -First 1) -replace '^\s*MAGNETO_API_TOKEN=','' )".Trim('"',' ')
  if (-not $t -or $t -eq 'dummy-v156-not-a-token') {
    Write-Host "[V8] STOP: real token not found in clone .env, scan not run"
    echo STOP
  } else {
    Set-Location D:\JetBrains\RiderProjects\magneto-desktop-v156-test
    $dot = Test-DotenvAncestors 'D:\JetBrains\RiderProjects\magneto-desktop-v156-test'
    if ($dot -ne 'clear') {
      echo STOP
    } else {
      $env:MAGNETO_API_BASE_URL = "http://127.0.0.1:8765"
      $env:MAGNETO_API_TOKEN = "dummy-v156-not-a-token"
      Write-Host "[V8] MAGNETO_API_BASE_URL=$env:MAGNETO_API_BASE_URL"
      if ($env:MAGNETO_API_BASE_URL -ne "http://127.0.0.1:8765") {
        echo STOP
      } else {
        npm run tauri build
        if ($LASTEXITCODE -ne 0) {
          echo STOP
        } else {
          $shotsPath = 'D:\JetBrains\RiderProjects\magneto-desktop-v156-test\docs\shots'
          if (-not (Test-Path -LiteralPath $shotsPath)) {
            Write-Host "[V8] shots=absent"
            $nShots = 0
          } else {
            $nShots = (Get-ChildItem $shotsPath -Recurse -File -ErrorAction SilentlyContinue | Select-String -SimpleMatch -Pattern $t -List | Measure-Object).Count
            Write-Host "[V8] shots=present hits=$nShots"
          }
          $frontend = @(
            'D:\JetBrains\RiderProjects\magneto-desktop-v156-test\dist',
            'D:\JetBrains\RiderProjects\magneto-desktop-v156-test\src'
          )
          $nFront = 0
          foreach ($root in $frontend) {
            if (Test-Path -LiteralPath $root) {
              $nFront += (Get-ChildItem $root -Recurse -File -ErrorAction SilentlyContinue | Select-String -SimpleMatch -Pattern $t -List | Measure-Object).Count
            }
          }
          $rel = 'D:\JetBrains\RiderProjects\magneto-desktop-v156-test\src-tauri\target\release'
          if (Test-Path -LiteralPath $rel) {
            $nRel = (Get-ChildItem $rel -Recurse -File -ErrorAction SilentlyContinue | Select-String -SimpleMatch -Pattern $t -List | Measure-Object).Count
          } else {
            Write-Host "[V8] STOP: release dir absent after build"
            echo STOP
            $nRel = -1
          }
          if ($nRel -ge 0) {
            $nBuild = $nFront + $nShots
            Write-Host "[V8] files with token: build+shots=$nBuild test-worktree=$nRel"
          }
        }
      }
    }
  }
  Remove-Variable t -ErrorAction SilentlyContinue
}
```
Expect `build+shots=0 test-worktree=0`.

[V9] Rollback after a landed v1.56 PR (C4). Desktop squash-merges, so `git log -1 --merges` is the wrong picker (it would land on an older merge such as 4dcb2da / #77). Do **not** auto-discover the sha.

**(a) Primary path — Helder's OK on GitHub.** Open a revert PR for the landed v1.56 squash commit on GitHub and squash-merge that revert. Then this block only fast-forwards the clone and prints the head (no local `git revert`):
```powershell
Set-Location D:\JetBrains\RiderProjects\magneto-desktop
git pull --ff-only
if ($LASTEXITCODE -ne 0) {
  echo STOP
} else {
  Write-Host "[V9] primary OK head=$(git rev-parse --short HEAD) full=$(git rev-parse HEAD)"
}
```

**(b) Local fallback — only if Helder asks for an on-box revert.** Paste the landed v1.56 squash (or merge) sha into `$MERGE`. STOP if empty or still the sentinel. Assert the subject contains `v1.56`, else STOP. Pull first, then revert with `--no-edit`; add `-m 1` only when `git rev-list --parents -n 1` shows two parents. **No push** from this block. No global git config. if/else and `echo STOP` only:
```powershell
Set-Location D:\JetBrains\RiderProjects\magneto-desktop
$MERGE = "PASTE_V156_MERGE_SHA_HERE"
$PREV = (Get-Content "$env:TEMP\v156-prev.txt" -ErrorAction SilentlyContinue | Select-Object -First 1)
if ([string]::IsNullOrWhiteSpace($MERGE) -or $MERGE -eq "PASTE_V156_MERGE_SHA_HERE") {
  echo STOP
} else {
  git pull --ff-only
  if ($LASTEXITCODE -ne 0) {
    echo STOP
  } else {
    $subj = (git log -1 --pretty=%s $MERGE).Trim()
    Write-Host "[V9] subject=$subj"
    if ($subj -notlike '*v1.56*') {
      echo STOP
    } else {
      $parents = ((git rev-list --parents -n 1 $MERGE).Trim() -split '\s+').Count - 1
      Write-Host "[V9] parents=$parents PREV=$PREV"
      if ($parents -eq 2) {
        git revert --no-edit -m 1 $MERGE
      } else {
        git revert --no-edit $MERGE
      }
      if ($LASTEXITCODE -ne 0) {
        echo STOP
      } else {
        Write-Host "[V9] local revert OK head=$(git rev-parse --short HEAD); do not push from this block"
      }
    }
  }
}
```
Only Helder moves the test worktree aside. `$PREV` from [V8] stays available if a manual `git switch --detach $PREV` is needed after the revert.
