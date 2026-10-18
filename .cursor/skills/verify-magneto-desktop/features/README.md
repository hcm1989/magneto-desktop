# Magneto desktop verification map

This directory is the source for user-facing checks of the Magneto desktop window. Read it before driving a feature, then follow that feature file.

## Baseline preconditions

- Repo root is the current directory.
- `node scripts/check-title-owner.mjs` exits 0.
- `MAGNETO_API_BASE_URL` is unset, or its host is `127.0.0.1` or `localhost`.
- Do not use `.env.example`. That file points at `192.168.68.109`.
- Do not start a second drive against a window you did not launch.

## Driving conventions

- Start from the baseline unless the feature adds a precondition.
- Prefer the ids in `src/index.html` over coordinates.
- Treat each command as literal.
- Harness commands are `node scripts/check-<name>.mjs`.
- Keep `/tmp/magneto-desktop-verify/` after the process exits.

## Proof and skip reporting

- Record the command, stdout, stderr, and exit code.
- A native-window proof also includes a screenshot with the window title visible.
- If a path cannot be driven, report the command and the missing precondition. Do not mark it passed through a different path.

## Feature entry contract

Each feature file has an H1, one paragraph, then four H2 sections in order. `Sub-features`, `How to get to it (user POV)`, `Driving it with node`, `Gotchas`.

## Features

- [Euro per hour](./eur-per-hour.md) is the `≈ €…/h` line on the Mystique power card.
- [Energy today](./energy-today.md) is the Today line and the hour strip.
- [Bill check](./bill-check.md) is the Mystique bill check card.
- [Offline banner](./offline-banner.md) is the device-status line under the toolbar.
- [Refresh](./refresh.md) is the 12 second cockpit reload and the Refresh button.
