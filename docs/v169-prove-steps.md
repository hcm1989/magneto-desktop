v1.69 Windows prove steps. Frozen copy of paper r2 section 7, sha256 566d2e2f5f8a1dcb2d12991b07fbe6f0bd989ca4f6389fcdf4206083e0435767, with Teca nits N-9, N-10, N-11 and N-12 applied. One block per message. Stop on the first STOP. Blocks are ASCII. An em dash in a comparison is built with [char]0x2014. No block uses exit, git clean, stash, reset, checkout, or config --global. Remove-Item is used only on the gate file $env:TEMP\magneto-v169-gate.txt. $PR_HEAD and $PR_NUM are assigned only in [V0]. Loopback is 127.0.0.1. The dummy token is dummy-v169-not-a-token. No block calls 192.168.68.109. No block reads a .env file.

Helder accepted paper r2 with Q1-Q10 defaults, relayed per Benje: shim only; relaunch the app before each shot; titles only and package, Cargo and Tauri stay 0.16.0; no new Rust test; no ci.yml change; keep "link health unreachable" when the token is unset; leave the web v1.51 subtitle; no committed screenshots; shots go to %USERPROFILE%\Pictures\magneto-v169\; one fake process, modes typed into its window.

The implementation measured check-link-health at 223/223. The paper predicted 220. The three added runs are H7:dom, S10:shim and S11:catch, which section 5.6 says the implementation adds. Without those three ids the base record is 220 runs, 83 FAIL and 137 PASS.

Rules for every block.
- Every block is exactly one top-level . { ... } statement. A partial paste is a parse error, so nothing runs. No & { } blocks.
- A native command whose output is parsed runs with 2>&1 under $ErrorActionPreference = 'Continue', restored in finally. The gate is $LASTEXITCODE.
- } elseif and } else stay on the closing-brace line. No line starts with elseif or else.
- Do not start node with an eval switch or a print switch. No native argument contains an embedded double quote.
- Every git call on the worktree carries -c core.autocrlf=false -c core.eol=lf -c core.fsmonitor=false.
- Test-DotenvAncestors is Test-Path only and is always called on (Join-Path $wt 'src-tauri'). missing is STOP.
- Exactly two listeners during the prove: the fake on 127.0.0.1:8765 and the Tauri dev server on 127.0.0.1:1430. N-9: a listener on 1431-1439 is a STOP only when it is owned by the 1430 process. Other near ports are printed and are report only. 1433 is a common SQL Server port and must not false-STOP.
- Helder stops only the processes started here: Ctrl+C in Window B, then Window A. No Stop-Process. No kill by name.
- Windows A, B and C are the same Windows account as W1, not elevated.

Dev server. tauri dev serves frontendDist because tauri.conf.json has no devUrl. package.json:7 is "tauri": "tauri", and V5 runs it as npm run tauri dev. package.json:8 is an unused "dev": "tauri dev" alias. V5 sets TAURI_CLI_PORT=1430 so the CLI binds 127.0.0.1:1430 or fails, with no auto-increment. 1430 is the tauri-cli default, not a desktop source port.

Window map. W1 holds V0, V1, V2, V3, V7, V8 and V9. Window A holds V4. Window B holds V5. Window C holds V5C-1 and V5C-2. $V5LOk lives in C and V5C-2 consumes it.

Gate. V0 resets $V0Ok through $V3Ok to $false and deletes the gate file first. V1 needs $V0Ok, V2 needs $V1Ok, V3 needs $V2Ok. Each block resets its own flag first. V3 writes $env:TEMP\magneto-v169-gate.txt = V3OK <PR_HEAD> only after every step passes. V4, V5 and V5C-1 require that file. V8 deletes it and STOPs if it is still there. The worktree is D:\JetBrains\RiderProjects\magneto-desktop-lf-desk-v169-<first 4 hex of PR_HEAD>.

