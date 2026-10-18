# Bill check

The Mystique bill check card lists up to three bills. It polls every 5 minutes, pauses while the window is hidden, and also fetches when Refresh is pressed.

## Sub-features

- `bill-tenth` formats 0.1 kWh as `0.1`.
- `bill-sign` uses a Unicode minus for a negative delta.
- `bill-card` writes `#bill-check` with `textContent` only.
- `bill-alert` sets `data-bill-alert` on an amber or red verdict so silent mode does not grey the card.

## How to get to it (user POV)

- Open the desktop window.
- In the Mystique group, read the section headed `Mystique bill check`.
- The host is `#bill-check`.

## Driving it with node

Preconditions:

- `node scripts/check-title-owner.mjs` exits 0.
- No API token. `scripts/check-billcard.mjs` loads `src/billcard.js` and reads the Rust source as text.

- **Formatting.** Run `node scripts/check-billcard.mjs`. Exit code 0 and stdout matches `check-billcard: ok`.
- **Proof.** Save stdout to `/tmp/magneto-desktop-verify/bill-check/stdout.txt`.

## Gotchas

- The card does not contain a locked `0.2833` daily price. It prints `power_eur_per_day` from the payload after Rust checks that the field exists.
- A green `check-billcard` run does not open `#bill-check` in a window. The script asserts the renderer source and the format helpers.
- The 5 minute timer lives in `src/main.js` (`scheduleBillCheck`). This command does not advance that timer.
