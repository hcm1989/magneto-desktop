v1.63 Windows prove steps (paper r3, plus Teca nits A and B). Clone is D:\JetBrains\RiderProjects\magneto-desktop. Paste one block at a time. Stop on the first STOP. These blocks are ASCII. An em dash in a comparison is built with [char]0x2014. No block uses exit, rm, Remove-Item, git clean, stash, reset, checkout, or config --global. $PR_HEAD and $PR_NUM are assigned only in [V0].

Shared dotenv guard. Paste it at the top of every new PowerShell window before [V2], [V5], or [V9a]. Test-Path only. Never read the file. .env.example is not a target.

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

TcpClient shape. A fresh client per check. Close() in finally. Never Get-NetTCPConnection.

```powershell
$c = New-Object System.Net.Sockets.TcpClient
$open = $false
try { $c.Connect('127.0.0.1', 8765); $open = $c.Connected } catch { $open = $false } finally { $c.Close() }
```

[V0] Pin. Paste the 40-hex PR head once into $PR_HEAD and the PR number once into $PR_NUM. A sentinel or a bad value is STOP. No other block assigns these two names.

```powershell
$PR_HEAD = 'PASTE_PR_HEAD_FULL_SHA_HERE'
$PR_NUM = 'PASTE_PR_NUMBER_HERE'
if ([string]::IsNullOrWhiteSpace($PR_HEAD) -or $PR_HEAD -eq 'PASTE_PR_HEAD_FULL_SHA_HERE' -or $PR_HEAD -notmatch '^[0-9a-f]{40}$') {
  echo STOP
} elseif ([string]::IsNullOrWhiteSpace($PR_NUM) -or $PR_NUM -eq 'PASTE_PR_NUMBER_HERE' -or $PR_NUM -notmatch '^[0-9]+$') {
  echo STOP
} else {
  Write-Host "[V0] PR_HEAD=$PR_HEAD PR_NUM=$PR_NUM"
}
```

[V1] Main clone preserved. Read-only. No pull and no checkout. Status uses GIT_OPTIONAL_LOCKS=0 so it does not take index.lock. .env is a boolean only.

