'use strict';

// EZTV API for TV Series (supports IMDb IDs like tt0944947, or falls back to Cinemeta lookup)
const MIRRORS = ['https://eztvx.to', 'https://eztv.re', 'https://eztv.wf'];

async function resolveImdbId(query) {
  if (/^tt\d{6,}$/i.test(query.trim())) return query.trim().replace(/^tt/i, '');
  const url = `https://v3-cinemeta.strem.io/catalog/series/top/search=${encodeURIComponent(query)}.json`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) return null;
  const json = await res.json();
  const first = json && Array.isArray(json.metas) && json.metas[0];
  return first && first.imdb_id ? String(first.imdb_id).replace(/^tt/i, '') : null;
}

module.exports = {
  id: 'eztv',
  label: 'EZTV (Series)',

  async search(query) {
    const imdb = await resolveImdbId(query).catch(() => null);
    if (!imdb) return [];

    let json = null;
    let lastErr = null;
    for (const base of MIRRORS) {
      try {
        const res = await fetch(`${base}/api/get-torrents?imdb_id=${encodeURIComponent(imdb)}&limit=60`, {
          headers: { Accept: 'application/json', 'User-Agent': 'StreamLite/1.2' },
          signal: AbortSignal.timeout(12000)
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        json = await res.json();
        break;
      } catch (err) {
        lastErr = err;
      }
    }
    if (!json) throw new Error(lastErr ? lastErr.message : 'EZTV unreachable');

    const list = Array.isArray(json.torrents) ? json.torrents : [];
    return list
      .filter((t) => t && t.magnet_url)
      .map((t) => ({
        id: String(t.id),
        title: t.title || t.filename || 'Episode',
        size: Number(t.size_bytes) || 0,
        seeders: Number(t.seeds) || 0,
        leechers: Number(t.peers) || 0,
        infoHash: t.hash ? String(t.hash).toLowerCase() : null,
        link: t.magnet_url
      }))
      .sort((a, b) => b.seeders - a.seeders)
      .slice(0, 60);
  }
};
