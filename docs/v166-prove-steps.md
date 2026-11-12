v1.66 Windows prove steps. One block per message. Stop on the first STOP. Blocks are ASCII. An em dash in a comparison is built with [char]0x2014. No block uses exit, rm, Remove-Item, git clean, stash, reset, checkout, or config --global. $PR_HEAD and $PR_NUM are assigned only in [V0]. Loopback is 127.0.0.1. The dummy token is dummy-v166-not-a-token. [V0] through [V9b] do not call 192.168.68.109.

Paper nits folded here, from Teca r1.1 review 8831a153. N1: the web checker move is 42 of 43 lines, and the one difference allows the labels import. v1.66 does not port that labels module. N2: the lib.rs generate_handler! list includes fetch_mystique_power_stats, and then fetch_mystique_energy_months. N3 / R21: the PS 5.1 hardening is in the rules below and in [V2] through [V5]. N5: [V4] names the v1.67 fake together with the v1.63 fake and the v1.65 fake. N6: magneto-desktop main branch protection was false when Teca read it. That is doc text only.

V2x adaptations from V2x-final.ps1, sha256 22df4e4e81a3c38f44560acedd6d3c5a1555c360ab6b8ca9468dcae3ae9da331. The exception itself is otherwise the same text.
- The worktree path is D:\JetBrains\RiderProjects\magneto-desktop-lf-desk-v166- plus the first 4 hex characters of $PR_HEAD, built only after $PR_HEAD matches 40 hex. V2x used the fixed name magneto-desktop-v163-test.
- The hooks path uses v166-nohooks-DO-NOT-CREATE.
- The header comment says v1.66.
- Get-Content of the system attributes file passes -Encoding UTF8. V2x did not. This is C2.
- Test-DotenvAncestors returns missing when Resolve-Path fails. V2x did not. This is C4.
- Shared function pastes, [V0], and [V1] are dot-sourced with `. { }` so the functions and $PR_HEAD, $PR_NUM, $V1Head, $V1Branch, and $V1Ok stay in the session. A STOP inside those blocks is echo STOP then return. Other pastes stay a child `& { }`.
The sha256 compare, the 22 non-empty lines, the -cmatch test for diff=astextplain, the read-error STOP, and the } elseif on the brace line are the V2x text.

Rules for every block. These are C4, C5, and R21.
- A line does not start with elseif or else. The closing brace and the keyword share a line.
- Do not start node with an eval switch or a print switch.
- No native argument contains an embedded double quote.
- $LASTEXITCODE is read after every native call.
- A native call whose output is parsed and that uses 2>&1 runs with ErrorActionPreference Continue, restored in finally. The gate is $LASTEXITCODE only.
- Shared function pastes, [V0], and [V1] use `. { }`. Every other paste is one `& { }` scriptblock. [V8] runs in Window 1, the same session as [V0] and [V1].
- Test-DotenvAncestors returns missing when Resolve-Path fails, and missing is STOP.
- Every Set-Location is guarded, and the guard wraps the rest of that block.
- Before [V3], Test-Path -LiteralPath of the worktree must be True.
- In Window A and Window B, Set-Location to the worktree and check that the prompt ends in the worktree name before pasting.

C6. The Window C probe only shows that 127.0.0.1:8765 is open. Listener identity is shown by each card following the mode typed into Window A. Missing per-mode probe screenshots are a note, not a STOP.

C7. The power-stats rail wording does not apply to this card and is not used here.

Shared dotenv guard. Test-Path only. Never read the file. .env.example is not a target. This paste is dot-sourced so the function remains in the session.

```powershell
. {
function Test-DotenvAncestors([string]$Start) {
  $resolved = $null
  try { $resolved = Resolve-Path -LiteralPath $Start -ErrorAction Stop } catch { return 'missing' }
  if ($null -eq $resolved) { return 'missing' }
  $p = $resolved.Path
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
}
```

Port probe, three-state. Paste it into every window and block that calls it. open only when Connected. refused only for ConnectionRefused on the inner SocketException. Anything else is error. A closed gate requires refused. An open gate requires open.

