# StreamLite

Lightweight torrent streaming desktop player (Electron + WebTorrent + ffmpeg), with an Android remote app.

## Features

- Search releases (apibay, Internet Archive) or **paste your own link** (magnet, `.torrent` URL or info-hash) and stream while it downloads.
- Direct play when the player supports the file; otherwise remux/transcode with bundled ffmpeg (GPU first, CPU fallback).
- Player: seek preview, ±10 s buttons, speed, volume, fullscreen, live peer/speed info while connecting.
- **Download** the video to disk (button in the player). Keep the player open until it finishes.
- **Phone access**: turn it on in the desktop app, open the link on a phone (same Wi-Fi) or paste it into the Android app.
- The temporary cache is wiped on stop and on exit.

## Run

```bash
npm install
npm start
```

## Build

- Windows: `npm run dist` (installer + portable `.exe`).
- Android: `gradle -p android assembleDebug` (needs JDK 17 + Android SDK; GitHub Actions does this for you).

Pushing to `main` or a `v*` tag runs `.github/workflows/build.yml`, which builds the Windows `.exe` files and the Android `.apk` and attaches them to a GitHub Release.

## Android app ("StreamLite Remote")

The APK is a thin player: the PC runs StreamLite and does the torrent work and conversion; the phone shows the player.

1. Install the APK (Android 10+; allow "install unknown apps").
2. On the PC: StreamLite → **Phone access** → turn on → **Copy** the link.
3. In the Android app paste the link once. It is remembered; use **Change server** to switch.

Use it on a trusted Wi-Fi (the link is plain HTTP and anyone holding it can use your StreamLite). To use it away from home, put both devices on a VPN such as Tailscale instead of opening router ports.

Only stream content you have the right to watch.
