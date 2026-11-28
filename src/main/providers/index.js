'use strict';
const { parseTags } = require('../parse');

const PROVIDERS = [
  require('./yts'),
  require('./knaben'),
  require('./apibay'),
  require('./eztv'),
  require('./nyaa'),
  require('./torrentio'),
  require('./archive')
];
const registry = new Map(PROVIDERS.map((p) => [p.id, p]));

function extractHash(item) {
  if (item.infoHash) return String(item.infoHash).toLowerCase();
  const m = /btih:([a-fA-F0-9]{40}|[A-Z2-7]{32})/i.exec(item.link || '');
  return m ? m[1].toLowerCase() : null;
}

module.exports = {
  list: () => [
    { id: 'all', label: 'All Sources (Fast)' },
    ...PROVIDERS.map(({ id, label }) => ({ id, label }))
  ],

  async search(providerId, query) {
    const q = String(query || '').trim();
    if (!q) return [];

    if (!providerId || providerId === 'all') {
      const settled = await Promise.allSettled(
        PROVIDERS.map(async (p) => {
          const items = await p.search(q);
          return items.map((item) => ({
            ...item,
            provider: p.id,
            providerLabel: p.label.split(' ')[0],
            ...parseTags(item.title)
          }));
        })
      );

      const seen = new Map();
      const extra = [];
      let anySuccess = false;
      for (const r of settled) {
        if (r.status !== 'fulfilled') continue;
        anySuccess = true;
        for (const item of r.value) {
          const h = extractHash(item);
          if (!h) { extra.push(item); continue; }
          const prev = seen.get(h);
          if (!prev || (item.seeders || 0) > (prev.seeders || 0)) {
            seen.set(h, item);
          }
        }
      }
      if (!anySuccess) throw new Error('All sources timed out or failed.');
      return [...seen.values(), ...extra]
        .sort((a, b) => (b.seeders || 0) - (a.seeders || 0))
        .slice(0, 150);
    }

    const provider = registry.get(providerId);
    if (!provider) throw new Error('Unknown source.');
    const items = await provider.search(q);
    return items.map((item) => ({
      ...item,
      provider: providerId,
      providerLabel: provider.label.split(' ')[0],
      ...parseTags(item.title)
    }));
  }
};
