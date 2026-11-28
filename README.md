# StreamLite

Lightweight torrent streaming desktop player (Electron + WebTorrent + ffmpeg).

- Search releases (apibay, Internet Archive), pick one, and stream it while it downloads.
- Plays directly when the browser supports the file; otherwise remuxes/transcodes with bundled ffmpeg (GPU first, CPU fallback).
- Temporary cache is wiped on stop and on exit.

## Run

```bash
npm install
npm start
```

## Build (Windows)

```bash
npm run dist
```

Pushing to `main` or a `v*` tag runs `.github/workflows/build-windows.yml`, which builds the installer and portable `.exe` and attaches them to a GitHub Release.

Only stream content you have the right to watch.