```powershell
$main = 'D:\JetBrains\RiderProjects\magneto-desktop'
$hooks = 'D:\JetBrains\RiderProjects\v163-nohooks-DO-NOT-CREATE'
if ([string]::IsNullOrWhiteSpace($PR_HEAD) -or $PR_HEAD -notmatch '^[0-9a-f]{40}$' -or $PR_NUM -notmatch '^[0-9]+$') {
  echo STOP
} elseif (-not (Test-Path -LiteralPath (Join-Path $main '.git'))) {
  echo STOP
} elseif (Test-Path -LiteralPath $hooks) {
  echo STOP
} else {
  $V1Head = (git -c core.fsmonitor=false -C $main rev-parse HEAD).Trim()
  if ($LASTEXITCODE -ne 0) {
    echo STOP
  } else {
    $V1Branch = (git -c core.fsmonitor=false -C $main rev-parse --abbrev-ref HEAD).Trim()
    if ($LASTEXITCODE -ne 0) {
      echo STOP
    } else {
      $prevLocks = [Environment]::GetEnvironmentVariable('GIT_OPTIONAL_LOCKS', 'Process')
      $porc = $null
      $porcCode = 1
      try {
        [Environment]::SetEnvironmentVariable('GIT_OPTIONAL_LOCKS', '0', 'Process')
        $porc = git -c core.fsmonitor=false -C $main status --porcelain
        $porcCode = $LASTEXITCODE
      } finally {
        [Environment]::SetEnvironmentVariable('GIT_OPTIONAL_LOCKS', $prevLocks, 'Process')
      }
      if ($porcCode -ne 0) {
        echo STOP
      } else {
        if ($null -eq $porc) {
          $V1Count = 0
          $porcText = ''
        } elseif ($porc -is [string]) {
          $V1Count = 1
          $porcText = $porc
        } else {
          $V1Count = @($porc).Count
          $porcText = @($porc) -join "`n"
        }
        $sha = [System.Security.Cryptography.SHA256]::Create()
        $V1Sha = ([System.BitConverter]::ToString($sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($porcText)))).Replace('-', '').ToLowerInvariant()
        $V1Env = Test-Path -LiteralPath (Join-Path $main '.env')
        Write-Host "[V1] HEAD=$V1Head branch=$V1Branch status_lines=$V1Count status_sha=$V1Sha dotenv=$V1Env"
        Write-Host '[V1] fetch may call the configured credential helper for the HTTPS remote. This block does not read, print, or change credentials.'
        git -c core.fsmonitor=false -c "core.hooksPath=$hooks" -c gc.auto=0 -c maintenance.auto=false -C $main fetch --no-tags origin "refs/pull/$PR_NUM/head"
        if ($LASTEXITCODE -ne 0) {
          echo STOP
        } else {
          if (Test-Path -LiteralPath $hooks) {
            echo STOP
          } else {
            $fetched = (git -c core.fsmonitor=false -C $main rev-parse FETCH_HEAD).Trim()
            if ($LASTEXITCODE -ne 0) {
              echo STOP
            } elseif ($fetched -cne $PR_HEAD) {
              Write-Host "[V1] FETCH_HEAD=$fetched"
              echo STOP
            } else {
              Write-Host "[V1] OK FETCH_HEAD matches. Disclosed writes: objects, FETCH_HEAD, and in [V2] a worktree entry. No branch, ref, or config in the main clone moves."
            }
          }
        }
      }
    }
  }
}
```

[V2] LF worktree. Filter drivers are not covered by hooksPath. STOP before worktree add when any of these hold. (a) a tree .gitattributes at $PR_HEAD contains filter=. (b) .git\info\attributes exists. (c) core.attributesFile is set. The default global attributes file and the system one are also STOP when they exist. Those paths are Test-Path only and are never read. Nit B: git config --get and --get-regexp use the exit code. 0 means found, 1 means absent, any other value is STOP.

Effective attributes paths. The block calls Get-GitVar for GIT_ATTR_GLOBAL and for GIT_ATTR_SYSTEM. Get-GitVar runs git -c core.fsmonitor=false var and splits stdout lines from ErrorRecord text. A path is trusted only when Code is 0, Out has exactly one line, Err is empty, and that line matches ^[A-Za-z]:[\\/][^\r\n]*$. The block then Test-Path's that path and STOP if it exists. Fallback happens only when Code is 1, or Code is 129 and Err matches ^usage: git var. Every other result, including exit 0 that fails the trust rule, is STOP with a clear message. The block prints the git var lines and every fallback path it actually checks. Fallback global paths, Test-Path only: $env:XDG_CONFIG_HOME\git\attributes when XDG_CONFIG_HOME is set, $env:USERPROFILE\.config\git\attributes when USERPROFILE is set, and $env:HOME\.config\git\attributes when HOME is set. If none of those variables is set, STOP. Fallback system path: git --exec-path on Git for Windows returns <InstallPrefix>\mingw64\libexec\git-core or <InstallPrefix>\mingw32\libexec\git-core. The install prefix is three parents up from that directory. The system file is <InstallPrefix>\etc\gitattributes. If that prefix cannot be derived, STOP.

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
function Get-GitVar([string]$Name) {
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { $all = @(& git -c core.fsmonitor=false var $Name 2>&1); $code = $LASTEXITCODE }
  finally { $ErrorActionPreference = $prevEap }
  $out = @($all | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] } | ForEach-Object { [string]$_ })
  $err = @($all | Where-Object { $_ -is [System.Management.Automation.ErrorRecord] } | ForEach-Object { $_.Exception.Message }) -join "`n"
  New-Object PSObject -Property @{ Code = $code; Out = $out; Err = $err }
}
$main = 'D:\JetBrains\RiderProjects\magneto-desktop'
$wt = 'D:\JetBrains\RiderProjects\magneto-desktop-v163-test'
$hooks = 'D:\JetBrains\RiderProjects\v163-nohooks-DO-NOT-CREATE'
$stop = $false
if ([string]::IsNullOrWhiteSpace($PR_HEAD) -or $PR_HEAD -notmatch '^[0-9a-f]{40}$') {
  echo STOP
  $stop = $true
}
if (-not $stop -and (Test-Path -LiteralPath $wt)) {
  echo STOP
  $stop = $true
}
if (-not $stop -and (Test-Path -LiteralPath $hooks)) {
  echo STOP
  $stop = $true
}
if (-not $stop) {
  $tree = git -c core.fsmonitor=false -C $main ls-tree -r --name-only $PR_HEAD
  if ($LASTEXITCODE -ne 0) {
    echo STOP
    $stop = $true
  } else {
    $attrPaths = @()
    if ($null -ne $tree) {
      $attrPaths = @($tree) | Where-Object { $_ -eq '.gitattributes' -or $_.EndsWith('/.gitattributes') }
    }
    foreach ($rel in $attrPaths) {
      if ($stop) { break }
      $blob = git -c core.fsmonitor=false -C $main show ($PR_HEAD + ':' + $rel)
      if ($LASTEXITCODE -ne 0) {
        echo STOP
        $stop = $true
      } elseif ($blob -match 'filter=') {
        Write-Host "[V2] filter= in $rel"
        echo STOP
        $stop = $true
      }
    }
  }
}
if (-not $stop -and (Test-Path -LiteralPath (Join-Path $main '.git\info\attributes'))) {
  echo STOP
  $stop = $true
}
if (-not $stop) {
  $attrFile = git -c core.fsmonitor=false -C $main config --get core.attributesFile
  $attrCode = $LASTEXITCODE
  if ($attrCode -eq 0) {
    if (-not [string]::IsNullOrWhiteSpace($attrFile)) {
      Write-Host '[V2] core.attributesFile is set'
      echo STOP
      $stop = $true
    }
  } elseif ($attrCode -eq 1) {
    Write-Host '[V2] core.attributesFile absent'
  } else {
    echo STOP
    $stop = $true
  }
}
if (-not $stop) {
  $gvar = Get-GitVar 'GIT_ATTR_GLOBAL'
  $gLines = @($gvar.Out)
  Write-Host "[V2] GIT_ATTR_GLOBAL code=$($gvar.Code) lines=$($gLines.Count)"
  foreach ($gLine in $gLines) { Write-Host "[V2] GIT_ATTR_GLOBAL=$gLine" }
  $globalFallback = $false
  if ($gvar.Code -eq 0 -and $gLines.Count -eq 1 -and [string]::IsNullOrEmpty($gvar.Err) -and $gLines[0] -match '^[A-Za-z]:[\\/][^\r\n]*$') {
    Write-Host "[V2] global checked=$($gLines[0])"
    if (Test-Path -LiteralPath $gLines[0]) {
      Write-Host '[V2] global attributes file exists'
      echo STOP
      $stop = $true
    }
  } elseif ($gvar.Code -eq 1 -or ($gvar.Code -eq 129 -and $gvar.Err -match '^usage: git var')) {
    Write-Host '[V2] GIT_ATTR_GLOBAL fallback'
    $globalFallback = $true
  } else {
    Write-Host "[V2] GIT_ATTR_GLOBAL rejected code=$($gvar.Code)"
    echo STOP
    $stop = $true
  }
  if (-not $stop -and $globalFallback) {
    $globalFallbacks = 0
    if (-not [string]::IsNullOrEmpty($env:XDG_CONFIG_HOME)) {
      $xdgAttr = Join-Path $env:XDG_CONFIG_HOME 'git\attributes'
      $globalFallbacks = $globalFallbacks + 1
      Write-Host "[V2] global fallback checked=$xdgAttr"
      if (Test-Path -LiteralPath $xdgAttr) {
        Write-Host '[V2] XDG git attributes file exists'
        echo STOP
        $stop = $true
      }
    }
    if (-not $stop -and -not [string]::IsNullOrEmpty($env:USERPROFILE)) {
      $userAttr = Join-Path $env:USERPROFILE '.config\git\attributes'
      $globalFallbacks = $globalFallbacks + 1
      Write-Host "[V2] global fallback checked=$userAttr"
      if (Test-Path -LiteralPath $userAttr) {
        Write-Host '[V2] USERPROFILE .config\git\attributes exists'
        echo STOP
        $stop = $true
      }
    }
    if (-not $stop -and -not [string]::IsNullOrEmpty($env:HOME)) {
      $homeAttr = Join-Path $env:HOME '.config\git\attributes'
      $globalFallbacks = $globalFallbacks + 1
      Write-Host "[V2] global fallback checked=$homeAttr"
      if (Test-Path -LiteralPath $homeAttr) {
        Write-Host '[V2] HOME .config\git\attributes exists'
        echo STOP
        $stop = $true
      }
    }
    if (-not $stop -and $globalFallbacks -eq 0) {
      Write-Host '[V2] no global attributes fallback'
      echo STOP
      $stop = $true
    }
  }
}
if (-not $stop) {
  $svar = Get-GitVar 'GIT_ATTR_SYSTEM'
  $sLines = @($svar.Out)
  Write-Host "[V2] GIT_ATTR_SYSTEM code=$($svar.Code) lines=$($sLines.Count)"
  foreach ($sLine in $sLines) { Write-Host "[V2] GIT_ATTR_SYSTEM=$sLine" }
  $sysFallback = $false
  if ($svar.Code -eq 0 -and $sLines.Count -eq 1 -and [string]::IsNullOrEmpty($svar.Err) -and $sLines[0] -match '^[A-Za-z]:[\\/][^\r\n]*$') {
    Write-Host "[V2] system checked=$($sLines[0])"
    if (Test-Path -LiteralPath $sLines[0]) {
      Write-Host '[V2] system attributes file exists'
      echo STOP
      $stop = $true
    }
  } elseif ($svar.Code -eq 1 -or ($svar.Code -eq 129 -and $svar.Err -match '^usage: git var')) {
    Write-Host '[V2] GIT_ATTR_SYSTEM fallback'
    $sysFallback = $true
  } else {
    Write-Host "[V2] GIT_ATTR_SYSTEM rejected code=$($svar.Code)"
    echo STOP
    $stop = $true
  }
  if (-not $stop -and $sysFallback) {
    $exec = git -c core.fsmonitor=false --exec-path
    if ($LASTEXITCODE -ne 0) {
      echo STOP
      $stop = $true
    } else {
      $exec = $exec.Trim()
      $prefix = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $exec))
      if ([string]::IsNullOrWhiteSpace($prefix)) {
        Write-Host '[V2] no system attributes fallback'
        echo STOP
        $stop = $true
      } else {
        $sysAttr = Join-Path $prefix 'etc\gitattributes'
        Write-Host "[V2] system fallback checked=$sysAttr (exec-path three parents up, then etc\gitattributes)"
        if (Test-Path -LiteralPath $sysAttr) {
          Write-Host '[V2] system gitattributes exists'
          echo STOP
          $stop = $true
        }
      }
    }
  }
}
if (-not $stop) {
  $filt = git -c core.fsmonitor=false -C $main config --name-only --get-regexp '^filter\.'
  $filtCode = $LASTEXITCODE
  if ($filtCode -eq 0) {
    Write-Host '[V2] filter config names (not a STOP):'
    if ($null -eq $filt) {
      Write-Host '(none)'
    } else {
      foreach ($name in @($filt)) { Write-Host $name }
    }
  } elseif ($filtCode -eq 1) {
    Write-Host '[V2] filter config names: none'
  } else {
    echo STOP
    $stop = $true
  }
}
if (-not $stop) {
  git -c core.fsmonitor=false -c "core.hooksPath=$hooks" -c core.autocrlf=false -c core.eol=lf -C $main worktree add --detach $wt $PR_HEAD
  if ($LASTEXITCODE -ne 0) {
    echo STOP
  } elseif (Test-Path -LiteralPath $hooks) {
    echo STOP
  } else {
    $got = (git -c core.fsmonitor=false -C $wt rev-parse HEAD).Trim()
    if ($LASTEXITCODE -ne 0 -or $got -cne $PR_HEAD) {
      echo STOP
    } else {
      $eol = git -c core.fsmonitor=false -C $wt ls-files --eol -- src scripts src-tauri/src
      if ($LASTEXITCODE -ne 0 -or $eol -match 'w/crlf') {
        echo STOP
      } else {
        $dot = Test-DotenvAncestors $wt
        Write-Host "[V2] dotenv-ancestors worktree=$dot"
        if ($dot -ne 'clear') {
          echo STOP
        } else {
          $badEnv = $false
          Get-ChildItem -LiteralPath $wt -Recurse -Force -File -ErrorAction SilentlyContinue | ForEach-Object {
            if ($_.Name -ne '.env.example' -and ($_.Name -eq '.env' -or $_.Name -like '.env.*')) { $badEnv = $true }
          }
          if ($badEnv) { echo STOP } else { Write-Host "[V2] OK worktree at $PR_HEAD" }
        }
      }
    }
  }
}
```

[V3] Build and behaviour. Consent, read before pasting. npm install --no-package-lock resolves @tauri-apps/cli from the npm registry, writes node_modules, may run install scripts, and uses the user npm cache. cargo test --locked downloads crates from Cargo.lock, may install the rustup toolchain named in rust-toolchain.toml, runs build.rs, and writes src-tauri\target. build.rs calls tauri_build, so src-tauri\gen\ may appear. None of this touches the main clone. After [V3], git status --porcelain must be empty or exactly the line ?? src-tauri/gen/. The unfiltered total on this head is 92 passed.

```powershell
$wt = 'D:\JetBrains\RiderProjects\magneto-desktop-v163-test'
Set-Location $wt
npm install --no-package-lock
if ($LASTEXITCODE -ne 0) {
  echo STOP
} else {
  $cli = node -p "require('./node_modules/@tauri-apps/cli/package.json').version"
  if ($LASTEXITCODE -ne 0) {
    echo STOP
  } else {
    Write-Host "[V3] @tauri-apps/cli=$cli"
    if ($cli -notmatch '^2\.') {
      echo STOP
    } else {
      node --check src/main.js
      if ($LASTEXITCODE -ne 0) {
        echo STOP
      } else {
        node scripts/check-power-stats.mjs
        if ($LASTEXITCODE -ne 0) {
          echo STOP
        } else {
          cargo test --locked --manifest-path src-tauri/Cargo.toml power_stats_tests -- --test-threads=1
          if ($LASTEXITCODE -ne 0) {
            echo STOP
          } else {
            cargo test --locked --manifest-path src-tauri/Cargo.toml
            if ($LASTEXITCODE -ne 0) {
              echo STOP
            } else {
              $st = git -c core.fsmonitor=false -C $wt status --porcelain
              if ($LASTEXITCODE -ne 0) {
                echo STOP
              } else {
                if ($null -eq $st) { $stText = '' }
                elseif ($st -is [string]) { $stText = $st }
                else { $stText = @($st) -join "`n" }
                if ($stText -eq '' -or $stText -eq '?? src-tauri/gen/') {
                  Write-Host '[V3] OK'
                } else {
                  Write-Host '[V3] status is not the allowlist'
                  echo STOP
                }
              }
            }
          }
        }
      }
    }
  }
}
```

[V4] Fake up, Window A. Do not run this while fake-magneto-api-v162.mjs holds 8765. Before: TcpClient must be closed. Start the fake once. After: TcpClient must be open. Identity: the dummy bearer must get 200 whose body contains "schema_version". On Windows PowerShell 5.1, Invoke-WebRequest throws on 401, 404, 422, and timeout, so the call is in try/catch. The catch prints only STOP.

```powershell
$wt = 'D:\JetBrains\RiderProjects\magneto-desktop-v163-test'
Set-Location $wt
$c = New-Object System.Net.Sockets.TcpClient
$open = $false
try { $c.Connect('127.0.0.1', 8765); $open = $c.Connected } catch { $open = $false } finally { $c.Close() }
Write-Host "[V4] before 8765 open=$open"
if ($open) { echo STOP } else { Write-Host '[V4] port closed; start the fake once in Window A' }
```

Window A, once:

```powershell
Set-Location D:\JetBrains\RiderProjects\magneto-desktop-v163-test
$env:FAKE_MODE = 'ok'
node scripts/fake-magneto-api-v163.mjs
```

Back in the first window, after it prints that it is listening:

```powershell
$c = New-Object System.Net.Sockets.TcpClient
$open = $false
try { $c.Connect('127.0.0.1', 8765); $open = $c.Connected } catch { $open = $false } finally { $c.Close() }
Write-Host "[V4] after 8765 open=$open"
if (-not $open) {
  echo STOP
} else {
  $ident = $false
  try {
    $resp = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -ErrorAction Stop -Uri 'http://127.0.0.1:8765/telemetry/mystique/power/stats?window_s=3600' -Headers @{ Authorization = 'Bearer dummy-v163-not-a-token' }
    if ($resp.StatusCode -eq 200 -and $resp.Content -match '"schema_version"') {
      $ident = $true
    } else {
      echo STOP
    }
  } catch {
    echo STOP
  }
  if ($ident) { Write-Host '[V4] OK identity' }
}
```

[V5] App, Window B. Process-scope fake URL and the dummy token only. STOP if the base contains 192.168.68.109. Define Test-DotenvAncestors again in this window. TcpClient 8765 must be open. Then npm run tauri dev.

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
$wt = 'D:\JetBrains\RiderProjects\magneto-desktop-v163-test'
Set-Location $wt
$dot = Test-DotenvAncestors $wt
Write-Host "[V5] dotenv-ancestors worktree=$dot"
if ($dot -ne 'clear') {
  echo STOP
} else {
  $env:MAGNETO_API_BASE_URL = 'http://127.0.0.1:8765'
  $env:MAGNETO_API_TOKEN = 'dummy-v163-not-a-token'
  if ($env:MAGNETO_API_BASE_URL -like '*192.168.68.109*') {
    echo STOP
  } elseif ($env:MAGNETO_API_BASE_URL -ceq 'http://127.0.0.1:8765' -and $env:MAGNETO_API_TOKEN -ceq 'dummy-v163-not-a-token') {
    $c = New-Object System.Net.Sockets.TcpClient
    $open = $false
    try { $c.Connect('127.0.0.1', 8765); $open = $c.Connected } catch { $open = $false } finally { $c.Close() }
    Write-Host "[V5] 8765 open=$open"
    if (-not $open) { echo STOP } else { npm run tauri dev }
  } else {
    echo STOP
  }
}
```

