'use strict';
const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

const fmtSize = (b) => {
  if (!b) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (b >= 1024 && i < 4) { b /= 1024; i++; }
  return b.toFixed(i > 1 ? 2 : 0) + ' ' + u[i];
};
const fmtSpeed = (b) => (b ? fmtSize(b) : '0 B') + '/s';
const fmtTime = (s) => {
  if (!isFinite(s) || s < 0) s = 0;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60);
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(sec).padStart(2, '0');
};
const fmtDurShort = (s) => {
  if (!isFinite(s) || s <= 0) return '';
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
};

/* ---------- Settings & Preferences ---------- */
const PREFS_KEY = 'sl_prefs_v1';
let prefs = {
  zoom: '1',
  showHero: true,
  subSize: 'm',
  subColor: '#ffffff',
  subBg: 'soft',
  subBold: true,
  seekStep: 10,
  pauseMin: false,
  hw: localStorage.getItem('hw') || 'auto'
};
try { Object.assign(prefs, JSON.parse(localStorage.getItem(PREFS_KEY) || '{}')); } catch { /* ignore */ }

function savePrefs() {
  localStorage.setItem('hw', prefs.hw);
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  applyPrefs();
}

function applyPrefs() {
  document.documentElement.style.zoom = prefs.zoom || '1';
  const subEl = $('#subOverlay');
  subEl.classList.remove('size-s', 'size-m', 'size-l', 'bg-none', 'bg-soft', 'bg-box');
  subEl.classList.add('size-' + prefs.subSize, 'bg-' + prefs.subBg);
  subEl.style.color = prefs.subColor;
  subEl.style.fontWeight = prefs.subBold ? '700' : '500';

  const prev = $('#subPreviewText');
  if (prev) {
    prev.style.color = prefs.subColor;
    prev.style.fontWeight = prefs.subBold ? '700' : '500';
    prev.style.fontSize = prefs.subSize === 's' ? '15px' : prefs.subSize === 'l' ? '25px' : '20px';
    prev.style.background = prefs.subBg === 'none' ? 'transparent' : prefs.subBg === 'box' ? 'rgba(0,0,0,.85)' : 'rgba(0,0,0,.48)';
  }

  $('#setZoom').value = prefs.zoom;
  $('#setShowHero').checked = prefs.showHero;
  $('#setSubSize').value = prefs.subSize;
  $('#setSubColor').value = prefs.subColor;
  $('#setSubBg').value = prefs.subBg;
  $('#setSubBold').checked = prefs.subBold;
  $('#setSeekStep').value = String(prefs.seekStep);
  $('#setPauseMin').checked = prefs.pauseMin;
  $('#hw').value = prefs.hw;

  document.querySelectorAll('.cc-sz').forEach((b) => b.classList.toggle('active', b.dataset.sz === prefs.subSize));
  document.querySelectorAll('.cc-bg').forEach((b) => b.classList.toggle('active', b.dataset.bg === prefs.subBg));
}

$('#setZoom').addEventListener('change', (e) => { prefs.zoom = e.target.value; savePrefs(); });
$('#setShowHero').addEventListener('change', (e) => { prefs.showHero = e.target.checked; savePrefs(); if (currentTab !== 'search') renderCatalogView(); });
$('#setSubSize').addEventListener('change', (e) => { prefs.subSize = e.target.value; savePrefs(); });
$('#setSubColor').addEventListener('change', (e) => { prefs.subColor = e.target.value; savePrefs(); });
$('#setSubBg').addEventListener('change', (e) => { prefs.subBg = e.target.value; savePrefs(); });
$('#setSubBold').addEventListener('change', (e) => { prefs.subBold = e.target.checked; savePrefs(); });
$('#setSeekStep').addEventListener('change', (e) => { prefs.seekStep = Number(e.target.value) || 10; savePrefs(); });
$('#setPauseMin').addEventListener('change', (e) => { prefs.pauseMin = e.target.checked; savePrefs(); });
$('#hw').addEventListener('change', (e) => { prefs.hw = e.target.value; savePrefs(); });

document.querySelectorAll('.snav-btn').forEach((b) => {
  b.addEventListener('click', () => {
    document.querySelectorAll('.snav-btn').forEach((x) => x.classList.toggle('active', x === b));
    document.querySelectorAll('.ssec').forEach((s) => s.classList.toggle('hidden', s.id !== 'ssec-' + b.dataset.ssec));
  });
});

document.addEventListener('visibilitychange', () => {
  if (prefs.pauseMin && document.hidden && !v.paused && !$('#player').classList.contains('hidden')) {
    v.pause();
  }
});

/* ---------- Watch History & Continue Watching ---------- */
const HIST_KEY = 'sl_history_v1';
let watchHistory = [];
try { watchHistory = JSON.parse(localStorage.getItem(HIST_KEY) || '[]'); } catch { watchHistory = []; }

function saveHistoryList() {
  try { localStorage.setItem(HIST_KEY, JSON.stringify(watchHistory.slice(0, 40))); } catch { /* quota */ }
}

function recordHistory(meta, posSec, durSec) {
  if (!meta || !meta.name) return;
  const key = meta.id || meta.name;
  const idx = watchHistory.findIndex((h) => (h.id || h.name) === key);
  const pct = durSec > 0 ? Math.min(100, Math.round((posSec / durSec) * 100)) : 0;
  const entry = {
    id: meta.id || '',
    type: meta.type || 'movie',
    name: meta.name,
    poster: meta.poster || '',
    background: meta.background || meta.poster || '',
    year: meta.year || '',
    rating: meta.rating || '',
    description: meta.description || '',
    season: meta.season || null,
    episode: meta.episode || null,
    position: Math.floor(posSec || 0),
    duration: Math.floor(durSec || 0),
    progressPct: pct,
    lastLink: meta.lastLink || '',
    updatedAt: Date.now()
  };
  if (idx >= 0) watchHistory.splice(idx, 1);
  watchHistory.unshift(entry);
  saveHistoryList();
}

function makePosterCard(it, isContinue) {
  const card = el('button', 'poster-card');
  card.type = 'button';
  const wrap = el('div', 'poster-wrap');
  const img = el('img', 'poster-img');
  img.loading = 'lazy';
  img.decoding = 'async';
  img.alt = it.name;
  img.src = it.poster || '';
  wrap.append(img);
  if (isContinue) {
    const playCircle = el('div', 'cw-play');
    playCircle.innerHTML = '<svg class="i"><use href="#i-play"/></svg>';
    wrap.append(playCircle);
    const bar = el('div', 'cw-bar');
    const fill = el('div', 'cw-fill');
    fill.style.width = Math.max(4, it.progressPct || 10) + '%';
    bar.append(fill);
    wrap.append(bar);
  }
  const t = el('div', 'poster-title', it.name);
  const subText = isContinue
    ? [it.season ? `S${it.season}E${it.episode}` : '', it.position ? fmtTime(it.position) : ''].filter(Boolean).join(' • ')
    : [it.year, it.rating ? '★ ' + it.rating : ''].filter(Boolean).join(' • ');
  card.append(wrap, t, el('div', 'poster-sub', subText));
  card.addEventListener('click', () => openDetail(it));
  return card;
}

