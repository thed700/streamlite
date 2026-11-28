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

/* ---------- Navigation & Settings ---------- */
let currentTab = 'home';
function switchTab(tab) {
  currentTab = tab;
  $('#detailPage').classList.add('hidden');
  document.querySelectorAll('.nav-btn[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  const isSearch = tab === 'search';
  $('#tabDiscover').classList.toggle('hidden', isSearch);
  $('#tabSearch').classList.toggle('hidden', !isSearch);
  if (!isSearch) renderCatalogView();
}
document.querySelectorAll('.nav-btn[data-tab]').forEach((b) => {
  b.addEventListener('click', () => switchTab(b.dataset.tab));
});

const hwSel = $('#hw');
hwSel.value = localStorage.getItem('hw') || 'auto';
hwSel.addEventListener('change', () => localStorage.setItem('hw', hwSel.value));
$('#settingsBtn').addEventListener('click', () => $('#settingsDlg').showModal());
$('#settingsClose').addEventListener('click', () => $('#settingsDlg').close());

/* ---------- Netflix-style Catalog (Cinemeta with localStorage cache) ---------- */
const CATALOG_DEFS = [
  { id: 'pop_movies', type: 'movie', title: 'Popular - Movies', url: 'https://v3-cinemeta.strem.io/catalog/movie/top.json' },
  { id: 'pop_series', type: 'series', title: 'Popular - Series', url: 'https://v3-cinemeta.strem.io/catalog/series/top.json' },
  { id: 'top_movies', type: 'movie', title: 'Trending - Movies', url: 'https://v3-cinemeta.strem.io/catalog/movie/imdbRating.json' },
  { id: 'top_series', type: 'series', title: 'Top Rated - Series', url: 'https://v3-cinemeta.strem.io/catalog/series/imdbRating.json' }
];
const catalogData = {};

async function loadCatalog(def) {
  const cacheKey = 'cat_' + def.id;
  try {
    const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
    if (cached && Date.now() - cached.ts < 3600 * 1000 && Array.isArray(cached.items)) {
      catalogData[def.id] = cached.items;
      return;
    }
  } catch { /* ignore */ }
  try {
    const res = await fetch(def.url, { signal: AbortSignal.timeout(9000) });
    if (!res.ok) return;
    const json = await res.json();
    const items = (json.metas || []).slice(0, 24).map((m) => ({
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

function renderCatalogView() {
  const defs = CATALOG_DEFS.filter((d) =>
    currentTab === 'home' ? true : currentTab === 'movies' ? d.type === 'movie' : d.type === 'series'
  );
  const firstList = catalogData[defs[0].id] || [];
  const heroItem = firstList[0];
  const hero = $('#heroBanner');
  if (heroItem) {
    hero.style.backgroundImage = `url("${heroItem.background || heroItem.poster}")`;
    $('#heroTitle').textContent = heroItem.name;
    $('#heroMeta').textContent = [heroItem.year, heroItem.rating ? '★ ' + heroItem.rating : ''].filter(Boolean).join('  •  ');
    $('#heroDesc').textContent = heroItem.description || 'Stream instantly in HD or 4K with subtitles.';
    $('#heroPlayBtn').onclick = () => openDetail(heroItem, true);
    $('#heroInfoBtn').onclick = () => openDetail(heroItem, false);
    hero.classList.remove('hidden');
  } else {
    hero.classList.add('hidden');
  }

  const wrap = $('#catalogRows');
  wrap.replaceChildren();
  defs.forEach((def) => {
    const items = catalogData[def.id];
    if (!items || !items.length) return;
    const sec = el('section', 'cat-section');
    const head = el('div', 'cat-head');
    head.append(el('h2', null, def.title));
    const row = el('div', 'cat-row');
    items.forEach((it) => {
      const card = el('button', 'poster-card');
      card.type = 'button';
      const img = el('img', 'poster-img');
      img.loading = 'lazy';
      img.decoding = 'async';
      img.alt = it.name;
      img.src = it.poster;
      const t = el('div', 'poster-title', it.name);
      const sub = el('div', 'poster-sub', [it.year, it.rating ? '★ ' + it.rating : ''].filter(Boolean).join(' • '));
      card.append(img, t, sub);
      card.addEventListener('click', () => openDetail(it, false));
      row.append(card);
    });
    sec.append(head, row);
    wrap.append(sec);
  });
}

setTimeout(async () => {
  await Promise.allSettled(CATALOG_DEFS.map(loadCatalog));
  if (currentTab !== 'search') renderCatalogView();
}, 40);

/* ---------- Full-Bleed Stremio-Style Detail Page ---------- */
let detailItem = null;
let detailStreamsRaw = [];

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

async function openDetail(item, autoPlayBest) {
  detailItem = { ...item };
  detailStreamsRaw = [];
  renderDetailMeta(detailItem);
  $('#episodeBar').classList.toggle('hidden', item.type !== 'series');
  $('#detailStreams').replaceChildren();
  $('#detailPage').classList.remove('hidden');

  // Fetch richer metadata (logo, cast, directors, runtime, genres) in background
  if (item.id && /^tt\d+/.test(item.id)) {
    fetch(`https://v3-cinemeta.strem.io/meta/${item.type}/${item.id}.json`, { signal: AbortSignal.timeout(6000) })
      .then((r) => r.ok ? r.json() : null)
      .then((j) => {
        if (!j || !j.meta || !detailItem || detailItem.id !== item.id) return;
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
        renderDetailMeta(detailItem);
      })
      .catch(() => {});
  }

  await fetchDetailStreams(autoPlayBest);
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
  list.slice(0, 40).forEach((it) => {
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
    info.append(meta);
    const playIco = el('div', 'stream-play');
    playIco.innerHTML = '<svg class="i" style="width:16px;height:16px"><use href="#i-play"/></svg>';
    btn.append(info, playIco);
    btn.addEventListener('click', () => {
      $('#detailPage').classList.add('hidden');
      play(it, detailItem.name);
    });
    ul.append(btn);
  });
}

async function fetchDetailStreams(autoPlayBest) {
  if (!detailItem) return;
  const query = detailItem.type === 'series'
    ? `${detailItem.name} S${String(Number($('#epSeason').value) || 1).padStart(2, '0')}E${String(Number($('#epNum').value) || 1).padStart(2, '0')}`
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

  // Populate source filter dropdown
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

  if (autoPlayBest) {
    $('#detailPage').classList.add('hidden');
    play(detailStreamsRaw[0], detailItem.name);
    return;
  }
  renderDetailStreams();
}

$('#detailSourceFilter').addEventListener('change', renderDetailStreams);
$('#epFetch').addEventListener('click', () => fetchDetailStreams(false));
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
  if (r.ok) {
    r.data.forEach((p) => { const o = el('option', null, p.label); o.value = p.id; $('#provider').append(o); });
  }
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
  if (!r.ok) {
    setNotice('Search failed: ' + r.error, true);
    return;
  }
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
  if (!link) {
    setNotice('That does not look like a magnet link, .torrent URL, or info-hash.', true);
    return;
  }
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
      if (!isNaN(start) && !isNaN(end) && textLines.length) {
        cues.push({ start, end, text: textLines.join('\n') });
      }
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
  if (!activeCues.length || activeSubId === 'off') {
    box.classList.add('hidden');
    return;
  }
  const t = position() + subOffset;
  const hit = activeCues.filter((c) => t >= c.start && t <= c.end);
  if (!hit.length) {
    box.classList.add('hidden');
  } else {
    box.textContent = hit.map((c) => c.text).join('\n');
    box.classList.remove('hidden');
  }
}

function renderCcTracks() {
  const box = $('#ccTracks');
  box.replaceChildren();
  const makeBtn = (id, label) => {
    const b = el('button', 'cc-track' + (activeSubId === id ? ' active' : ''), label);
    b.type = 'button';
    b.addEventListener('click', () => selectSubtitle(id));
    box.append(b);
  };
  makeBtn('off', 'Off');
  subTracks.forEach((tr) => makeBtn(tr.id, tr.label));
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
    if (vtt) activeCues = parseVttCues(vtt);
    renderSubtitleOverlay();
  } catch {
    toast('Could not load subtitle track.');
  }
}

$('#ccBtn').addEventListener('click', () => $('#ccMenu').classList.toggle('hidden'));
$('#ccClose').addEventListener('click', () => $('#ccMenu').classList.add('hidden'));
$('#ccSyncMinus').addEventListener('click', () => { subOffset = Number((subOffset - 0.5).toFixed(1)); $('#ccSyncVal').textContent = (subOffset > 0 ? '+' : '') + subOffset.toFixed(1) + 's'; renderSubtitleOverlay(); });
$('#ccSyncPlus').addEventListener('click', () => { subOffset = Number((subOffset + 0.5).toFixed(1)); $('#ccSyncVal').textContent = (subOffset > 0 ? '+' : '') + subOffset.toFixed(1) + 's'; renderSubtitleOverlay(); });

document.querySelectorAll('.cc-sz').forEach((b) => {
  b.addEventListener('click', () => {
    document.querySelectorAll('.cc-sz').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    $('#subOverlay').classList.remove('size-s', 'size-m', 'size-l');
    $('#subOverlay').classList.add('size-' + b.dataset.sz);
  });
});
document.querySelectorAll('.cc-bg').forEach((b) => {
  b.addEventListener('click', () => {
    document.querySelectorAll('.cc-bg').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    $('#subOverlay').classList.remove('bg-none', 'bg-soft', 'bg-box');
    $('#subOverlay').classList.add('bg-' + b.dataset.bg);
  });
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
  if (!r.ok || !r.data.length) {
    listEl.append(el('p', 'muted small', 'No online subtitles found.'));
    return;
  }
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
let playToken = 0;
let dragging = false;
let lastStats = null;
let idleTimer = null;
let connectStart = 0;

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

async function play(item, friendlyTitle) {
  const token = ++playToken;
  S = null;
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

  const r = await api.start({ source: item.link, hw: hwSel.value });
  if (token !== playToken) return;
  if (!r.ok) { setOverlay(r.error, true); return; }

  S = {
    ...r.data,
    searchTitle: friendlyTitle || item.title,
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
  const label = S.mode === 'direct' ? 'Direct' : /^Remux/.test(S.modeLabel) ? 'Remux' : 'Transcode';
  b.textContent = label;
  b.title = S.modeLabel;
  b.classList.toggle('warn', label === 'Transcode');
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
}
function toggleFs() {
  if (document.fullscreenElement) document.exitFullscreen();
  else stage.requestFullscreen().catch(() => {});
}

v.addEventListener('click', togglePlay);
v.addEventListener('dblclick', toggleFs);
$('#play').addEventListener('click', togglePlay);
$('#rew').addEventListener('click', () => seekTo(position() - 10));
$('#fwd').addEventListener('click', () => seekTo(position() + 10));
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
  playToken++;
  S = null;
  v.pause();
  v.removeAttribute('src');
  v.load();
  if (document.fullscreenElement) document.exitFullscreen();
  $('#toast').classList.add('hidden');
  $('#ccMenu').classList.add('hidden');
  showView('browse');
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
    case 'ArrowRight': e.preventDefault(); seekTo(position() + 10); break;
    case 'ArrowLeft': e.preventDefault(); seekTo(position() - 10); break;
    case 'ArrowUp': e.preventDefault(); v.volume = Math.min(1, v.volume + 0.1); $('#vol').value = String(v.volume); break;
    case 'ArrowDown': e.preventDefault(); v.volume = Math.max(0, v.volume - 0.1); $('#vol').value = String(v.volume); break;
    case 'c': case 'C': $('#ccMenu').classList.toggle('hidden'); break;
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

{
  const wanted = new URLSearchParams(location.search).get('play');
  const link = wanted && parseLink(wanted);
  if (link) play({ title: titleFromLink(link), link });
}