```powershell
. {
function Get-Port8765State {
  $state = 'error'
  $c = New-Object System.Net.Sockets.TcpClient
  try {
    $c.Connect('127.0.0.1', 8765)
    if ($c.Connected) { $state = 'open' }
  } catch {
    $e = $_.Exception
    while ($null -ne $e) {
      if ($e -is [System.Net.Sockets.SocketException]) {
        if ($e.SocketErrorCode -eq [System.Net.Sockets.SocketError]::ConnectionRefused) { $state = 'refused' }
        break
      }
      $e = $e.InnerException
    }
  } finally {
    $c.Close()
  }
  $state
}
}
```

[V0] Pin. Paste the 40-hex PR head once into $PR_HEAD and the PR number once into $PR_NUM. [V0] resets V1Ok, so [V1] must be rerun after any re-pin.

```powershell
. {
$V1Ok = $false
$PR_HEAD = 'PASTE_PR_HEAD_FULL_SHA_HERE'
$PR_NUM = 'PASTE_PR_NUMBER_HERE'
if ([string]::IsNullOrWhiteSpace($PR_HEAD) -or $PR_HEAD -eq 'PASTE_PR_HEAD_FULL_SHA_HERE' -or $PR_HEAD -notmatch '^[0-9a-f]{40}$') {
  echo STOP
  return
} elseif ([string]::IsNullOrWhiteSpace($PR_NUM) -or $PR_NUM -eq 'PASTE_PR_NUMBER_HERE' -or $PR_NUM -notmatch '^[0-9]+$') {
  echo STOP
  return
} else { Write-Host "[V0] PR_HEAD=$PR_HEAD PR_NUM=$PR_NUM" }
}
```

[V1] Main clone preserved. Read-only. No pull and no checkout. Status uses GIT_OPTIONAL_LOCKS=0. .env is a boolean only. This block is dot-sourced in Window 1 so $V1Head, $V1Branch, and $V1Ok remain for [V8]. $V1Ok is $false first and becomes $true only on the OK line.

```powershell
. {
$V1Ok = $false
$main = 'D:\JetBrains\RiderProjects\magneto-desktop'
$hooks = 'D:\JetBrains\RiderProjects\v166-nohooks-DO-NOT-CREATE'
if ([string]::IsNullOrWhiteSpace($PR_HEAD) -or $PR_HEAD -notmatch '^[0-9a-f]{40}$' -or $PR_NUM -notmatch '^[0-9]+$') {
  echo STOP
  return
} elseif (-not (Test-Path -LiteralPath (Join-Path $main '.git'))) {
  echo STOP
  return
} elseif (Test-Path -LiteralPath $hooks) {
  echo STOP
  return
} else {
  $V1Head = (git -c core.fsmonitor=false -C $main rev-parse HEAD).Trim()
  if ($LASTEXITCODE -ne 0) {
    echo STOP
    return
  } else {
    $V1Branch = (git -c core.fsmonitor=false -C $main rev-parse --abbrev-ref HEAD).Trim()
    if ($LASTEXITCODE -ne 0) {
      echo STOP
      return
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
        return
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
          return
        } else {
          if (Test-Path -LiteralPath $hooks) {
            echo STOP
            return
          } else {
            $fetched = (git -c core.fsmonitor=false -C $main rev-parse FETCH_HEAD).Trim()
            if ($LASTEXITCODE -ne 0) {
              echo STOP
              return
            } elseif ($fetched -cne $PR_HEAD) {
              Write-Host "[V1] FETCH_HEAD=$fetched"
              echo STOP
              return
            } else {
              $V1Ok = $true
              Write-Host "[V1] OK FETCH_HEAD matches. Disclosed writes: objects, FETCH_HEAD, and in [V2] a worktree entry. No branch, ref, or config in the main clone moves."
            }
          }
        }
      }
    }
  }
}
}
```