function renderHistoryView() {
  const grid = $('#historyGrid');
  grid.replaceChildren();
  $('#historyEmpty').classList.toggle('hidden', watchHistory.length > 0);
  watchHistory.forEach((h) => grid.append(makePosterCard(h, true)));
}

$('#clearHistoryBtn').addEventListener('click', () => {
  watchHistory = [];
  saveHistoryList();
  renderHistoryView();
  if (currentTab === 'home') renderCatalogView();
});

/* ---------- Navigation ---------- */
let currentTab = 'home';
function switchTab(tab) {
  currentTab = tab;
  $('#detailPage').classList.add('hidden');
  document.querySelectorAll('.nav-btn[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  $('#tabDiscover').classList.toggle('hidden', !['home', 'movies', 'series'].includes(tab));
  $('#tabSeeAll').classList.add('hidden');
  $('#tabHistory').classList.toggle('hidden', tab !== 'history');
  $('#tabSearch').classList.toggle('hidden', tab !== 'search');
  $('#tabSettings').classList.toggle('hidden', tab !== 'settings');
  if (['home', 'movies', 'series'].includes(tab)) renderCatalogView();
  if (tab === 'history') renderHistoryView();
}
document.querySelectorAll('.nav-btn[data-tab]').forEach((b) => {
  b.addEventListener('click', () => switchTab(b.dataset.tab));
});

/* ---------- Rich Long Catalog Rows (Movies, Series, Anime, Cartoons, Horror, Action, Sci-Fi, Thriller, Comedy) ---------- */
const CATALOG_DEFS = [
  { id: 'pop_movies', type: 'movie', title: 'Popular - Movies', url: 'https://v3-cinemeta.strem.io/catalog/movie/top.json' },
  { id: 'pop_series', type: 'series', title: 'Popular - Series', url: 'https://v3-cinemeta.strem.io/catalog/series/top.json' },
  { id: 'anime_series', type: 'series', title: 'Anime & Animated Series', url: 'https://v3-cinemeta.strem.io/catalog/series/top/genre=Animation.json' },
  { id: 'cartoons', type: 'movie', title: 'Cartoons & Animation (Multfilm)', url: 'https://v3-cinemeta.strem.io/catalog/movie/top/genre=Animation.json' },
  { id: 'horror', type: 'movie', title: 'Horror', url: 'https://v3-cinemeta.strem.io/catalog/movie/top/genre=Horror.json' },
  { id: 'action', type: 'movie', title: 'Action & Adventure', url: 'https://v3-cinemeta.strem.io/catalog/movie/top/genre=Action.json' },
  { id: 'scifi', type: 'movie', title: 'Sci-Fi & Fantasy', url: 'https://v3-cinemeta.strem.io/catalog/movie/top/genre=Sci-Fi.json' },
  { id: 'thriller', type: 'movie', title: 'Thriller & Mystery', url: 'https://v3-cinemeta.strem.io/catalog/movie/top/genre=Thriller.json' },
  { id: 'comedy', type: 'movie', title: 'Comedy', url: 'https://v3-cinemeta.strem.io/catalog/movie/top/genre=Comedy.json' },
  { id: 'top_series', type: 'series', title: 'Top Rated - Series', url: 'https://v3-cinemeta.strem.io/catalog/series/imdbRating.json' }
];
const catalogData = {};

async function loadCatalog(def) {
  const cacheKey = 'cat_v2_' + def.id;
  try {
    const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
    if (cached && Date.now() - cached.ts < 3600 * 1000 && Array.isArray(cached.items)) {
      catalogData[def.id] = cached.items;
      return;
    }
  } catch { /* ignore */ }
  try {
    const res = await fetch(def.url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return;
    const json = await res.json();
    const items = (json.metas || []).slice(0, 45).map((m) => ({
      id: m.imdb_id || m.id,
      type: def.type,
      name: m.name,
      year: m.releaseInfo || '',
      rating: m.imdbRating || '',
      poster: m.poster || '',
      background: m.background || m.poster || '',
      logo: m.logo || '',
      runtime: m.runtime || '',
      genres: m.genres || [],
      cast: m.cast || [],
      director: m.director || [],
      description: m.description || ''
    }));
    catalogData[def.id] = items;
    try { localStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), items })); } catch { /* quota */ }
  } catch { /* offline */ }
}

function openSeeAll(title, items, isContinue) {
  $('#tabDiscover').classList.add('hidden');
  $('#tabSeeAll').classList.remove('hidden');
  $('#seeAllTitle').textContent = title;
  const grid = $('#seeAllGrid');
  grid.replaceChildren();
  items.forEach((it) => grid.append(makePosterCard(it, isContinue)));
}
$('#seeAllBack').addEventListener('click', () => {
  $('#tabSeeAll').classList.add('hidden');
  $('#tabDiscover').classList.remove('hidden');
});

function renderCatalogView() {
  const defs = CATALOG_DEFS.filter((d) =>
    currentTab === 'home' ? true : currentTab === 'movies' ? d.type === 'movie' : d.type === 'series'
  );
  const firstList = catalogData[defs[0].id] || [];
  const heroItem = firstList[0];
  const hero = $('#heroBanner');
  if (prefs.showHero && heroItem) {
    hero.style.backgroundImage = `url("${heroItem.background || heroItem.poster}")`;
    $('#heroTitle').textContent = heroItem.name;
    $('#heroMeta').textContent = [heroItem.year, heroItem.rating ? '★ ' + heroItem.rating : ''].filter(Boolean).join('  •  ');
    $('#heroDesc').textContent = heroItem.description || 'Choose your preferred quality, language, and subtitles.';
    $('#heroInfoBtn').onclick = () => openDetail(heroItem);
    hero.classList.remove('hidden');
  } else {
    hero.classList.add('hidden');
  }

  const wrap = $('#catalogRows');
  wrap.replaceChildren();

  // Continue Watching row at top of Home
  if (currentTab === 'home' && watchHistory.length) {
    const sec = el('section', 'cat-section');
    const head = el('div', 'cat-head');
    head.append(el('h2', null, 'Continue watching'));
    const see = el('button', 'seeall-btn', 'See All >');
    see.type = 'button';
    see.addEventListener('click', () => switchTab('history'));
    head.append(see);
    const row = el('div', 'cat-row');
    watchHistory.slice(0, 20).forEach((h) => row.append(makePosterCard(h, true)));
    sec.append(head, row);
    wrap.append(sec);
  }

  defs.forEach((def) => {
    const items = catalogData[def.id];
    if (!items || !items.length) return;
    const sec = el('section', 'cat-section');
    const head = el('div', 'cat-head');
    head.append(el('h2', null, def.title));
    const see = el('button', 'seeall-btn', 'See All >');
    see.type = 'button';
    see.addEventListener('click', () => openSeeAll(def.title, items, false));
    head.append(see);
    const row = el('div', 'cat-row');
    items.forEach((it) => row.append(makePosterCard(it, false)));
    sec.append(head, row);
    wrap.append(sec);
  });
}

