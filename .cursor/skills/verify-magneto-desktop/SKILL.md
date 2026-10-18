---
name: verify-magneto-desktop
description: Drive the Magneto desktop frontend the way a user does, against loopback only. Use when changing cards, the window title, polls, or text in src/, or when asked to prove magneto-desktop.
---

# Verify Magneto desktop

The surface is a Tauri window. `src/index.html` is the document. Scripts at the bottom of that file paint `#power`, `#energy-today`, `#bill-check`, `#offline-banner`, and `#refresh`. There is no router and no local database.

The documented API host in `.env.example` is `192.168.68.109`. Verification must not contact that host, the MQTT broker, or a device. Point `MAGNETO_API_BASE_URL` at `127.0.0.1` or leave the native window unstarted and use the vm harness below.

## Launch

Native window, only with a loopback API:

```bash
export MAGNETO_API_BASE_URL=http://127.0.0.1:8765
export MAGNETO_API_TOKEN=verify-token
npm run dev
```

`npm run dev` is `tauri dev` (`package.json`). Ready means the OS window title equals `app.windows[0].title` in `src-tauri/tauri.conf.json`. A health-card error string is still a ready window. A blank WebView is not.

This checkout has no `node_modules`, no Tauri CLI, and no `libwebkit2gtk`. Do not install them to reach `192.168.68.109`. If the native window cannot start, stop and say so. Do not retarget the API.

The harness launch that does not open a window and does not use the network is one feature command from `features/`. Run it from the repo root. Ready means the command prints its `ok` line and exits 0.

Tear the native window down with the Cleanup section. The harness exits on its own.

## Doctor

Run this before a drive whenever the window looks wrong.

```bash
node scripts/check-title-owner.mjs
```

Pass means the HTML `<title>`, `<h1>`, and `desktop vX` token match `src-tauri/tauri.conf.json` `app.windows[0].title`, and no `scripts/check-*.mjs` except `check-title-owner.mjs` contains a hardcoded window title.

If `MAGNETO_API_BASE_URL` is set, its host must be `127.0.0.1` or `localhost`. Any other host fails the doctor. Refuse to drive.

```bash
node --input-type=module -e '
const u = process.env.MAGNETO_API_BASE_URL || "";
if (!u) { console.log("doctor: API unset, harness only"); process.exit(0); }
const host = new URL(u).hostname;
if (host !== "127.0.0.1" && host !== "localhost") {
  console.error("doctor: refuse API host " + host);
  process.exit(1);
}
console.log("doctor: API host " + host);
'
```

The native doctor also needs a visible window whose title matches the owner field. This environment could not start that window. See the blocker in the project findings.

## Drive

Read `features/README.md`, then the feature file. Run the command in that file from the repo root. The command loads the real `src/*.js` in a `vm` (see `scripts/check-eurh.mjs` and `scripts/main-harness.mjs`). It does not click the OS window.

Stable handles are the ids in `src/index.html`: `#refresh`, `#power`, `#energy-today`, `#energy-hours`, `#bill-check`, `#offline-banner`.

## Evidence

Write proof under `/tmp/magneto-desktop-verify/<feature-id>/`. Keep stdout, stderr, and the exit code. For a native window, also keep a screenshot that shows the window title and the element the feature names.

A proof shows the action and the resulting text. `check-eurh.mjs` is enough for the euro-per-hour line because that line is a pure function of watts. A banner or bill proof must come from the harness that loads `main.js`, not from a hand-built DOM.

Do not treat a script named dry-run as proof that the network was idle. This harness does not open sockets. Confirm that with the process, not with the filename.

## Cleanup

Kill the `tauri dev` process you started, by its pid. Do not `killall` by name. Unset `MAGNETO_API_BASE_URL` if you exported it for the run. Leave `/tmp/magneto-desktop-verify/` in place.

## Helpers

No new helper ships with this skill. The commands are the `scripts/check-*.mjs` files named in each feature. Run them with `node` as written there.