[V6] Modes, read by eye. Switch modes by typing a mode name and Enter into Window A. Do not restart the fake. From Window C, TcpClient 8765 must still be open before each read. Keep 1 h selected in every mode except ok. Only ok has a 900 fixture. In every other mode a 900 request is HTTP 422. Toggle 15 min only while ok, then return to 1 h before the next mode.

Expected:
- ok: all rows, TOPIC fresh (cyan), the caption. 15 min and 1 h show refreshing, then refill. COVERAGE on 1 h is 4 samples, a middle dot, span 51m 40s of 60m 0s, a middle dot, largest gap 20m 0s. On 15 min it is span 11m 40s of 15m 0s and largest gap 4m 10s. A duration under 60 s is printed as toFixed(1), a space, then s (for example 12.5 s).
- restored-live and restored-notlive: both acceptable. TOPIC fresh versus not fresh (grey). Numbers unchanged.
- single: largest gap is an em dash then s.
- down: LINK row.
- 503: grey "no power_w history yet (FastAPI 503)", no numbers.
- 503_other, 500, 504, 422, 401, bad, schema2: red, no numbers.
- extreme: text rows shown, rail centred or omitted, no crash.
- slow: from a filled ok card, type slow. Numbers stay undimmed until the next poll (up to 30 s). After the 5 s timeout the card is red "power stats timeout", no numbers, and no dim. The stale dim is CI only.
- After a mode switch, 503 is waiting, not a fault. Every other card gets 404 from this stub. That is expected.