setTimeout(async () => {
  await Promise.allSettled(CATALOG_DEFS.map(loadCatalog));
  if (['home', 'movies', 'series'].includes(currentTab)) renderCatalogView();
}, 30);

/* ---------- Full-Bleed Stremio-Style Detail Page & Series Picker ---------- */
let detailItem = null;
let detailStreamsRaw = [];
let seriesEpisodes = [];
let selectedSeason = 1;
let selectedEpisode = 1;

function renderDetailMeta(it) {
  $('#detailBg').style.backgroundImage = `url("${it.background || it.poster || ''}")`;
  const logoEl = $('#detailLogo');
  if (it.logo) {
    logoEl.src = it.logo;
    logoEl.classList.remove('hidden');
    $('#detailTitle').classList.add('hidden');
  } else {
    logoEl.classList.add('hidden');
    $('#detailTitle').textContent = it.name;
    $('#detailTitle').classList.remove('hidden');
  }

  const metaBox = $('#detailMeta');
  metaBox.replaceChildren();
  if (it.year) metaBox.append(el('span', null, it.year));
  if (it.runtime) metaBox.append(el('span', null, it.runtime));
  if (it.rating) {
    const r = el('span', null, it.rating + ' ');
    r.append(el('span', 'imdb-badge', 'IMDb'));
    metaBox.append(r);
  }
  $('#detailDesc').textContent = it.description || '';

  const facts = $('#detailFacts');
  facts.replaceChildren();
  const addFact = (label, arr) => {
    if (!Array.isArray(arr) || !arr.length) return;
    const row = el('div', 'fact-row');
    row.append(el('span', 'fact-lbl', label));
    arr.slice(0, 4).forEach((v) => row.append(el('span', 'fact-chip', v)));
    facts.append(row);
  };
  addFact('Genres', it.genres);
  addFact('Cast', it.cast);
  addFact('Directors', it.director);
}

function renderSeriesPicker() {
  const picker = $('#seriesPicker');
  if (!detailItem || detailItem.type !== 'series') {
    picker.classList.add('hidden');
    return;
  }
  picker.classList.remove('hidden');

  const bySeason = new Map();
  seriesEpisodes.forEach((ep) => {
    const s = Number(ep.season) || 1;
    if (s === 0) return; // skip specials unless needed
    if (!bySeason.has(s)) bySeason.set(s, []);
    bySeason.get(s).push(ep);
  });

  const pills = $('#seasonPills');
  pills.replaceChildren();
  const listBox = $('#episodeList');
  listBox.replaceChildren();

  if (!bySeason.size) {
    // Fallback if Cinemeta has no episode list yet
    const sNums = [1, 2, 3, 4, 5];
    sNums.forEach((s) => {
      const b = el('button', 'season-pill' + (selectedSeason === s ? ' active' : ''), 'S' + s);
      b.type = 'button';
      b.addEventListener('click', () => { selectedSeason = s; selectedEpisode = 1; renderSeriesPicker(); fetchDetailStreams(); });
      pills.append(b);
    });
    $('#epCountBadge').textContent = 'Select episode';
    for (let e = 1; e <= 12; e++) {
      const row = el('button', 'ep-row' + (selectedEpisode === e ? ' active' : ''));
      row.type = 'button';
      row.append(el('span', 'ep-num', `S${selectedSeason}E${e}`), el('span', 'ep-name', `Episode ${e}`));
      row.addEventListener('click', () => { selectedEpisode = e; renderSeriesPicker(); fetchDetailStreams(); });
      listBox.append(row);
    }
    return;
  }

  const seasons = [...bySeason.keys()].sort((a, b) => a - b);
  if (!bySeason.has(selectedSeason)) selectedSeason = seasons[0];
  seasons.forEach((s) => {
    const eps = bySeason.get(s);
    const b = el('button', 'season-pill' + (selectedSeason === s ? ' active' : ''), `Season ${s}`);
    b.type = 'button';
    b.addEventListener('click', () => {
      selectedSeason = s;
      selectedEpisode = eps[0] ? Number(eps[0].episode) || 1 : 1;
      renderSeriesPicker();
      fetchDetailStreams();
    });
    pills.append(b);
  });

  const activeEps = (bySeason.get(selectedSeason) || []).sort((a, b) => (a.episode || 0) - (b.episode || 0));
  $('#epCountBadge').textContent = `${seasons.length} Seasons • ${activeEps.length} Episodes`;
  activeEps.forEach((ep) => {
    const eNum = Number(ep.episode) || 1;
    const row = el('button', 'ep-row' + (selectedEpisode === eNum ? ' active' : ''));
    row.type = 'button';
    row.append(
      el('span', 'ep-num', `E${String(eNum).padStart(2, '0')}`),
      el('span', 'ep-name', ep.name || ep.title || `Episode ${eNum}`)
    );
    row.addEventListener('click', () => {
      selectedEpisode = eNum;
      renderSeriesPicker();
      fetchDetailStreams();
    });
    listBox.append(row);
  });
}

async function openDetail(item) {
  detailItem = { ...item };
  detailStreamsRaw = [];
  seriesEpisodes = [];
  selectedSeason = item.season || 1;
  selectedEpisode = item.episode || 1;
  renderDetailMeta(detailItem);
  renderSeriesPicker();
  $('#detailStreams').replaceChildren();
  $('#detailPage').classList.remove('hidden');

  if (item.id && /^tt\d+/.test(item.id)) {
    try {
      const r = await fetch(`https://v3-cinemeta.strem.io/meta/${item.type}/${item.id}.json`, { signal: AbortSignal.timeout(6000) });
      if (r.ok) {
        const j = await r.json();
        if (j && j.meta && detailItem && detailItem.id === item.id) {
          const m = j.meta;
          detailItem = {
            ...detailItem,
            background: m.background || detailItem.background,
            logo: m.logo || detailItem.logo,
            runtime: m.runtime || detailItem.runtime,
            genres: m.genres || detailItem.genres,
            cast: m.cast || detailItem.cast,
            director: m.director || detailItem.director,
            description: m.description || detailItem.description
          };
          seriesEpisodes = Array.isArray(m.videos) ? m.videos : [];
          renderDetailMeta(detailItem);
          renderSeriesPicker();
        }
      }
    } catch { /* ignore */ }
  }

  await fetchDetailStreams();
}

