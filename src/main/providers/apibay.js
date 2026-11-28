'use strict';

const MIRRORS = [process.env.APIBAY_URL, 'https://apibay.org'].filter(Boolean);

const TRACKERS = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.tracker.cl:1337/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://open.stealth.si:80/announce',
  'udp://exodus.desync.com:6969/announce',
  'udp://tracker.openbittorrent.com:6969/announce'
];

const magnet = (hash, name) =>
  `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(name)}` +
  TRACKERS.map((t) => `&tr=${encodeURIComponent(t)}`).join('');

async function fetchJson(base, query) {
  const url = `${base}/q.php?q=${encodeURIComponent(query)}&cat=200`; // 200 = all video
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'StreamLite/1.0' },
    signal: AbortSignal.timeout(15000)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

module.exports = {
  id: 'apibay',
  label: 'apibay',

  async search(query) {
    let data = null;
    let lastError = null;
    for (const base of MIRRORS) {
      try {
        data = await fetchJson(base, query);
        break;
      } catch (err) {
        lastError = err;
      }
    }
    if (!data) throw new Error(lastError ? lastError.message : 'No mirror reachable');
    if (!Array.isArray(data)) throw new Error('Unexpected response from the source');

    return data
      .filter((r) => r && r.info_hash && !/^0+$/.test(r.info_hash) && r.id !== '0')
      .map((r) => ({
        id: String(r.id),
        title: r.name,
        size: Number(r.size) || 0,
        seeders: Number(r.seeders) || 0,
        leechers: Number(r.leechers) || 0,
        link: magnet(r.info_hash, r.name)
      }))
      .sort((a, b) => b.seeders - a.seeders)
      .slice(0, 100);
  }
};
