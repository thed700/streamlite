'use strict';
const { parseTags } = require('../parse');

// To add a source: create a module exporting { id, label, search(query) }
// where search resolves to [{ id, title, size, seeders, leechers, link }]
// ("link" is a magnet link or a .torrent URL), then add it to this list.
// Note: "source" is reserved for the parsed release source (WEB-DL, BluRay...).
const PROVIDERS = [require('./apibay'), require('./archive')];
const registry = new Map(PROVIDERS.map((p) => [p.id, p]));

module.exports = {
  list: () => PROVIDERS.map(({ id, label }) => ({ id, label })),

  async search(providerId, query) {
    const provider = registry.get(providerId);
    if (!provider) throw new Error('Unknown source.');
    const q = query.trim();
    if (!q) return [];
    const items = await provider.search(q);
    return items.map((item) => ({ ...item, provider: providerId, ...parseTags(item.title) }));
  }
};
