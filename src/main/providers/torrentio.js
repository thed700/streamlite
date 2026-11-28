'use strict';

// Torrentio (Stremio) public JSON stream provider — works great with IMDb IDs or title search via Cinemeta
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
  const res = await fetch(`https://v3-cinemeta.strem.io/catalog/movie/top/search=${encodeURIComponent(q)}.json`, {
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) return null;
  const json = await res.json();
  const first = json && Array.isArray(json.metas) && json.metas[0];
  return first && first.imdb_id ? { type: 'movie', id: first.imdb_id } : null;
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

  async search(query) {
    const target = await resolveTarget(query).catch(() => null);
    if (!target) return [];

    const url = `https://torrentio.strem.fun/sort=seeders/stream/${target.type}/${encodeURIComponent(target.id)}.json`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'StreamLite/1.2' },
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
