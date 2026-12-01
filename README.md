# StreamLite v2.3

Lightweight, instant-startup torrent & Debrid streaming player for **Windows**, **Linux**, **Android**, and **Android TV** (Electron + WebTorrent + ffmpeg-static + Android libtorrent4j / Media3 ExoPlayer).

## What's New in v2.3 — "Best of both"

- **Startup bug fixed**: theme/accent/language tables were declared *after* their first use, which aborted `app.js` during startup. Themes, language switching, Kids guard, Watch Party and gamepad code now actually load.
- **Full interface translation** — English, O'zbekcha, Русский, Deutsch, Español. Everything (sidebar, rows, settings, buttons, dialogs, toasts) follows the language, not just the menu.
- **Customizable home screen** — show/hide and reorder every row (Continue watching, Watchlist, each catalog) in *Settings → Interface → Home layout*; choose the start page.
- **Rotating featured banner** with dots (top 5 titles of the first visible row).
- **Spatial D-Pad / gamepad navigation** — focus jumps to the nearest control in the direction pressed (modals and the detail page keep focus inside). Arrow keys can drive it too (always on Android TV, optional on desktop).
- **Appearance options** — compact layout, reduced animations; configurable *Up Next* countdown (15–60 s).
- **Search history** (never stores links/magnets), **download-complete notifications**, **`?` shortcuts overlay**.
- **Crash guard & diagnostics** — runtime errors are caught and logged; *Settings → Playback & App → Copy diagnostics* copies a redacted report for bug reports.
- **Build/CI** — AppImage alongside `.deb`, CodeQL scanning, a syntax + Android-sync CI check (`npm run check`), issue templates and `CONTRIBUTING.md`.

## Earlier highlights (v2.0–v2.2)

- Library, Watchlist & Release Calendar, Auto-Play Next Episode, Picture-in-Picture, Discord Rich Presence, cache limits, GitHub update checker.
- Optional Real-Debrid / TorBox integration (`⚡ RD+` / `⚡ TB+`).
- Android standalone with foreground service, Android TV Leanback UI, Chromecast/DLNA cast, in-player audio/subtitle switching.
- Themes (Dark / AMOLED / Mocha / Slate), accent colors, Kids profile, trailers, Watch Party, IPTV (M3U + EPG), Trakt & AniList sync.

## Run Locally

```bash
npm install
npm start
```

## Build

- **Windows** (NSIS installer + portable `.exe`): `npm run dist:win`
- **Linux** (`.deb` with `xz` compression + `.AppImage`): `npm run dist:linux`
- **Android** (Standalone + TV + Remote `.apk`): `gradle -p android assembleDebug` (JDK 17 + Android SDK; automated in `.github/workflows/build.yml`)
- After editing `src/renderer/*`, run `npm run sync` to mirror it into the Android bundle, and `npm run check` to verify.

Pushing to `main` or a `v*` tag triggers `.github/workflows/build.yml` to build all platforms and publish a GitHub Release.

Only stream content you have the right to watch.
