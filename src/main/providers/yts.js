'use strict';

const MIRRORS = ['https://yts.mx', 'https://yts.lt', 'https://yts.ag'];

const TRACKERS = [
  'udp://open.demonii.com:1337/announce',
  'udp://tracker.openbittorrent.com:80',
  'udp://tracker.coppersurfer.tk:6969',
  'udp://glotorrents.pw:6969/announce',
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://p4p.arenabg.com:1337',
  'udp://tracker.leechers-paradise.org:6969'
];

const magnet = (hash, name) =>
  `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(name)}` +
  TRACKERS.map((t) => `&tr=${encodeURIComponent(t)}`).join('');

async function fetchYts(base, query) {
  const url = `${base}/api/v2/list_movies.json?query_term=${encodeURIComponent(query)}&limit=30&sort_by=seeds`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'StreamLite/1.2' },
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

module.exports = {
  id: 'yts',
  label: 'YTS (Movies)',

  async search(query) {
    let json = null;
    let lastErr = null;
    for (const base of MIRRORS) {
      try {
        json = await fetchYts(base, query);
        if (json && json.status === 'ok') break;
      } catch (err) {
        lastErr = err;
      }
    }
    if (!json || json.status !== 'ok') {
      throw new Error(lastErr ? lastErr.message : 'YTS unreachable');
    }

    const movies = (json.data && json.data.movies) || [];
    const out = [];
    for (const m of movies) {
      if (!m || !Array.isArray(m.torrents)) continue;
      for (const t of m.torrents) {
        if (!t.hash) continue;
        const name = `${m.title_long || m.title} [${t.quality || ''}] [${(t.type || 'web').toUpperCase()}] [YTS]`;
        out.push({
          id: `yts_${m.id}_${t.quality}_${t.type || ''}`,
          title: name,
          size: Number(t.size_bytes) || 0,
          seeders: Number(t.seeds) || 0,
          leechers: Number(t.peers) || 0,
          infoHash: String(t.hash).toLowerCase(),
          link: magnet(t.hash, name)
        });
      }
    }
    return out.sort((a, b) => b.seeders - a.seeders).slice(0, 80);
  }
};