Window C, before each read:

```powershell
$c = New-Object System.Net.Sockets.TcpClient
$open = $false
try { $c.Connect('127.0.0.1', 8765); $open = $c.Connected } catch { $open = $false } finally { $c.Close() }
Write-Host "[V6] 8765 open=$open"
if (-not $open) { echo STOP } else { Write-Host '[V6] still the same listener; read the card' }
```

[V7] Titles and siblings. The block checks the worktree files. Helder also confirms the window title by eye. Continuity and energy cost behave as before.

```powershell
$wt = 'D:\JetBrains\RiderProjects\magneto-desktop-v163-test'
$html = Get-Content -Raw -LiteralPath (Join-Path $wt 'src\index.html')
$conf = Get-Content -Raw -LiteralPath (Join-Path $wt 'src-tauri\tauri.conf.json')
$em = [char]0x2014
$title = 'Magneto ' + $em + ' v1.63'
if ($html.Contains('<title>' + $title + '</title>') -and $html.Contains('<h1>' + $title + '</h1>') -and $html.Contains('desktop v1.63)') -and $conf.Contains('"title": "' + $title + '"')) {
  Write-Host '[V7] OK titles. Confirm the window title by eye. Continuity and energy cost are unchanged.'
} else {
  echo STOP
}
```

