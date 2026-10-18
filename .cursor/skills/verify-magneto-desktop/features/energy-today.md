# Energy today

Mystique energy Today shows `Today N.N kWh` and an hour strip for the Lisbon day. Both come from one invoke, `fetch_mystique_energy_snapshot`.

## Sub-features

- `today-line` renders one decimal kWh with `textContent`.
- `hours-strip` fills `#energy-hours` for 23, 24, or 25 hour days.
- `hours-unavailable` shows `hours unavailable` when the hours payload fails, without clearing the Today line.
- `one-fetch` uses the snapshot invoke, not a second today or hours invoke, on the 12 second load.

## How to get to it (user POV)

- Open the desktop window.
- Open the Mystique group if it is collapsed.
- Read `#energy-today`, then the strip in `#energy-hours`.

## Driving it with node

Preconditions:

- `node scripts/check-title-owner.mjs` exits 0.
- The harness stubs Tauri. No API token.

- **Today and hours.** Run `node scripts/check-energy-snapshot.mjs`. Exit code 0 and stdout contains `check-energy-snapshot:` and `OK`.
- **Hour DOM.** Run `node scripts/check-hours.mjs`. Exit code 0 and stdout contains `OK check-hours.mjs`.
- **Proof.** Save the snapshot stdout to `/tmp/magneto-desktop-verify/energy-today/stdout.txt`.

## Gotchas

- `fetch_mystique_energy_today` and `fetch_mystique_energy_hours` are still registered in Rust and are not what `#energy-today` calls. A proof that those commands exist is not a proof of the card.
- The days strip under `#energy-days` is a different 5 minute poll. This feature does not drive it.
- Title text is owned by `src-tauri/tauri.conf.json`. Do not assert a `Magneto` title literal inside a new check.
