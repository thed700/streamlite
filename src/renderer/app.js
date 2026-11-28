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

/* ---------- Links ---------- */
function parseLink(raw) {
  const s = String(raw || '').trim();
  if (/^[0-9a-f]{40}$/i.test(s) || /^[A-Z2-7]{32}$/i.test(s)) return 'magnet:?xt=urn:btih:' + s;
  if (/^magnet:\?/i.test(s) && /[?&]xt=urn:btih:/i.test(s)) return s;
  if (/^https?:\/\/\S+$/i.test(s)) return s;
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
  const link = parseLink($('#linkInput').value);
  if (!link) {
    setNotice('That does not look like a magnet link, a .torrent URL or an info-hash.', true);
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

/* ---------- Phone access (desktop app only) ---------- */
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

// The Android wrapper app exposes a small bridge so the user can switch PCs.
if (window.StreamLiteAndroid) {
  $('#changeServer').classList.remove('hidden');
  $('#changeServer').addEventListener('click', () => window.StreamLiteAndroid.changeServer());
}

/* ---------- Player ---------- */
const v = $('#video');
const stage = $('#stage');
let S = null;          // active stream info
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

// Live numbers on the loading screen so a slow torrent never looks frozen.
function updateOverlayDetail() {
  if (!overlayVisible() || S) { return; }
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

async function play(item) {
  const token = ++playToken;
  S = null;
  lastStats = null;
  connectStart = Date.now();
  showView('player');
  $('#nowTitle').textContent = item.title;
  $('#modeBadge').classList.add('hidden');
  $('#statsBox').classList.add('hidden');
  $('#seek').disabled = true;
  updateUi();
  setOverlay('Connecting to peers…');
  updateOverlayDetail();

  const r = await api.start({ source: item.link, hw: hwSel.value });
  if (token !== playToken) return;
  if (!r.ok) { setOverlay(r.error, true); return; }

  S = { ...r.data, offset: 0, mode: r.data.directUrl ? 'direct' : 'stream' };
  showBadge();
  load(0);
}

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
    v.src = S.streamUrl + (S.streamUrl.includes('?') ? '&' : '?') + 'start=' + S.offset + '&r=' + Date.now();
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

  setIcon($('#play'), v.paused ? 'play' : 'pause');
  $('#play').setAttribute('aria-label', v.paused ? 'Play' : 'Pause');
  const muted = v.muted || v.volume === 0;
  setIcon($('#mute'), muted ? 'mute' : 'vol');
  $('#mute').setAttribute('aria-label', muted ? 'Unmute' : 'Mute');
  setIcon($('#fs'), document.fullscreenElement ? 'fsx' : 'fs');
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
  if (S.mode === 'direct') { // browser rejected the file: switch to the ffmpeg pipeline at the same spot
    const at = v.currentTime;
    S.mode = 'stream';
    S.modeLabel = 'Converted by ffmpeg (browser rejected the direct file)';
    showBadge();
    load(at);
  } else {
    setOverlay('This video could not be played. Go back and try another release.', true);
  }
});

function flashBig() {
  const b = $('#bigPlay');
  setIcon(b, v.paused ? 'pause' : 'play'); // shows the action that was just performed
  b.classList.remove('hidden');
  b.style.animation = 'none';
  void b.offsetWidth;
  b.style.animation = '';
  clearTimeout(flashBig.t);
  flashBig.t = setTimeout(() => b.classList.add('hidden'), 600);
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

// Hover time preview on the timeline.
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
  showView('browse');
  await api.stop();
}
$('#back').addEventListener('click', leave);

document.addEventListener('keydown', (e) => {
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
    case 'f': toggleFs(); break;
    case 'm': v.muted = !v.muted; break;
    case 'Escape': if (!document.fullscreenElement) leave(); break;
  }
});

// Hide controls and cursor while playing and idle (mouse or touch).
function wake() {
  stage.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (!v.paused) stage.classList.add('idle'); }, 2800);
}
stage.addEventListener('mousemove', wake);
stage.addEventListener('pointerdown', wake);
stage.addEventListener('mouseleave', () => { if (!v.paused) stage.classList.add('idle'); });
v.addEventListener('pause', wake);

/* ---------- Open a link passed in the address (?play=magnet…) ---------- */
{
  const wanted = new URLSearchParams(location.search).get('play');
  const link = wanted && parseLink(wanted);
  if (link) play({ title: titleFromLink(link), link });
}
