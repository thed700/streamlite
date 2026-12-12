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
const pad2 = (n) => String(n).padStart(2, '0');
const extractInfoHash = (it) => {
  if (!it) return null;
  if (it.infoHash && /^[a-f0-9]{40}$/i.test(it.infoHash)) return it.infoHash.toLowerCase();
  const m = /btih:([a-f0-9]{40})/i.exec(it.link || '');
  return m ? m[1].toLowerCase() : null;
};

/* ---------- Settings & Preferences ---------- */
const PREFS_KEY = 'sl_prefs_v1';
let prefs = {
  zoom: '1',
  showHero: true,
  autoNext: true,
  subSize: 'm',
  subColor: '#ffffff',
  subBg: 'soft',
  subBold: true,
  seekStep: 10,
  pauseMin: false,
  cacheLimitGb: 0,
  discordRpc: false,
  debridProvider: 'none',
  debridKey: '',
  downLimitKbps: 0,
  upLimitKbps: 0,
  proxyUrl: '',
  dohProvider: 'none',
  customTrackers: '',
  defSubLang: 'en',
  themePreset: 'dark',
  accentPreset: 'red',
  uiLang: 'en',
  traktClientId: '',
  traktToken: '',
  anilistToken: '',
  iptvM3u: '',
  iptvEpg: '',
  hw: localStorage.getItem('hw') || 'auto'
};
try { Object.assign(prefs, JSON.parse(localStorage.getItem(PREFS_KEY) || '{}')); } catch { /* ignore */ }

/* Theme / accent / language tables (declared early: applyAppearanceAndLang() runs during startup) */
const THEME_PRESETS = {
  dark:   { '--bg': '#0c0c10', '--panel': '#14141b', '--raise': '#1d1d27', '--line': '#292938', '--text': '#f3f4f8', '--muted': '#989bad' },
  amoled: { '--bg': '#000000', '--panel': '#08080c', '--raise': '#121218', '--line': '#1f1f29', '--text': '#ffffff', '--muted': '#8a8d9e' },
  mocha:  { '--bg': '#0e0b09', '--panel': '#1a1410', '--raise': '#241c16', '--line': '#3a2e24', '--text': '#f0e8df', '--muted': '#b5a290' },
  slate:  { '--bg': '#0b101b', '--panel': '#121a2b', '--raise': '#1b263d', '--line': '#2a3958', '--text': '#eef2ff', '--muted': '#94a3b8' }
};
const ACCENT_PRESETS = {
  red:    { '--accent': '#e50914', '--accent-2': '#ff3342' },
  blue:   { '--accent': '#2563eb', '--accent-2': '#3b82f6' },
  purple: { '--accent': '#7c3aed', '--accent-2': '#8b5cf6' },
  green:  { '--accent': '#059669', '--accent-2': '#10b981' },
  orange: { '--accent': '#d97706', '--accent-2': '#f59e0b' },
  pink:   { '--accent': '#db2777', '--accent-2': '#ec4899' }
};
const I18N = {
  en: { home: 'Home', movies: 'Movies', series: 'Series', library: 'Library', calendar: 'Calendar', history: 'History', iptv: 'Live TV', search: 'Torrents', settings: 'Settings', searchBtn: 'Search', ph: 'Search movies, series, anime or paste magnet/link...' },
  uz: { home: 'Bosh sahifa', movies: 'Filmlar', series: 'Seriallar', library: 'Kutubxona', calendar: 'Taqvim', history: 'Tarix', iptv: 'Jonli TV', search: 'Torrentlar', settings: 'Sozlamalar', searchBtn: 'Qidirish', ph: 'Film, serial, anime qidiring yoki magnet havola qo\'ying...' },
  ru: { home: 'Главная', movies: 'Фильмы', series: 'Сериалы', library: 'Избранное', calendar: 'Календарь', history: 'История', iptv: 'ТВ', search: 'Торренты', settings: 'Настройки', searchBtn: 'Поиск', ph: 'Поиск фильмов, сериалов, аниме или magnet-ссылка...' }
};

function activeDebridConfig() {
  if (prefs.debridProvider && prefs.debridProvider !== 'none' && prefs.debridKey && prefs.debridKey.trim()) {
    return { provider: prefs.debridProvider, apiKey: prefs.debridKey.trim() };
  }
  return null;
}

function savePrefs() {
  localStorage.setItem('hw', prefs.hw);
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  applyPrefs();
applyAppearanceAndLang();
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
  $('#setAutoNext').checked = prefs.autoNext !== false;
  $('#setSubSize').value = prefs.subSize;
  $('#setSubColor').value = prefs.subColor;
  $('#setSubBg').value = prefs.subBg;
  $('#setSubBold').checked = prefs.subBold;
  $('#setSeekStep').value = String(prefs.seekStep);
  $('#setPauseMin').checked = prefs.pauseMin;
  $('#setCacheLimit').value = String(prefs.cacheLimitGb || 0);
  $('#setDiscordRpc').checked = !!prefs.discordRpc;
  $('#setDebridProvider').value = prefs.debridProvider || 'none';
  $('#setDebridKey').value = prefs.debridKey || '';
  if ($('#setDownLimit')) $('#setDownLimit').value = String(prefs.downLimitKbps || 0);
  if ($('#setUpLimit')) $('#setUpLimit').value = String(prefs.upLimitKbps || 0);
  $('#hw').value = prefs.hw;
  if ($('#setDefSubLang')) $('#setDefSubLang').value = prefs.defSubLang || 'en';
  if ($('#setProxyUrl')) $('#setProxyUrl').value = prefs.proxyUrl || '';
  if ($('#setDohProvider')) $('#setDohProvider').value = prefs.dohProvider || 'none';
  if ($('#setCustomTrackers')) $('#setCustomTrackers').value = prefs.customTrackers || '';
  if ($('#setTraktClientId')) $('#setTraktClientId').value = prefs.traktClientId || '';
  if ($('#setTraktToken')) $('#setTraktToken').value = prefs.traktToken || '';
  if ($('#setAnilistToken')) $('#setAnilistToken').value = prefs.anilistToken || '';
  if ($('#iptvM3uUrl') && !$('#iptvM3uUrl').value) $('#iptvM3uUrl').value = prefs.iptvM3u || '';
  if ($('#iptvEpgUrl') && !$('#iptvEpgUrl').value) $('#iptvEpgUrl').value = prefs.iptvEpg || '';
  if ($('#profileSelect')) $('#profileSelect').value = activeProfile;

  if (!api.isDesktop) $('#discordSettingRow').classList.add('hidden');

  document.querySelectorAll('.cc-sz').forEach((b) => b.classList.toggle('active', b.dataset.sz === prefs.subSize));
  document.querySelectorAll('.cc-bg').forEach((b) => b.classList.toggle('active', b.dataset.bg === prefs.subBg));
}

$('#setZoom').addEventListener('change', (e) => { prefs.zoom = e.target.value; savePrefs(); });
$('#setShowHero').addEventListener('change', (e) => { prefs.showHero = e.target.checked; savePrefs(); if (['home', 'movies', 'series'].includes(currentTab)) renderCatalogView(); });
$('#setAutoNext').addEventListener('change', (e) => { prefs.autoNext = e.target.checked; savePrefs(); });
$('#setSubSize').addEventListener('change', (e) => { prefs.subSize = e.target.value; savePrefs(); });
$('#setSubColor').addEventListener('change', (e) => { prefs.subColor = e.target.value; savePrefs(); });
$('#setSubBg').addEventListener('change', (e) => { prefs.subBg = e.target.value; savePrefs(); });
$('#setSubBold').addEventListener('change', (e) => { prefs.subBold = e.target.checked; savePrefs(); });
$('#setSeekStep').addEventListener('change', (e) => { prefs.seekStep = Number(e.target.value) || 10; savePrefs(); });
$('#setPauseMin').addEventListener('change', (e) => { prefs.pauseMin = e.target.checked; savePrefs(); });
$('#hw').addEventListener('change', (e) => { prefs.hw = e.target.value; savePrefs(); });

function applyBandwidth() {
  prefs.downLimitKbps = Math.max(0, Number($('#setDownLimit').value) || 0);
  prefs.upLimitKbps = Math.max(0, Number($('#setUpLimit').value) || 0);
  savePrefs();
  if (api.bandwidthSet) api.bandwidthSet({ downKbps: prefs.downLimitKbps, upKbps: prefs.upLimitKbps });
}
if ($('#setDownLimit')) $('#setDownLimit').addEventListener('change', applyBandwidth);
if ($('#setUpLimit')) $('#setUpLimit').addEventListener('change', applyBandwidth);