function renderDetailStreams() {
  const filter = $('#detailSourceFilter').value || 'all';
  const list = detailStreamsRaw.filter((x) => filter === 'all' || (x.providerLabel || '').toLowerCase() === filter);
  const ul = $('#detailStreams');
  ul.replaceChildren();
  if (!list.length) {
    $('#detailStatus').textContent = 'No streams found';
    return;
  }
  $('#detailStatus').textContent = `${list.length} streams`;
  list.slice(0, 45).forEach((it) => {
    const btn = el('button', 'stream-card');
    btn.type = 'button';
    const info = el('div', 'stream-info');
    const qLabel = [it.providerLabel || 'Stream', it.quality && it.quality !== 'Unknown' ? it.quality : '', it.hdr || ''].filter(Boolean).join(' • ');
    info.append(el('div', 'stream-head', qLabel));
    info.append(el('div', 'stream-sub', it.title));
    const meta = el('div', 'stream-meta');
    if (it.seeders != null) meta.append(el('span', null, `👤 ${it.seeders}`));
    if (it.size) meta.append(el('span', null, `💾 ${fmtSize(it.size)}`));
    if (it.codec) meta.append(el('span', null, it.codec));
    const langs = Array.isArray(it.languages) && it.languages.length ? it.languages : ['EN'];
    meta.append(el('span', 'lang-badge', '🌐 ' + langs.join(' / ')));
    info.append(meta);

    const playIco = el('div', 'stream-play');
    playIco.innerHTML = '<svg class="i" style="width:16px;height:16px"><use href="#i-play"/></svg>';
    btn.append(info, playIco);
    btn.addEventListener('click', () => {
      $('#detailPage').classList.add('hidden');
      const playMeta = {
        ...detailItem,
        season: detailItem.type === 'series' ? selectedSeason : null,
        episode: detailItem.type === 'series' ? selectedEpisode : null,
        lastLink: it.link
      };
      const title = detailItem.type === 'series'
        ? `${detailItem.name} • S${String(selectedSeason).padStart(2, '0')}E${String(selectedEpisode).padStart(2, '0')}`
        : detailItem.name;
      play(it, title, playMeta);
    });
    ul.append(btn);
  });
}

async function fetchDetailStreams() {
  if (!detailItem) return;
  const query = detailItem.type === 'series'
    ? `${detailItem.name} S${String(selectedSeason).padStart(2, '0')}E${String(selectedEpisode).padStart(2, '0')}`
    : detailItem.name;
  $('#detailStatus').textContent = `Searching…`;
  $('#detailStreams').replaceChildren();

  const r = await api.search('all', query);
  if (!r.ok) { $('#detailStatus').textContent = 'Search failed'; return; }
  detailStreamsRaw = r.data.filter((x) => x.seeders == null || x.seeders >= 1);
  if (!detailStreamsRaw.length) {
    $('#detailStatus').textContent = 'No active streams found';
    return;
  }

  const sel = $('#detailSourceFilter');
  const sources = [...new Set(detailStreamsRaw.map((x) => x.providerLabel).filter(Boolean))];
  sel.replaceChildren();
  const allOpt = el('option', null, `All (${detailStreamsRaw.length})`);
  allOpt.value = 'all';
  sel.append(allOpt);
  sources.forEach((s) => {
    const o = el('option', null, s);
    o.value = s.toLowerCase();
    sel.append(o);
  });

  renderDetailStreams();
}

$('#detailSourceFilter').addEventListener('change', renderDetailStreams);
$('#detailClose').addEventListener('click', () => $('#detailPage').classList.add('hidden'));

/* ---------- Torrent Search & Filters ---------- */
const QUALITIES = ['all', '2160p', '1080p', '720p', '480p'];
const RANK = { '2160p': 4, '1080p': 3, '720p': 2, '576p': 1, '480p': 1 };
let results = [];
let qualityFilter = 'all';
let searchToken = 0;
let hasSearched = false;

(async () => {
  const r = await api.providers();
  if (r.ok) r.data.forEach((p) => { const o = el('option', null, p.label); o.value = p.id; $('#provider').append(o); });
})();

QUALITIES.forEach((q) => {
  const b = el('button', 'chip', q === 'all' ? 'All' : q);
  b.type = 'button';
  b.setAttribute('aria-pressed', String(q === qualityFilter));
  b.addEventListener('click', () => {
    qualityFilter = q;
    document.querySelectorAll('.chip').forEach((c, i) => c.setAttribute('aria-pressed', String(QUALITIES[i] === q)));
    render();
  });
  $('#qualityChips').append(b);
});
$('#minSeeds').addEventListener('change', () => render());
$('#sort').addEventListener('change', () => render());

function setNotice(text, isError) {
  const n = $('#notice');
  n.textContent = text;
  n.classList.toggle('error', !!isError);
  n.classList.toggle('hidden', !text);
}

$('#searchForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = $('#q').value.trim();
  if (!q) return;
  const direct = parseLink(q);
  if (direct) {
    $('#q').value = '';
    play({ title: titleFromLink(direct), link: direct });
    return;
  }
  switchTab('search');
  const token = ++searchToken;
  results = [];
  hasSearched = false;
  render(true);
  setNotice('Searching across sources…');
  const r = await api.search($('#provider').value || 'all', q);
  if (token !== searchToken) return;
  if (!r.ok) { setNotice('Search failed: ' + r.error, true); return; }
  results = r.data;
  hasSearched = true;
  render();
});

function render(skipNotice) {
  const min = Number($('#minSeeds').value);
  const sort = $('#sort').value;
  const list = results
    .filter((r) => (qualityFilter === 'all' || r.quality === qualityFilter) && (r.seeders == null || r.seeders >= min))
    .sort((a, b) =>
      sort === 'size' ? b.size - a.size :
      sort === 'quality' ? (RANK[b.quality] || 0) - (RANK[a.quality] || 0) || (b.seeders || 0) - (a.seeders || 0) :
      (b.seeders || 0) - (a.seeders || 0));

  const ul = $('#results');
  ul.replaceChildren();
  if (!skipNotice && hasSearched) {
    if (!results.length) setNotice('No releases found. Try different keywords or another source.');
    else if (!list.length) setNotice('No releases match these filters. Lower minimum seeders or change quality.');
    else setNotice(list.length + ' releases found');
  }

  list.forEach((it) => {
    const li = el('li', 'row item');
    const main = el('div');
    const title = el('div', 'title', it.title);
    title.title = it.title;
    const tags = el('div', 'tags');
    if (it.providerLabel) tags.append(el('span', 'tag src', it.providerLabel));
    const langs = Array.isArray(it.languages) && it.languages.length ? it.languages : ['EN'];
    tags.append(el('span', 'tag src', '🌐 ' + langs.join('/')));
    [it.quality, it.source, it.codec, it.hdr].filter((t) => t && t !== 'Unknown').forEach((t) => tags.append(el('span', 'tag' + (t === it.quality ? ' q' : ''), t)));
    main.append(title, tags);

    const seeds = el('div', 'seeds');
    if (it.seeders == null) seeds.textContent = '—';
    else { seeds.append(el('b', null, String(it.seeders)), document.createTextNode(' / ' + (it.leechers || 0))); }

    const btn = el('button', 'primary', 'Stream');
    btn.addEventListener('click', () => play(it));
    li.append(main, el('div', 'size', fmtSize(it.size)), seeds, btn);
    ul.append(li);
  });
}