[V8] Teardown. Ctrl+C in Window B and Window A. TcpClient 8765 must be closed. Re-run the [V1] probes under GIT_OPTIONAL_LOCKS=0. HEAD, branch, status count, status sha, and .env presence must equal [V1]. The null hooks path must still not exist. The worktree status must be empty or exactly ?? src-tauri/gen/.

```powershell
$main = 'D:\JetBrains\RiderProjects\magneto-desktop'
$wt = 'D:\JetBrains\RiderProjects\magneto-desktop-v163-test'
$hooks = 'D:\JetBrains\RiderProjects\v163-nohooks-DO-NOT-CREATE'
$c = New-Object System.Net.Sockets.TcpClient
$open = $false
try { $c.Connect('127.0.0.1', 8765); $open = $c.Connected } catch { $open = $false } finally { $c.Close() }
Write-Host "[V8] 8765 open=$open"
if ($open) {
  echo STOP
} elseif (Test-Path -LiteralPath $hooks) {
  echo STOP
} else {
  $head = (git -c core.fsmonitor=false -C $main rev-parse HEAD).Trim()
  if ($LASTEXITCODE -ne 0) {
    echo STOP
  } else {
    $branch = (git -c core.fsmonitor=false -C $main rev-parse --abbrev-ref HEAD).Trim()
    if ($LASTEXITCODE -ne 0) {
      echo STOP
    } else {
      $prevLocks = [Environment]::GetEnvironmentVariable('GIT_OPTIONAL_LOCKS', 'Process')
      $porc = $null
      $porcCode = 1
      try {
        [Environment]::SetEnvironmentVariable('GIT_OPTIONAL_LOCKS', '0', 'Process')
        $porc = git -c core.fsmonitor=false -C $main status --porcelain
        $porcCode = $LASTEXITCODE
      } finally {
        [Environment]::SetEnvironmentVariable('GIT_OPTIONAL_LOCKS', $prevLocks, 'Process')
      }
      if ($porcCode -ne 0) {
        echo STOP
      } else {
        if ($null -eq $porc) { $count = 0; $porcText = '' }
        elseif ($porc -is [string]) { $count = 1; $porcText = $porc }
        else { $count = @($porc).Count; $porcText = @($porc) -join "`n" }
        $sha = [System.Security.Cryptography.SHA256]::Create()
        $hash = ([System.BitConverter]::ToString($sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($porcText)))).Replace('-', '').ToLowerInvariant()
        $envPresent = Test-Path -LiteralPath (Join-Path $main '.env')
        if ($head -cne $V1Head -or $branch -cne $V1Branch -or $count -ne $V1Count -or $hash -cne $V1Sha -or $envPresent -ne $V1Env) {
          echo STOP
        } else {
          $st = git -c core.fsmonitor=false -C $wt status --porcelain
          if ($LASTEXITCODE -ne 0) {
            echo STOP
          } else {
            if ($null -eq $st) { $stText = '' }
            elseif ($st -is [string]) { $stText = $st }
            else { $stText = @($st) -join "`n" }
            if ($stText -eq '' -or $stText -eq '?? src-tauri/gen/') {
              Write-Host '[V8] OK main clone unchanged. Worktree stays until Helder removes it by hand with git worktree remove.'
            } else {
              echo STOP
            }
          }
        }
      }
    }
  }
}
```

[V9a] Dummy scan. Pattern only. Not a real-token certification. Do not enter .git, node_modules, target, or dist. A reparse point or an access error is STOP. A file named .env or .env.* other than .env.example is STOP by name before any read. .env.example is scanned. The bearer pattern allowlists only dummy-v163-not-a-token. PASS is a non-empty file list and 0 hits. The catch prints only STOP.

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
$wt = 'D:\JetBrains\RiderProjects\magneto-desktop-v163-test'
$dot = Test-DotenvAncestors $wt
Write-Host "[V9a] dotenv-ancestors worktree=$dot"
if ($dot -ne 'clear') {
  echo STOP
} else {
  $files = New-Object System.Collections.Generic.List[string]
  $hits = 0
  $bad = $false
  $pat = '(?i)(\bbearer\s+(?!dummy-v163-not-a-token(?![A-Za-z0-9._\-]))[A-Za-z0-9._\-]{8,}|\beyJ[A-Za-z0-9_\-]{20,}|\bghp_[A-Za-z0-9]{20,}|\bsk-[A-Za-z0-9]{20,})'
  $skip = @('.git', 'node_modules', 'target', 'dist')
  try {
    $stack = New-Object System.Collections.Generic.List[string]
    $stack.Add($wt)
    while ($stack.Count -gt 0 -and -not $bad) {
      $d = $stack[$stack.Count - 1]
      $stack.RemoveAt($stack.Count - 1)
      $items = @(Get-ChildItem -LiteralPath $d -Force -ErrorAction Stop)
      foreach ($it in $items) {
        if ($it.Attributes -band [IO.FileAttributes]::ReparsePoint) {
          echo STOP
          $bad = $true
          break
        }
        if ($it.PSIsContainer) {
          if ($skip -contains $it.Name) { continue }
          $stack.Add($it.FullName)
        } else {
          if ($it.Name -ne '.env.example' -and ($it.Name -eq '.env' -or $it.Name -like '.env.*')) {
            echo STOP
            $bad = $true
            break
          }
          $text = Get-Content -LiteralPath $it.FullName -Raw -ErrorAction Stop
          if ($null -eq $text) { $text = '' }
          $files.Add($it.FullName)
          $hits += [regex]::Matches($text, $pat).Count
        }
      }
    }
  } catch {
    echo STOP
    $bad = $true
  } finally {
    Remove-Variable pat -ErrorAction SilentlyContinue
  }
  if (-not $bad -and $files.Count -gt 0 -and $hits -eq 0) {
    Write-Host "[V9a] PASS files=$($files.Count) hits=0"
  } else {
    echo STOP
  }
}
```