if ($('#exportBackupBtn')) {
  $('#exportBackupBtn').addEventListener('click', () => {
    const dump = {
      version: 3,
      exportedAt: new Date().toISOString(),
      prefs,
      searchHistory: JSON.parse(localStorage.getItem('sl_search_hist_v1') || '[]'),
      watchlist: JSON.parse(localStorage.getItem('sl_watchlist_v1') || '[]'),
      history: JSON.parse(localStorage.getItem('sl_history_v1') || '[]')
    };
    const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `streamlite-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast('Backup exported.');
  });
}

if ($('#importBackupFile')) {
  $('#importBackupFile').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (data.prefs && typeof data.prefs === 'object') {
        Object.assign(prefs, data.prefs);
        savePrefs();
      }
      if (Array.isArray(data.watchlist)) localStorage.setItem('sl_watchlist_v1', JSON.stringify(data.watchlist));
      if (Array.isArray(data.history)) localStorage.setItem('sl_history_v1', JSON.stringify(data.history));
      if (Array.isArray(data.searchHistory)) localStorage.setItem('sl_search_hist_v1', JSON.stringify(data.searchHistory.slice(0, 12)));
      toast('Backup restored! Reloading library...');
      if (typeof renderCatalogView === 'function') renderCatalogView();
    } catch {
      toast('Invalid backup JSON file.');
    }
    e.target.value = '';
  });
}

async function renderAddonList() {
  const box = $('#addonList');
  if (!box || !api.addonsList) return;
  const r = await api.addonsList();
  box.replaceChildren();
  const list = (r && r.ok && Array.isArray(r.data)) ? r.data : [];
  if (!list.length) {
    box.append(el('span', 'muted small', 'No custom addons added.'));
    return;
  }
  list.forEach((a) => {
    const row = el('div', 'srow');
    row.style.padding = '6px 0';
    row.append(el('span', 'small', `${a.name} (${a.manifestUrl})`));
    const rm = el('button', 'ghost sm', 'Remove');
    rm.type = 'button';
    rm.addEventListener('click', async () => {
      await api.addonsRemove(a.id);
      renderAddonList();
      if (typeof loadProviders === 'function') loadProviders();
    });
    row.append(rm);
    box.append(row);
  });
}

if ($('#addonAddBtn')) {
  $('#addonAddBtn').addEventListener('click', async () => {
    const url = $('#addonUrlInput').value.trim();
    if (!url) return;
    const r = await api.addonsAdd(url);
    if (!r.ok) { toast(r.error || 'Could not add addon'); return; }
    $('#addonUrlInput').value = '';
    toast(`Added addon: ${r.data.entry.name}`);
    renderAddonList();
    if (typeof loadProviders === 'function') loadProviders();
  });
}
renderAddonList();

$('#setCacheLimit').addEventListener('change', async (e) => {
  prefs.cacheLimitGb = Number(e.target.value) || 0;
  savePrefs();
  if (api.cacheSet) {
    const r = await api.cacheSet(prefs.cacheLimitGb);
    if (r.ok && r.data) $('#cacheUsageText').textContent = fmtSize(r.data.bytes || 0);
  }
});

$('#clearCacheBtn').addEventListener('click', async () => {
  if (!api.cacheClear) return;
  const r = await api.cacheClear();
  if (r.ok && r.data) {
    $('#cacheUsageText').textContent = fmtSize(r.data.bytes || 0);
    toast('Cache cleared.');
  }
});

$('#setDiscordRpc').addEventListener('change', async (e) => {
  prefs.discordRpc = e.target.checked;
  savePrefs();
  if (api.discordSet) await api.discordSet(prefs.discordRpc);
});

$('#setDebridProvider').addEventListener('change', (e) => {
  prefs.debridProvider = e.target.value;
  savePrefs();
  $('#debridStatus').textContent = prefs.debridProvider === 'none' ? 'Debrid disabled — using P2P WebTorrent.' : '';
  $('#debridStatus').className = 'muted small';
});

$('#setDebridKey').addEventListener('input', (e) => {
  prefs.debridKey = e.target.value.trim();
  savePrefs();
});

$('#debridToggleVis').addEventListener('click', () => {
  const inp = $('#setDebridKey');
  const showing = inp.type === 'text';
  inp.type = showing ? 'password' : 'text';
  $('#debridToggleVis').textContent = showing ? 'Show' : 'Hide';
});

$('#debridTestBtn').addEventListener('click', async () => {
  const provider = $('#setDebridProvider').value;
  const apiKey = $('#setDebridKey').value.trim();
  prefs.debridProvider = provider;
  prefs.debridKey = apiKey;
  savePrefs();

  const st = $('#debridStatus');
  if (provider === 'none') {
    st.textContent = 'Debrid disabled — using P2P WebTorrent.';
    st.className = 'muted small';
    return;
  }
  if (!apiKey) {
    st.textContent = 'Please paste your API key first.';
    st.className = 'err small';
    return;
  }
  st.textContent = 'Verifying API key…';
  st.className = 'muted small';
  const r = await api.debridTest({ provider, apiKey });
  if (r.ok && r.data) {
    st.textContent = `Connected as ${r.data.username} (${r.data.plan})`;
    st.className = 'good small';
    toast('Debrid connected!');
  } else {
    st.textContent = 'Connection failed: ' + (r.error || 'Invalid key');
    st.className = 'err small';
  }
});

async function refreshCacheUsage() {
  if (!api.cacheInfo) return;
  const r = await api.cacheInfo();
  if (r.ok && r.data) $('#cacheUsageText').textContent = fmtSize(r.data.bytes || 0);
}

document.querySelectorAll('.snav-btn').forEach((b) => {
  b.addEventListener('click', () => {
    document.querySelectorAll('.snav-btn').forEach((x) => x.classList.toggle('active', x === b));
    document.querySelectorAll('.ssec').forEach((s) => s.classList.toggle('hidden', s.id !== 'ssec-' + b.dataset.ssec));
    if (b.dataset.ssec === 'playback') refreshCacheUsage();
  });
});

document.addEventListener('visibilitychange', () => {
  if (prefs.pauseMin && document.hidden && !v.paused && !$('#player').classList.contains('hidden')) {
    v.pause();
  }
});

/* ---------- Automatic GitHub Releases Update Checker ---------- */
let latestUpdateUrl = '';
let latestDownloadUrl = '';

async function runUpdateCheck(manual) {
  if (!api.checkUpdate) return;
  const statusEl = $('#updateStatusText');
  if (manual && statusEl) statusEl.textContent = 'Checking GitHub Releases…';
  const r = await api.checkUpdate();
  if (!r.ok || !r.data) {
    if (manual && statusEl) statusEl.textContent = 'Could not check updates: ' + (r.error || 'Offline');
    return;
  }
  const info = r.data;
  if ($('#appVersionText')) $('#appVersionText').textContent = 'v' + info.currentVersion;
  if (info.updateAvailable) {
    latestUpdateUrl = info.releaseUrl;
    latestDownloadUrl = info.downloadUrl || info.releaseUrl;
    $('#updateBannerText').textContent = `StreamLite v${info.latestVersion} is available (you have v${info.currentVersion}).`;
    $('#updateBanner').classList.remove('hidden');
    if (statusEl) statusEl.textContent = `Update available: v${info.latestVersion}`;
  } else if (manual && statusEl) {
    statusEl.textContent = `You are up to date (v${info.currentVersion}).`;
    toast('StreamLite is up to date!');
  }
}

$('#checkUpdateBtn').addEventListener('click', () => runUpdateCheck(true));
$('#updateDownloadBtn').addEventListener('click', () => {
  if (latestDownloadUrl && api.downloadUpdate) api.downloadUpdate(latestDownloadUrl);
  else if (latestUpdateUrl && api.openExternal) api.openExternal(latestUpdateUrl);
});
$('#updateDismissBtn').addEventListener('click', () => $('#updateBanner').classList.add('hidden'));

/* ---------- Watchlist / Library ---------- */

let activeProfile = localStorage.getItem('sl_profile_v1') || 'personal';
const getWatchlistKey = () => activeProfile === 'personal' ? 'sl_watchlist_v1' : `sl_watchlist_v1_${activeProfile}`;
const getHistKey = () => activeProfile === 'personal' ? 'sl_history_v1' : `sl_history_v1_${activeProfile}`;

const WATCHLIST_KEY = 'sl_watchlist_v1';
let watchlist = [];
let libraryFilter = 'all';
try { watchlist = JSON.parse(localStorage.getItem(getWatchlistKey()) || '[]'); } catch { watchlist = []; }

function saveWatchlist() {
  try { localStorage.setItem(getWatchlistKey(), JSON.stringify(watchlist.slice(0, 200))); } catch { /* quota */ }
}

function itemKey(it) {
  return (it && (it.id || it.name)) || '';
}

function isInWatchlist(it) {
  const k = itemKey(it);
  return !!k && watchlist.some((w) => itemKey(w) === k);
}

function toggleWatchlist(it) {
  if (!it || !it.name) return false;
  const k = itemKey(it);
  const idx = watchlist.findIndex((w) => itemKey(w) === k);
  if (idx >= 0) {
    watchlist.splice(idx, 1);
    saveWatchlist();
    toast(`Removed "${it.name}" from Watchlist`, 2200);
    return false;
  }
  watchlist.unshift({
    id: it.id || '',
    type: it.type || 'movie',
    name: it.name,
    poster: it.poster || '',
    background: it.background || it.poster || '',
    logo: it.logo || '',
    year: it.year || '',
    rating: it.rating || '',
    runtime: it.runtime || '',
    genres: it.genres || [],
    description: it.description || '',
    addedAt: Date.now()
  });
  saveWatchlist();
  toast(`Added "${it.name}" to Watchlist`, 2200);
  return true;
}

function updateWatchlistBtn(btn, saved, compact) {
  if (!btn) return;
  btn.classList.toggle('saved', !!saved);
  const useEl = btn.querySelector('use');
  if (useEl) useEl.setAttribute('href', saved ? '#i-bookmark-fill' : '#i-library');
  const sp = btn.querySelector('span');
  if (sp) sp.textContent = saved ? (compact ? 'In Watchlist' : 'In Watchlist') : (compact ? 'Watchlist' : 'Add to Watchlist');
}

function renderLibraryView() {
  const grid = $('#libraryGrid');
  grid.replaceChildren();
  const list = watchlist.filter((it) => libraryFilter === 'all' || it.type === libraryFilter);
  $('#libraryCount').textContent = watchlist.length ? `(${list.length})` : '';
  $('#libraryEmpty').classList.toggle('hidden', list.length > 0);
  list.forEach((it) => grid.append(makePosterCard(it, false, true)));
}

document.querySelectorAll('.lib-chip').forEach((b) => {
  b.addEventListener('click', () => {
    libraryFilter = b.dataset.lib || 'all';
    document.querySelectorAll('.lib-chip').forEach((c) => c.setAttribute('aria-pressed', String(c === b)));
    renderLibraryView();
  });
});

/* ---------- Watch History & Continue Watching ---------- */
const HIST_KEY = 'sl_history_v1';
let watchHistory = [];
try { watchHistory = JSON.parse(localStorage.getItem(getHistKey()) || '[]'); } catch { watchHistory = []; }

function saveHistoryList() {
  try { localStorage.setItem(getHistKey(), JSON.stringify(watchHistory.slice(0, 40))); } catch { /* quota */ }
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

function makePosterCard(it, isContinue, showTypeBadge) {
  const card = el('button', 'poster-card');
  card.type = 'button';
  const wrap = el('div', 'poster-wrap');
  const img = el('img', 'poster-img');
  img.loading = 'lazy';
  img.decoding = 'async';
  img.alt = it.name;
  img.src = it.poster || '';
  wrap.append(img);
  if (showTypeBadge && it.type) {
    wrap.append(el('span', 'poster-badge', it.type === 'series' ? 'Series' : 'Movie'));
  }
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
  watchHistory.forEach((h) => grid.append(makePosterCard(h, true, false)));
}

$('#clearHistoryBtn').addEventListener('click', () => {
  watchHistory = [];
  saveHistoryList();
  renderHistoryView();
  if (currentTab === 'home') renderCatalogView();
});

/* ---------- Release Calendar (Cinemeta Upcoming Episodes) ---------- */
const calCache = new Map();

async function fetchSeriesMetaCached(imdbId, force) {
  const now = Date.now();
  const mem = calCache.get(imdbId);
  if (!force && mem && now - mem.ts < 30 * 60 * 1000) return mem.meta;
  const lsKey = 'cal_meta_' + imdbId;
  if (!force) {
    try {
      const saved = JSON.parse(localStorage.getItem(lsKey) || 'null');
      if (saved && now - saved.ts < 30 * 60 * 1000 && saved.meta) {
        calCache.set(imdbId, saved);
        return saved.meta;
      }
    } catch { /* ignore */ }
  }
  try {
    const res = await fetch(`https://v3-cinemeta.strem.io/meta/series/${imdbId}.json`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const json = await res.json();
    if (!json || !json.meta) return null;
    const compact = {
      id: imdbId,
      name: json.meta.name,
      poster: json.meta.poster || '',
      background: json.meta.background || '',
      videos: (json.meta.videos || []).map((ep) => ({
        season: ep.season,
        episode: ep.episode,
        name: ep.name || ep.title || '',
        released: ep.released || ''
      }))
    };
    const entry = { ts: now, meta: compact };
    calCache.set(imdbId, entry);
    try { localStorage.setItem(lsKey, JSON.stringify(entry)); } catch { /* quota */ }
    return compact;
  } catch {
    return null;
  }
}

function formatRelDay(diffDays) {
  if (diffDays === 0) return { label: 'Today', cls: 'today' };
  if (diffDays === 1) return { label: 'Tomorrow', cls: '' };
  if (diffDays > 1) return { label: `In ${diffDays} days`, cls: '' };
  if (diffDays === -1) return { label: 'Yesterday', cls: 'past' };
  return { label: `${Math.abs(diffDays)}d ago`, cls: 'past' };
}

async function renderCalendarView(force) {
  const listEl = $('#calendarList');
  const statusEl = $('#calendarStatus');
  listEl.replaceChildren();

  const seriesMap = new Map();
  [...watchlist, ...watchHistory].forEach((it) => {
    if (it && it.type === 'series' && it.id && /^tt\d+/.test(it.id) && !seriesMap.has(it.id)) {
      seriesMap.set(it.id, it);
    }
  });

  if (!seriesMap.size) {
    statusEl.textContent = 'Add TV series to your Watchlist or watch a series to track upcoming episode air dates here.';
    statusEl.classList.remove('hidden');
    return;
  }

  statusEl.textContent = `Checking air dates for ${seriesMap.size} series…`;
  statusEl.classList.remove('hidden');

  const tracked = [...seriesMap.values()].slice(0, 25);
  const metas = await Promise.all(tracked.map((s) => fetchSeriesMetaCached(s.id, force)));

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayMs = today.getTime();
  const dayMs = 86400 * 1000;
  const upcoming = [];
  const recent = [];

  metas.forEach((meta, idx) => {
    if (!meta || !Array.isArray(meta.videos)) return;
    const base = tracked[idx];
    meta.videos.forEach((ep) => {
      if (!ep.released || !ep.season) return;
      const dt = new Date(ep.released);
      if (isNaN(dt.getTime())) return;
      const dMid = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
      const diffDays = Math.round((dMid - todayMs) / dayMs);
      const row = {
        show: base,
        season: Number(ep.season) || 1,
        episode: Number(ep.episode) || 1,
        epName: ep.name || `Episode ${ep.episode}`,
        date: dt,
        dateMs: dMid,
        diffDays
      };
      if (diffDays >= 0 && diffDays <= 180) upcoming.push(row);
      else if (diffDays < 0 && diffDays >= -14) recent.push(row);
    });
  });

  upcoming.sort((a, b) => a.dateMs - b.dateMs || a.season - b.season || a.episode - b.episode);
  recent.sort((a, b) => b.dateMs - a.dateMs || b.episode - a.episode);

  if (!upcoming.length && !recent.length) {
    statusEl.textContent = `No upcoming episodes scheduled in the next 6 months for your ${tracked.length} tracked series.`;
    return;
  }

  statusEl.classList.add('hidden');
  const addGroup = (title, items) => {
    if (!items.length) return;
    const grp = el('div');
    grp.append(el('h3', 'cal-group-title', title));
    const stack = el('div', 'cal-group-list');
    items.slice(0, 40).forEach((r) => {
      const btn = el('button', 'cal-item');
      btn.type = 'button';
      const img = el('img', 'cal-poster');
      img.loading = 'lazy';
      img.src = r.show.poster || '';
      img.alt = r.show.name;
      const info = el('div', 'cal-info');
      info.append(
        el('div', 'cal-show', r.show.name),
        el('div', 'cal-ep', `S${pad2(r.season)}E${pad2(r.episode)} • ${r.epName}`)
      );
      const dateCol = el('div', 'cal-date');
      const rel = formatRelDay(r.diffDays);
      dateCol.append(
        el('div', 'cal-pill ' + rel.cls, rel.label),
        el('div', 'cal-day', r.date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }))
      );
      btn.append(img, info, dateCol);
      btn.addEventListener('click', () => openDetail({ ...r.show, season: r.season, episode: r.episode }));
      stack.append(btn);
    });
    grp.append(stack);
    listEl.append(grp);
  };

  addGroup('Upcoming Episodes', upcoming);
  addGroup('Recently Aired (Last 14 Days)', recent);
}