/* ---------- Links ---------- */
function parseLink(raw) {
  const s = String(raw || '').trim();
  if (/^[0-9a-f]{40}$/i.test(s) || /^[A-Z2-7]{32}$/i.test(s)) return 'magnet:?xt=urn:btih:' + s;
  if (/^magnet:\?/i.test(s) && /[?&]xt=urn:btih:/i.test(s)) return s;
  if (/^https?:\/\/\S+\.torrent(\?.*)?$/i.test(s)) return s;
  return null;
}

function titleFromLink(link) {
  try {
    if (/^magnet:/i.test(link)) {
      const dn = new URLSearchParams(link.slice(link.indexOf('?') + 1)).get('dn');
      if (dn) return dn;
    } else {
      const last = decodeURIComponent(new URL(link).pathname.split('/').filter(Boolean).pop() || '');
      if (last) return last.replace(/\.torrent$/i, '');
    }
  } catch { /* fall through */ }
  return 'Custom link';
}

$('#linkForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const raw = $('#linkInput').value.trim();
  const link = parseLink(raw) || (/^https?:\/\/\S+$/i.test(raw) ? raw : null);
  if (!link) { setNotice('That does not look like a magnet link, .torrent URL, or info-hash.', true); return; }
  $('#linkInput').value = '';
  play({ title: titleFromLink(link), link });
});

/* ---------- Toast ---------- */
let toastTimer = null;
function toast(text, ms = 4500) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
}

/* ---------- Phone access / Android bridge ---------- */
function renderRemote(info) {
  $('#remoteOn').checked = info.enabled;
  $('#remoteBody').classList.toggle('hidden', !info.enabled);
  const box = $('#remoteLinks');
  box.replaceChildren();
  if (!info.links.length) box.append(el('p', 'muted', 'No network connection found. Connect this PC to Wi-Fi or Ethernet.'));
  info.links.forEach((link) => {
    const row = el('div', 'linkrow');
    const inp = el('input');
    inp.type = 'text';
    inp.readOnly = true;
    inp.value = link;
    inp.addEventListener('focus', () => inp.select());
    const btn = el('button', 'primary', 'Copy');
    btn.type = 'button';
    btn.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(link); } catch { inp.select(); document.execCommand('copy'); }
      btn.textContent = 'Copied';
      setTimeout(() => { btn.textContent = 'Copy'; }, 1500);
    });
    row.append(inp, btn);
    box.append(row);
  });
}

function showRemoteError(text) {
  $('#remoteErr').textContent = text || '';
  $('#remoteErr').classList.toggle('hidden', !text);
}

if (api.isDesktop) {
  $('#phoneBtn').classList.remove('hidden');
  $('#phoneBtn').addEventListener('click', async () => {
    showRemoteError('');
    const r = await api.remoteInfo();
    if (r.ok) renderRemote(r.data); else showRemoteError(r.error);
    $('#phoneDlg').showModal();
  });
  $('#phoneClose').addEventListener('click', () => $('#phoneDlg').close());
  $('#remoteOn').addEventListener('change', async (e) => {
    showRemoteError('');
    const r = await api.remoteSet(e.target.checked);
    if (r.ok) renderRemote(r.data);
    else { e.target.checked = false; showRemoteError(r.error); }
  });
}

if (window.StreamLiteAndroid || window.StreamLiteNative) {
  $('#changeServer').classList.remove('hidden');
  $('#changeServer').addEventListener('click', () => {
    if (window.StreamLiteAndroid) window.StreamLiteAndroid.changeServer();
    else if (window.StreamLiteNative) window.StreamLiteNative.changeServer();
  });
}

/* ---------- Captions & Subtitles Engine (with Duration & Line Count) ---------- */
let subTracks = [];
let activeSubId = 'off';
let activeCues = [];
let subOffset = 0;

function parseVttTime(s) {
  const p = String(s || '').trim().replace(',', '.').split(':');
  if (p.length === 3) return Number(p[0]) * 3600 + Number(p[1]) * 60 + parseFloat(p[2]);
  if (p.length === 2) return Number(p[0]) * 60 + parseFloat(p[1]);
  return 0;
}

function parseVttCues(vttText) {
  const lines = String(vttText || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const cues = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i].trim();
    if (line.includes('-->')) {
      const [a, b] = line.split('-->');
      const start = parseVttTime(a);
      const end = parseVttTime((b || '').trim().split(/\s+/)[0]);
      i++;
      const textLines = [];
      while (i < lines.length && lines[i].trim() !== '') {
        textLines.push(lines[i].replace(/<[^>]+>/g, ''));
        i++;
      }
      if (!isNaN(start) && !isNaN(end) && textLines.length) cues.push({ start, end, text: textLines.join('\n') });
    }
    i++;
  }
  return cues;
}

