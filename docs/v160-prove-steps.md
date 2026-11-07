v1.60 Windows prove steps (paper r4). Clone is D:\JetBrains\RiderProjects\magneto-desktop. $PR_HEAD stays the sentinel until Helder pastes the PR head; the block STOPs if it is still the sentinel.

### 7.3 Windows prove (PowerShell; one block per paste; each with a [V]; `echo STOP` on failure; do not delete files; no angle-bracket placeholders; TcpClient not Get-NetTCPConnection)

Guards are `if/else` with `echo STOP` and never `exit`. No `rm` / `Remove-Item`. No `git config --global`. Never print or edit `.env` / `.env.local`. The scan below is pattern-only. It is not a real-token certification: it cannot prove that the real `MAGNETO_API_TOKEN` value is absent.

Shared dotenvy parent guard. `dotenvy` walks parents, so before any `tauri` / `npm` run that could load a token, STOP if `.env` or `.env.local` exists in the worktree or in any parent up to `D:\`. **Test-Path only — never read the file.** `.env.example` is the template and is not this guard's target.

**Paste once per new PowerShell window:** define `Test-DotenvAncestors` at the top of every fresh shell before running [V2], [V5] or [V8]. A new window does not keep functions from an earlier paste.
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

TcpClient guard (shared shape). Port checks use `System.Net.Sockets.TcpClient`, never `Get-NetTCPConnection`. `Close()` also disposes the client, so a fresh `TcpClient` is created for every check:
```powershell
$c = New-Object System.Net.Sockets.TcpClient
$open = $false
try { $c.Connect("127.0.0.1", 8765); $open = $c.Connected } catch { $open = $false } finally { $c.Close() }
```

[V1] Update the clone. Print `rev-parse HEAD` and `$PREV`:
```powershell
Set-Location D:\JetBrains\RiderProjects
if (Test-Path .\magneto-desktop\.git) {
  $PREV = (git -C magneto-desktop rev-parse HEAD).Trim()
  git -C magneto-desktop fetch origin
  if ($LASTEXITCODE -ne 0) {
    echo STOP
  } else {
    git -C magneto-desktop pull --ff-only
    if ($LASTEXITCODE -ne 0) {
      echo STOP
    } else {
      Write-Host "[V1] HEAD=$(git -C magneto-desktop rev-parse HEAD)"
      Write-Host "[V1] PREV=$PREV"
    }
  }
} else {
  echo STOP
}
```

[V2] Pin PR head, add an LF worktree, require no `w/crlf` under src and scripts, then the dotenv ancestor guard:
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
$PR_HEAD = "PASTE_PR_HEAD_FULL_SHA_HERE"
if ([string]::IsNullOrWhiteSpace($PR_HEAD) -or $PR_HEAD -eq "PASTE_PR_HEAD_FULL_SHA_HERE" -or $PR_HEAD -notmatch '^[0-9a-f]{40}$') {
  echo STOP
} elseif (Test-Path D:\JetBrains\RiderProjects\magneto-desktop-v160-test) {
  echo STOP
} else {
  git -C D:\JetBrains\RiderProjects\magneto-desktop -c core.autocrlf=false -c core.eol=lf worktree add D:\JetBrains\RiderProjects\magneto-desktop-v160-test $PR_HEAD
  if ($LASTEXITCODE -ne 0) {
    echo STOP
  } else {
    $got = (git -C D:\JetBrains\RiderProjects\magneto-desktop-v160-test rev-parse HEAD).Trim()
    if ($got -ne $PR_HEAD) {
      Write-Host "[V2] HEAD mismatch got=$got want=$PR_HEAD"
      echo STOP
    } else {
      $eol = git -C D:\JetBrains\RiderProjects\magneto-desktop-v160-test ls-files --eol -- src scripts
      if ($eol -match 'w/crlf') {
        echo STOP
      } else {
        $dot = Test-DotenvAncestors 'D:\JetBrains\RiderProjects\magneto-desktop-v160-test'
        Write-Host "[V2] dotenv-ancestors worktree=$dot"
        if ($dot -ne 'clear') {
          echo STOP
        } else {
          Write-Host "[V2] OK worktree at $PR_HEAD, LF src/scripts, no .env ancestors"
        }
      }
    }
  }
}
```

