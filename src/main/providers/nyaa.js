'use strict';

// Nyaa.si RSS provider for Anime (English-translated category 1_2)
const TRACKERS = [
  'http://nyaa.tracker.wf:7777/announce',
  'udp://open.stealth.si:80/announce',
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://exodus.desync.com:6969/announce'
];

const decodeXml = (s) =>
  String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");

const tag = (xml, name) => {
  const m = new RegExp(`<${name}[^>]*>([\\s\\S]*?)<\\/${name}>`, 'i').exec(xml);
  return m ? decodeXml(m[1].replace(/^<!\[CDATA\[|\]\]>$/g, '').trim()) : '';
};

function parseSize(str) {
  const m = /^([\d.]+)\s*(B|KiB|MiB|GiB|TiB|KB|MB|GB|TB)$/i.exec(String(str || '').trim());
  if (!m) return 0;
  const n = parseFloat(m[1]);
  const u = m[2].toUpperCase();
  const mult = u.startsWith('T') ? 1024 ** 4 : u.startsWith('G') ? 1024 ** 3 : u.startsWith('M') ? 1024 ** 2 : u.startsWith('K') ? 1024 : 1;
  return Math.round(n * mult);
}

module.exports = {
  id: 'nyaa',
  label: 'Nyaa (Anime)',

  async search(query) {
    const url = `https://nyaa.si/?page=rss&c=1_2&f=0&s=seeders&o=desc&q=${encodeURIComponent(query)}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'StreamLite/1.2' },
      signal: AbortSignal.timeout(12000)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const xml = await res.text();

    const items = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];
    return items
      .map((item, i) => {
        const title = tag(item, 'title');
        const hash = tag(item, 'nyaa:infoHash').toLowerCase();
        const seeders = Number(tag(item, 'nyaa:seeders')) || 0;
        const leechers = Number(tag(item, 'nyaa:leechers')) || 0;
        const size = parseSize(tag(item, 'nyaa:size'));
        const link = hash
          ? `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(title)}` +
            TRACKERS.map((t) => `&tr=${encodeURIComponent(t)}`).join('')
          : tag(item, 'link');
        return { id: hash || `nyaa_${i}`, title, size, seeders, leechers, infoHash: hash || null, link };
      })
      .filter((x) => x.link && x.title)
      .slice(0, 60);
  }
};