function srtToVttClient(srt) {
  return 'WEBVTT\n\n' + String(srt || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
}

function renderSubtitleOverlay() {
  const box = $('#subOverlay');
  if (!activeCues.length || activeSubId === 'off') { box.classList.add('hidden'); return; }
  const t = position() + subOffset;
  const hit = activeCues.filter((c) => t >= c.start && t <= c.end);
  if (!hit.length) box.classList.add('hidden');
  else { box.textContent = hit.map((c) => c.text).join('\n'); box.classList.remove('hidden'); }
}

function renderCcTracks() {
  const box = $('#ccTracks');
  box.replaceChildren();
  const makeBtn = (id, label, durInfo) => {
    const b = el('button', 'cc-track' + (activeSubId === id ? ' active' : ''));
    b.type = 'button';
    b.append(el('span', null, label));
    if (durInfo) b.append(el('span', 'cc-dur', durInfo));
    b.addEventListener('click', () => selectSubtitle(id));
    box.append(b);
  };
  makeBtn('off', 'Off', '');
  subTracks.forEach((tr) => makeBtn(tr.id, tr.label, tr.durInfo || ''));
  $('#ccBtn').classList.toggle('active', activeSubId !== 'off');
}

async function selectSubtitle(id) {
  activeSubId = id;
  activeCues = [];
  renderCcTracks();
  if (id === 'off') { renderSubtitleOverlay(); return; }
  const tr = subTracks.find((x) => x.id === id);
  if (!tr) return;
  try {
    let vtt = tr.vttText;
    if (!vtt && tr.url) {
      toast('Loading subtitle…', 2000);
      const res = await fetch(tr.url);
      vtt = await res.text();
      tr.vttText = vtt;
    }
    if (vtt) {
      activeCues = parseVttCues(vtt);
      if (activeCues.length) {
        const lastEnd = activeCues[activeCues.length - 1].end;
        tr.durInfo = `${fmtDurShort(lastEnd)} • ${activeCues.length} lines`;
        renderCcTracks();
      }
    }
    renderSubtitleOverlay();
  } catch {
    toast('Could not load subtitle track.');
  }
}

$('#ccBtn').addEventListener('click', () => $('#ccMenu').classList.toggle('hidden'));
$('#ccClose').addEventListener('click', () => $('#ccMenu').classList.add('hidden'));
function shiftSubOffset(delta) {
  subOffset = Number((subOffset + delta).toFixed(1));
  $('#ccSyncVal').textContent = (subOffset > 0 ? '+' : '') + subOffset.toFixed(1) + 's';
  renderSubtitleOverlay();
}
$('#ccSyncMinus').addEventListener('click', () => shiftSubOffset(-0.5));
$('#ccSyncPlus').addEventListener('click', () => shiftSubOffset(0.5));

document.querySelectorAll('.cc-sz').forEach((b) => {
  b.addEventListener('click', () => { prefs.subSize = b.dataset.sz; savePrefs(); });
});
document.querySelectorAll('.cc-bg').forEach((b) => {
  b.addEventListener('click', () => { prefs.subBg = b.dataset.bg; savePrefs(); });
});

$('#ccFile').addEventListener('change', async (e) => {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  const raw = await f.text();
  const vtt = /\.vtt$/i.test(f.name) ? raw : srtToVttClient(raw);
  const id = 'local_' + Date.now();
  subTracks.push({ id, label: f.name, vttText: vtt });
  selectSubtitle(id);
  e.target.value = '';
});

$('#ccOnlineBtn').addEventListener('click', async () => {
  const listEl = $('#ccOnlineList');
  listEl.classList.remove('hidden');
  listEl.textContent = 'Searching online subtitles…';
  const query = (S && S.searchTitle) || $('#nowTitle').textContent;
  const r = await api.searchSubtitles(query);
  listEl.replaceChildren();
  if (!r.ok || !r.data.length) { listEl.append(el('p', 'muted small', 'No online subtitles found.')); return; }
  r.data.slice(0, 15).forEach((sub) => {
    const b = el('button', 'cc-track', sub.label);
    b.type = 'button';
    b.addEventListener('click', async () => {
      toast('Downloading subtitle…', 2000);
      const fr = await api.fetchSubtitle(sub.url);
      if (!fr.ok) { toast('Failed to download subtitle.'); return; }
      const id = 'onl_' + Date.now();
      subTracks.push({ id, label: sub.label, vttText: fr.data });
      listEl.classList.add('hidden');
      selectSubtitle(id);
    });
    listEl.append(b);
  });
});

/* ---------- Player ---------- */
const v = $('#video');
const stage = $('#stage');
let S = null;
let currentPlayMeta = null;
let playToken = 0;
let dragging = false;
let lastStats = null;
let idleTimer = null;
let connectStart = 0;
let lastHistSave = 0;

const showView = (name) => {
  $('#browse').classList.toggle('hidden', name !== 'browse');
  $('#player').classList.toggle('hidden', name !== 'player');
};
const setIcon = (btn, id) => btn.querySelector('use').setAttribute('href', '#i-' + id);

function overlayVisible() {
  const o = $('#overlay');
  return !o.classList.contains('hidden') && !o.classList.contains('error');
}

function setOverlay(text, isError) {
  const o = $('#overlay');
  o.classList.toggle('hidden', text == null);
  o.classList.toggle('error', !!isError);
  if (text != null) $('#overlayText').textContent = text;
  if (text == null || isError) $('#overlayDetail').textContent = '';
}

function updateOverlayDetail() {
  if (!overlayVisible() || S) return;
  const secs = Math.max(0, Math.round((Date.now() - connectStart) / 1000));
  const parts = [];
  if (lastStats) {
    parts.push(lastStats.peers + (lastStats.peers === 1 ? ' peer' : ' peers'));
    parts.push('↓ ' + fmtSpeed(lastStats.downSpeed));
    if (lastStats.downloaded) parts.push(fmtSize(lastStats.downloaded) + ' fetched');
  }
  parts.push(secs + ' s');
  $('#overlayDetail').textContent = parts.join('  ·  ');
}

async function play(item, friendlyTitle, playMeta) {
  const token = ++playToken;
  S = null;
  currentPlayMeta = playMeta || { name: friendlyTitle || item.title, lastLink: item.link };
  lastStats = null;
  subTracks = [];
  activeSubId = 'off';
  activeCues = [];
  subOffset = 0;
  $('#ccSyncVal').textContent = '0.0s';
  $('#ccMenu').classList.add('hidden');
  $('#ccOnlineList').classList.add('hidden');
  $('#subOverlay').classList.add('hidden');
  connectStart = Date.now();
  showView('player');
  $('#nowTitle').textContent = friendlyTitle || item.title;
  $('#modeBadge').classList.add('hidden');
  $('#vlcBtn').classList.add('hidden');
  $('#audioSel').classList.add('hidden');
  $('#statsBox').classList.add('hidden');
  $('#seek').disabled = true;
  updateUi();
  setOverlay('Connecting to peers…');
  updateOverlayDetail();

  recordHistory(currentPlayMeta, currentPlayMeta.position || 0, currentPlayMeta.duration || 0);

  const r = await api.start({ source: item.link, hw: prefs.hw });
  if (token !== playToken) return;
  if (!r.ok) { setOverlay(r.error, true); return; }

  S = {
    ...r.data,
    searchTitle: friendlyTitle || item.title,
    streamQuality: r.data.resolution || (item.quality && item.quality !== 'Unknown' ? item.quality : ''),
    offset: 0,
    audioIndex: 0,
    mode: r.data.directUrl ? 'direct' : 'stream'
  };

  subTracks = Array.isArray(S.subtitles) ? [...S.subtitles] : [];
  renderCcTracks();
  if (subTracks.length) selectSubtitle(subTracks[0].id);

  const aSel = $('#audioSel');
  aSel.replaceChildren();
  if (Array.isArray(S.audioTracks) && S.audioTracks.length > 1) {
    S.audioTracks.forEach((a) => {
      const o = el('option', null, `Audio: ${a.lang} (${a.codec})`);
      o.value = String(a.index);
      aSel.append(o);
    });
    aSel.classList.remove('hidden');
  }

  if ((api.isDesktop || api.isAndroidStandalone) && S.fileUrl) {
    $('#vlcBtn').classList.remove('hidden');
  }

  if (api.isAndroidStandalone && window.StreamLiteNative && window.StreamLiteNative.playNative && S.fileUrl) {
    setOverlay(null);
    window.StreamLiteNative.playNative(JSON.stringify({
      url: S.fileUrl,
      title: $('#nowTitle').textContent,
      quality: S.streamQuality || '',
      subtitles: subTracks
    }));
    return;
  }

  showBadge();
  load(0);
}

$('#audioSel').addEventListener('change', () => {
  if (!S) return;
  S.audioIndex = Number($('#audioSel').value) || 0;
  S.mode = 'stream';
  load(position());
});

$('#vlcBtn').addEventListener('click', async () => {
  if (!S || !S.fileUrl) return;
  const r = await api.openVlc(S.fileUrl);
  if (!r.ok) toast(r.error);
  else toast('Opened stream in ' + (r.data && r.data.launched ? r.data.launched : 'external player'));
});

function showBadge() {
  const b = $('#modeBadge');
  const modeStr = S.mode === 'direct' ? 'Direct' : /^Remux/.test(S.modeLabel) ? 'Remux' : 'Transcode';
  const parts = [S.streamQuality, S.videoCodec, modeStr].filter(Boolean);
  b.textContent = parts.join(' • ');
  b.title = S.modeLabel;
  b.classList.toggle('warn', modeStr === 'Transcode');
  b.classList.remove('hidden');
}

function load(sec) {
  const rate = Number($('#speed').value);
  if (S.mode === 'direct') {
    v.src = S.directUrl;
  } else {
    S.offset = Math.floor(sec);
    const sep = S.streamUrl.includes('?') ? '&' : '?';
    v.src = `${S.streamUrl}${sep}start=${S.offset}&a=${S.audioIndex || 0}&r=${Date.now()}`;
  }
  v.defaultPlaybackRate = rate;
  v.playbackRate = rate;
  v.play().catch(() => {});
  setOverlay('Buffering…');
}

const position = () => (S && S.mode === 'stream' ? S.offset : 0) + (v.currentTime || 0);
const duration = () => (!S ? 0 : S.mode === 'direct' ? v.duration || S.duration || 0 : S.duration || 0);

function isBuffered(rel) {
  for (let i = 0; i < v.buffered.length; i++) {
    if (rel >= v.buffered.start(i) && rel <= v.buffered.end(i) - 0.5) return true;
  }
  return false;
}

function bufferedAhead() {
  for (let i = 0; i < v.buffered.length; i++) {
    if (v.currentTime >= v.buffered.start(i) && v.currentTime <= v.buffered.end(i)) return v.buffered.end(i) - v.currentTime;
  }
  return 0;
}

function seekTo(t) {
  const d = duration();
  if (!S || !d || !isFinite(d)) return;
  t = Math.min(Math.max(0, t), Math.max(0, d - 1));
  if (S.mode === 'direct') v.currentTime = t;
  else if (isBuffered(t - S.offset)) v.currentTime = t - S.offset;
  else load(t);
}

function updateUi() {
  const d = duration();
  const p = position();
  const pct = d && isFinite(d) ? Math.min(100, (p / d) * 100) : 0;
  $('#playedBar').style.width = pct + '%';
  if (!dragging) $('#seek').value = String(Math.round(pct * 10));
  $('#seek').disabled = !(d && isFinite(d));
  $('#time').textContent = fmtTime(p) + ' / ' + (d && isFinite(d) ? fmtTime(d) : '--:--');

  if (S && currentPlayMeta && Date.now() - lastHistSave > 5000 && p > 3) {
    lastHistSave = Date.now();
    recordHistory(currentPlayMeta, p, d);
  }

  let bufEnd = 0;
  for (let i = 0; i < v.buffered.length; i++) {
    if (v.currentTime >= v.buffered.start(i) && v.currentTime <= v.buffered.end(i)) bufEnd = v.buffered.end(i);
  }
  const off = S && S.mode === 'stream' ? S.offset : 0;
  $('#bufBar').style.width = d && isFinite(d) ? Math.min(100, ((off + bufEnd) / d) * 100) + '%' : '0%';

  setIcon($('#play'), v.paused ? 'play' : 'pause');
  $('#play').setAttribute('aria-label', v.paused ? 'Play' : 'Pause');
  const muted = v.muted || v.volume === 0;
  setIcon($('#mute'), muted ? 'mute' : 'vol');
  $('#mute').setAttribute('aria-label', muted ? 'Unmute' : 'Mute');
  setIcon($('#fs'), document.fullscreenElement ? 'fsx' : 'fs');
  renderSubtitleOverlay();
  renderStats();
}

function renderStats() {
  const box = $('#statsBox');
  if (!S || !lastStats) { box.textContent = ''; return; }
  const s = lastStats;
  box.textContent = [
    'Quality   ' + (S.streamQuality || 'Auto') + (S.videoCodec ? ' (' + S.videoCodec + ')' : ''),
    'Download  ' + fmtSpeed(s.downSpeed),
    'Upload    ' + fmtSpeed(s.upSpeed),
    'Peers     ' + s.peers,
    'Fetched   ' + (s.progress * 100).toFixed(1) + '%  (' + (s.downloaded ? fmtSize(s.downloaded) : '0 B') + ')',
    'Buffered  ' + Math.round(bufferedAhead()) + 's ahead',
    'Mode      ' + S.modeLabel
  ].join('\n');
}

api.onStats((s) => { lastStats = s; renderStats(); updateOverlayDetail(); });
api.onStatus((t) => { if (overlayVisible() && !S) { setOverlay(t); updateOverlayDetail(); } });
api.onDownload((d) => {
  if (d.state === 'started') toast('Downloading “' + d.name + '”… keep the player open until it finishes.', 0);
  else if (d.state === 'progress') toast('Downloading “' + d.name + '” — ' + (d.total ? Math.round((d.received / d.total) * 100) + '%' : fmtSize(d.received)), 0);
  else if (d.state === 'completed') toast('Saved to ' + d.path, 8000);
  else if (d.state === 'cancelled') toast('Download cancelled.');
  else toast('Download failed. Keep the player open while downloading.');
});

['timeupdate', 'progress', 'play', 'pause', 'volumechange', 'durationchange'].forEach((ev) => v.addEventListener(ev, updateUi));
v.addEventListener('playing', () => setOverlay(null));
v.addEventListener('canplay', () => setOverlay(null));
v.addEventListener('waiting', () => setOverlay('Buffering…'));
v.addEventListener('error', () => {
  if (!S) return;
  if (S.mode === 'direct') {
    const at = v.currentTime;
    S.mode = 'stream';
    S.modeLabel = 'Converted by ffmpeg (browser rejected the direct file)';
    showBadge();
    load(at);
  } else {
    setOverlay('Could not play in built-in player. Try clicking VLC at the top right or pick another stream.', true);
  }
});

function flashBig() {
  const b = $('#bigPlay');
  setIcon(b, v.paused ? 'pause' : 'play');
  b.classList.remove('hidden');
  b.style.animation = 'none';
  void b.offsetWidth;
  b.style.animation = '';
  clearTimeout(flashBig.t);
  flashBig.t = setTimeout(() => b.classList.add('hidden'), 550);
}

function togglePlay() {
  if (v.paused) v.play().catch(() => {}); else v.pause();
  flashBig();
  wake();
  if (S && S.streamQuality) toast(`Playing: ${S.streamQuality}${S.videoCodec ? ' • ' + S.videoCodec : ''}`, 1800);
}
function toggleFs() {
  if (document.fullscreenElement) document.exitFullscreen();
  else stage.requestFullscreen().catch(() => {});
}

v.addEventListener('click', togglePlay);
v.addEventListener('dblclick', toggleFs);
$('#play').addEventListener('click', togglePlay);
$('#rew').addEventListener('click', () => seekTo(position() - prefs.seekStep));
$('#fwd').addEventListener('click', () => seekTo(position() + prefs.seekStep));
$('#mute').addEventListener('click', () => { v.muted = !v.muted; });
$('#vol').addEventListener('input', (e) => { v.volume = Number(e.target.value); v.muted = false; });
$('#speed').addEventListener('change', (e) => { v.defaultPlaybackRate = Number(e.target.value); v.playbackRate = Number(e.target.value); });
$('#fs').addEventListener('click', toggleFs);
$('#statsToggle').addEventListener('click', () => $('#statsBox').classList.toggle('hidden'));
$('#dl').addEventListener('click', async () => {
  if (!S || !S.downloadUrl) { toast('Wait until the video has loaded.'); return; }
  const r = await api.download(S.downloadUrl);
  if (!r.ok) toast(r.error);
  else if (!api.isDesktop) toast('Download started. Keep this page open until it finishes.');
});

$('#seek').addEventListener('input', () => {
  dragging = true;
  const d = duration();
  $('#time').textContent = fmtTime((Number($('#seek').value) / 1000) * d) + ' / ' + fmtTime(d);
});
$('#seek').addEventListener('change', () => { dragging = false; seekTo((Number($('#seek').value) / 1000) * duration()); });

const tl = $('#timeline');
tl.addEventListener('pointermove', (e) => {
  const d = duration();
  const tip = $('#tip');
  if (!d || !isFinite(d)) { tip.classList.add('hidden'); return; }
  const r = tl.getBoundingClientRect();
  const f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  tip.textContent = fmtTime(f * d);
  tip.style.left = f * 100 + '%';
  tip.classList.remove('hidden');
});
tl.addEventListener('pointerleave', () => $('#tip').classList.add('hidden'));

document.querySelectorAll('.controls button, .topbar button, .controls select').forEach((c) => c.addEventListener('click', () => c.blur()));
document.addEventListener('fullscreenchange', updateUi);

async function leave() {
  if (S && currentPlayMeta && position() > 3) {
    recordHistory(currentPlayMeta, position(), duration());
  }
  playToken++;
  S = null;
  v.pause();
  v.removeAttribute('src');
  v.load();
  if (document.fullscreenElement) document.exitFullscreen();
  $('#toast').classList.add('hidden');
  $('#ccMenu').classList.add('hidden');
  showView('browse');
  if (['home', 'history'].includes(currentTab)) renderCatalogView();
  await api.stop();
}
$('#back').addEventListener('click', leave);
window.__slLeave = leave;

document.addEventListener('keydown', (e) => {
  if (!$('#detailPage').classList.contains('hidden') && e.key === 'Escape') {
    $('#detailPage').classList.add('hidden');
    return;
  }
  if ($('#player').classList.contains('hidden')) return;
  const tag = e.target.tagName;
  if ((tag === 'INPUT' && e.target.type !== 'range') || tag === 'SELECT') return;
  wake();
  switch (e.key) {
    case ' ': e.preventDefault(); togglePlay(); break;
    case 'ArrowRight': e.preventDefault(); seekTo(position() + prefs.seekStep); break;
    case 'ArrowLeft': e.preventDefault(); seekTo(position() - prefs.seekStep); break;
    case 'ArrowUp': e.preventDefault(); v.volume = Math.min(1, v.volume + 0.1); $('#vol').value = String(v.volume); break;
    case 'ArrowDown': e.preventDefault(); v.volume = Math.max(0, v.volume - 0.1); $('#vol').value = String(v.volume); break;
    case 'c': case 'C': case 's': case 'S': $('#ccMenu').classList.toggle('hidden'); break;
    case 'i': case 'I': case 'd': case 'D': $('#statsBox').classList.toggle('hidden'); break;
    case 'g': case 'G': shiftSubOffset(-0.5); toast(`Subtitles sync: ${subOffset}s`, 1500); break;
    case 'h': case 'H': shiftSubOffset(0.5); toast(`Subtitles sync: ${subOffset}s`, 1500); break;
    case '-': prefs.subSize = prefs.subSize === 'l' ? 'm' : 's'; savePrefs(); break;
    case '=': prefs.subSize = prefs.subSize === 's' ? 'm' : 'l'; savePrefs(); break;
    case '[': { const sel = $('#speed'); if (sel.selectedIndex > 0) { sel.selectedIndex--; sel.dispatchEvent(new Event('change')); } break; }
    case ']': { const sel = $('#speed'); if (sel.selectedIndex < sel.options.length - 1) { sel.selectedIndex++; sel.dispatchEvent(new Event('change')); } break; }
    case 'f': case 'F': toggleFs(); break;
    case 'm': case 'M': v.muted = !v.muted; break;
    case 'Escape': if (!document.fullscreenElement) leave(); break;
  }
});

function wake() {
  stage.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (!v.paused) stage.classList.add('idle'); }, 2800);
}
stage.addEventListener('mousemove', wake);
stage.addEventListener('pointerdown', wake);
stage.addEventListener('mouseleave', () => { if (!v.paused) stage.classList.add('idle'); });
v.addEventListener('pause', wake);

applyPrefs();

{
  const wanted = new URLSearchParams(location.search).get('play');
  const link = wanted && parseLink(wanted);
  if (link) play({ title: titleFromLink(link), link });
}