[V0] Pin and preflight. W1. Paste the 40-hex PR head and the PR number, then paste this block.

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
function Get-PortState([int]$Port) {
  $state = 'error'
  $c = New-Object System.Net.Sockets.TcpClient
  try {
    $c.Connect('127.0.0.1', $Port)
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
$V0Ok = $false; $V1Ok = $false; $V2Ok = $false; $V3Ok = $false
$PR_HEAD = 'PASTE_PR_HEAD_FULL_SHA_HERE'
$PR_NUM = 'PASTE_PR_NUMBER_HERE'
$gate = Join-Path $env:TEMP 'magneto-v169-gate.txt'
if (Test-Path -LiteralPath $gate) { Remove-Item -LiteralPath $gate -Force }
$eap = $ErrorActionPreference
$nv = @(); $nc = 1
try { $ErrorActionPreference = 'Continue'; $nv = @(node --version 2>&1); $nc = $LASTEXITCODE } finally { $ErrorActionPreference = $eap }
$wt = ''
if ($PR_HEAD -match '^[0-9a-f]{40}$') { $wt = 'D:\JetBrains\RiderProjects\magneto-desktop-lf-desk-v169-' + $PR_HEAD.Substring(0, 4) }
if ($PR_HEAD -notmatch '^[0-9a-f]{40}$' -or $PR_HEAD -eq 'PASTE_PR_HEAD_FULL_SHA_HERE') { echo 'STOP [V0] PR_HEAD' } elseif ($PR_NUM -notmatch '^[0-9]+$' -or $PR_NUM -eq 'PASTE_PR_NUMBER_HERE') { echo 'STOP [V0] PR_NUM' } elseif ($nc -ne 0) { echo 'STOP [V0] node --version' } elseif ((Get-PortState 8765) -cne 'refused') { echo 'STOP [V0] 127.0.0.1:8765 not refused' } elseif ((Get-PortState 1430) -cne 'refused') { echo 'STOP [V0] 127.0.0.1:1430 not refused' } elseif ($wt -ne '' -and (Test-Path -LiteralPath $wt)) { echo 'STOP [V0] worktree path exists' } else { $V0Ok = $true; Write-Host ('[V0] PR_HEAD=' + $PR_HEAD + ' PR_NUM=' + $PR_NUM + ' node=' + [string]$nv[0]) }
}
```

[V1] Main clone preserved. W1. A dirty main clone is allowed. Its exact status lines are the baseline. N-10: git status uses -c core.safecrlf=false and still STOPs on any stderr.

```powershell
. {
$V1Ok = $false
$V1Porc = $null
$main = 'D:\JetBrains\RiderProjects\magneto-desktop'
$hooks = 'D:\JetBrains\RiderProjects\v169-nohooks-DO-NOT-CREATE'
$eap = $ErrorActionPreference
if ($V0Ok -ne $true) { echo 'STOP [V1] V0 never OK in this window' } elseif ($PR_HEAD -notmatch '^[0-9a-f]{40}$' -or $PR_NUM -notmatch '^[0-9]+$') { echo 'STOP [V1] pin' } elseif (-not (Test-Path -LiteralPath (Join-Path $main '.git'))) { echo 'STOP [V1] no main clone' } elseif (Test-Path -LiteralPath $hooks) { echo 'STOP [V1] hooks path exists' } else {
  $h = @(); $hc = 1; $b = @(); $bc = 1
  try { $ErrorActionPreference = 'Continue'; $h = @(git -c core.fsmonitor=false -C $main rev-parse HEAD 2>&1); $hc = $LASTEXITCODE; $b = @(git -c core.fsmonitor=false -C $main rev-parse --abbrev-ref HEAD 2>&1); $bc = $LASTEXITCODE } finally { $ErrorActionPreference = $eap }
  $herr = @($h | Where-Object { $_ -is [System.Management.Automation.ErrorRecord] }); $hout = @($h | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] } | ForEach-Object { [string]$_ })
  $berr = @($b | Where-Object { $_ -is [System.Management.Automation.ErrorRecord] }); $bout = @($b | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] } | ForEach-Object { [string]$_ })
  if ($hc -ne 0 -or $herr.Count -ne 0 -or $bc -ne 0 -or $berr.Count -ne 0) { echo 'STOP [V1] rev-parse' } else {
    $V1Head = $hout[0].Trim(); $V1Branch = $bout[0].Trim()
    $prevLocks = [Environment]::GetEnvironmentVariable('GIT_OPTIONAL_LOCKS', 'Process'); $raw = @(); $porcCode = 1
    try { $ErrorActionPreference = 'Continue'; [Environment]::SetEnvironmentVariable('GIT_OPTIONAL_LOCKS', '0', 'Process'); $raw = @(git -c core.fsmonitor=false -c core.safecrlf=false -C $main status --porcelain 2>&1); $porcCode = $LASTEXITCODE } finally { $ErrorActionPreference = $eap; [Environment]::SetEnvironmentVariable('GIT_OPTIONAL_LOCKS', $prevLocks, 'Process') }
    $perr = @($raw | Where-Object { $_ -is [System.Management.Automation.ErrorRecord] }); $V1Porc = @($raw | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] } | ForEach-Object { [string]$_ })
    foreach ($x in $V1Porc) { Write-Host ('[V1] status ' + $x) }
    Write-Host ('[V1] status_lines=' + $V1Porc.Count)
    $V1Env = Test-Path -LiteralPath (Join-Path $main '.env')
    Write-Host ('[V1] HEAD=' + $V1Head + ' branch=' + $V1Branch + ' dotenv=' + $V1Env)
    if ($porcCode -ne 0 -or $perr.Count -ne 0) { echo 'STOP [V1] main-clone status failed or wrote to stderr' } else {
      Write-Host '[V1] fetch may call the configured credential helper for the HTTPS remote. This block does not read, print, or change credentials.'
      $f = @(); $fc = 1
      try { $ErrorActionPreference = 'Continue'; $f = @(git -c core.fsmonitor=false -c "core.hooksPath=$hooks" -c gc.auto=0 -c maintenance.auto=false -C $main fetch --no-tags origin "refs/pull/$PR_NUM/head" 2>&1); $fc = $LASTEXITCODE } finally { $ErrorActionPreference = $eap }
      if ($fc -ne 0) { echo 'STOP [V1] fetch' } elseif (Test-Path -LiteralPath $hooks) { echo 'STOP [V1] hooks path created' } else {
        $fetched = @(); $fec = 1
        try { $ErrorActionPreference = 'Continue'; $fetched = @(git -c core.fsmonitor=false -C $main rev-parse FETCH_HEAD 2>&1); $fec = $LASTEXITCODE } finally { $ErrorActionPreference = $eap }
        $ferr = @($fetched | Where-Object { $_ -is [System.Management.Automation.ErrorRecord] }); $fout = @($fetched | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] } | ForEach-Object { [string]$_ })
        if ($fec -ne 0 -or $ferr.Count -ne 0 -or $fout[0].Trim() -cne $PR_HEAD) { echo 'STOP [V1] FETCH_HEAD is not PR_HEAD' } else { $V1Ok = $true; Write-Host '[V1] OK FETCH_HEAD matches. Disclosed writes: objects, FETCH_HEAD, and in [V2] a worktree entry. No branch, ref, or config in the main clone moves.' }
      }
    }
  }
}
}
```

[V2] LF worktree. W1. Carried from v166 with the v169 names, the src-tauri dotenv target, the merge-base, and the 42-file diff. The system-attributes exception sha256 is A952EB8D7F2EDEB08EAC68B36EBD5D888BCE3541AA458A9E38AF337A4F1FE110, 22 lines.

```powershell
. {
# [V2] v1.69. Carried from V2x-final.ps1 sha256 22df4e4e81a3c38f44560acedd6d3c5a1555c360ab6b8ca9468dcae3ae9da331.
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
$hooks = 'D:\JetBrains\RiderProjects\v169-nohooks-DO-NOT-CREATE'
$stop = $false
$V2Ok = $false
if ($V1Ok -ne $true) {
  echo 'STOP [V2] V1 never OK in this window'
  $stop = $true
}
if ([string]::IsNullOrWhiteSpace($PR_HEAD) -or $PR_HEAD -notmatch '^[0-9a-f]{40}$') {
  echo STOP
  $stop = $true
}
if (-not $stop) { $wt = 'D:\JetBrains\RiderProjects\magneto-desktop-lf-desk-v169-' + $PR_HEAD.Substring(0, 4) }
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
        $dot = Test-DotenvAncestors (Join-Path $wt 'src-tauri')
        Write-Host "[V2] dotenv-ancestors worktree=$dot"
        if ($dot -ne 'clear') {
          echo STOP
        } else {
          $badEnv = $false
          Get-ChildItem -LiteralPath $wt -Recurse -Force -File -ErrorAction SilentlyContinue | ForEach-Object {
            if ($_.Name -ne '.env.example' -and ($_.Name -eq '.env' -or $_.Name -like '.env.*')) { $badEnv = $true }
          }
          if ($badEnv) { echo STOP } else {
            $base = '978166adb7b0947ee8bdf7a5abe8e822e36a5598'
            $gg = @('-c', 'core.autocrlf=false', '-c', 'core.eol=lf', '-c', 'core.fsmonitor=false')
            $prev = $ErrorActionPreference
            $mb = @(); $mbc = 1; $df = @(); $dfc = 1
            try {
              $ErrorActionPreference = 'Continue'
              $mb = @(git -C $wt @gg merge-base $base HEAD 2>&1); $mbc = $LASTEXITCODE
              $df = @(git -C $wt @gg diff --no-renames --name-only $base HEAD 2>&1); $dfc = $LASTEXITCODE
            } finally { $ErrorActionPreference = $prev }
            $merr = @($mb | Where-Object { $_ -is [System.Management.Automation.ErrorRecord] })
            $mout = @($mb | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] } | ForEach-Object { [string]$_ })
            $derr = @($df | Where-Object { $_ -is [System.Management.Automation.ErrorRecord] })
            $dout = @($df | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] } | ForEach-Object { [string]$_ })
            Write-Host ('[V2] files=' + $dout.Count)
            foreach ($n in $dout) { Write-Host ('[V2] file ' + $n) }
            if ($mbc -ne 0 -or $merr.Count -ne 0 -or $mout.Count -ne 1 -or $mout[0].Trim() -cne $base) { echo 'STOP [V2] merge-base is not 978166ad' } elseif ($dfc -ne 0 -or $derr.Count -ne 0 -or $dout.Count -ne 42) { echo 'STOP [V2] diff is not 42 files' } else { $V2Ok = $true; Write-Host '[V2] OK worktree, merge-base 978166ad, 42 files' }
          }
        }
      }
    }
  }
}
}
```

[V3] Build and behaviour. W1. The gate file is written only after every step below passes. Expect the link-health line `check-link-health: 223/223 node=v...`.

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
function Get-PortState([int]$Port) {
  $state = 'error'
  $c = New-Object System.Net.Sockets.TcpClient
  try {
    $c.Connect('127.0.0.1', $Port)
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
$V3Ok = $false
$eap = $ErrorActionPreference
$gate = Join-Path $env:TEMP 'magneto-v169-gate.txt'
if (Test-Path -LiteralPath $gate) { Remove-Item -LiteralPath $gate -Force }
$wt = 'D:\JetBrains\RiderProjects\magneto-desktop-lf-desk-v169-' + $PR_HEAD.Substring(0, 4)
$checks = @(
  'check-eurh.mjs', 'check-billcard.mjs', 'check-groups.mjs', 'check-hours.mjs', 'check-ingest.mjs',
  'check-days.mjs', 'check-days-range.mjs', 'check-days-catchup.mjs', 'check-offline.mjs', 'check-banner-top.mjs',
  'check-peak.mjs', 'check-nearlimit.mjs', 'check-nearlimit-card.mjs', 'check-inputs.mjs', 'check-inputs-batch.mjs',
  'check-loadshed.mjs', 'check-loadshed-summary.mjs', 'check-bus.mjs', 'check-energy-polish.mjs', 'check-dst-offset.mjs',
  'check-sr-dst.mjs', 'check-sr-axis.mjs', 'check-sr-week.mjs', 'check-bar-sr.mjs', 'check-snapshot.mjs',
  'check-mystique-snapshot.mjs', 'check-energy-snapshot.mjs', 'check-relays.mjs', 'check-link-health.mjs', 'check-csp.mjs',
  'check-no-raw-html.mjs', 'check-friendly-errors.mjs', 'check-leaves-age.mjs', 'check-dht-stats.mjs', 'check-energy-cost.mjs',
  'check-continuity.mjs', 'check-power-stats.mjs', 'check-energy-months.mjs'
)
if ($V2Ok -ne $true) { echo 'STOP [V3] V2 never OK in this window' } elseif ($PR_HEAD -notmatch '^[0-9a-f]{40}$') { echo 'STOP [V3] pin' } elseif (-not (Test-Path -LiteralPath $wt)) { echo 'STOP [V3] no worktree' } elseif ((Test-DotenvAncestors (Join-Path $wt 'src-tauri')) -cne 'clear') { echo 'STOP [V3] dotenv ancestors' } elseif ($checks.Count -ne 38) { echo 'STOP [V3] check list count' } else {
  Set-Location -LiteralPath $wt
  if ((Get-Location).Path -ne $wt) { echo 'STOP [V3] location' } else {
    $ni = @(); $nic = 1
    try { $ErrorActionPreference = 'Continue'; $ni = @(npm install --no-package-lock 2>&1); $nic = $LASTEXITCODE } finally { $ErrorActionPreference = $eap }
    if ($nic -ne 0) { echo 'STOP [V3] npm install' } else {
      $nv = @(); $nvc = 1; $npm = @(); $npmc = 1; $tv = @(); $tvc = 1
      try {
        $ErrorActionPreference = 'Continue'
        $nv = @(node --version 2>&1); $nvc = $LASTEXITCODE
        $npm = @(npm --version 2>&1); $npmc = $LASTEXITCODE
        $tv = @(npx --no-install tauri --version 2>&1); $tvc = $LASTEXITCODE
      } finally { $ErrorActionPreference = $eap }
      $ttext = (@($tv | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] } | ForEach-Object { [string]$_ }) -join "`n")
      Write-Host ('[V3] node ' + [string]$nv[0])
      Write-Host ('[V3] npm ' + [string]$npm[0])
      Write-Host ('[V3] tauri ' + $ttext)
      if ($nvc -ne 0 -or $npmc -ne 0 -or $tvc -ne 0) { echo 'STOP [V3] tool version' } elseif ($ttext -cnotmatch '(^|[^0-9])2\.[0-9]+\.[0-9]+') { echo 'STOP [V3] tauri is not 2.x' } else {
        $ck = @(); $ckc = 1
        try { $ErrorActionPreference = 'Continue'; $ck = @(node --check src/main.js 2>&1); $ckc = $LASTEXITCODE } finally { $ErrorActionPreference = $eap }
        if ($ckc -ne 0) { echo 'STOP [V3] node --check src/main.js' } else {
          $bad = $false; $last = ''
          foreach ($c in $checks) {
            if ($bad) { continue }
            $out = @(); $code = 1
            try { $ErrorActionPreference = 'Continue'; $out = @(node ("scripts/" + $c) 2>&1); $code = $LASTEXITCODE } finally { $ErrorActionPreference = $eap }
            if ($c -eq 'check-link-health.mjs') {
              $lines = @($out | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] } | ForEach-Object { [string]$_ })
              if ($lines.Count -gt 0) { $last = $lines[$lines.Count - 1] }
              Write-Host ('[V3] ' + $last)
            }
            if ($code -ne 0) { echo ('STOP [V3] ' + $c); $bad = $true }
          }
          if (-not $bad -and $last -notmatch '^check-link-health: 223/223 node=v') { echo 'STOP [V3] check-link-health count'; $bad = $true }
          if (-not $bad) {
            $lh = @(); $lhc = 1
            try { $ErrorActionPreference = 'Continue'; $lh = @(cargo test --locked --manifest-path src-tauri/Cargo.toml link_health_tests 2>&1); $lhc = $LASTEXITCODE } finally { $ErrorActionPreference = $eap }
            $lhText = (@($lh | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] } | ForEach-Object { [string]$_ }) -join "`n")
            if ($lhc -ne 0 -or -not $lhText.Contains('6 passed')) { echo 'STOP [V3] link_health_tests' } else {
              $unf = @(); $unfc = 1
              try { $ErrorActionPreference = 'Continue'; $unf = @(cargo test --locked --manifest-path src-tauri/Cargo.toml 2>&1); $unfc = $LASTEXITCODE } finally { $ErrorActionPreference = $eap }
              $unfText = (@($unf | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] } | ForEach-Object { [string]$_ }) -join "`n")
              if ($unfc -ne 0 -or -not $unfText.Contains('test result: ok. 100 passed; 0 failed')) { echo 'STOP [V3] unfiltered cargo' } else {
                $g = @('-c', 'core.autocrlf=false', '-c', 'core.eol=lf', '-c', 'core.fsmonitor=false')
                $st = @(); $stc = 1
                try { $ErrorActionPreference = 'Continue'; $st = @(git -C $wt @g status --porcelain 2>&1); $stc = $LASTEXITCODE } finally { $ErrorActionPreference = $eap }
                $serr = @($st | Where-Object { $_ -is [System.Management.Automation.ErrorRecord] })
                $stext = (@($st | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] } | ForEach-Object { [string]$_ }) -join "`n")
                if ($stc -ne 0 -or $serr.Count -ne 0) { echo 'STOP [V3] worktree status' } elseif ($stext -ne '' -and $stext -ne '?? src-tauri/gen/') { echo 'STOP [V3] worktree dirty' } else {
                  Set-Content -LiteralPath $gate -Value ('V3OK ' + $PR_HEAD) -Encoding Ascii
                  $V3Ok = $true
                  Write-Host '[V3] OK gate written'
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

[V4] Window A. Paste once. 1430 must be refused, so close Window B before a re-paste. Then type a mode name and Enter.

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
function Get-PortState([int]$Port) {
  $state = 'error'
  $c = New-Object System.Net.Sockets.TcpClient
  try {
    $c.Connect('127.0.0.1', $Port)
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
$g = @('-c', 'core.autocrlf=false', '-c', 'core.eol=lf', '-c', 'core.fsmonitor=false'); $eap = $ErrorActionPreference
$gate = Join-Path $env:TEMP 'magneto-v169-gate.txt'; $gl = ''; $sha = ''; $wt = ''; $h = @(); $hc = 1
if (Test-Path -LiteralPath $gate) { $gl = [string](Get-Content -LiteralPath $gate -TotalCount 1) }
if ($gl -cmatch '^V3OK ([0-9a-f]{40})$') { $sha = $Matches[1]; $wt = 'D:\JetBrains\RiderProjects\magneto-desktop-lf-desk-v169-' + $sha.Substring(0, 4) }
if ($wt -ne '' -and (Test-Path -LiteralPath $wt)) { try { $ErrorActionPreference = 'Continue'; $h = @(git -C $wt @g rev-parse HEAD 2>&1); $hc = $LASTEXITCODE } finally { $ErrorActionPreference = $eap } }
if ($sha -eq '') { echo 'STOP [V4] no V3 gate' } elseif ($hc -ne 0 -or [string]$h[0] -cne $sha) { echo 'STOP [V4] worktree HEAD is not the gated head' } elseif ((Test-DotenvAncestors (Join-Path $wt 'src-tauri')) -cne 'clear') { echo 'STOP [V4] dotenv ancestors' } elseif ((Get-PortState 8765) -cne 'refused') { echo 'STOP [V4] 127.0.0.1:8765 not refused before start' } elseif ((Get-PortState 1430) -cne 'refused') { echo 'STOP [V4] 127.0.0.1:1430 not refused before start (close Window B first)' } elseif (-not (Test-Path -LiteralPath (Join-Path $wt 'scripts\fake-magneto-api-v169.mjs'))) { echo 'STOP [V4] no fake' } else { Set-Location -LiteralPath $wt; $env:FAKE_MODE = 'ok'; node scripts/fake-magneto-api-v169.mjs }
}
```

[V5] Window B. Re-paste for every relaunch. The dev server is pinned to 127.0.0.1:1430.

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
function Get-PortState([int]$Port) {
  $state = 'error'
  $c = New-Object System.Net.Sockets.TcpClient
  try {
    $c.Connect('127.0.0.1', $Port)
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
$g = @('-c', 'core.autocrlf=false', '-c', 'core.eol=lf', '-c', 'core.fsmonitor=false'); $eap = $ErrorActionPreference
$gate = Join-Path $env:TEMP 'magneto-v169-gate.txt'; $gl = ''; $sha = ''; $wt = ''; $h = @(); $hc = 1
if (Test-Path -LiteralPath $gate) { $gl = [string](Get-Content -LiteralPath $gate -TotalCount 1) }
if ($gl -cmatch '^V3OK ([0-9a-f]{40})$') { $sha = $Matches[1]; $wt = 'D:\JetBrains\RiderProjects\magneto-desktop-lf-desk-v169-' + $sha.Substring(0, 4) }
if ($wt -ne '' -and (Test-Path -LiteralPath $wt)) { try { $ErrorActionPreference = 'Continue'; $h = @(git -C $wt @g rev-parse HEAD 2>&1); $hc = $LASTEXITCODE } finally { $ErrorActionPreference = $eap } }
if ($sha -eq '') { echo 'STOP [V5] no V3 gate' } elseif ($hc -ne 0 -or [string]$h[0] -cne $sha) { echo 'STOP [V5] worktree HEAD is not the gated head' } elseif ((Test-DotenvAncestors (Join-Path $wt 'src-tauri')) -cne 'clear') { echo 'STOP [V5] dotenv ancestors' } else { Set-Location -LiteralPath $wt; $env:MAGNETO_API_BASE_URL = 'http://127.0.0.1:8765'; $env:MAGNETO_API_TOKEN = 'dummy-v169-not-a-token'; $env:TAURI_CLI_PORT = '1430'
  if ($env:MAGNETO_API_BASE_URL -cne 'http://127.0.0.1:8765' -or $env:MAGNETO_API_TOKEN -cne 'dummy-v169-not-a-token' -or $env:TAURI_CLI_PORT -cne '1430') { echo 'STOP [V5] env' } elseif ($env:MAGNETO_API_BASE_URL.Contains('192.168.68.109')) { echo 'STOP [V5] base url' } elseif ((Get-PortState 8765) -cne 'open') { echo 'STOP [V5] 127.0.0.1:8765 not open (start V4 first)' } elseif ((Get-PortState 1430) -cne 'refused') { echo 'STOP [V5] 127.0.0.1:1430 not refused (an old dev server is still running)' } else { echo '[V5] dev server port 1430'; npm run tauri dev } }
}
```

[V5C-1] Window C. Run after every app relaunch and every fake restart, before V5C-2 or any shot. N-9: STOP only when the 1430 owner also listens on 1431-1439. Other near ports are printed and are report only.

```powershell
. {
$V5LOk = $false; $g = @('-c', 'core.autocrlf=false', '-c', 'core.eol=lf', '-c', 'core.fsmonitor=false'); $eap = $ErrorActionPreference
$gate = Join-Path $env:TEMP 'magneto-v169-gate.txt'; $gl = ''; $sha = ''; $wt = ''; $h = @(); $hc = 1; $l = @(); $near = @(); $nearOwn = @(); $fcl = ''
if (Test-Path -LiteralPath $gate) { $gl = [string](Get-Content -LiteralPath $gate -TotalCount 1) }
if ($gl -cmatch '^V3OK ([0-9a-f]{40})$') { $sha = $Matches[1]; $wt = 'D:\JetBrains\RiderProjects\magneto-desktop-lf-desk-v169-' + $sha.Substring(0, 4) }
if ($wt -ne '' -and (Test-Path -LiteralPath $wt)) { try { $ErrorActionPreference = 'Continue'; $h = @(git -C $wt @g rev-parse HEAD 2>&1); $hc = $LASTEXITCODE } finally { $ErrorActionPreference = $eap } }
$all = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue)
$l = @($all | Where-Object { $_.LocalPort -eq 8765 -or $_.LocalPort -eq 1430 })
$l | ForEach-Object { echo ('[V5C-1] listen ' + $_.LocalAddress + ':' + $_.LocalPort + ' pid=' + $_.OwningProcess) }
$l87 = @($l | Where-Object { $_.LocalPort -eq 8765 }); $l14 = @($l | Where-Object { $_.LocalPort -eq 1430 }); $bad = @($l | Where-Object { [string]$_.LocalAddress -cne '127.0.0.1' })
$p87 = @($l87 | ForEach-Object { $_.OwningProcess } | Sort-Object -Unique); $p14 = @($l14 | ForEach-Object { $_.OwningProcess } | Sort-Object -Unique)
$near = @($all | Where-Object { $_.LocalPort -ge 1431 -and $_.LocalPort -le 1439 }); $nearOwn = @($near | Where-Object { $p14.Count -eq 1 -and $_.OwningProcess -eq $p14[0] })
$near | ForEach-Object { echo ('[V5C-1] near ' + $_.LocalAddress + ':' + $_.LocalPort + ' pid=' + $_.OwningProcess) }
if ($p87.Count -eq 1) { $fp = Get-CimInstance Win32_Process -Filter ('ProcessId = ' + [int]$p87[0]) -ErrorAction SilentlyContinue; if ($null -ne $fp) { $fcl = [string]$fp.CommandLine } }
if ($p14.Count -eq 1) { $dp = Get-Process -Id ([int]$p14[0]) -ErrorAction SilentlyContinue; if ($null -ne $dp) { echo ('[V5C-1] 1430 owner name=' + $dp.ProcessName) } }
if ($sha -eq '') { echo 'STOP [V5C-1] no V3 gate' } elseif ($hc -ne 0 -or [string]$h[0] -cne $sha) { echo 'STOP [V5C-1] worktree HEAD is not the gated head' } elseif ($l87.Count -eq 0) { echo 'STOP [V5C-1] nothing listens on 8765' } elseif ($l14.Count -eq 0) { echo 'STOP [V5C-1] nothing listens on 1430 (wait for the app window, then rerun)' } elseif ($bad.Count -ne 0) { echo 'STOP [V5C-1] non-loopback listener on 8765 or 1430' } elseif ($nearOwn.Count -ne 0) { echo 'STOP [V5C-1] the 1430 owner also listens on 1431-1439 (unpinned dev server?)' } elseif ($p87.Count -ne 1) { echo ('STOP [V5C-1] 8765 owners: ' + ($p87 -join ',')) } elseif ($p14.Count -ne 1) { echo ('STOP [V5C-1] 1430 owners: ' + ($p14 -join ',')) } elseif (-not $fcl.Contains('fake-magneto-api-v169.mjs')) { echo 'STOP [V5C-1] the 8765 owner is not the v169 fake' } else { $V5LOk = $true; echo ('[V5C-1] OK 127.0.0.1:8765 pid=' + $p87[0] + ' (must equal the Window A banner pid); 127.0.0.1:1430 pid=' + $p14[0] + ' (dev server); 1430 owner not on 1431-1439') }
}
```

[V5C-2] Window C. Mode ok only. It consumes the fresh V5C-1 OK in this same window.

```powershell
. {
$ok5 = ($V5LOk -eq $true); $V5LOk = $false; $code = 0; $body = ''
if (-not $ok5) { echo 'STOP [V5C-2] no fresh V5C-1 OK in this Window C (rerun V5C-1)' } else {
  try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 10 -Uri 'http://127.0.0.1:8765/telemetry/sabretooth/link-health' -Headers @{ Authorization = 'Bearer dummy-v169-not-a-token' }; $code = [int]$r.StatusCode; $body = [string]$r.Content } catch { if ($null -ne $_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode } }
  echo ('[V5C-2] http=' + $code + ' bytes=' + $body.Length)
  if ($code -ne 200) { echo 'STOP [V5C-2] not HTTP 200 (is A in mode ok?)' } elseif (-not $body.Contains('"api_link_down_s"') -or -not $body.Contains('"last_s"')) { echo 'STOP [V5C-2] time fields missing' } elseif ($body.Contains('qe/asteroid-m') -or $body.Contains('dummy-v169-not-a-token')) { echo 'STOP [V5C-2] body carries a topic or the token' } else { echo '[V5C-2] fake OK' } }
}
```

Modes. For every mode: type the name in A, relaunch the app (Ctrl+C in B, paste V5), wait for the window, run V5C-1, wait for the A log line, then shoot the card. In mode ok only, run V5C-2 right after that V5C-1. The first ok starts from nothing: V4, then V5, then the same tail. Rerun V5C-1 after every relaunch and every fake restart.

Order: ok, building, boot, truncated, absent, sum, negative, pin, 401, 404, 500, slow, KLG, stopped, then the final ok full-width and 480 px shots, then V7, V8, V9.

Measured texts. The separator in the card is the middle dot. Time rows are the first rows under the state word.

- ok: ONLINE / since 23:12. Time 1 h `online 58m · offline 2m · unknown 0m · API link down 0m`. Time 24 h `online 23h 55m · offline 5m · unknown 0m · API link down 0m`. Then `1 h` on→off 1 · off→on 1; `24 h` on→off 4 · off→on 4. Sessions `3 complete · min 9m · median 14m · max 12h 44m · last 12h 44m`. Footer `memory only · since 25 Oct 22:00`.
- building: ONLINE / since 23:26. Time 1 h `online 37m · offline 3m · unknown 19m · API link down under 1m`. Time 24 h `online 37m · offline 3m · unknown 23h 19m · API link down under 1m`. Sessions `2 complete · min 8m · median 10m · max 12m · last 12m`. Footer `memory only · since 23:00`.
- boot: UNKNOWN / no status seen since API start 23:40. Time 1 h `online 0m · offline 0m · unknown 1h 0m · API link down under 1m`. Time 24 h `online 0m · offline 0m · unknown 24h 0m · API link down under 1m`. Sessions `none complete yet`. API broker link `down 40 s`. Footer `memory only · since 23:40`.
- truncated: ONLINE / seen since 23:10 · start not known. Time 1 h `online 57m · offline 1m · unknown 2m · API link down 1m`. Time 24 h `online 1h 3m · offline 22h 55m · unknown 2m · API link down 1m`. 24 h note `at least (memory cap reached)`. Sessions `11 complete · min 3m · median 3m · max 3m · last 3m`.
- absent: same state as ok. Both time rows `online — · offline — · unknown — · API link down —`. Sessions `3 complete · min — · median 14m · max 12h 44m · last —`.
- sum: same as ok, and Time 1 h adds ` · sum check: online + offline + unknown differs from the window`. 3481 s still shows 58m because of the floor.
- negative, after the relaunch: whole card "link health unavailable (bad payload)".
- pin: whole card "link health unavailable (bad payload)".
- 401: "unauthorized (check MAGNETO_API_TOKEN)".
- 404: "link health needs magneto-api 0.111.0".
- 500: "link health unavailable (HTTP 500)".
- slow: "link health timeout" on the first reply, after about 5 s.

KLG. N-12: Run one full cycle in mode ok (A ok, relaunch, V5C-1, A log line, card drawn; no shot), then with the app running in ok and the card drawn, type negative in A without relaunching. Within one poll (at most 30 s) the card must stay the ok card, dimmed, with "link health unavailable (bad payload)" and "last update 23:41" below it. Shoot it. Do not wait 90 s.

stopped. Right after the KLG shot, keep the app running and press Ctrl+C in Window A. Do not relaunch. Wait until the card is the error-only card "link health unreachable" (at most four failed polls since the KLG switch), then shoot it. Do not run V5C-1 for this shot: 8765 is meant to be closed. Restart: Ctrl+C in B, paste V4 (8765 and 1430 refused), paste V5, wait for the window, V5C-1, wait for the A log line.

Final shots, before any cleanup. Use the ok app from the stopped restart. If anything else happened, redo relaunch, window, V5C-1, and the A log line. ok-full: window maximized, card fully visible. ok-480: window at its minimum width 480, card fully visible, rows wrapped. Save every shot as PNG in %USERPROFILE%\Pictures\magneto-v169\ named ok, building, boot, truncated, absent, sum, negative, pin, 401, 404, 500, slow, klg, stopped, ok-full, ok-480.

[V7] Titles. W1. Also confirm the window title by eye.

```powershell
. {
$wt = 'D:\JetBrains\RiderProjects\magneto-desktop-lf-desk-v169-' + $PR_HEAD.Substring(0, 4)
$dash = [char]0x2014
$html = Get-Content -LiteralPath (Join-Path $wt 'src\index.html') -Raw -Encoding UTF8
$conf = Get-Content -LiteralPath (Join-Path $wt 'src-tauri\tauri.conf.json') -Raw -Encoding UTF8
$title = 'Magneto ' + $dash + ' v1.69'
$q = [char]34
if ($null -eq $html -or $null -eq $conf) { echo 'STOP [V7] read' } elseif ($html.Contains('<title>' + $title + '</title>') -and $html.Contains('<h1>' + $title + '</h1>') -and $html.Contains('desktop v1.69)') -and $html.Contains('web v1.51') -and $conf.Contains($q + 'title' + $q + ': ' + $q + $title + $q)) { Write-Host '[V7] OK titles. Confirm the window title by eye.' } else { echo 'STOP [V7] titles' }
}
```

[V8] Teardown. W1 only, after Ctrl+C in B and then A. Shot gate first. N-9: listeners on 1431-1439 are printed, report only. N-10: status uses -c core.safecrlf=false and still STOPs on stderr. The block never stops a process.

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
function Get-PortState([int]$Port) {
  $state = 'error'
  $c = New-Object System.Net.Sockets.TcpClient
  try {
    $c.Connect('127.0.0.1', $Port)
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
$eap = $ErrorActionPreference
$main = 'D:\JetBrains\RiderProjects\magneto-desktop'
$wt = 'D:\JetBrains\RiderProjects\magneto-desktop-lf-desk-v169-' + $PR_HEAD.Substring(0, 4)
$gate = Join-Path $env:TEMP 'magneto-v169-gate.txt'
$shot = Join-Path $env:USERPROFILE 'Pictures\magneto-v169'
$full = Join-Path $shot 'ok-full.png'
$w480 = Join-Path $shot 'ok-480.png'
$fullOk = (Test-Path -LiteralPath $full) -and ((Get-Item -LiteralPath $full).Length -gt 0)
$wOk = (Test-Path -LiteralPath $w480) -and ((Get-Item -LiteralPath $w480).Length -gt 0)
if ($V1Ok -ne $true) { echo 'STOP [V8] V0 never OK in this window (or wrong window)' } elseif (-not $fullOk -or -not $wOk) { echo 'STOP [V8] ok-full.png or ok-480.png missing or empty' } else {
  foreach ($name in @('MAGNETO_API_BASE_URL', 'MAGNETO_API_TOKEN', 'FAKE_MODE', 'TAURI_CLI_PORT')) { [Environment]::SetEnvironmentVariable($name, $null, 'Process') }
  if (Test-Path -LiteralPath $gate) { Remove-Item -LiteralPath $gate -Force }
  if (Test-Path -LiteralPath $gate) { echo 'STOP [V8] gate file still present' } elseif ((Get-PortState 8765) -cne 'refused') { echo 'STOP [V8] 8765 not refused' } elseif ((Get-PortState 1430) -cne 'refused') { echo 'STOP [V8] 1430 not refused' } else {
    $all = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue)
    $near = @($all | Where-Object { $_.LocalPort -ge 1431 -and $_.LocalPort -le 1439 })
    $near | ForEach-Object { echo ('[V8] near ' + $_.LocalAddress + ':' + $_.LocalPort + ' pid=' + $_.OwningProcess) }
    $hits = @()
    Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | ForEach-Object {
      $path = [string]$_.ExecutablePath
      if ($path.Length -gt 0 -and $path.StartsWith($wt, [System.StringComparison]::OrdinalIgnoreCase)) { $hits += $_ }
    }
    if ($hits.Count -ne 0) { foreach ($p in $hits) { Write-Host ('[V8] worktree process pid=' + $p.ProcessId + ' path=' + $p.ExecutablePath) }; echo 'STOP [V8] a process under the worktree is still running' } else {
      $h = @(); $hc = 1; $b = @(); $bc = 1
      try { $ErrorActionPreference = 'Continue'; $h = @(git -c core.fsmonitor=false -C $main rev-parse HEAD 2>&1); $hc = $LASTEXITCODE; $b = @(git -c core.fsmonitor=false -C $main rev-parse --abbrev-ref HEAD 2>&1); $bc = $LASTEXITCODE } finally { $ErrorActionPreference = $eap }
      $hout = @($h | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] } | ForEach-Object { [string]$_ })
      $bout = @($b | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] } | ForEach-Object { [string]$_ })
      if ($hc -ne 0 -or $bc -ne 0 -or $hout[0].Trim() -cne $V1Head -or $bout[0].Trim() -cne $V1Branch) { echo 'STOP [V8] main HEAD or branch moved' } else {
        $prevLocks = [Environment]::GetEnvironmentVariable('GIT_OPTIONAL_LOCKS', 'Process')
        $sraw = @(); $scode = 1; $same = $false; $n1 = -1
        try { $ErrorActionPreference = 'Continue'; [Environment]::SetEnvironmentVariable('GIT_OPTIONAL_LOCKS', '0', 'Process'); $sraw = @(git -c core.fsmonitor=false -c core.safecrlf=false -C $main status --porcelain 2>&1); $scode = $LASTEXITCODE } finally { $ErrorActionPreference = $eap; [Environment]::SetEnvironmentVariable('GIT_OPTIONAL_LOCKS', $prevLocks, 'Process') }
        $serr = @($sraw | Where-Object { $_ -is [System.Management.Automation.ErrorRecord] }); $st = @($sraw | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] } | ForEach-Object { [string]$_ })
        if ($null -ne $V1Porc) { $n1 = $V1Porc.Count }
        Write-Host ('[V8] main status count V1=' + $n1 + ' now=' + $st.Count)
        if ($null -eq $V1Porc) { $same = $false } elseif ($st.Count -ne $V1Porc.Count) { $same = $false } elseif ($st.Count -eq 0) { $same = $true } else { $same = (@(Compare-Object -CaseSensitive -ReferenceObject @($V1Porc) -DifferenceObject @($st)).Count -eq 0) }
        if ($scode -ne 0 -or $serr.Count -ne 0) { echo 'STOP [V8] main-clone status failed or wrote to stderr' } elseif (-not $same) { foreach ($x in $st) { Write-Host ('[V8] status now ' + $x) }; echo 'STOP [V8] main-clone status set differs from V1' } else {
          Write-Host ('[V8] main status set equal to V1, n=' + $st.Count)
          $dot = Test-DotenvAncestors (Join-Path $wt 'src-tauri')
          if ($dot -cne 'clear') { echo 'STOP [V8] dotenv ancestors' } else {
            $g = @('-c', 'core.autocrlf=false', '-c', 'core.eol=lf', '-c', 'core.fsmonitor=false')
            $wst = @(); $wc = 1
            try { $ErrorActionPreference = 'Continue'; $wst = @(git -C $wt @g status --porcelain 2>&1); $wc = $LASTEXITCODE } finally { $ErrorActionPreference = $eap }
            $werr = @($wst | Where-Object { $_ -is [System.Management.Automation.ErrorRecord] })
            $wtext = (@($wst | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] } | ForEach-Object { [string]$_ }) -join "`n")
            foreach ($x in @($wst | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] })) { Write-Host ('[V8] worktree ' + [string]$x) }
            if ($wc -ne 0 -or $werr.Count -ne 0) { echo 'STOP [V8] worktree status' } elseif ($wtext -ne '' -and $wtext -ne '?? src-tauri/gen/') { echo 'STOP [V8] worktree dirty' } else { Write-Host ('[V8] OK main HEAD/branch unchanged, status set equal (n=' + $st.Count + '), 8765 and 1430 refused, gate removed, shots present; worktree kept') }
          }
        }
      }
    }
  }
}
}
```

[V9] Dummy-token scan of the worktree. The literal is pinned. The block prints path:line only. PASS only when the sorted set equals the pinned list.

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
$wt = 'D:\JetBrains\RiderProjects\magneto-desktop-lf-desk-v169-' + $PR_HEAD.Substring(0, 4)
$dot = Test-DotenvAncestors (Join-Path $wt 'src-tauri')
if ($dot -cne 'clear') { echo 'STOP [V9] dotenv ancestors' } else {
  $pat = 'dummy-v169-not-a-token'
  $skip = @('.git', 'node_modules', 'target', 'dist')
  $hitLocs = New-Object System.Collections.Generic.List[string]
  $bad = $false
  $stack = New-Object System.Collections.Generic.Stack[string]
  $stack.Push($wt)
  while ($stack.Count -gt 0 -and -not $bad) {
    $d = $stack.Pop()
    foreach ($it in @(Get-ChildItem -LiteralPath $d -Force -ErrorAction Stop)) {
      if ($it.Attributes -band [IO.FileAttributes]::ReparsePoint) { echo 'STOP [V9] reparse'; $bad = $true; break }
      if ($it.PSIsContainer) { if ($skip -contains $it.Name) { continue }; $stack.Push($it.FullName) } else {
        if ($it.Name -ne '.env.example' -and ($it.Name -eq '.env' -or $it.Name -like '.env.*')) { echo 'STOP [V9] env file'; $bad = $true; break }
        $text = Get-Content -LiteralPath $it.FullName -Raw -Encoding UTF8
        if ($null -eq $text) { $text = '' }
        $rel = ($it.FullName.Substring($wt.Length + 1)) -replace '\\', '/'
        $idx = 0
        while (($idx = $text.IndexOf($pat, $idx)) -ge 0) {
          $prefix = $text.Substring(0, $idx)
          $lineNo = @($prefix -split "`n").Count
          $hitLocs.Add($rel + ':' + $lineNo)
          $idx = $idx + $pat.Length
        }
      }
    }
  }
  $expect = @(
    'docs/v169-prove-steps.md:1',
    'docs/v169-prove-steps.md:614',
    'docs/v169-prove-steps.md:615',
    'docs/v169-prove-steps.md:647',
    'docs/v169-prove-steps.md:649',
    'docs/v169-prove-steps.md:807',
    'scripts/fake-magneto-api-v169.mjs:22',
    'scripts/fake-magneto-api-v169.mjs:5',
  )
  $got = @($hitLocs | Sort-Object)
  foreach ($h in $got) { Write-Host ('[V9] hit ' + $h) }
  $same = ($got.Count -eq $expect.Count) -and (@(Compare-Object -CaseSensitive -ReferenceObject $expect -DifferenceObject $got).Count -eq 0)
  if (-not $bad -and $same) { Write-Host ('[V9] PASS hits=' + $got.Count) } else { echo 'STOP [V9] hit set' }
}
}
```

STOP lines for the prove. A moved main clone, or a main-clone status set different from the V1 set. Port 8765 busy at V0 or V4. 1430 busy at V0, V4, or V5 start. A dev-server listener not on 127.0.0.1:1430. The 1430 owner also listening on 1431-1439. A tauri CLI that is not 2.x at V3. V5C-2 without a fresh V5C-1 OK in the same Window C. An 8765 owner that is not the v169 fake. A dotenv ancestor found. Gate missing or not matching the worktree HEAD. Any non-loopback or multi-owner listener on 8765 or 1430. A mode text different from the list above. An error mode that shows a dimmed data card after a relaunch. Missing ok-full or ok-480 at V8. 8765 or 1430 not refused at V8. Any 192.168.68.109 in the env. A process under the worktree still running at V8.

Not in this prove: relays, Mystique changes, the Pi, the broker, MQTT, a real magneto-api, deploy, a main-clone write beyond the disclosed fetch, a .env read, or removing the worktree. Removing the worktree needs Helder's own OK.