[V3] `npm install` (this repo has no package-lock.json, so `npm ci` would fail). Then the behaviour checks and `cargo test --locked`. Expect B1–B9 PASS and a nonzero `continuity_tests` passed count:
```powershell
Set-Location D:\JetBrains\RiderProjects\magneto-desktop-v160-test
npm install
if ($LASTEXITCODE -ne 0) { echo STOP } else {
  node scripts/check-continuity.mjs
  if ($LASTEXITCODE -ne 0) { echo STOP } else {
    cargo test --locked --manifest-path src-tauri/Cargo.toml continuity_tests -- --test-threads=1
    if ($LASTEXITCODE -ne 0) { echo STOP } else { Write-Host "[V3] OK" }
  }
}
```

[V4] TcpClient: if 8765 is already open, STOP. Otherwise start the fake in a second window (`$env:FAKE_MODE="ok"`), then re-check: if it is not open, STOP.
```powershell
Set-Location D:\JetBrains\RiderProjects\magneto-desktop-v160-test
$c = New-Object System.Net.Sockets.TcpClient
$open = $false
try { $c.Connect("127.0.0.1", 8765); $open = $c.Connected } catch { $open = $false } finally { $c.Close() }
Write-Host "[V4] before 8765 open=$open"
if ($open) { echo STOP } else { Write-Host "[V4] port closed; start the fake in a second window" }
```
Second window:
```powershell
Set-Location D:\JetBrains\RiderProjects\magneto-desktop-v160-test
$env:FAKE_MODE = "ok"
node scripts/fake-magneto-api-v160.mjs
```
Back in the first window, after the fake has printed that it is listening:
```powershell
$c = New-Object System.Net.Sockets.TcpClient
$open = $false
try { $c.Connect("127.0.0.1", 8765); $open = $c.Connected } catch { $open = $false } finally { $c.Close() }
Write-Host "[V4] after 8765 open=$open"
if (-not $open) { echo STOP } else { Write-Host "[V4] OK fake is listening" }
```