[V9b] Real-token files-with-token = 0. Helder only. Separate consent (Consent B). Do not paste this in the same breath as [V0] through [V9a]. The script reads the main clone .env in process, read-only, after a leaf and reparse check. It never copies the file. It never puts the token in argv, env, a temp file, or output. It contacts no host. This shows only that the token literal is absent from the named files. It does not certify the binary.

Token parse: optional export, whitespace around =, single or double quotes. A quote that is not balanced is STOP. After the quotes are stripped, trim again and STOP when the value is null or whitespace. STOP on a duplicate key line, on an unquoted value that contains whitespace, #, or a quote, and on an empty value.

Scan set: git ls-files at $PR_HEAD (must include .env.example) plus every file under src\. STOP on an empty set, a reparse point, an access error, or a .env* file in the worktree other than .env.example. Output is counts, roots, and $PR_HEAD only. Clear $t, $raw, $line, $val, $trim, $inner, $hit, and $Matches in finally on every path.

```powershell
$main = 'D:\JetBrains\RiderProjects\magneto-desktop'
$wt = 'D:\JetBrains\RiderProjects\magneto-desktop-v163-test'
$envPath = Join-Path $main '.env'
$t = $null
$raw = $null
$line = $null
$val = $null
$trim = $null
$inner = $null
$hit = $null
$bad = $false
if ([string]::IsNullOrWhiteSpace($PR_HEAD) -or $PR_HEAD -notmatch '^[0-9a-f]{40}$') {
  echo STOP
  $bad = $true
}
try {
  if (-not $bad) {
    $envItem = Get-Item -LiteralPath $envPath -Force -ErrorAction Stop
    if ($envItem.Attributes -band [IO.FileAttributes]::ReparsePoint) {
      echo STOP
      $bad = $true
    } else {
      $raw = Get-Content -LiteralPath $envPath -Raw -ErrorAction Stop
      $seen = $false
      foreach ($line in ($raw -split "`n")) {
        if ($bad) { break }
        $trim = $line.Trim().Trim("`r")
        if ($trim.Length -eq 0 -or $trim.StartsWith('#')) { continue }
        if ($trim.StartsWith('export ')) { $trim = $trim.Substring(7).Trim() }
        $eq = $trim.IndexOf('=')
        if ($eq -lt 1) { continue }
        $name = $trim.Substring(0, $eq).Trim()
        if ($name -ne 'MAGNETO_API_TOKEN') { continue }
        if ($seen) {
          echo STOP
          $bad = $true
          break
        }
        $seen = $true
        $val = $trim.Substring($eq + 1).Trim()
        if ($val.StartsWith('"') -or $val.StartsWith("'")) {
          $q = $val.Substring(0, 1)
          if ($val.Length -lt 2 -or -not $val.EndsWith($q)) {
            echo STOP
            $bad = $true
            break
          }
          $inner = $val.Substring(1, $val.Length - 2)
          if ($inner.Contains($q)) {
            echo STOP
            $bad = $true
            break
          }
          $val = $inner.Trim()
        } else {
          if ($val.Contains(' ') -or $val.Contains("`t") -or $val.Contains('#') -or $val.Contains('"') -or $val.Contains("'")) {
            echo STOP
            $bad = $true
            break
          }
        }
        if ([string]::IsNullOrWhiteSpace($val)) {
          echo STOP
          $bad = $true
          break
        }
        $t = $val
      }
      if (-not $bad -and -not $seen) {
        echo STOP
        $bad = $true
      }
    }
  }
  $listed = $null
  if (-not $bad) {
    $listed = git -c core.fsmonitor=false -C $wt ls-files
    if ($LASTEXITCODE -ne 0) {
      echo STOP
      $bad = $true
    } elseif ($null -eq $listed -or -not (@($listed) -contains '.env.example')) {
      echo STOP
      $bad = $true
    }
  }
  $set = New-Object System.Collections.Generic.List[string]
  if (-not $bad) {
    foreach ($rel in @($listed)) {
      if ($rel -eq '.env' -or ($rel -like '.env.*' -and $rel -ne '.env.example') -or $rel -like '*/.env' -or $rel -like '*/.env.*') {
        echo STOP
        $bad = $true
        break
      }
      $full = Join-Path $wt ($rel -replace '/', '\')
      if (-not (Test-Path -LiteralPath $full)) { continue }
      $item = Get-Item -LiteralPath $full -Force -ErrorAction Stop
      if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
        echo STOP
        $bad = $true
        break
      }
      if (-not $item.PSIsContainer) { $set.Add($item.FullName) }
    }
  }
  if (-not $bad) {
    $srcRoot = Join-Path $wt 'src'
    $srcItems = @(Get-ChildItem -LiteralPath $srcRoot -Recurse -Force -File -ErrorAction Stop)
    foreach ($it in $srcItems) {
      if ($it.Attributes -band [IO.FileAttributes]::ReparsePoint) {
        echo STOP
        $bad = $true
        break
      }
      if ($it.Name -ne '.env.example' -and ($it.Name -eq '.env' -or $it.Name -like '.env.*')) {
        echo STOP
        $bad = $true
        break
      }
      if (-not $set.Contains($it.FullName)) { $set.Add($it.FullName) }
    }
  }
  if (-not $bad -and $set.Count -lt 1) {
    echo STOP
    $bad = $true
  }
  $with = 0
  if (-not $bad) {
    foreach ($f in $set) {
      $hit = Select-String -LiteralPath $f -SimpleMatch -Pattern $t -List -ErrorAction Stop
      if ($hit) { $with += 1 }
    }
    Write-Host "[V9b] files_with_token=$with scanned=$($set.Count) roots=$main;$wt PR_HEAD=$PR_HEAD"
    if ($with -ne 0) { echo STOP }
  }
} catch {
  echo STOP
} finally {
  $t = $null
  $raw = $null
  $line = $null
  $val = $null
  $trim = $null
  $inner = $null
  $hit = $null
  $Matches = $null
}
```

Merge only after [V0] through [V9b] PASS on that exact SHA. Merging is Helder's decision. The test worktree stays until Helder removes it by hand with git worktree remove. The post-merge live update is a separate authorization.
