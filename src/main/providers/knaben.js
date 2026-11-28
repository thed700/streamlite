'use strict';

// Knaben public API: aggregates 1337x, TPB, EZTV, YTS, Nyaa, etc.
const API_URL = 'https://api.knaben.org/v1';

const TRACKERS = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.tracker.cl:1337/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://open.stealth.si:80/announce',
  'udp://exodus.desync.com:6969/announce'
];

function extractHash(magnetUrl) {
  const m = /btih:([a-fA-F0-9]{40}|[A-Z2-7]{32})/i.exec(magnetUrl || '');
  return m ? m[1].toLowerCase() : null;
}

module.exports = {
  id: 'knaben',
  label: 'Knaben (Multi)',

  async search(query) {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': 'StreamLite/1.2'
      },
      body: JSON.stringify({
        search_field: 'title',
        query,
        order_by: 'seeders',
        order_direction: 'desc',
        categories: [2000000, 3000000, 1000000],
        size: 60,
        hide_unsafe: true
      }),
      signal: AbortSignal.timeout(12000)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const hits = Array.isArray(json.hits) ? json.hits : [];

    return hits
      .filter((h) => h && (h.magnetUrl || h.hash))
      .map((h, i) => {
        const hash = (h.hash && String(h.hash).toLowerCase()) || extractHash(h.magnetUrl);
        let link = h.magnetUrl;
        if (!link && hash) {
          link = `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(h.title || 'video')}` +
            TRACKERS.map((t) => `&tr=${encodeURIComponent(t)}`).join('');
        }
        return {
          id: String(h.id || hash || i),
          title: h.title || 'Untitled',
          size: Number(h.bytes) || 0,
          seeders: Number(h.seeders) || 0,
          leechers: Number(h.peers) || 0,
          infoHash: hash,
          link
        };
      })
      .filter((x) => x.link)
      .slice(0, 60);
  }
};
