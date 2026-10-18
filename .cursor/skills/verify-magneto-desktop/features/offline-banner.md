# Offline banner

A muted device-status line sits under the toolbar in `#offline-banner`. It names Mystique or Sabretooth offline time. It is empty and takes no height when both are online. Near-limit text can share this region.

## Sub-features

- `banner-offline` shows `offline N min` in amber and nothing else in amber.
- `banner-empty` stays empty while both sides are online.
- `banner-place` is above the device groups, outside the dim and silent filters.
- `banner-text` writes with `textContent` only.

## How to get to it (user POV)

- Open the desktop window.
- Look under the Refresh button, before the device groups.
- Read the status whose accessible name is `Device status`.

## Driving it with node

Preconditions:

- `node scripts/check-title-owner.mjs` exits 0.
- No API. `scripts/check-offline.mjs` and `scripts/check-banner-top.mjs` load the real scripts in a fake DOM.

- **Text and cadence.** Run `node scripts/check-offline.mjs`. Exit code 0 and stdout contains `OK check-offline.mjs`.
- **Placement.** Run `node scripts/check-banner-top.mjs`. Exit code 0 and stdout contains `OK check-banner-top.mjs`.
- **Proof.** Save both stdout files under `/tmp/magneto-desktop-verify/offline-banner/`.

## Gotchas

- The banner is not on the 12 second cockpit tick. Its own poll is 30 seconds. A Refresh click also fetches.
- Near-limit copy uses the same node. A proof that only sets offline text can hide a near-limit failure, and the reverse.
- Do not drive this against the host in `.env.example`.