[V5] Process-scope fake URL and the dummy token only. Exact equality, so the live Pi address or any other token is rejected. Define `Test-DotenvAncestors` again in this window. TcpClient must show the port open before `npm run tauri dev`.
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
Set-Location D:\JetBrains\RiderProjects\magneto-desktop-v160-test
$dot = Test-DotenvAncestors 'D:\JetBrains\RiderProjects\magneto-desktop-v160-test'
Write-Host "[V5] dotenv-ancestors worktree=$dot"
if ($dot -ne 'clear') {
  echo STOP
} else {
  $env:MAGNETO_API_BASE_URL = "http://127.0.0.1:8765"
  $env:MAGNETO_API_TOKEN = "dummy-v160-not-a-token"
  if ($env:MAGNETO_API_BASE_URL -ceq "http://127.0.0.1:8765" -and $env:MAGNETO_API_TOKEN -ceq "dummy-v160-not-a-token") {
    $c = New-Object System.Net.Sockets.TcpClient
    $open = $false
    try { $c.Connect("127.0.0.1", 8765); $open = $c.Connected } catch { $open = $false } finally { $c.Close() }
    Write-Host "[V5] 8765 open=$open"
    if (-not $open) { echo STOP } else { npm run tauri dev }
  } else {
    echo STOP
  }
}
```

[V6] Restart the fake for each mode. In the fake window: Ctrl+C. Then confirm 8765 is closed (else STOP), set `FAKE_MODE`, start the fake, confirm 8765 is open (else STOP), then read the card. Keep the [V5] process-scope URL and dummy token.
- `ok`: numbers, caption `Receive continuity, not Mystique uptime.`, the N1 note, the API-side label, and source `magneto-api live receive of power_w`.
- `truncated`: the truncated badge and `complete no`.
- `stale_tail`: `open=0`, no extra disconnect.
- `sum_drift`: the soft note, numbers still shown.
- `503`: grey and empty.
- `504` and `503_other`: red.
- `schema2`: no numbers.
- `ok_then_schema2`: the numbers vanish on the first schema poll, with no `last update` line. The card is red with class `err` and the Mystique group stays open.
- `slow` (6000 ms, at least 6 s, longer than the 5 s total timeout): `continuity timeout`, dimmed kept, then the error only on the 4th poll.

After a fake restart, empty-history modes show waiting, not a fault. The other cards get a 404 from this stub, which is expected.

```powershell
$mode = "ok"
Set-Location D:\JetBrains\RiderProjects\magneto-desktop-v160-test
$c = New-Object System.Net.Sockets.TcpClient
$open = $false
try { $c.Connect("127.0.0.1", 8765); $open = $c.Connected } catch { $open = $false } finally { $c.Close() }
Write-Host "[V6-$mode] before-restart open=$open"
if ($open) { echo STOP } else { Write-Host "[V6-$mode] closed; set FAKE_MODE and start the fake in the fake window" }
```
Fake window, after it is closed:
```powershell
Set-Location D:\JetBrains\RiderProjects\magneto-desktop-v160-test
$env:FAKE_MODE = "ok"
node scripts/fake-magneto-api-v160.mjs
```
Then confirm it is open:
```powershell
$c = New-Object System.Net.Sockets.TcpClient
$open = $false
try { $c.Connect("127.0.0.1", 8765); $open = $c.Connected } catch { $open = $false } finally { $c.Close() }
Write-Host "[V6] after-start open=$open"
if (-not $open) { echo STOP } else { Write-Host "[V6] OK; read the card" }
```
Repeat for `truncated`, `stale_tail`, `sum_drift`, `503`, `504`, `503_other`, `schema2`, `ok_then_schema2`, and `slow`. Change both `$mode` and `$env:FAKE_MODE` to that mode before starting the fake.

[V7] Title reads `Magneto — v1.60`. Subtitle reads `desktop v1.60`. The energy-cost card still behaves as v1.56, including its accepted 3-poll keep. This block does not change that card.

[V8] Leak scan (count only). Pattern-only. Not a real-token certification. The whole worktree is walked by hand from `$wt`. Directories named `.git`, `node_modules`, `target`, `dist` and `.next` are not entered. `.env.example` is the template exception and is scanned. Any other file whose name is `.env` or `.env.*` prints STOP on the filename before `Get-Content` (those files are never read). Reparse points and access failures print STOP. Counts and flags are reset before the `try`. The catch prints only the fixed text. Define `Test-DotenvAncestors` again in this window.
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
$wt = "D:\JetBrains\RiderProjects\magneto-desktop-v160-test"
$n = $null
$ok = $false
$missing = $false
$reparse = $false
$dotenv = $false
$pat = '(?i)(\bbearer\s+(?!dummy-v160-not-a-token(?![A-Za-z0-9._\-]))[A-Za-z0-9._\-]{20,}|\beyJ[A-Za-z0-9_\-]{20,}|\bghp_[A-Za-z0-9]{20,}|\bsk-[A-Za-z0-9]{20,})'
$mandatory = @(
  $wt,
  (Join-Path $wt 'src'),
  (Join-Path $wt 'src-tauri\src'),
  (Join-Path $wt 'scripts'),
  (Join-Path $wt 'docs'),
  (Join-Path $wt 'README.md'),
  (Join-Path $wt '.github\workflows\ci.yml'),
  (Join-Path $wt 'src-tauri\tauri.conf.json')
)
foreach ($m in $mandatory) {
  if (-not (Test-Path -LiteralPath $m -ErrorAction Stop)) { $missing = $true }
}
$dot = Test-DotenvAncestors $wt
Write-Host "[V8] dotenv-ancestors worktree=$dot"
if ($dot -ne 'clear') { $missing = $true }
if ($missing) {
  echo STOP
  Remove-Variable pat -ErrorAction SilentlyContinue
} else {
  try {
    $count = 0
    $skipDir = @('.git', 'node_modules', 'target', 'dist', '.next')
    $stack = New-Object System.Collections.ArrayList
    [void]$stack.Add($wt)
    while ($stack.Count -gt 0 -and -not $dotenv -and -not $reparse) {
      $d = $stack[$stack.Count - 1]
      $stack.RemoveAt($stack.Count - 1)
      $items = @(Get-ChildItem -LiteralPath $d -Force -ErrorAction Stop)
      foreach ($it in $items) {
        if ($it.Attributes -band [IO.FileAttributes]::ReparsePoint) {
          $reparse = $true
          break
        }
        if ($it.PSIsContainer) {
          if ($skipDir -contains $it.Name) { continue }
          [void]$stack.Add($it.FullName)
        } else {
          $name = $it.Name
          if ($name -ne '.env.example' -and ($name -eq '.env' -or $name -like '.env.*')) {
            echo STOP
            $dotenv = $true
            break
          }
          $text = Get-Content -LiteralPath $it.FullName -Raw -ErrorAction Stop
          if ($null -eq $text) { $text = '' }
          $count += [regex]::Matches($text, $pat).Count
        }
      }
    }
    if ($reparse) { throw 'reparse' }
    if (-not $dotenv) {
      $n = $count
      $ok = $true
    }
  } catch {
    echo "STOP leak scan error"
  } finally {
    Remove-Variable pat -ErrorAction SilentlyContinue
  }
  if ($ok -and -not $missing -and -not $reparse -and $null -ne $n -and $n -eq 0) { "[V8] leak-count=0 (pattern-only)" }
  elseif ($ok -and $null -ne $n) { "leak-count=$n"; echo STOP }
  else { echo STOP }
}
```

