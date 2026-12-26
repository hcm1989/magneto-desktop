# v1.127 Windows prove steps

Helder runs these on Windows himself. There is no live stage required: magneto-api 0.132.0 already serves `GET /telemetry/sabretooth/dht/continuity`. The loopback fake is `scripts/fake-magneto-api-v1127.mjs` on `127.0.0.1:8765`. The only token is the dummy `dummy-token-not-a-secret`. Shots stay in `%USERPROFILE%\Pictures\magneto-v1127\` and are never committed (hashes only).

The prove runs in the main clone, not in a detached worktree.

Path: `D:\JetBrains\RiderProjects\magneto-desktop`. PowerShell 5.1 Desktop only. Each pasted block is wrapped in `. { ... }` so a STOP exits only the block. No `&&` / `||`. Native curl calls use `curl.exe`.

Static case-collision self-check: `DHT` / `dht` names in this file are the Sabretooth sensor card, never a second checkout path.

Upstream: `GET /telemetry/sabretooth/dht/continuity?window_s=N&limit=M` (magneto-api 0.132.0). Auth is Bearer. GET only. Always 200 when authorized with valid bounds and a non-empty ring. CSP `connect-src: ipc: http://ipc.localhost` stays frozen.

## Rules

PowerShell 5.1 Desktop only. `.env*` names are only tested for presence, never opened. STOP if any ancestor directory above the checkout contains `.env` (dotenvy walks parents). Token-unset cases set `MAGNETO_API_TOKEN=""` (empty string, never delete or unset the variable). The base URL for scenario runs is exactly `http://127.0.0.1:8765`. Version is 0.26.0.

Install with `npm install` (the repo has no `package-lock.json`, so `npm ci` fails). There is no `npm start` script: use `npm run dev` (`tauri dev`). Do not add a lock file or a `start` script.

## Stages

| Stage | Does |
|---|---|
| D0 | Read-only preflight. STOP if any ancestor folder above the checkout contains `.env`. STOP if `MAGNETO_API_BASE_URL` is not the intended target; loopback fake `http://127.0.0.1:8765` for scenario runs. |
| D1 | `git pull` on `main`. Confirm `HEAD` is the merged v1.127 commit and version `0.26.0`. |
| D2 | `npm install`. Stop if `package-lock.json` appears. |
| D3 | `node --check src/main.js`, `node scripts/check-dht-continuity.mjs` plain and with `TZ=America/Los_Angeles`, `cargo test --locked dht_continuity_tests -- --test-threads=1` (10 passed). |
| D4 | `node scripts/fake-magneto-api-v1127.mjs` with `FAKE_MODE` cycling F1-F8 plus `401`, `403`, `404`, `422`, `500`, `503`, `badjson`, `slow`. Start the app with `npm run dev`. Dummy token only. Token-unset run sets `MAGNETO_API_TOKEN=""` (never unset). |
| D5 | Confirm the card sits immediately after Sabretooth DHT history and before Sabretooth LED mode; presets 15 min / 1 h / 6 h / 24 h and 50 / 200 / 500; Lisbon stamps; refresh cadence about 30 s, paused when minimized; dimmed kept-data on 401; grey waiting text on 503. |
| D6 | Optional live read: point at the live magneto-api 0.132.0 and compare the gap list by reading only. If an HTTP probe of the API is wanted, use `curl.exe -sS -i` with the bearer header supplied from the environment without printing it. |
| Shots | One screenshot per scenario. Open every screenshot and build a contact sheet before reporting. |
| D7 | Stop only processes started by the prove, by recorded PID + StartTime. Zero live broker or HA writes throughout. |

Fake modes: `f1`, `f2`, `f3`, `f4`, `f5`, `f6`, `f7`, `f8`, `401`, `403`, `404`, `422`, `500`, `503`, `badjson`, `slow`.

Version is 0.26.0. The app title, h1 and window title read `Magneto — v0.26.0`.

## D0 preflight

```powershell
. {
  $root = "D:\JetBrains\RiderProjects\magneto-desktop"
  if (-not (Test-Path $root)) { Write-Host "STOP checkout missing"; return }
  $dir = Get-Item $root
  while ($dir.Parent) {
    $dir = $dir.Parent
    if (Test-Path (Join-Path $dir.FullName ".env")) { Write-Host "STOP ancestor .env present"; return }
  }
  Write-Host "D0 ancestor .env absent"
}
```

## D1 git pull

```powershell
. {
  Set-Location "D:\JetBrains\RiderProjects\magneto-desktop"
  git pull
  git rev-parse HEAD
  node -e "console.log(require('./package.json').version)"
}
```

## D2 npm install

```powershell
. {
  Set-Location "D:\JetBrains\RiderProjects\magneto-desktop"
  npm install
  if (Test-Path ".\package-lock.json") { Write-Host "STOP package-lock.json appeared"; return }
}
```

## D3 offline checks

```powershell
. {
  Set-Location "D:\JetBrains\RiderProjects\magneto-desktop"
  node --check src/main.js
  node scripts/check-dht-continuity.mjs
  $env:TZ = "America/Los_Angeles"
  node scripts/check-dht-continuity.mjs
  Remove-Item Env:TZ
  cargo test --locked dht_continuity_tests -- --test-threads=1
}
```

## D4 fake API and token-unset

```powershell
. {
  Set-Location "D:\JetBrains\RiderProjects\magneto-desktop"
  $env:FAKE_MODE = "f4"
  Start-Process -FilePath "node" -ArgumentList "scripts/fake-magneto-api-v1127.mjs" -PassThru | Select-Object Id, StartTime
  $env:MAGNETO_API_BASE_URL = "http://127.0.0.1:8765"
  $env:MAGNETO_API_TOKEN = "dummy-token-not-a-secret"
  curl.exe -sS -i -H "Authorization: Bearer dummy-token-not-a-secret" "http://127.0.0.1:8765/telemetry/sabretooth/dht/continuity?window_s=3600&limit=200"
}
```

Token-unset (empty string, never Remove-Item):

```powershell
. {
  $env:MAGNETO_API_TOKEN = ""
  Write-Host "token-unset armed"
}
```

## D5 card placement

Confirm `#dht-continuity` is immediately after `#dht-history` and before `#led-mode`. Window presets 15 min / 1 h / 6 h / 24 h. Limit presets 50 / 200 / 500. Lisbon stamps. Cadence about 30 s, paused when minimized. 401 keeps dimmed last-known rows. 503 shows grey `no live dht samples yet (FastAPI 503)`.
