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

/* ---------- Browse ---------- */
const QUALITIES = ['all', '2160p', '1080p', '720p', '480p'];
const RANK = { '2160p': 4, '1080p': 3, '720p': 2, '576p': 1, '480p': 1 };
let results = [];
let qualityFilter = 'all';
let searchToken = 0;
let hasSearched = false; // false until a search has completed

const hwSel = $('#hw');
hwSel.value = localStorage.getItem('hw') || 'auto';
hwSel.addEventListener('change', () => localStorage.setItem('hw', hwSel.value));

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
  const token = ++searchToken;
  results = [];
  hasSearched = false;
  render(true);
  setNotice('Searching…');
  const r = await api.search($('#provider').value, q);
  if (token !== searchToken) return; // a newer search replaced this one
  if (!r.ok) {
    setNotice('Search failed: ' + r.error + '. Check your connection or try another source.', true);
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
    else if (!list.length) setNotice('No releases match these filters. Lower the minimum seeders or pick another quality.');
    else setNotice(list.length + ' releases');
  }

  list.forEach((it) => {
    const li = el('li', 'row item');
    const main = el('div');
    const title = el('div', 'title', it.title);
    title.title = it.title;
    const tags = el('div', 'tags');
    [it.quality, it.source, it.codec, it.hdr].filter((t) => t && t !== 'Unknown').forEach((t) => tags.append(el('span', 'tag' + (t === it.quality ? ' q' : ''), t)));
    main.append(title, tags);

    const seeds = el('div', 'seeds');
    if (it.seeders == null) seeds.textContent = '—';
    else { seeds.append(el('b', null, String(it.seeders)), document.createTextNode(' / ' + it.leechers)); }

    const btn = el('button', 'primary', 'Stream');
    btn.addEventListener('click', () => play(it));
    li.append(main, el('div', 'size', fmtSize(it.size)), seeds, btn);
    ul.append(li);
  });
}

/* ---------- Player ---------- */
const v = $('#video');
const stage = $('#stage');
let S = null;          // active stream info
let playToken = 0;
let dragging = false;
let lastStats = null;
let idleTimer = null;

const showView = (name) => {
  $('#browse').classList.toggle('hidden', name !== 'browse');
  $('#player').classList.toggle('hidden', name !== 'player');
};

function setOverlay(text, isError) {
  const o = $('#overlay');
  o.classList.toggle('hidden', text == null);
  o.classList.toggle('error', !!isError);
  if (text != null) $('#overlayText').textContent = text;
}

async function play(item) {
  const token = ++playToken;
  S = null;
  lastStats = null;
  showView('player');
  $('#nowTitle').textContent = item.title;
  $('#seek').disabled = true;
  updateUi();
  setOverlay('Connecting to peers…');

  const r = await api.start({ source: item.link, hw: hwSel.value });
  if (token !== playToken) return;
  if (!r.ok) { setOverlay(r.error, true); return; }

  S = { ...r.data, offset: 0, mode: r.data.directUrl ? 'direct' : 'stream' };
  load(0);
}