[V2] LF worktree. Accept only the file at the path that git var GIT_ATTR_SYSTEM returns, and only when all of these hold: sha256 equals A952EB8D7F2EDEB08EAC68B36EBD5D888BCE3541AA458A9E38AF337A4F1FE110, exactly 22 non-empty lines, and every one of those lines passes the diff=astextplain match. Anything else, including a read error, is STOP. missing from Test-DotenvAncestors is STOP.

```powershell
& {
# [V2] v1.66. Carried from V2x-final.ps1 sha256 22df4e4e81a3c38f44560acedd6d3c5a1555c360ab6b8ca9468dcae3ae9da331.
function Test-DotenvAncestors([string]$Start) {
  $resolved = $null
  try { $resolved = Resolve-Path -LiteralPath $Start -ErrorAction Stop } catch { return 'missing' }
  if ($null -eq $resolved) { return 'missing' }
  $p = $resolved.Path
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
$wt = $null
$hooks = 'D:\JetBrains\RiderProjects\v166-nohooks-DO-NOT-CREATE'
$stop = $false
if ([string]::IsNullOrWhiteSpace($PR_HEAD) -or $PR_HEAD -notmatch '^[0-9a-f]{40}$') {
  echo STOP
  $stop = $true
}
if (-not $stop) { $wt = 'D:\JetBrains\RiderProjects\magneto-desktop-lf-desk-v166-' + $PR_HEAD.Substring(0, 4) }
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
      $stop = $true
      $sysPath = $sLines[0]
      $sysHash = $null
      $sysText = $null
      try { $sysHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $sysPath -ErrorAction Stop).Hash } catch { $sysHash = $null }
      try { $sysText = Get-Content -LiteralPath $sysPath -Raw -Encoding UTF8 -ErrorAction Stop } catch { $sysText = $null }
      if ($null -eq $sysHash -or $null -eq $sysText) {
        echo 'STOP [V2x] sysattr-read'
      } elseif ($sysHash -cne 'A952EB8D7F2EDEB08EAC68B36EBD5D888BCE3541AA458A9E38AF337A4F1FE110') {
        Write-Host "[V2x] system attributes sha256=$sysHash"
        echo 'STOP [V2x] sysattr-hash'
      } else {
        $sysAll = @($sysText -split "`n")
        $sysRule = @($sysAll | Where-Object { $_ -ne '' })
        $sysBad = @($sysRule | Where-Object { $_ -cnotmatch '^\S+\s+diff=astextplain$' })
        if ($sysRule.Count -ne 22 -or $sysBad.Count -ne 0) {
          Write-Host "[V2x] system attributes rule lines=$($sysRule.Count) bad=$($sysBad.Count)"
          echo 'STOP [V2x] sysattr-lines'
        } else {
          Write-Host "[V2x] system attributes accepted: sha256=$sysHash rule lines=22, all diff=astextplain (Helder's exception)"
          $stop = $false
        }
      }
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
}
```

[V3] Build and behaviour. Before pasting, Test-Path -LiteralPath of the worktree must print True. The guard wraps npm, node, and cargo. The CLI version is read with Get-Content -Encoding UTF8. The unfiltered cargo output must contain the literal line text test result: ok. 100 passed; 0 failed.

```powershell
& {
function Test-DotenvAncestors([string]$Start) {
  $resolved = $null
  try { $resolved = Resolve-Path -LiteralPath $Start -ErrorAction Stop } catch { return 'missing' }
  if ($null -eq $resolved) { return 'missing' }
  $p = $resolved.Path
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
$wt = 'D:\JetBrains\RiderProjects\magneto-desktop-lf-desk-v166-' + $PR_HEAD.Substring(0, 4)
if (-not (Test-Path -LiteralPath $wt)) {
  echo STOP
} else {
  Set-Location -LiteralPath $wt
  if ((Get-Location).Path -ne $wt) {
    echo STOP
  } else {
    npm install --no-package-lock
    if ($LASTEXITCODE -ne 0) {
      echo STOP
    } else {
      $cli = Get-Content -LiteralPath (Join-Path $wt 'node_modules\@tauri-apps\cli\package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($cli.version -notmatch '^2\.') {
        echo STOP
      } else {
        node --check src/main.js
        if ($LASTEXITCODE -ne 0) {
          echo STOP
        } else {
          node scripts/check-energy-months.mjs
          if ($LASTEXITCODE -ne 0) {
            echo STOP
          } else {
            cargo test --locked --manifest-path src-tauri/Cargo.toml energy_months_tests -- --test-threads=1
            if ($LASTEXITCODE -ne 0) {
              echo STOP
            } else {
              $prevEap = $ErrorActionPreference
              $ErrorActionPreference = 'Continue'
              try {
                $unf = @(& cargo test --locked --manifest-path src-tauri/Cargo.toml 2>&1)
                $unfCode = $LASTEXITCODE
              } finally { $ErrorActionPreference = $prevEap }
              $unfText = @($unf | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] } | ForEach-Object { [string]$_ }) -join "`n"
              if ($unfCode -ne 0) {
                echo STOP
              } elseif (-not $unfText.Contains('test result: ok. 100 passed; 0 failed')) {
                echo STOP
              } else {
                $prevEap = $ErrorActionPreference
                $ErrorActionPreference = 'Continue'
                try { $st = @(& git -c core.fsmonitor=false status --porcelain 2>&1); $code = $LASTEXITCODE } finally { $ErrorActionPreference = $prevEap }
                if ($code -ne 0) {
                  echo STOP
                } else {
                  $stText = @($st | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] }) -join "`n"
                  if ($stText -eq '' -or $stText -eq '?? src-tauri/gen/') { Write-Host '[V3] OK' } else { echo STOP }
                }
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

[V4] Window A. Do not run this while the v1.63 fake, the v1.65 fake, or the v1.67 fake holds 8765. Before pasting, Set-Location to the worktree and check that the prompt ends in the worktree name. Before the fake starts, the port state must be refused. Then start the v166 fake once. After the banner, the state must be open, and the identity probe must be 200 with schema_version in the body. The catch prints only STOP.

```powershell
& {
function Test-DotenvAncestors([string]$Start) {
  $resolved = $null
  try { $resolved = Resolve-Path -LiteralPath $Start -ErrorAction Stop } catch { return 'missing' }
  if ($null -eq $resolved) { return 'missing' }
  $p = $resolved.Path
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
function Get-Port8765State {
  $state = 'error'
  $c = New-Object System.Net.Sockets.TcpClient
  try {
    $c.Connect('127.0.0.1', 8765)
    if ($c.Connected) { $state = 'open' }
  } catch {
    $e = $_.Exception
    while ($null -ne $e) {
      if ($e -is [System.Net.Sockets.SocketException]) {
        if ($e.SocketErrorCode -eq [System.Net.Sockets.SocketError]::ConnectionRefused) { $state = 'refused' }
        break
      }
      $e = $e.InnerException
    }
  } finally {
    $c.Close()
  }
  $state
}
$wt = 'D:\JetBrains\RiderProjects\magneto-desktop-lf-desk-v166-' + $PR_HEAD.Substring(0, 4)
$dot = Test-DotenvAncestors $wt
Write-Host "[V4] dotenv-ancestors worktree=$dot"
if ($dot -cne 'clear') {
  echo STOP
} else {
  Set-Location -LiteralPath $wt
  if ((Get-Location).Path -ne $wt) {
    echo STOP
  } else {
    $p = Get-Port8765State
    if ($p -ceq 'refused') {
      Write-Host '[V4] before=refused'
    } elseif ($p -ceq 'open') {
      echo 'STOP [V4] 8765 already open'
    } else {
      echo 'STOP [V4] 8765 probe error'
    }
  }
}
}
```

After that block prints before=refused, start the fake in this same window. It stays in the foreground.

```powershell
& {
$env:FAKE_MODE = 'ok'
node scripts/fake-magneto-api-v166.mjs
}
```

In a new paste after the banner, define the probe again and run the identity check.

```powershell
& {
function Get-Port8765State {
  $state = 'error'
  $c = New-Object System.Net.Sockets.TcpClient
  try {
    $c.Connect('127.0.0.1', 8765)
    if ($c.Connected) { $state = 'open' }
  } catch {
    $e = $_.Exception
    while ($null -ne $e) {
      if ($e -is [System.Net.Sockets.SocketException]) {
        if ($e.SocketErrorCode -eq [System.Net.Sockets.SocketError]::ConnectionRefused) { $state = 'refused' }
        break
      }
      $e = $e.InnerException
    }
  } finally {
    $c.Close()
  }
  $state
}
$p = Get-Port8765State
if ($p -cne 'open') {
  echo 'STOP [V4] 8765 not open'
} else {
  $r = $null
  try {
    $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:8765/telemetry/mystique/energy/months?months=12' -Headers @{ Authorization = 'Bearer dummy-v166-not-a-token' }
    if ($r.StatusCode -ne 200 -or [string]$r.Content -notlike '*schema_version*') { echo STOP } else { Write-Host '[V4] identity 200 schema_version' }
  } catch {
    echo STOP
  }
}
}
```

[V5] Window B. Before pasting, Set-Location to the worktree and check that the prompt ends in the worktree name. Process-scope base is http://127.0.0.1:8765 and the token is the v166 dummy. STOP when the base contains 192.168.68.109. Then npm run tauri dev.

```powershell
& {
function Test-DotenvAncestors([string]$Start) {
  $resolved = $null
  try { $resolved = Resolve-Path -LiteralPath $Start -ErrorAction Stop } catch { return 'missing' }
  if ($null -eq $resolved) { return 'missing' }
  $p = $resolved.Path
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
function Get-Port8765State {
  $state = 'error'
  $c = New-Object System.Net.Sockets.TcpClient
  try {
    $c.Connect('127.0.0.1', 8765)
    if ($c.Connected) { $state = 'open' }
  } catch {
    $e = $_.Exception
    while ($null -ne $e) {
      if ($e -is [System.Net.Sockets.SocketException]) {
        if ($e.SocketErrorCode -eq [System.Net.Sockets.SocketError]::ConnectionRefused) { $state = 'refused' }
        break
      }
      $e = $e.InnerException
    }
  } finally {
    $c.Close()
  }
  $state
}
$wt = 'D:\JetBrains\RiderProjects\magneto-desktop-lf-desk-v166-' + $PR_HEAD.Substring(0, 4)
$dot = Test-DotenvAncestors $wt
Write-Host "[V5] dotenv-ancestors worktree=$dot"
if ($dot -cne 'clear') {
  echo STOP
} else {
  Set-Location -LiteralPath $wt
  if ((Get-Location).Path -ne $wt) {
    echo STOP
  } else {
    $env:MAGNETO_API_BASE_URL = 'http://127.0.0.1:8765'
    $env:MAGNETO_API_TOKEN = 'dummy-v166-not-a-token'
    if ($env:MAGNETO_API_BASE_URL -cne 'http://127.0.0.1:8765' -or $env:MAGNETO_API_TOKEN -cne 'dummy-v166-not-a-token') {
      echo STOP
    } elseif ($env:MAGNETO_API_BASE_URL.Contains('192.168.68.109')) {
      echo STOP
    } else {
      $p = Get-Port8765State
      if ($p -cne 'open') { echo 'STOP [V5] 8765 not open' } else { npm run tauri dev }
    }
  }
}
}
```

[V6] Modes, read by eye. Switch modes by typing a mode name and Enter into Window A. Do not restart the fake. The Window C probe only shows that 127.0.0.1:8765 is open. Listener identity is shown by each card following the mode typed into Window A. Missing per-mode probe screenshots are a note, not a STOP. The power-stats rail wording does not apply to this card.

ok shows 12 bars and Nov reads 62.2 kWh so far, 8 of 30 days. partial shows partial (late snapshot) on Sep and Oct. missing shows unknown, missing snapshot, on May and Jun. decreased shows unknown, counter decreased, on Feb. pending shows pending, waiting for the 1 Nov reading, on Oct and Nov, with no kWh. cur-missing shows the current month as unknown, missing snapshot. young shows 11 unknown rows and the text history starts 15 Oct 2026. first-after-snap shows 0.0 kWh so far, 0 of 30 days. whole-kwh shows the Oct label 253.0. today-missing shows 46.4 kWh so far, 6 of 30 days. 503 is grey and reads no energy snapshots yet (FastAPI 503). 503tz is red and reads energy months unavailable (HTTP 503). 500 is red and reads energy months unavailable (HTTP 500). 401 reads unauthorized (check MAGNETO_API_TOKEN). 422, 404, and schema2 are red with no numbers. bad is red and reads energy months unavailable (bad payload). slow, started from a filled ok card, becomes red energy months timeout with no dim. Other cards show 404 noise from this stub. That noise is expected.

[V7] Titles and siblings. Get-Content uses -Encoding UTF8. Helder also confirms the window title by eye. Continuity, energy cost, and power stats behave as before.

```powershell
& {
$wt = 'D:\JetBrains\RiderProjects\magneto-desktop-lf-desk-v166-' + $PR_HEAD.Substring(0, 4)
$dash = [char]0x2014
$html = Get-Content -LiteralPath (Join-Path $wt 'src\index.html') -Raw -Encoding UTF8
$conf = Get-Content -LiteralPath (Join-Path $wt 'src-tauri\tauri.conf.json') -Raw -Encoding UTF8
$title = 'Magneto ' + $dash + ' v1.66'
$q = [char]34
if ($null -eq $html -or $null -eq $conf) {
  echo STOP
} elseif ($html.Contains('<title>' + $title + '</title>') -and $html.Contains('<h1>' + $title + '</h1>') -and $html.Contains('desktop v1.66)') -and $conf.Contains($q + 'title' + $q + ': ' + $q + $title + $q)) {
  Write-Host '[V7] OK titles. Confirm the window title by eye.'
} else { echo STOP }
}
```

[V8] Teardown. This block runs in Window 1, the same session as [V0] and [V1]. Ctrl+C in Window B and in Window A first. Those are the windows for this prove. Paste this block in Window 1. STOP unless $V1Ok -eq $true. The port state must be refused, dotenv ancestors must be clear (a missing path returns missing, and missing is STOP), and the hooks path must be absent. Any of those stops the block before OK. Then the [V1] head and branch must still match, and the worktree status must be empty or exactly ?? src-tauri/gen/.

```powershell
& {
function Test-DotenvAncestors([string]$Start) {
  $resolved = $null
  try { $resolved = Resolve-Path -LiteralPath $Start -ErrorAction Stop } catch { return 'missing' }
  if ($null -eq $resolved) { return 'missing' }
  $p = $resolved.Path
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
function Get-Port8765State {
  $state = 'error'
  $c = New-Object System.Net.Sockets.TcpClient
  try {
    $c.Connect('127.0.0.1', 8765)
    if ($c.Connected) { $state = 'open' }
  } catch {
    $e = $_.Exception
    while ($null -ne $e) {
      if ($e -is [System.Net.Sockets.SocketException]) {
        if ($e.SocketErrorCode -eq [System.Net.Sockets.SocketError]::ConnectionRefused) { $state = 'refused' }
        break
      }
      $e = $e.InnerException
    }
  } finally {
    $c.Close()
  }
  $state
}
$main = 'D:\JetBrains\RiderProjects\magneto-desktop'
$wt = 'D:\JetBrains\RiderProjects\magneto-desktop-lf-desk-v166-' + $PR_HEAD.Substring(0, 4)
$hooks = 'D:\JetBrains\RiderProjects\v166-nohooks-DO-NOT-CREATE'
$p = Get-Port8765State
$dot = Test-DotenvAncestors $wt
if ($V1Ok -ne $true) {
  echo 'STOP [V8] V1Ok is not true'
} elseif ($p -ceq 'open') {
  echo 'STOP [V8] 8765 already open'
} elseif ($p -cne 'refused') {
  echo 'STOP [V8] 8765 probe error'
} elseif ($dot -cne 'clear') {
  echo STOP
} elseif (Test-Path -LiteralPath $hooks) {
  echo STOP
} else {
  Write-Host '[V8] 8765 refused'
  $prevLocks = [Environment]::GetEnvironmentVariable('GIT_OPTIONAL_LOCKS', 'Process')
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    [Environment]::SetEnvironmentVariable('GIT_OPTIONAL_LOCKS', '0', 'Process')
    $head = (& git -c core.fsmonitor=false -C $main rev-parse HEAD).Trim()
    $hcode = $LASTEXITCODE
    $branch = (& git -c core.fsmonitor=false -C $main rev-parse --abbrev-ref HEAD).Trim()
    $bcode = $LASTEXITCODE
    $st = @(& git -c core.fsmonitor=false -C $main status --porcelain 2>&1)
    $scode = $LASTEXITCODE
    $wst = @(& git -c core.fsmonitor=false -C $wt status --porcelain 2>&1)
    $wcode = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $prevEap
    [Environment]::SetEnvironmentVariable('GIT_OPTIONAL_LOCKS', $prevLocks, 'Process')
  }
  if ($hcode -ne 0 -or $bcode -ne 0 -or $scode -ne 0 -or $wcode -ne 0) {
    echo STOP
  } else {
    $wtext = @($wst | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] }) -join "`n"
    if ($head -cne $V1Head -or $branch -cne $V1Branch) {
      echo STOP
    } elseif ($wtext -ne '' -and $wtext -ne '?? src-tauri/gen/') {
      echo STOP
    } else { Write-Host '[V8] OK main clone compared and worktree clean or gen only' }
  }
}
}
```

[V9a] Dummy scan of the whole file, not per line. The pattern is the same bytes as docs/v163-prove-steps.md line 620 except the dummy literal is dummy-v166-not-a-token. Each match Index is mapped to a line. The block prints only path:line. It does not print match text. The catch prints only STOP. PASS only when the sorted set equals this pinned list and the total count equals the list length. A hit under src-tauri/gen, or any other path, is STOP. Pinned at this v1.66 head:

```
docs/v163-prove-steps.md:442
README.md:50
src-tauri/src/lib.rs:3965
src-tauri/src/lib.rs:4201
src-tauri/src/lib.rs:4242
src-tauri/src/lib.rs:4406
src-tauri/src/lib.rs:4447
src-tauri/src/lib.rs:4653
src-tauri/src/lib.rs:4694
src-tauri/src/lib.rs:4896
```

```powershell
& {
function Test-DotenvAncestors([string]$Start) {
  $resolved = $null
  try { $resolved = Resolve-Path -LiteralPath $Start -ErrorAction Stop } catch { return 'missing' }
  if ($null -eq $resolved) { return 'missing' }
  $p = $resolved.Path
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
$wt = 'D:\JetBrains\RiderProjects\magneto-desktop-lf-desk-v166-' + $PR_HEAD.Substring(0, 4)
$dot = Test-DotenvAncestors $wt
Write-Host "[V9a] dotenv-ancestors worktree=$dot"
if ($dot -cne 'clear') {
  echo STOP
} else {
  Set-Location -LiteralPath $wt
  if ((Get-Location).Path -ne $wt) {
    echo STOP
  } else {
    $files = New-Object System.Collections.Generic.List[string]
    $hitLocs = New-Object System.Collections.Generic.List[string]
    $hits = 0
    $bad = $false
    $pat = '(?i)(\bbearer\s+(?!dummy-v166-not-a-token(?![A-Za-z0-9._\-]))[A-Za-z0-9._\-]{8,}|\beyJ[A-Za-z0-9_\-]{20,}|\bghp_[A-Za-z0-9]{20,}|\bsk-[A-Za-z0-9]{20,})'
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
            $text = Get-Content -LiteralPath $it.FullName -Raw -Encoding UTF8 -ErrorAction Stop
            if ($null -eq $text) { $text = '' }
            $files.Add($it.FullName)
            foreach ($m in [regex]::Matches($text, $pat)) {
              $hits = $hits + 1
              $prefix = $text.Substring(0, $m.Index)
              $lineNo = @($prefix -split "`n").Count
              $rel = ($it.FullName.Substring($wt.Length + 1)) -replace '\\', '/'
              $hitLocs.Add($rel + ':' + $lineNo)
            }
          }
        }
      }
    } catch {
      echo STOP
      $bad = $true
    } finally {
      Remove-Variable pat -ErrorAction SilentlyContinue
    }
    $expect = @(
  'docs/v163-prove-steps.md:442',
  'README.md:50',
  'src-tauri/src/lib.rs:3965',
  'src-tauri/src/lib.rs:4201',
  'src-tauri/src/lib.rs:4242',
  'src-tauri/src/lib.rs:4406',
  'src-tauri/src/lib.rs:4447',
  'src-tauri/src/lib.rs:4653',
  'src-tauri/src/lib.rs:4694',
  'src-tauri/src/lib.rs:4896'
    )
    $got = @($hitLocs | Sort-Object)
    foreach ($h in $got) { Write-Host ('[V9a] hit ' + $h) }
    $same = ($got.Count -eq $expect.Count) -and (@(Compare-Object -CaseSensitive -ReferenceObject $expect -DifferenceObject $got).Count -eq 0)
    if (-not $bad -and $files.Count -gt 0 -and $hits -eq $expect.Count -and $same) {
      Write-Host ('[V9a] PASS files=' + $files.Count + ' hits=' + $hits)
    } else { echo STOP }
  }
}
}
```

[V9b] Real-token files-with-token = 0. Helder only, under a separate consent. Do not paste this with [V0] through [V9a]. The script reads the main clone .env in process. It never prints the token, never copies it, and never puts it in argv or env. It contacts no host. Get-Content and Select-String both pass -Encoding UTF8.

```powershell
& {
$main = 'D:\JetBrains\RiderProjects\magneto-desktop'
$wt = $null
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
if (-not $bad) { $wt = 'D:\JetBrains\RiderProjects\magneto-desktop-lf-desk-v166-' + $PR_HEAD.Substring(0, 4) }
try {
  if (-not $bad) {
    $envItem = Get-Item -LiteralPath $envPath -Force -ErrorAction Stop
    if ($envItem.Attributes -band [IO.FileAttributes]::ReparsePoint) {
      echo STOP
      $bad = $true
    } else {
      $raw = Get-Content -LiteralPath $envPath -Raw -Encoding UTF8 -ErrorAction Stop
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
      $hit = Select-String -LiteralPath $f -SimpleMatch -Pattern $t -Encoding UTF8 -List -ErrorAction Stop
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
}
```

Live gate. After a separate merge OK, and only after the v1.64 0.117.0 Pi deploy. Bots never touch the Pi. Check A is tokenless. 401 means ROUTE-PRESENT only. 404 is STOP. Anything else is STOP. Stop unless the deploy proof is CHECKB or PASSLIVE and Check A is 401. The data view passes only with 12 bars whose last row is the current month at in_progress, pending, or unknown. Every red state, including HTTP 500, 503, 404, and 422, is STOP. The grey text no energy snapshots yet (FastAPI 503) is also STOP.

Check A, Helder only:

```powershell
& {
curl.exe --noproxy '*' -s -o NUL -w '%{http_code}' --max-time 5 'http://192.168.68.109:8000/telemetry/mystique/energy/months?months=3'
if ($LASTEXITCODE -ne 0) { echo STOP }
}
```

Rollback is a revert PR of the v1.66 squash. After that merge, in the main clone, with the git rules above: a clean-tree check, then pull --ff-only with the v166 hooks path. Then git rev-parse 'HEAD^{tree}' must equal the pre-merge base tree. If something else merged in between, STOP and report.

The worktree stays until Helder removes it himself.
