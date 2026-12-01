'use strict';
const fs = require('fs');
const path = require('path');
const { parseTags } = require('./parse');

const VIDEO_EXT = new Set([
  '.mp4', '.m4v', '.mkv', '.webm', '.mov', '.avi', '.ts', '.m2ts', '.wmv', '.flv', '.mpg', '.mpeg'
]);

async function walkVideos(dir, out = [], depth = 0) {
  if (depth > 4 || out.length >= 250) return out;
  let entries;
  try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (out.length >= 250) break;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      await walkVideos(full, out, depth + 1);
    } else if (e.isFile() && VIDEO_EXT.has(path.extname(e.name).toLowerCase())) {
      try {
        const st = await fs.promises.stat(full);
        const parsed = parseTags(e.name);
        out.push({
          id: 'local_' + Buffer.from(full).toString('base64url').slice(-16),
          path: full,
          title: e.name.replace(/\.[^.]+$/, ''),
          size: st.size,
          mtimeMs: st.mtimeMs,
          ...parsed
        });
      } catch { /* ignore */ }
    }
  }
  return out;
}

async function scanLocalFolders(folders = []) {
  const all = [];
  for (const dir of folders) {
    if (typeof dir === 'string' && dir.trim()) {
      await walkVideos(dir.trim(), all);
    }
  }
  return all.sort((a, b) => b.mtimeMs - a.mtimeMs);
}

module.exports = { scanLocalFolders };