function load(sec) {
  const rate = Number($('#speed').value);
  if (S.mode === 'direct') {
    v.src = S.directUrl;
  } else {
    S.offset = Math.floor(sec);
    v.src = S.streamUrl + '?start=' + S.offset + '&r=' + Date.now();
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

// Direct mode: the browser turns this into HTTP Range requests, which the engine maps to torrent pieces.
// Stream mode: re-open the ffmpeg pipeline at the new offset unless that time is already buffered.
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
  $('#play').textContent = v.paused ? 'Play' : 'Pause';
  $('#mute').textContent = v.muted || v.volume === 0 ? 'Unmute' : 'Mute';
  $('#fs').textContent = document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen';
  renderStats();
}

function renderStats() {
  if (!S || !lastStats) { $('#statsBox').textContent = ''; return; }
  const s = lastStats;
  $('#statsBox').textContent = [
    'Download  ' + fmtSpeed(s.downSpeed),
    'Upload    ' + fmtSpeed(s.upSpeed),
    'Peers     ' + s.peers,
    'Fetched   ' + (s.progress * 100).toFixed(1) + '%  (' + (s.downloaded ? fmtSize(s.downloaded) : '0 B') + ')',
    'Buffered  ' + Math.round(bufferedAhead()) + 's ahead',
    'Mode      ' + S.modeLabel
  ].join('\n');
}

api.onStats((s) => { lastStats = s; renderStats(); });
api.onStatus((t) => { if (!$('#overlay').classList.contains('hidden') && !$('#overlay').classList.contains('error') && !S) setOverlay(t); });

['timeupdate', 'progress', 'play', 'pause', 'volumechange', 'durationchange'].forEach((ev) => v.addEventListener(ev, updateUi));
v.addEventListener('playing', () => setOverlay(null));
v.addEventListener('canplay', () => setOverlay(null));
v.addEventListener('waiting', () => setOverlay('Buffering…'));
v.addEventListener('error', () => {
  if (!S) return;
  if (S.mode === 'direct') { // browser rejected the file: switch to the ffmpeg pipeline at the same spot
    const at = v.currentTime;
    S.mode = 'stream';
    S.modeLabel = 'Converted by ffmpeg (browser rejected the direct file)';
    load(at);
  } else {
    setOverlay('This video could not be played. Go back and try another release.', true);
  }
});
v.addEventListener('click', togglePlay);
v.addEventListener('dblclick', toggleFs);

function togglePlay() { if (v.paused) v.play().catch(() => {}); else v.pause(); }
function toggleFs() {
  if (document.fullscreenElement) document.exitFullscreen();
  else stage.requestFullscreen().catch(() => {});
}

$('#play').addEventListener('click', togglePlay);
$('#mute').addEventListener('click', () => { v.muted = !v.muted; });
$('#vol').addEventListener('input', (e) => { v.volume = Number(e.target.value); v.muted = false; });
$('#speed').addEventListener('change', (e) => { v.defaultPlaybackRate = Number(e.target.value); v.playbackRate = Number(e.target.value); });
$('#fs').addEventListener('click', toggleFs);
$('#statsToggle').addEventListener('click', () => $('#statsBox').classList.toggle('hidden'));
$('#seek').addEventListener('input', () => { dragging = true; const d = duration(); $('#time').textContent = fmtTime((Number($('#seek').value) / 1000) * d) + ' / ' + fmtTime(d); });
$('#seek').addEventListener('change', () => { dragging = false; seekTo((Number($('#seek').value) / 1000) * duration()); });
document.querySelectorAll('.controls button, .topbar button, .controls select').forEach((c) => c.addEventListener('click', () => c.blur()));
document.addEventListener('fullscreenchange', updateUi);

async function leave() {
  playToken++;
  S = null;
  v.pause();
  v.removeAttribute('src');
  v.load();
  if (document.fullscreenElement) document.exitFullscreen();
  showView('browse');
  await api.stop();
}
$('#back').addEventListener('click', leave);

document.addEventListener('keydown', (e) => {
  if ($('#player').classList.contains('hidden')) return;
  const tag = e.target.tagName;
  if ((tag === 'INPUT' && e.target.type !== 'range') || tag === 'SELECT') return;
  switch (e.key) {
    case ' ': e.preventDefault(); togglePlay(); break;
    case 'ArrowRight': e.preventDefault(); seekTo(position() + 10); break;
    case 'ArrowLeft': e.preventDefault(); seekTo(position() - 10); break;
    case 'f': toggleFs(); break;
    case 'm': v.muted = !v.muted; break;
    case 'Escape': if (!document.fullscreenElement) leave(); break;
  }
});

// Hide controls and cursor while playing and idle.
const wake = () => {
  stage.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (!v.paused) stage.classList.add('idle'); }, 2500);
};
stage.addEventListener('mousemove', wake);
stage.addEventListener('mouseleave', () => { if (!v.paused) stage.classList.add('idle'); });
