'use strict';
const { parseTags } = require('../parse');
const torrentio = require('./torrentio');

const PROVIDERS = [
  require('./yts'),
  require('./knaben'),
  require('./apibay'),
  require('./eztv'),
  require('./nyaa'),
  torrentio,
  require('./archive')
];
const registry = new Map(PROVIDERS.map((p) => [p.id, p]));

const TRACKERS = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.tracker.cl:1337/announce',
  'udp://tracker.torrent.eu.org:451/announce'
];

let customAddons = [];

// ---- speed: tiny result cache + "first useful answer wins" aggregation ----
const CACHE_TTL = 5 * 60 * 1000;
const cache = new Map(); // key -> { t, items }
const HARD_DEADLINE_MS = 7000;   // never wait longer than this for slow sources
const GRACE_MS = 1200;           // after the first results land, wait this long for the others

const cacheGet = (k) => {
  const e = cache.get(k);
  if (e && Date.now() - e.t < CACHE_TTL) return e.items;
  cache.delete(k);
  return null;
};
const cacheSet = (k, items) => {
  if (!items || !items.length) return;
  cache.set(k, { t: Date.now(), items });
  if (cache.size > 60) cache.delete(cache.keys().next().value);
};

function normalizeAddonBase(rawUrl) {
  const u = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(u)) return null;
  return u.replace(/\/manifest\.json$/i, '');
}

async function addCustomAddon(manifestUrl) {
  const base = normalizeAddonBase(manifestUrl);
  if (!base) throw new Error('Invalid Stremio addon URL.');
  const res = await fetch(`${base}/manifest.json`, {
    headers: { Accept: 'application/json', 'User-Agent': 'StreamLite/2.0' },
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) throw new Error(`Addon returned HTTP ${res.status}`);
  const manifest = await res.json();
  if (!manifest || !manifest.name) throw new Error('Invalid Stremio manifest.json');
  const entry = {
    id: `addon_${Buffer.from(base).toString('base64url').slice(0, 12)}`,
    name: String(manifest.name).slice(0, 40),
    baseUrl: base,
    manifestUrl: `${base}/manifest.json`
  };
  customAddons = [...customAddons.filter((a) => a.baseUrl !== base), entry];
  return entry;
}

function setCustomAddons(list) {
  customAddons = Array.isArray(list)
    ? list.filter((a) => a && a.baseUrl && a.name).map((a) => ({
        id: a.id || `addon_${Buffer.from(a.baseUrl).toString('base64url').slice(0, 12)}`,
        name: String(a.name).slice(0, 40),
        baseUrl: normalizeAddonBase(a.baseUrl) || a.baseUrl,
        manifestUrl: a.manifestUrl || `${a.baseUrl}/manifest.json`
      }))
    : [];
  return customAddons;
}

function getCustomAddons() {
  return customAddons;
}

async function searchCustomAddon(addon, query) {
  const target = await torrentio.resolveTarget(query).catch(() => null);
  if (!target) return [];
  const url = `${addon.baseUrl}/stream/${target.type}/${encodeURIComponent(target.id)}.json`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'StreamLite/2.0' },
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) return [];
  const json = await res.json();
  const streams = Array.isArray(json.streams) ? json.streams : [];
  return streams
    .filter((s) => s && (s.infoHash || s.url))
    .map((s, i) => {
      const cleanTitle = String(s.title || s.name || addon.name).split('\n')[0].trim();
      const hash = s.infoHash ? String(s.infoHash).toLowerCase() : null;
      const link = s.url || (hash
        ? `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(cleanTitle)}` +
          TRACKERS.map((t) => `&tr=${encodeURIComponent(t)}`).join('')
        : '');
      const sm = /👤\s*(\d+)/.exec(`${s.name || ''} ${s.title || ''}`);
      return {
        id: `${addon.id}_${hash || i}`,
        title: cleanTitle,
        size: 0,
        seeders: sm ? Number(sm[1]) : 1,
        leechers: 0,
        infoHash: hash,
        link,
        provider: addon.id,
        providerLabel: addon.name
      };
    })
    .filter((x) => x.link)
    .slice(0, 40);
}

function extractHash(item) {
  if (item.infoHash) return String(item.infoHash).toLowerCase();
  const m = /btih:([a-fA-F0-9]{40}|[A-Z2-7]{32})/i.exec(item.link || '');
  return m ? m[1].toLowerCase() : null;
}

module.exports = {
  addCustomAddon,
  setCustomAddons,
  getCustomAddons,

  list: () => [
    { id: 'all', label: 'All Sources (Fast)' },
    ...PROVIDERS.map(({ id, label }) => ({ id, label })),
    ...customAddons.map((a) => ({ id: a.id, label: `${a.name} (Addon)` }))
  ],

  async search(providerId, query) {
    const q = String(query || '').trim();
    if (!q) return [];

    if (!providerId || providerId === 'all') {
      const ckey = `all|${q.toLowerCase()}`;
      const hit = cacheGet(ckey);
      if (hit) return hit;
      const allTasks = [
        ...PROVIDERS.map(async (p) => {
          const items = await p.search(q);
          return items.map((item) => ({
            ...item,
            provider: p.id,
            providerLabel: p.label.split(' ')[0],
            ...parseTags(item.title)
          }));
        }),
        ...customAddons.map(async (a) => {
          const items = await searchCustomAddon(a, q);
          return items.map((item) => ({ ...item, ...parseTags(item.title) }));
        })
      ];

      // Collect results as they arrive instead of waiting for the slowest source.
      const settled = await new Promise((resolve) => {
        const out = [];
        let pending = allTasks.length;
        let graceTimer = null;
        let finished = false;
        const finish = () => {
          if (finished) return;
          finished = true;
          clearTimeout(hardTimer);
          clearTimeout(graceTimer);
          resolve(out);
        };
        const hardTimer = setTimeout(finish, HARD_DEADLINE_MS);
        for (const t of allTasks) {
          t.then(
            (value) => {
              out.push({ status: 'fulfilled', value });
              if (value && value.length && !graceTimer) graceTimer = setTimeout(finish, GRACE_MS);
            },
            (reason) => out.push({ status: 'rejected', reason })
          ).finally(() => { if (--pending === 0) finish(); });
        }
      });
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
      const merged = [...seen.values(), ...extra]
        .sort((a, b) => (b.seeders || 0) - (a.seeders || 0))
        .slice(0, 150);
      cacheSet(ckey, merged);
      return merged;
    }

    const custom = customAddons.find((a) => a.id === providerId);
    if (custom) {
      const items = await searchCustomAddon(custom, q);
      return items.map((item) => ({ ...item, ...parseTags(item.title) }));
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