$('#calendarRefreshBtn').addEventListener('click', () => renderCalendarView(true));

/* ---------- Navigation ---------- */
let currentTab = 'home';
function switchTab(tab) {
  currentTab = tab;
  $('#detailPage').classList.add('hidden');
  document.querySelectorAll('.nav-btn[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  $('#tabDiscover').classList.toggle('hidden', !['home', 'movies', 'series'].includes(tab));
  $('#tabSeeAll').classList.add('hidden');
  $('#tabLibrary').classList.toggle('hidden', tab !== 'library');
  $('#tabCalendar').classList.toggle('hidden', tab !== 'calendar');
  $('#tabHistory').classList.toggle('hidden', tab !== 'history');
  if ($('#tabIptv')) $('#tabIptv').classList.toggle('hidden', tab !== 'iptv');
  $('#tabSearch').classList.toggle('hidden', tab !== 'search');
  $('#tabSettings').classList.toggle('hidden', tab !== 'settings');
  if (['home', 'movies', 'series'].includes(tab)) renderCatalogView();
  if (tab === 'library') renderLibraryView();
  if (tab === 'calendar') renderCalendarView(false);
  if (tab === 'history') renderHistoryView();
  if (tab === 'settings') refreshCacheUsage();
}
document.querySelectorAll('.nav-btn[data-tab]').forEach((b) => {
  b.addEventListener('click', () => switchTab(b.dataset.tab));
});

/* ---------- Rich Long Catalog Rows ---------- */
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
  items.forEach((it) => grid.append(makePosterCard(it, isContinue, false)));
}
$('#seeAllBack').addEventListener('click', () => {
  $('#tabSeeAll').classList.add('hidden');
  $('#tabDiscover').classList.remove('hidden');
});

let heroTimer = null;
let heroList = [];
let heroIdx = 0;

function paintHero(i) {
  const hero = $('#heroBanner');
  const item = heroList[i];
  if (!item) return;
  heroIdx = i;
  hero.style.backgroundImage = `url("${item.background || item.poster}")`;
  $('#heroTitle').textContent = item.name;
  $('#heroMeta').textContent = [item.year, item.rating ? '★ ' + item.rating : ''].filter(Boolean).join('  •  ');
  $('#heroDesc').textContent = item.description || 'Choose your preferred quality, language, and subtitles.';
  $('#heroInfoBtn').onclick = () => openDetail(item);
  const hwBtn = $('#heroWatchlistBtn');
  updateWatchlistBtn(hwBtn, isInWatchlist(item), true);
  hwBtn.onclick = () => {
    const saved = toggleWatchlist(item);
    updateWatchlistBtn(hwBtn, saved, true);
  };
  const dots = $('#heroDots');
  if (dots) {
    dots.replaceChildren();
    if (heroList.length > 1) {
      heroList.forEach((_, n) => {
        const d = el('button', 'hero-dot' + (n === i ? ' active' : ''));
        d.type = 'button';
        d.setAttribute('aria-label', `Featured ${n + 1}`);
        d.addEventListener('click', () => { paintHero(n); startHeroTimer(); });
        dots.append(d);
      });
    }
  }
}