[V9] Rollback after a landed v1.60 PR. Desktop squash-merges, so do not auto-discover the sha. Primary path: open a revert PR for the landed v1.60 squash on GitHub and squash-merge that revert, then fast-forward:
```powershell
Set-Location D:\JetBrains\RiderProjects\magneto-desktop
git pull --ff-only
if ($LASTEXITCODE -ne 0) {
  echo STOP
} else {
  Write-Host "[V9] primary OK head=$(git rev-parse HEAD)"
}
```
Only Helder removes the test worktree, by hand (`git worktree remove`), not in a block.

[V10] Optional live read once magneto-api 0.115.0 is on the Pi. 200 or 503 are both valid. Never require `disconnects>0`. This is outside the fake blocks. The [V5] guard rejects any non-fake URL or token, so a live read is a separate process Helder starts only when he means to, with the real base URL set by hand in that process. Do not paste the real token into a block.

Fixture pins (`ok`, `truncated`, `stale_tail`, `schema2` are byte copies of magneto-web @ f2826685; `sum_drift` is ok.json with only `covered_s` drifted to 3600.2):
- `ok.json` `d824d38c4ad6720a9a18502d4f03d6e0f7424e553bab667d1e9cedfdc47a3ca7`
- `truncated.json` `524c5271100d0e90f0f3fafea06ed526974d8986f5a701f1464146e6ce388625`
- `stale_tail.json` `261db1f7bbfa15bc66214fb2c529ae16a9d992d181ed24dc85c8fae1902f09d0`
- `schema2.json` `2aec04960eae256890eab7304ba6c491588faa30962010260368a48190d2c792`
- `sum_drift.json` `e9f09ee0e6bf961c693c7ba508a87a32fef5b7983e73285468a3be08f11e2002`
