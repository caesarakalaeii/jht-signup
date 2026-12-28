# JHT Lötkurs Sign-up

Sign-up page for the JungHackerTag soldering course at 40C3: nine 1-hour slots, 11:00–20:00 (Europe/Berlin), plus a password-protected admin board.

- `/` — sign up (slots whose start time has passed, or that are full, are disabled)
- `/admin` — list / delete sign-ups (password only)

Zero dependencies: a single `server.ts` run directly by Node's built-in type stripping. Sign-ups are kept in `$DATA_DIR/signups.json`.

## Run locally

```bash
ADMIN_PASSWORD=changeme node server.ts   # Node >= 22.18
# http://localhost:8080
```

| Env | Default | |
| --- | --- | --- |
| `ADMIN_PASSWORD` | — (required) | admin board password |
| `SLOT_CAPACITY` | `20` | seats per slot |
| `DATA_DIR` | `./data` | where `signups.json` lives |
| `PORT` | `8080` | |

Pushes to `main` build `ghcr.io/caesarakalaeii/jht-signup:main`; deployed at https://jht-loet.caes.ar via `caesar-deployment`.

Design: [40C3 styleguide](https://events.ccc.de/congress/2026/infos/styleguide/) (CC0) — palette, Jersey 10 + Hack fonts, logo.
Fonts: Jersey 10 (OFL), Hack (MIT / Bitstream Vera license).