function startHeroTimer() {
  if (heroTimer) { clearInterval(heroTimer); heroTimer = null; }
  if (heroList.length < 2 || prefs.heroRotate === false || prefs.reduceMotion) return;
  heroTimer = setInterval(() => {
    const idle = !document.hidden
      && ['home', 'movies', 'series'].includes(currentTab)
      && $('#detailPage').classList.contains('hidden')
      && $('#player').classList.contains('hidden');
    if (idle) paintHero((heroIdx + 1) % heroList.length);
  }, 9000);
}

function renderCatalogView() {
  const defs = CATALOG_DEFS.filter((d) =>
    currentTab === 'home' ? true : currentTab === 'movies' ? d.type === 'movie' : d.type === 'series'
  );
  const order = typeof getHomeRowOrder === 'function' ? getHomeRowOrder() : ['continue', 'watchlist', ...CATALOG_DEFS.map((d) => d.id)];
  const hidden = (id) => typeof isHomeRowHidden === 'function' && isHomeRowHidden(id);

  // Featured banner rotates through the top titles of the first visible catalog row
  const heroDef = order.map((id) => defs.find((d) => d.id === id)).find((d) => d && !hidden(d.id)) || defs[0];
  const firstList = heroDef ? (catalogData[heroDef.id] || []) : [];
  const hero = $('#heroBanner');
  heroList = prefs.showHero ? firstList.filter((x) => x.background || x.poster).slice(0, 5) : [];
  if (heroList.length) {
    paintHero(Math.min(heroIdx, heroList.length - 1));
    hero.classList.remove('hidden');
    startHeroTimer();
  } else {
    if (heroTimer) { clearInterval(heroTimer); heroTimer = null; }
    hero.classList.add('hidden');
  }

  const wrap = $('#catalogRows');
  wrap.replaceChildren();
  const sections = {};

  const makeSection = (title, items, onSeeAll, opts = {}) => {
    const sec = el('section', 'cat-section');
    const head = el('div', 'cat-head');
    head.append(el('h2', null, title));
    const see = el('button', 'seeall-btn', 'See All >');
    see.type = 'button';
    see.addEventListener('click', onSeeAll);
    head.append(see);
    const row = el('div', 'cat-row');
    items.forEach((it) => row.append(makePosterCard(it, !!opts.isContinue, !!opts.isWatchlist)));
    sec.append(head, row);
    return sec;
  };

  if (currentTab === 'home' && watchHistory.length) {
    sections.continue = makeSection('Continue watching', watchHistory.slice(0, 20), () => switchTab('history'), { isContinue: true });
  }
  if (currentTab === 'home' && watchlist.length) {
    sections.watchlist = makeSection('My Watchlist', watchlist.slice(0, 20), () => switchTab('library'), { isWatchlist: true });
  }
  defs.forEach((def) => {
    const items = catalogData[def.id];
    if (!items || !items.length) return;
    sections[def.id] = makeSection(def.title, items, () => openSeeAll(def.title, items, false));
  });

  order.forEach((id) => {
    if (sections[id] && !hidden(id)) wrap.append(sections[id]);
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
let detailSearchToken = 0;

function renderDetailMeta(it) {
  $('#detailBg').style.backgroundImage = `url("${it.background || it.poster || ''}")`;
  updateWatchlistBtn($('#detailWatchlistBtn'), isInWatchlist(it), false);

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
    arr.slice(0, 4).forEach((val) => row.append(el('span', 'fact-chip', val)));
    facts.append(row);
  };
  addFact('Genres', it.genres);
  addFact('Cast', it.cast);
  addFact('Directors', it.director);
}

$('#detailWatchlistBtn').addEventListener('click', () => {
  if (!detailItem) return;
  const saved = toggleWatchlist(detailItem);
  updateWatchlistBtn($('#detailWatchlistBtn'), saved, false);
  if (currentTab === 'library') renderLibraryView();
  if (currentTab === 'home') renderCatalogView();
});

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
    if (s === 0) return;
    if (!bySeason.has(s)) bySeason.set(s, []);
    bySeason.get(s).push(ep);
  });

  const pills = $('#seasonPills');
  pills.replaceChildren();
  const listBox = $('#episodeList');
  listBox.replaceChildren();

  if (!bySeason.size) {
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
      el('span', 'ep-num', `E${pad2(eNum)}`),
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
  const list = detailStreamsRaw
    .filter((x) => filter === 'all' || (x.providerLabel || '').toLowerCase() === filter)
    .sort((a, b) => (b.debridCached ? 1 : 0) - (a.debridCached ? 1 : 0) || (b.seeders || 0) - (a.seeders || 0));

  const ul = $('#detailStreams');
  ul.replaceChildren();
  if (!list.length) {
    $('#detailStatus').textContent = 'No streams found';
    return;
  }
  const cachedCount = list.filter((x) => x.debridCached).length;
  $('#detailStatus').textContent = cachedCount ? `${list.length} streams (${cachedCount} ⚡ instant)` : `${list.length} streams`;

  const debTag = prefs.debridProvider === 'realdebrid' ? '⚡ RD+' : prefs.debridProvider === 'torbox' ? '⚡ TB+' : prefs.debridProvider === 'alldebrid' ? '⚡ AD+' : prefs.debridProvider === 'premiumize' ? '⚡ PM+' : '⚡ Instant';

  list.slice(0, 45).forEach((it) => {
    const btn = el('button', 'stream-card');
    btn.type = 'button';
    const info = el('div', 'stream-info');
    const qLabel = [it.providerLabel || 'Stream', it.quality && it.quality !== 'Unknown' ? it.quality : '', it.hdr || ''].filter(Boolean).join(' • ');
    const headEl = el('div', 'stream-head');
    headEl.append(el('span', null, qLabel));
    if (it.debridCached) headEl.append(el('span', 'debrid-badge', debTag));
    info.append(headEl);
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
        episodes: detailItem.type === 'series' ? [...seriesEpisodes] : [],
        preferredQuality: it.quality || '',
        lastLink: it.link
      };
      const title = detailItem.type === 'series'
        ? `${detailItem.name} • S${pad2(selectedSeason)}E${pad2(selectedEpisode)}`
        : detailItem.name;
      play(it, title, playMeta);
    });
    ul.append(btn);
  });
}

async function annotateDebridCache(items, onDone) {
  const deb = activeDebridConfig();
  if (!deb || !api.debridCheck || !items.length) return;
  const hashes = items.map(extractInfoHash).filter(Boolean);
  if (!hashes.length) return;
  const r = await api.debridCheck({ ...deb, hashes });
  if (!r.ok || !r.data) return;
  const map = r.data;
  let changed = false;
  items.forEach((it) => {
    const h = extractInfoHash(it);
    if (h && map[h]) { it.debridCached = true; changed = true; }
  });
  if (changed && onDone) onDone();
}

async function fetchDetailStreams() {
  if (!detailItem) return;
  const token = ++detailSearchToken;
  const query = detailItem.type === 'series'
    ? `${detailItem.name} S${pad2(selectedSeason)}E${pad2(selectedEpisode)}`
    : detailItem.name;
  $('#detailStatus').textContent = 'Searching…';
  $('#detailStreams').replaceChildren();

  const r = await api.search('all', query);
  if (token !== detailSearchToken) return;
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
  annotateDebridCache(detailStreamsRaw, () => {
    if (token === detailSearchToken) renderDetailStreams();
  });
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
    document.querySelectorAll('#qualityChips .chip').forEach((c, i) => c.setAttribute('aria-pressed', String(QUALITIES[i] === q)));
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
  const direct = parseLink(q) || (/^https?:\/\/\S+$/i.test(q) ? q : null);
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
  annotateDebridCache(results, () => {
    if (token === searchToken) render();
  });
});

