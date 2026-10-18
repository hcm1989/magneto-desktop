# Refresh

The cockpit reloads on a 12 second chain that does not overlap. The Refresh button runs that reload immediately when one is not already running. Side lines keep their own periods.

## Sub-features

- `refresh-12s` waits `12000` ms between cockpit loads.
- `refresh-button` is `#refresh` and calls the cockpit load when idle.
- `refresh-hidden` does not schedule a load while `document.hidden` is true.
- `refresh-side` leaves bill, days, inputs, loadshed, and bus on their own periods.

## How to get to it (user POV)

- Open the desktop window.
- Press `Refresh` in the toolbar.
- Watch the cards leave `loading…` and the strip lights return from `…`.

## Driving it with node

Preconditions:

- `node scripts/check-title-owner.mjs` exits 0.
- `scripts/check-groups.mjs` loads `src/main.js` behavior for group open state. It does not click a real button.

- **12 second constant.** Run `node scripts/check-days.mjs`. Exit code 0. The script asserts `AUTO_REFRESH_MS` is `12000` and that the days poll is not that tick.
- **Groups after a load.** Run `node scripts/check-groups.mjs`. Exit code 0 and stdout contains `check-groups: ok`.
- **Proof.** Save both stdout files under `/tmp/magneto-desktop-verify/refresh/`.

## Gotchas

- Loadshed and the loadshed summary do not run on Refresh. Inputs and bus do.
- There is no `magneto-refresh` event in this repo. A search hit in a comment is the ban, not a listener.
- `src/main.js` still writes six cockpit values with `innerHTML` on the success path. The Refresh proof does not make that path `textContent`.
