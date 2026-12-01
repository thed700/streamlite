'use strict';

// Torrentio (Stremio) public JSON stream provider — supports IMDb IDs (movie & series S:E) or title search via Cinemeta
const TRACKERS = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.tracker.cl:1337/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://exodus.desync.com:6969/announce'
];

async function resolveTarget(query) {
  const q = query.trim();
  if (/^tt\d{6,}(?::\d+:\d+)?$/i.test(q)) {
    return { type: q.includes(':') ? 'series' : 'movie', id: q };
  }
  const epMatch = /\bS(\d{1,2})E(\d{1,2})\b/i.exec(q) || /\b(\d{1,2})x(\d{1,2})\b/i.exec(q);
  const cleaned = q
    .replace(/\bS\d{1,2}E\d{1,2}\b.*/i, '')
    .replace(/\b\d{1,2}x\d{1,2}\b.*/i, '')
    .trim();
  if (!cleaned) return null;

  const order = epMatch ? ['series', 'movie'] : ['movie', 'series'];
  for (const type of order) {
    try {
      const res = await fetch(`https://v3-cinemeta.strem.io/catalog/${type}/top/search=${encodeURIComponent(cleaned)}.json`, {
        signal: AbortSignal.timeout(8000)
      });
      if (!res.ok) continue;
      const json = await res.json();
      const first = json && Array.isArray(json.metas) && json.metas[0];
      if (first && first.imdb_id) {
        const id = (type === 'series' && epMatch)
          ? `${first.imdb_id}:${Number(epMatch[1])}:${Number(epMatch[2])}`
          : first.imdb_id;
        return { type, id };
      }
    } catch { /* try next */ }
  }
  return null;
}

function parseTorrentioSize(text) {
  const m = /💾\s*([\d.]+)\s*(GB|MB|TB)/i.exec(text || '');
  if (!m) return 0;
  const n = parseFloat(m[1]);
  const u = m[2].toUpperCase();
  return Math.round(n * (u === 'TB' ? 1024 ** 4 : u === 'GB' ? 1024 ** 3 : 1024 ** 2));
}

function parseSeeds(text) {
  const m = /👤\s*(\d+)/.exec(text || '');
  return m ? Number(m[1]) : 0;
}

module.exports = {
  id: 'torrentio',
  label: 'Torrentio',
  resolveTarget,

  async search(query) {
    const target = await resolveTarget(query).catch(() => null);
    if (!target) return [];

    const url = `https://torrentio.strem.fun/sort=seeders/stream/${target.type}/${encodeURIComponent(target.id)}.json`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'StreamLite/2.0' },
      signal: AbortSignal.timeout(12000)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const streams = Array.isArray(json.streams) ? json.streams : [];

    return streams
      .filter((s) => s && s.infoHash)
      .map((s, i) => {
        const desc = `${s.name || ''} ${s.title || ''}`;
        const cleanTitle = String(s.title || s.name || 'Stream').split('\n')[0].trim();
        const hash = String(s.infoHash).toLowerCase();
        const link = `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(cleanTitle)}` +
          TRACKERS.map((t) => `&tr=${encodeURIComponent(t)}`).join('');
        return {
          id: `tio_${hash}_${i}`,
          title: cleanTitle,
          size: parseTorrentioSize(desc),
          seeders: parseSeeds(desc),
          leechers: 0,
          infoHash: hash,
          link
        };
      })
      .sort((a, b) => b.seeders - a.seeders)
      .slice(0, 60);
  }
};
