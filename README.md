# StreamLite v2.0

Lightweight, instant-startup torrent & Debrid streaming player for **Windows**, **Linux**, **Android**, and **Android TV** (Electron + WebTorrent + ffmpeg-static + Android libtorrent4j / Media3 ExoPlayer).

## What's New in v2.0

- **Library, Watchlist & Release Calendar**: Persistent Watchlist/Favorites toggle on every movie and series detail page (and Hero banner), dedicated **Library** sidebar tab with Movies/Series filters, and a **Calendar** tab fetching upcoming episode air dates from Cinemeta for all series in your Watchlist and Watch History.
- **Auto-Play Next Episode & Smart Playback**: Sleek 30-second **Up Next: SxxExx** countdown overlay with *Play Now* / *Cancel* buttons (configurable in Settings), Picture-in-Picture (`P`), zero-dependency **Discord Rich Presence** toggle, configurable **Cache Size Limit** (`Clean on Stop`, `1 GB`, `3 GB`, `5 GB`), and automatic **GitHub Releases** update checker.
- **Optional Debrid Integrations (Real-Debrid / TorBox)**: Paste an optional API key in **Settings → Integrations** to check instant cache availability (`⚡ RD+` / `⚡ TB+`) and stream directly over HTTPS with zero P2P buffering.
- **Android Standalone + Android TV Enhancements**:
  - Runs active torrents inside an **Android Foreground Service** (`TorrentForegroundService`) with a persistent live speed notification and **Stop** action so Android OS never kills active streams.
  - Full **Android TV Leanback** support (`LEANBACK_LAUNCHER`, TV banner drawable, high-contrast D-Pad focus states, and media remote keys).
  - **Chromecast / DLNA** external cast intent (LAN-accessible HTTP range server) and in-player **Audio / Subtitle track switching** inside the Media3 ExoPlayer overlay.

## Run Locally

```bash
npm install
npm start
```

## Build

- **Windows** (NSIS installer + portable `.exe`): `npm run dist:win`
- **Linux** (`.deb` with `xz` compression): `npm run dist:linux`
- **Android** (Standalone + TV + Remote `.apk`): `gradle -p android assembleDebug` (JDK 17 + Android SDK; automated in `.github/workflows/build.yml`)

Pushing to `main` or a `v*` tag triggers `.github/workflows/build.yml` to build all platforms and publish a GitHub Release.

Only stream content you have the right to watch.