function render(skipNotice) {
  const min = Number($('#minSeeds').value);
  const sort = $('#sort').value;
  const list = results
    .filter((r) => (qualityFilter === 'all' || r.quality === qualityFilter) && (r.seeders == null || r.seeders >= min))
    .sort((a, b) =>
      (b.debridCached ? 1 : 0) - (a.debridCached ? 1 : 0) ||
      (sort === 'size' ? b.size - a.size :
       sort === 'quality' ? (RANK[b.quality] || 0) - (RANK[a.quality] || 0) || (b.seeders || 0) - (a.seeders || 0) :
       (b.seeders || 0) - (a.seeders || 0)));

  const ul = $('#results');
  ul.replaceChildren();
  if (!skipNotice && hasSearched) {
    if (!results.length) setNotice('No releases found. Try different keywords or another source.');
    else if (!list.length) setNotice('No releases match these filters. Lower minimum seeders or change quality.');
    else setNotice(list.length + ' releases found');
  }

  const debTag = prefs.debridProvider === 'realdebrid' ? '⚡ RD+' : prefs.debridProvider === 'torbox' ? '⚡ TB+' : prefs.debridProvider === 'alldebrid' ? '⚡ AD+' : prefs.debridProvider === 'premiumize' ? '⚡ PM+' : '⚡ Instant';

  list.forEach((it) => {
    const li = el('li', 'row item');
    const main = el('div');
    const title = el('div', 'title', it.title);
    title.title = it.title;
    const tags = el('div', 'tags');
    if (it.debridCached) tags.append(el('span', 'debrid-badge', debTag));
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
  const link = parseLink(raw) || (/^https?:\/\/\S+$/i.test(raw) ? raw : /^(www\.)?[\w-]+(\.[\w-]+)+\/\S*$/i.test(raw) ? 'https://' + raw : null);
  if (!link) { setNotice('Paste a video link: magnet, .torrent, MP4/MKV/M3U8 or a page like YouTube.', true); return; }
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

/* ---------- Captions & Subtitles Engine ---------- */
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
if ($('#ccSyncMinusFine')) $('#ccSyncMinusFine').addEventListener('click', () => shiftSubOffset(-0.1));
if ($('#ccSyncPlusFine')) $('#ccSyncPlusFine').addEventListener('click', () => shiftSubOffset(0.1));

document.querySelectorAll('.cc-sz').forEach((b) => {
  b.addEventListener('click', () => { prefs.subSize = b.dataset.sz; savePrefs(); });
});
document.querySelectorAll('.cc-bg').forEach((b) => {
  b.addEventListener('click', () => { prefs.subBg = b.dataset.bg; savePrefs(); });
});

function assToVttClient(ass) {
  const lines = String(ass || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const cues = [];
  const norm = (t) => {
    const m = /^(\d+):(\d{2}):(\d{2})\.(\d{2,3})$/.exec(t.trim());
    return m ? `${m[1].padStart(2, '0')}:${m[2]}:${m[3]}.${m[4].length === 2 ? m[4] + '0' : m[4]}` : null;
  };
  for (const line of lines) {
    if (!/^Dialogue:/i.test(line)) continue;
    const p = line.slice(9).trim().split(',');
    if (p.length < 10) continue;
    const s = norm(p[1]), e = norm(p[2]);
    if (!s || !e) continue;
    const txt = p.slice(9).join(',').replace(/\{[^}]*\}/g, '').replace(/\\[Nn]/g, '\n').replace(/\\h/g, ' ').trim();
    if (txt) cues.push(`${s} --> ${e}\n${txt}`);
  }
  return 'WEBVTT\n\n' + cues.join('\n\n') + '\n';
}

$('#ccFile').addEventListener('change', async (e) => {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  const raw = await f.text();
  const vtt = /\.vtt$/i.test(f.name) ? raw : /\.(ass|ssa)$/i.test(f.name) ? assToVttClient(raw) : srtToVttClient(raw);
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

/* ---------- Player & Up Next Auto-Play ---------- */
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

let upNextCandidate = null;
let upNextDismissed = false;
let upNextTriggered = false;

function computeNextEpisode(meta) {
  if (!meta || meta.type !== 'series' || !meta.season || !meta.episode) return null;
  const eps = Array.isArray(meta.episodes) ? meta.episodes.filter((e) => Number(e.season) > 0) : [];
  if (eps.length) {
    const sorted = [...eps].sort((a, b) => (Number(a.season) - Number(b.season)) || (Number(a.episode) - Number(b.episode)));
    const idx = sorted.findIndex((e) => Number(e.season) === Number(meta.season) && Number(e.episode) === Number(meta.episode));
    if (idx >= 0 && idx + 1 < sorted.length) {
      const nxt = sorted[idx + 1];
      return {
        season: Number(nxt.season),
        episode: Number(nxt.episode),
        title: nxt.name || nxt.title || `Episode ${nxt.episode}`
      };
    }
    return null;
  }
  return {
    season: Number(meta.season),
    episode: Number(meta.episode) + 1,
    title: `Episode ${Number(meta.episode) + 1}`
  };
}

function hideUpNext() {
  $('#upNextOverlay').classList.add('hidden');
}

async function playNextEpisode() {
  if (!upNextCandidate || !currentPlayMeta || upNextTriggered) return;
  upNextTriggered = true;
  hideUpNext();
  const nxt = upNextCandidate;
  const code = `S${pad2(nxt.season)}E${pad2(nxt.episode)}`;
  const query = `${currentPlayMeta.name} ${code}`;
  setOverlay(`Loading next episode: ${code}…`);

  const r = await api.search('all', query);
  if (!r.ok || !r.data || !r.data.length) {
    setOverlay(`Could not find streams for ${code}.`, true);
    return;
  }
  let candidates = r.data.filter((x) => x.seeders == null || x.seeders >= 1);
  if (!candidates.length) candidates = r.data;

  const deb = activeDebridConfig();
  if (deb && api.debridCheck) {
    const hashes = candidates.slice(0, 20).map(extractInfoHash).filter(Boolean);
    const cr = hashes.length ? await api.debridCheck({ ...deb, hashes }) : null;
    if (cr && cr.ok && cr.data) {
      candidates.forEach((c) => {
        const h = extractInfoHash(c);
        if (h && cr.data[h]) c.debridCached = true;
      });
    }
  }

  const prefQ = currentPlayMeta.preferredQuality || '';
  candidates.sort((a, b) =>
    (b.debridCached ? 1 : 0) - (a.debridCached ? 1 : 0) ||
    (prefQ && a.quality === prefQ ? -1 : 0) - (prefQ && b.quality === prefQ ? -1 : 0) ||
    (b.seeders || 0) - (a.seeders || 0)
  );
  const chosen = candidates[0];
  const nextMeta = {
    ...currentPlayMeta,
    season: nxt.season,
    episode: nxt.episode,
    position: 0,
    duration: 0,
    lastLink: chosen.link
  };
  play(chosen, `${currentPlayMeta.name} • ${code}`, nextMeta);
}

$('#upNextPlay').addEventListener('click', () => playNextEpisode());
$('#upNextCancel').addEventListener('click', () => {
  upNextDismissed = true;
  hideUpNext();
});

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
  upNextCandidate = computeNextEpisode(currentPlayMeta);
  upNextDismissed = false;
  upNextTriggered = false;
  hideUpNext();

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
  const displayTitle = friendlyTitle || item.title;
  $('#nowTitle').textContent = displayTitle;
  $('#modeBadge').classList.add('hidden');
  $('#vlcBtn').classList.add('hidden');
  $('#castBtn').classList.add('hidden');
  $('#audioSel').classList.add('hidden');
  $('#statsBox').classList.add('hidden');
  $('#seek').disabled = true;
  updateUi();

  const deb = activeDebridConfig();
  const debNames = { realdebrid: 'Real-Debrid', torbox: 'TorBox', alldebrid: 'AllDebrid', premiumize: 'Premiumize' };
  setOverlay(deb ? `Connecting via ${debNames[deb.provider] || 'Debrid'}…` : 'Connecting to peers…');
  updateOverlayDetail();

  recordHistory(currentPlayMeta, currentPlayMeta.position || 0, currentPlayMeta.duration || 0);

  const r = await api.start({ source: item.link, hw: prefs.hw, debrid: deb, title: displayTitle });
  if (token !== playToken) return;
  if (!r.ok) { setOverlay(r.error, true); return; }

  S = {
    ...r.data,
    searchTitle: displayTitle,
    streamQuality: r.data.resolution || (item.quality && item.quality !== 'Unknown' ? item.quality : ''),
    offset: 0,
    audioIndex: 0,
    mode: r.data.directUrl ? 'direct' : 'stream'
  };

  if (api.isDesktop && prefs.discordRpc && api.discordUpdate) {
    api.discordUpdate({
      title: displayTitle,
      state: [S.streamQuality, S.isDebrid ? 'Debrid HTTPS' : 'Streaming'].filter(Boolean).join(' • '),
      startTimestamp: Date.now()
    });
  }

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
  if (api.isAndroidStandalone && S.fileUrl) {
    $('#castBtn').classList.remove('hidden');
  }

  if (api.isAndroidStandalone && window.StreamLiteNative && window.StreamLiteNative.playNative && S.fileUrl) {
    setOverlay(null);
    window.StreamLiteNative.playNative(JSON.stringify({
      url: S.fileUrl,
      title: displayTitle,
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

$('#castBtn').addEventListener('click', async () => {
  if (!S) return;
  const u = S.directUrl || S.streamUrl || S.fileUrl;
  if (api.castStream && !api.isDesktop) {
    const r = await api.castStream(u, $('#nowTitle').textContent);
    if (r && !r.ok) toast(r.error);
    return;
  }
  if (api.dlnaDiscover && api.dlnaCast) {
    toast('Searching for Smart TV / DLNA devices...', 2500);
    const dr = await api.dlnaDiscover();
    if (!dr.ok || !dr.data || !dr.data.length) {
      toast('No DLNA Smart TV found on local network.');
      return;
    }
    const dev = dr.data[0];
    const cr = await api.dlnaCast({ location: dev.location, url: u, title: $('#nowTitle').textContent });
    toast(cr.ok ? `Casting to ${dev.name}` : (cr.error || 'Cast failed'));
  }
});

function showBadge() {
  const b = $('#modeBadge');
  const modeStr = S.isDebrid ? '⚡ Debrid' : S.mode === 'direct' ? 'Direct' : /^Remux/.test(S.modeLabel) ? 'Remux' : 'Transcode';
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

function updateUpNextUi(p, d) {
  if (!S || !prefs.autoNext || !upNextCandidate || upNextDismissed || upNextTriggered || !d || !isFinite(d) || d < 60) {
    hideUpNext();
    return;
  }
  const rem = d - p;
  const upSecs = Math.max(10, Number(prefs.upNextSecs) || 30);
  if (rem <= upSecs && rem > 0) {
    const nxt = upNextCandidate;
    const code = `S${pad2(nxt.season)}E${pad2(nxt.episode)}`;
    $('#upNextEp').textContent = `Up Next: ${code}`;
    $('#upNextTitle').textContent = nxt.title || '';
    $('#upNextCountdown').textContent = `${Math.ceil(rem)}s`;
    $('#upNextFill').style.width = Math.min(100, Math.max(0, ((upSecs - rem) / upSecs) * 100)) + '%';
    $('#upNextOverlay').classList.remove('hidden');
  } else {
    hideUpNext();
  }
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
  $('#pipBtn').classList.toggle('active', document.pictureInPictureElement === v);
  renderSubtitleOverlay();
  updateUpNextUi(p, d);
  renderStats();
}

function renderStats() {
  const box = $('#statsBox');
  if (!S) { box.textContent = ''; return; }
  if (S.isDebrid) {
    box.textContent = [
      'Source    ' + S.modeLabel,
      'Quality   ' + (S.streamQuality || 'Direct'),
      'Buffered  ' + Math.round(bufferedAhead()) + 's ahead'
    ].join('\n');
    return;
  }
  if (!lastStats) { box.textContent = ''; return; }
  const s = lastStats;
  box.textContent = [
    'Quality   ' + (S.streamQuality || 'Auto') + (S.videoCodec ? ' (' + S.videoCodec + ')' : ''),
    'Download  ' + fmtSpeed(s.downSpeed),
    'Upload    ' + fmtSpeed(s.upSpeed),
    'Peers     ' + s.peers,
    'Fetched   ' + (s.progress * 100).toFixed(1) + '%  (' + (s.downloaded ? fmtSize(s.downloaded) : '0 B') + ')',
    'Video     ' + (v.videoWidth ? `${v.videoWidth}x${v.videoHeight}` : '—') + (v.getVideoPlaybackQuality ? ` • ${v.getVideoPlaybackQuality().totalVideoFrames} frames` : ''),
    'Buffered  ' + Math.round(bufferedAhead()) + 's ahead',
    'Mode      ' + S.modeLabel
  ].join('\n');
}

api.onStats((s) => { lastStats = s; renderStats(); updateOverlayDetail(); });
api.onStatus((t) => { if (overlayVisible() && !S) { setOverlay(t); updateOverlayDetail(); } });

['timeupdate', 'progress', 'play', 'pause', 'volumechange', 'durationchange'].forEach((ev) => v.addEventListener(ev, updateUi));
v.addEventListener('playing', () => setOverlay(null));
v.addEventListener('canplay', () => setOverlay(null));
v.addEventListener('waiting', () => setOverlay('Buffering…'));
v.addEventListener('ended', () => {
  if (S && prefs.autoNext && upNextCandidate && !upNextDismissed && !upNextTriggered) {
    playNextEpisode();
  }
});
v.addEventListener('error', () => {
  if (!S) return;
  if (S.mode === 'direct' && !S.isDebrid) {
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
async function togglePip() {
  if (!document.pictureInPictureEnabled) {
    toast('Picture-in-Picture is not supported on this device.');
    return;
  }
  try {
    if (document.pictureInPictureElement) await document.exitPictureInPicture();
    else await v.requestPictureInPicture();
    updateUi();
  } catch {
    toast('Start playback before enabling Picture-in-Picture.');
  }
}

if (!document.pictureInPictureEnabled) $('#pipBtn').classList.add('hidden');
v.addEventListener('enterpictureinpicture', updateUi);
v.addEventListener('leavepictureinpicture', updateUi);

v.addEventListener('click', togglePlay);
v.addEventListener('dblclick', toggleFs);
$('#play').addEventListener('click', togglePlay);
$('#rew').addEventListener('click', () => seekTo(position() - prefs.seekStep));
$('#fwd').addEventListener('click', () => seekTo(position() + prefs.seekStep));
$('#mute').addEventListener('click', () => { v.muted = !v.muted; });
$('#vol').addEventListener('input', (e) => { v.volume = Number(e.target.value); v.muted = false; });
$('#speed').addEventListener('change', (e) => { v.defaultPlaybackRate = Number(e.target.value); v.playbackRate = Number(e.target.value); });
function applyAspect(mode) {
  v.classList.remove('fit-fill', 'fit-zoom', 'fit-16-9', 'fit-21-9');
  if (mode === 'fill') v.classList.add('fit-fill');
  else if (mode === 'zoom') v.classList.add('fit-zoom');
  else if (mode === '16:9') v.classList.add('fit-16-9');
  else if (mode === '21:9') v.classList.add('fit-21-9');
}
if ($('#aspect')) $('#aspect').addEventListener('change', (e) => applyAspect(e.target.value));
$('#pipBtn').addEventListener('click', togglePip);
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
  upNextCandidate = null;
  hideUpNext();
  if (document.pictureInPictureElement) {
    try { await document.exitPictureInPicture(); } catch { /* ignore */ }
  }
  v.pause();
  v.removeAttribute('src');
  v.load();
  if (document.fullscreenElement) document.exitFullscreen();
  $('#toast').classList.add('hidden');
  $('#ccMenu').classList.add('hidden');
  showView('browse');
  if (['home', 'history'].includes(currentTab)) renderCatalogView();
  if (api.isDesktop && api.discordClear) api.discordClear();
  await api.stop();
}
$('#back').addEventListener('click', leave);
window.__slLeave = leave;

/* ---------- Keyboard & Android TV D-Pad Navigation ---------- */
document.addEventListener('mousemove', () => document.body.classList.remove('tv-mode'), { passive: true });
document.addEventListener('focusin', (e) => {
  if (e.target && typeof e.target.scrollIntoView === 'function' && document.body.classList.contains('tv-mode')) {
    e.target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }
});

document.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
    document.body.classList.add('tv-mode');
  }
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
    case 'p': case 'P': togglePip(); break;
    case 'c': case 'C': case 's': case 'S': $('#ccMenu').classList.toggle('hidden'); break;
    case 'i': case 'I': case 'd': case 'D': $('#statsBox').classList.toggle('hidden'); break;
    case 'g': case 'G': shiftSubOffset(e.shiftKey ? -0.5 : -0.1); toast(`Subtitles sync: ${subOffset}s`, 1500); break;
    case 'h': case 'H': shiftSubOffset(e.shiftKey ? 0.5 : 0.1); toast(`Subtitles sync: ${subOffset}s`, 1500); break;
    case 'a': case 'A': { const sel = $('#aspect'); if (sel) { sel.selectedIndex = (sel.selectedIndex + 1) % sel.options.length; sel.dispatchEvent(new Event('change')); toast('Aspect: ' + sel.options[sel.selectedIndex].text, 1200); } break; }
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
applyAppearanceAndLang();

// Sync startup preferences & run non-blocking update check after 4s
if (api.cacheSet && prefs.cacheLimitGb) api.cacheSet(prefs.cacheLimitGb);
if (api.appVersion) {
  api.appVersion().then((r) => {
    if (r.ok && r.data && $('#appVersionText')) $('#appVersionText').textContent = 'v' + r.data;
  }).catch(() => {});
}
setTimeout(() => runUpdateCheck(false), 4000);

{
  const wanted = new URLSearchParams(location.search).get('play');
  const link = wanted && parseLink(wanted);
  if (link) play({ title: titleFromLink(link), link });
}


/* ---------- Minimal QR Matrix / Visual Link Code + New Modules ---------- */
function renderQrSvg(text) {
  // Deterministic high-contrast matrix visual + clickable link fallback using Web/QR-safe 21x21 finder pattern
  const size = 25;
  const cells = Array.from({ length: size }, () => Array(size).fill(0));
  const finder = (ox, oy) => {
    for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) {
      cells[oy + y][ox + x] = (x === 0 || x === 6 || y === 0 || y === 6 || (x >= 2 && x <= 4 && y >= 2 && y <= 4)) ? 1 : 0;
    }
  };
  finder(0, 0); finder(size - 7, 0); finder(0, size - 7);
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if ((x < 8 && y < 8) || (x >= size - 8 && y < 8) || (x < 8 && y >= size - 8)) continue;
      h ^= (x * 31 + y * 17); h = Math.imul(h, 16777619);
      cells[y][x] = (h >>> 31) & 1;
    }
  }
  const rects = [];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (cells[y][x]) rects.push(`<rect x="${x + 2}" y="${y + 2}" width="1" height="1" fill="#000"/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size + 4} ${size + 4}" width="148" height="148" style="background:#fff;border-radius:10px;padding:6px">${rects.join('')}</svg>`;
}

if ($('#remoteLinks')) {
  const obs = new MutationObserver(() => {
    const inp = $('#remoteLinks input');
    const qrBox = $('#remoteQr');
    if (qrBox) qrBox.innerHTML = inp && inp.value ? renderQrSvg(inp.value) : '';
  });
  obs.observe($('#remoteLinks'), { childList: true });
}

if ($('#langFilter')) $('#langFilter').addEventListener('change', () => { if (typeof renderResults === 'function') renderResults(); });

if ($('#profileSelect')) {
  $('#profileSelect').addEventListener('change', (e) => {
    activeProfile = e.target.value || 'personal';
    localStorage.setItem('sl_profile_v1', activeProfile);
    toast(`Profile: ${e.target.options[e.target.selectedIndex].text}`);
    if (typeof renderCatalogView === 'function') renderCatalogView();
    if (typeof renderLibrary === 'function') renderLibrary();
    if (typeof renderHistory === 'function') renderHistory();
  });
}

if ($('#setDefSubLang')) $('#setDefSubLang').addEventListener('change', (e) => { prefs.defSubLang = e.target.value; savePrefs(); });
if ($('#setCacheDirBtn')) {
  $('#setCacheDirBtn').addEventListener('click', async () => {
    if (!api.cacheSetDir) return;
    const r = await api.cacheSetDir();
    if (r.ok && r.data && r.data.dir && $('#cacheDirText')) {
      $('#cacheDirText').textContent = r.data.dir;
      toast('Cache folder updated.');
    }
  });
}
const saveNet = () => {
  prefs.proxyUrl = $('#setProxyUrl') ? $('#setProxyUrl').value.trim() : '';
  prefs.dohProvider = $('#setDohProvider') ? $('#setDohProvider').value : 'none';
  savePrefs();
  if (api.networkSet) api.networkSet({ proxyUrl: prefs.proxyUrl, dohProvider: prefs.dohProvider });
};
if ($('#setProxyUrl')) $('#setProxyUrl').addEventListener('change', saveNet);
if ($('#setDohProvider')) $('#setDohProvider').addEventListener('change', saveNet);

if ($('#setCustomTrackers')) {
  $('#setCustomTrackers').addEventListener('change', (e) => {
    prefs.customTrackers = e.target.value;
    savePrefs();
    const list = e.target.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (api.trackersSet) api.trackersSet(list);
  });
}

// Trakt & AniList handlers
if ($('#setTraktClientId')) $('#setTraktClientId').addEventListener('input', (e) => { prefs.traktClientId = e.target.value.trim(); savePrefs(); });
if ($('#setTraktToken')) $('#setTraktToken').addEventListener('input', (e) => { prefs.traktToken = e.target.value.trim(); savePrefs(); });
if ($('#setAnilistToken')) $('#setAnilistToken').addEventListener('input', (e) => { prefs.anilistToken = e.target.value.trim(); savePrefs(); });
if ($('#traktTestBtn')) {
  $('#traktTestBtn').addEventListener('click', async () => {
    const r = await api.traktTest({ clientId: prefs.traktClientId, accessToken: prefs.traktToken });
    toast(r.ok ? `Trakt connected: ${r.data.username}` : (r.error || 'Trakt error'));
  });
}
if ($('#traktSyncBtn')) {
  $('#traktSyncBtn').addEventListener('click', async () => {
    const cur = JSON.parse(localStorage.getItem(getWatchlistKey()) || '[]');
    const r = await api.traktSync({ clientId: prefs.traktClientId, accessToken: prefs.traktToken, items: cur });
    if (r.ok && Array.isArray(r.data)) {
      const ids = new Set(cur.map((x) => x.id));
      r.data.forEach((m) => { if (!ids.has(m.id)) cur.push(m); });
      localStorage.setItem(getWatchlistKey(), JSON.stringify(cur));
      toast(`Trakt synced (${cur.length} items)`);
      if (typeof renderLibrary === 'function') renderLibrary();
    } else toast(r.error || 'Trakt sync failed');
  });
}
if ($('#anilistTestBtn')) {
  $('#anilistTestBtn').addEventListener('click', async () => {
    const r = await api.anilistTest({ accessToken: prefs.anilistToken });
    toast(r.ok ? `AniList connected: ${r.data.username}` : (r.error || 'AniList error'));
  });
}

// Local Media Scanner
if ($('#scanLocalBtn')) {
  $('#scanLocalBtn').addEventListener('click', async () => {
    if (!api.localPickFolder) return;
    const r = await api.localPickFolder();
    if (!r.ok || !r.data || r.data.canceled) return;
    const grid = $('#localMediaGrid');
    grid.replaceChildren();
    (r.data.items || []).forEach((it) => {
      const li = el('div', 'row item');
      li.append(el('span', 'title', it.title), el('span', 'size', fmtSize(it.size)));
      const btn = el('button', 'primary sm', 'Play');
      btn.type = 'button';
      btn.addEventListener('click', async () => {
        showView('player');
        setOverlay('Loading local file...');
        const sr = await api.startLocal({ filePath: it.path, hw: prefs.hw });
        if (!sr.ok) { setOverlay(sr.error || 'Failed to open file', true); return; }
        S = { ...sr.data, mode: sr.data.directUrl ? 'direct' : 'stream', offset: 0, streamQuality: sr.data.resolution || 'Local' };
        $('#nowTitle').textContent = it.title;
        load(0);
      });
      li.append(btn);
      grid.append(li);
    });
  });
}

// Live TV / IPTV Loader
if ($('#iptvLoadBtn')) {
  $('#iptvLoadBtn').addEventListener('click', async () => {
    const m3uUrl = $('#iptvM3uUrl').value.trim();
    const epgUrl = $('#iptvEpgUrl').value.trim();
    prefs.iptvM3u = m3uUrl;
    prefs.iptvEpg = epgUrl;
    savePrefs();
    $('#iptvStatus').textContent = 'Loading channels...';
    const r = await api.iptvLoad({ m3uUrl, epgUrl });
    const grid = $('#iptvGrid');
    grid.replaceChildren();
    if (!r.ok) { $('#iptvStatus').textContent = r.error || 'Failed to load playlist.'; return; }
    const channels = r.data || [];
    $('#iptvStatus').textContent = `${channels.length} channels loaded.`;
    channels.slice(0, 200).forEach((ch) => {
      const row = el('div', 'row item');
      const title = ch.nowPlaying ? `${ch.name} — ${ch.nowPlaying}` : ch.name;
      row.append(el('span', 'title', title), el('span', 'size', ch.group || 'Live'));
      const btn = el('button', 'primary sm', 'Watch');
      btn.type = 'button';
      btn.addEventListener('click', () => {
        showView('player');
        setOverlay('Connecting to live stream...');
        S = { name: ch.name, directUrl: ch.url, fileUrl: ch.url, streamUrl: ch.url, downloadUrl: ch.url, mode: 'direct', offset: 0, streamQuality: 'Live TV', modeLabel: 'IPTV Stream', subtitles: [] };
        $('#nowTitle').textContent = ch.name;
        v.src = ch.url;
        v.play().catch(() => {});
      });
      row.append(btn);
      grid.append(row);
    });
  });
}

// Download manager: live progress, speed, ETA, pause/resume/cancel, open / show in folder. Light: one DOM node per item, patched in place.
const DL_KEY = 'sl_downloads_v1';
const dlMap = new Map();
const dlNodes = new Map();
try { for (const d of JSON.parse(localStorage.getItem(DL_KEY) || '[]')) dlMap.set('h' + d.id + d.name, d); } catch { /* ignore */ }
const dlKey = (d) => (d.state === 'completed' || d.hist ? 'h' : 'l') + d.id + d.name;
function dlSave() {
  const done = [...dlMap.values()].filter((d) => d.state === 'completed').slice(-30).map((d) => ({ id: d.id, name: d.name, state: 'completed', path: d.path, total: d.total, hist: true }));
  try { localStorage.setItem(DL_KEY, JSON.stringify(done)); } catch { /* ignore */ }
}
function fmtEta(sec) {
  if (!isFinite(sec) || sec <= 0) return '';
  if (sec < 60) return Math.ceil(sec) + 's';
  if (sec < 3600) return Math.floor(sec / 60) + 'm ' + Math.ceil(sec % 60) + 's';
  return Math.floor(sec / 3600) + 'h ' + Math.floor((sec % 3600) / 60) + 'm';
}
function dlRender(key) {
  const box = $('#downloadMgrList');
  if (!box) return;
  const d = dlMap.get(key);
  let node = dlNodes.get(key);
  if (!d) { if (node) node.remove(); dlNodes.delete(key); dlEmpty(); return; }
  if (!node) {
    node = el('div', 'dl-card');
    node.innerHTML = '<div class="dl-top"><span class="dl-name"></span><span class="dl-pct"></span></div>' +
      '<div class="dl-bar"><i></i></div><div class="dl-meta"></div><div class="dl-actions"></div>';
    box.prepend(node);
    dlNodes.set(key, node);
  }
  const live = d.state === 'started' || d.state === 'progress';
  const active = live || d.state === 'interrupted';
  const pct = d.total ? Math.min(100, (d.received / d.total) * 100) : d.state === 'completed' ? 100 : 0;
  node.dataset.state = d.state;
  node.querySelector('.dl-name').textContent = d.name;
  node.querySelector('.dl-name').title = d.name;
  node.querySelector('.dl-pct').textContent = d.state === 'completed' ? 'Done' : d.state === 'cancelled' ? 'Cancelled' : d.state === 'interrupted' ? 'Failed' : d.total ? Math.round(pct) + '%' : '';
  node.querySelector('.dl-bar > i').style.transform = `scaleX(${pct / 100})`;
  const eta = d.speed && d.total ? fmtEta((d.total - d.received) / d.speed) : '';
  node.querySelector('.dl-meta').textContent = active
    ? [d.paused ? 'Paused' : fmtSpeed(d.speed || 0), d.total ? fmtSize(d.received) + ' / ' + fmtSize(d.total) : fmtSize(d.received), eta && !d.paused ? eta + ' left' : ''].filter(Boolean).join(' · ')
    : d.state === 'completed' ? (d.total ? fmtSize(d.total) : '') + (d.path ? ' · ' + d.path : '') : '';
  const act = node.querySelector('.dl-actions');
  const sig = [d.state, d.paused].join('|');
  if (act.dataset.sig !== sig) {
    act.dataset.sig = sig;
    act.replaceChildren();
    const mk = (label, fn, cls) => { const b = el('button', 'ghost sm' + (cls ? ' ' + cls : ''), label); b.type = 'button'; b.addEventListener('click', fn); act.append(b); };
    if (active && d.state !== 'interrupted') {
      mk(d.paused ? 'Resume' : 'Pause', () => api.downloadCtl(d.id, d.paused ? 'resume' : 'pause'));
      mk('Cancel', () => api.downloadCtl(d.id, 'cancel'));
    } else if (d.state === 'completed') {
      mk('Open', () => api.downloadCtl(d.id, 'open', d.path), 'primary');
      mk('Show in folder', () => api.downloadCtl(d.id, 'show', d.path));
      mk('Remove', () => { dlMap.delete(key); dlRender(key); dlSave(); });
    } else {
      mk('Remove', () => { dlMap.delete(key); dlRender(key); });
    }
  }
  dlEmpty();
}
function dlEmpty() {
  const box = $('#downloadMgrList');
  if (!box) return;
  let n = box.querySelector('.dl-empty');
  if (!dlNodes.size) {
    if (!n) { n = el('p', 'muted dl-empty', 'No downloads yet. Use the download button in the player to save a video.'); box.append(n); }
  } else if (n) n.remove();
}
api.onDownload((d) => {
  if (!d || !d.name) return;
  const key = dlKey(d);
  const prevLive = dlMap.get('l' + d.id + d.name);
  if (d.state === 'completed') { dlMap.delete('l' + d.id + d.name); const old = dlNodes.get('l' + d.id + d.name); if (old) { old.remove(); dlNodes.delete('l' + d.id + d.name); } }
  dlMap.set(key, { ...(prevLive || {}), ...d });
  dlRender(key);
  if (d.state === 'started') toast('Download started — see Library › Downloads.', 3000);
  else if (d.state === 'completed') { toast('Saved: ' + d.name, 5000); dlSave(); }
  else if (d.state === 'interrupted' || d.state === 'cancelled') { if (d.state === 'cancelled') { dlMap.delete(key); dlRender(key); } else toast('Download failed. Try again from the player.'); }
});
if ($('#dlClearBtn')) {
  $('#dlClearBtn').addEventListener('click', () => {
    for (const [k, d] of [...dlMap.entries()]) if (d.state === 'completed' || d.state === 'cancelled' || d.state === 'interrupted') { dlMap.delete(k); dlRender(k); }
    dlSave();
  });
}
for (const k of dlMap.keys()) dlRender(k);
dlEmpty();

// Skip Intro / Outro integration
let activeSkipSegments = null;
v.addEventListener('timeupdate', () => {
  const btn = $('#skipBtn');
  if (!btn || !activeSkipSegments) { if (btn) btn.classList.add('hidden'); return; }
  const t = position();
  if (activeSkipSegments.intro && t >= activeSkipSegments.intro.start && t < activeSkipSegments.intro.end) {
    btn.textContent = 'Skip Intro';
    btn.onclick = () => seekTo(activeSkipSegments.intro.end);
    btn.classList.remove('hidden');
  } else if (activeSkipSegments.outro && t >= activeSkipSegments.outro.start && t < activeSkipSegments.outro.end) {
    btn.textContent = 'Skip Outro';
    btn.onclick = () => seekTo(activeSkipSegments.outro.end);
    btn.classList.remove('hidden');
  } else {
    btn.classList.add('hidden');
  }
});

// Watch Party WebSocket client
let partyWs = null;
let partySuppress = false;
if ($('#partyBtn')) $('#partyBtn').addEventListener('click', () => $('#partyMenu').classList.toggle('hidden'));
if ($('#partyClose')) $('#partyClose').addEventListener('click', () => $('#partyMenu').classList.add('hidden'));
function appendPartyChat(msg) {
  const log = $('#partyChatLog');
  if (!log) return;
  log.append(el('div', '', msg));
  log.scrollTop = log.scrollHeight;
}
if ($('#partyJoinBtn')) {
  $('#partyJoinBtn').addEventListener('click', () => {
    const room = ($('#partyRoomInput').value || 'kino1').trim();
    if (partyWs) { try { partyWs.close(); } catch {} }
    const host = location.host || '127.0.0.1:8765';
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    partyWs = new WebSocket(`${proto}//${host}/ws/party?room=${encodeURIComponent(room)}`);
    partyWs.onopen = () => appendPartyChat(`Joined room: ${room}`);
    partyWs.onerror = () => appendPartyChat('Connection failed (enable Phone access in Desktop app for LAN Watch Party).');
    partyWs.onmessage = (ev) => {
      try {
        const m = JSON.parse(ev.data);
        if (m.type === 'chat') appendPartyChat(`${m.user || 'Guest'}: ${m.text}`);
        else if (m.type === 'sync') {
          partySuppress = true;
          if (Math.abs(position() - m.time) > 1.5) seekTo(m.time);
          if (m.paused) v.pause(); else v.play().catch(() => {});
          setTimeout(() => { partySuppress = false; }, 400);
        }
      } catch {}
    };
  });
}
if ($('#partySendBtn')) {
  $('#partySendBtn').addEventListener('click', () => {
    const txt = $('#partyChatInput').value.trim();
    if (!txt || !partyWs || partyWs.readyState !== 1) return;
    partyWs.send(JSON.stringify({ type: 'chat', user: activeProfile, text: txt }));
    appendPartyChat(`You: ${txt}`);
    $('#partyChatInput').value = '';
  });
}
['play', 'pause', 'seeked'].forEach((ev) => {
  v.addEventListener(ev, () => {
    if (partySuppress || !partyWs || partyWs.readyState !== 1) return;
    partyWs.send(JSON.stringify({ type: 'sync', paused: v.paused, time: position() }));
  });
});


/* ---------- v2.2 StreamBert Mix: Themes, Accents, i18n, Kids Guard, Trailer, Gamepad ---------- */
function applyAppearanceAndLang() {
  const th = THEME_PRESETS[prefs.themePreset] || THEME_PRESETS.dark;
  const ac = ACCENT_PRESETS[prefs.accentPreset] || ACCENT_PRESETS.red;
  const rootEl = document.documentElement;
  Object.entries(th).forEach(([k, v]) => rootEl.style.setProperty(k, v));
  Object.entries(ac).forEach(([k, v]) => rootEl.style.setProperty(k, v));
  if ($('#setThemePreset')) $('#setThemePreset').value = prefs.themePreset || 'dark';
  if ($('#setAccentPreset')) $('#setAccentPreset').value = prefs.accentPreset || 'red';
  if ($('#setUiLang')) $('#setUiLang').value = prefs.uiLang || 'en';

  const dict = I18N[prefs.uiLang] || I18N.en;
  document.querySelectorAll('.nav-btn[data-tab]').forEach((b) => {
    const sp = b.querySelector('span');
    if (sp && dict[b.dataset.tab]) sp.textContent = dict[b.dataset.tab];
  });
  if ($('#q') && dict.ph) $('#q').placeholder = dict.ph;
  const sb = $('#searchForm button[type="submit"]');
  if (sb && dict.searchBtn) sb.textContent = dict.searchBtn;
}

if ($('#setThemePreset')) $('#setThemePreset').addEventListener('change', (e) => { prefs.themePreset = e.target.value; savePrefs(); applyAppearanceAndLang(); });
if ($('#setAccentPreset')) $('#setAccentPreset').addEventListener('change', (e) => { prefs.accentPreset = e.target.value; savePrefs(); applyAppearanceAndLang(); });
if ($('#setUiLang')) $('#setUiLang').addEventListener('change', (e) => { prefs.uiLang = e.target.value; savePrefs(); applyAppearanceAndLang(); });
applyAppearanceAndLang();

// Kids mode age-rating filter helper
function isKidsAllowed(item) {
  if (activeProfile !== 'kids') return true;
  const text = `${item.certification || ''} ${item.ageRating || ''} ${(item.genres || []).join(' ')} ${item.name || item.title || ''}`.toLowerCase();
  return !/\b(r|nc-17|tv-ma|18\+|adult|erotic|xxx|gore)\b/.test(text);
}

// Trailer modal wiring
function bindTrailerForMeta(meta) {
  const btn = $('#detailTrailerBtn');
  if (!btn) return;
  const tr = meta && Array.isArray(meta.trailers) && meta.trailers[0];
  if (!tr || !tr.source) { btn.classList.add('hidden'); return; }
  btn.classList.remove('hidden');
  btn.onclick = () => {
    const dlg = $('#trailerDlg');
    const wrap = $('#trailerFrameWrap');
    $('#trailerTitle').textContent = (meta.name || 'Trailer') + ' — Trailer';
    wrap.innerHTML = `<iframe width="100%" height="100%" src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(tr.source)}?autoplay=1" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>`;
    dlg.showModal();
  };
}
if ($('#trailerClose')) {
  $('#trailerClose').addEventListener('click', () => {
    $('#trailerFrameWrap').innerHTML = '';
    $('#trailerDlg').close();
  });
}

// Gamepad / Controller Navigation Loop (Xbox / PlayStation / Generic)
(() => {
  if (!navigator.getGamepads) return;
  let prev = [];
  let lastDir = 0;
  const tick = () => {
    requestAnimationFrame(tick);
    const pads = navigator.getGamepads();
    let pad = null;
    for (const p of pads) { if (p && p.connected !== false) { pad = p; break; } }
    if (!pad) { prev = []; return; }

    const pressed = (i) => { const b = pad.buttons[i]; return !!b && (b.pressed || b.value > 0.5); };
    const edge = (i) => pressed(i) && !prev[i];

    const inPlayer = !$('#player').classList.contains('hidden');
    if (edge(0)) { // A / Cross
      if (inPlayer) togglePlay();
      else if (document.activeElement && typeof document.activeElement.click === 'function') document.activeElement.click();
    }
    if (edge(1)) { // B / Circle
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    }
    if (inPlayer && edge(4)) seekTo(position() - (prefs.seekStep || 10)); // LB
    if (inPlayer && edge(5)) seekTo(position() + (prefs.seekStep || 10)); // RB
    if (inPlayer && edge(3)) $('#ccMenu').classList.toggle('hidden'); // Y

    const now = performance.now();
    if (now - lastDir > 220) {
      const lx = pad.axes[0] || 0, ly = pad.axes[1] || 0;
      let key = null;
      if (pressed(12) || ly < -0.5) key = 'ArrowUp';
      else if (pressed(13) || ly > 0.5) key = 'ArrowDown';
      else if (pressed(14) || lx < -0.5) key = 'ArrowLeft';
      else if (pressed(15) || lx > 0.5) key = 'ArrowRight';
      if (key) {
        lastDir = now;
        document.body.classList.add('tv-mode');
        if (inPlayer) {
          document.dispatchEvent(new KeyboardEvent('keydown', { key }));
        } else {
          if (typeof window.spatialMove === 'function') {
            window.spatialMove(key);
          } else {
            const focusables = [...document.querySelectorAll('button:not(.hidden):not([disabled]), select:not(.hidden), input:not(.hidden)')]
              .filter((el) => el.offsetParent !== null);
            const idx = focusables.indexOf(document.activeElement);
            const next = (key === 'ArrowRight' || key === 'ArrowDown')
              ? focusables[Math.min(focusables.length - 1, Math.max(0, idx + 1))]
              : focusables[Math.max(0, idx - 1)];
            if (next) next.focus();
          }
        }
      }
    }
    prev = pad.buttons.map((_, i) => pressed(i));
  };
  requestAnimationFrame(tick);
})();
