# Euro per hour

The Mystique power card shows an energy-only euro-per-hour line under the watts. The rate is `0.1638` euro per kWh from `src/eurh.js`. The line is hidden when power is missing or not a finite number at least 0.

## Sub-features

- `eur-rate` keeps the constant at `0.1638`.
- `eur-220` renders `≈ €0.036/h` for 220 W.
- `eur-hide` returns no line for a negative or non-finite watt value.
- `eur-tip` uses the tooltip `energy only, 0.1638 €/kWh, no VAT/fixed`.

## How to get to it (user POV)

- Open the desktop window.
- Find the section headed `Mystique power`.
- Read the line in `#power` after the watt value.

## Driving it with node

Preconditions:

- `node scripts/check-title-owner.mjs` exits 0.
- No API is required. This feature does not fetch.

- **Rate and samples.** Run `node scripts/check-eurh.mjs`. Exit code 0 and stdout is `check-eurh: ok`.
- **Proof.** Save that stdout. Run `node scripts/check-eurh.mjs > /tmp/magneto-desktop-verify/eur-per-hour/stdout.txt`. The file contains `check-eurh: ok`.

## Gotchas

- The watt number itself is still written with `innerHTML` in `src/main.js`. The euro line is a separate `textContent` node. A proof of the euro line does not prove the watt markup.
- `0.2833` euro per day is not in this repo. Do not add it here. The bill card prints `power_eur_per_day` from the API payload.
- The harness loads `src/eurh.js` in a `vm`. It does not open the window. A window proof still needs `npm run dev` against loopback.
