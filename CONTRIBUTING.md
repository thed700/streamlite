# Contributing to StreamLite

1. `npm install` then `npm start` to run the desktop app.
2. UI code lives in `src/renderer/` (`app.js` core, `enhance.js` extras). After editing, run `npm run sync` to mirror the files into the Android bundle.
3. Before opening a PR run `npm run check` (syntax + Android sync check).
4. New UI strings: add the English text as the source and its translation to the `TR` table in `enhance.js` (uz / ru / de / es).
5. Please only add sources and features for content people have the right to watch.
