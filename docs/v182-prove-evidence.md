# v1.82 state-persist card prove

v1.82 state-persist card prove of PR91 head 8d50a0ab, base main e7d1fc8f, blocks r1.2 (SHA256SUMS 770c32f4), run by Helder on Windows 2026-12-01 05:45-07:02 WET. Verdict: Teca ACCEPT WITH NOTES (review REVIEW-teca-v182-prove-pr91-8d50a0ab.md, sha256 fe2a612f at verdict; later appended delta 2, now f5ad6f14). Source: relayed per Benje from Helder's screenshots.

## Results

P0-P4 OK: 43/43 checks, check-state-persist 14/14, cargo state_persist 10 passed in 164 s, gate V4OK. P5F, P5A, P5L, P6P OK (fake pid 5844 on 127.0.0.1:8765, dev 1430 pid 38520). Every P6P marker OK. Probe modes OK: 404, 500, 503, missing, badjson, stall; stall gave headers at 3 ms and body timeout at 5018 ms, F logged after_ms=6005 client_closed=yes. S8 slow: F logged after_ms=6018 client_closed=yes. P7 OK: main e7d1fc8f, all 3 pins equal, worktree status '?? src-tauri/gen/' only, leak 0/0 (src 25 files, gen 4 files, exe), LAN needle 0, 8765 and 1430 refused. P7n: 'V82 desktop main snapshot unchanged (new window)'.

## Shots

The 11 shots stay on Helder's PC in %USERPROFILE%\Pictures\magneto-v182\. They are not committed. Hashes only. The sha256 values were transcribed by Benje from Helder's P7 screenshot.

| file | sha256 | Window F | card note |
|---|---|---|---|
| ok.png | 8F47AA3037B73B4DC881E6E69B87CB3F6354288D0BCFD54712385EA917EB6B12 | F paired separately (D1-v182). F time: per Helder's separate F screenshot (not transcribed) | |
| fresh.png | D9C35CB6A6F8FCC3545B581B771EC0FD628FDF4F37F172DC6A57DA6AE6A9B018 | F paired separately (D1-v182). F time: per Helder's separate F screenshot (not transcribed) | |
| disabled.png | 8E1DD840A990F82AE1A682239872C6188A899A680AEAC1B74F4D1AC7636A2D22 | F paired separately (D1-v182). F time: per Helder's separate F screenshot (not transcribed) | |
| failed.png | C6482215AE4A889BCDF830B3926B8085AAB8689F978545AF1EC012FE607753E4 | F paired separately (D1-v182). F time: per Helder's separate F screenshot (not transcribed) | |
| recovered.png | 3B94580279AAB79C942005A2894D6E75F9DAF2905617CA6B5BC7EE40C27380D8 | F paired separately (D1-v182). F time: per Helder's separate F screenshot (not transcribed) | |
| hostile.png | E567AAA8B908B90DA9999AF758E143BAB3C6125FDBD32E1DE6DA6D2BBBEF6EAB | F paired separately (D1-v182). F time: per Helder's separate F screenshot (not transcribed) | |
| bad.png | DA0A396ECE6F8511F19D10A2E379F33962B90DB416C24A09C23AA38A2B5C87FB | F paired separately (D1-v182). F time: per Helder's separate F screenshot (not transcribed) | bad payload, last good 06:22:20, no rows |
| slow.png | 8C896537C52A2F783A79BF74665E9AFFCE1C6A8310AB6B82DB80EA9DB178226F | F paired separately (D1-v182). F after_ms=6018 client_closed=yes | footer 'state saving timeout - last good 06:32:59 - 67 s ago' |
| unauth.png | 0F9091C6C82BCA5BEBDC49EB778271547452903FA57B8658E30F04FE044A4418 | F paired separately (D1-v182). F time: per Helder's separate F screenshot (not transcribed) | |
| kept.png | B6D847A3E40BF2CAC64E1B6AE6C9E1843B8B445AA560A44FD00FB0E0E9F7B82B | F paired separately (D1-v182). F 'fake stopped; mode file removed' | S10 card 06:48:42, 32 s ago, dimmed, rows |
| down.png | 8487EB2B6EB8628061557ADF91B6062AAAE70719809C16A12C34FEFF14E445C5 | F paired separately (D1-v182). F 'fake stopped; mode file removed' | unreachable, last good 06:48:42, no rows |

## Deviation D1-v182

D1-v182 waives paper section 7.3 rule 'Window F's last log line visible in every shot'. None of the 11 shots shows window F. F evidence is the separate same-time F screenshots (banners, P6P markers, slow after_ms=6018, S10/S11 'fake stopped; mode file removed'). Reason: card text is mode-distinct; the only ambiguous cards are bad and slow, and both carry last-good times that predate the probes. Re-shooting adds no information.

## S7 ruling

The 'last good' line shown with a bad payload is spec (stepStatePersist keeps acceptedWall/everGood for non-keepable states in src/state-persist.js; buildStatePersistCard renders it).

## Note N-2

Next time, capture the card and window F in one image.

## Kept on Helder's PC

Kept on Helder's PC: worktree magneto-desktop-v182-pr, the gate file and the shots. Removing them is Helder's call.
