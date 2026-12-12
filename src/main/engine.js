'use strict';
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pipeline, Readable } = require('stream');
const { probe, serveTranscode, extractSubtitleVtt } = require('./ffmpeg');
const { srtToVtt, assToVtt } = require('./subtitles');
const { resolveDebrid, extractHash } = require('./debrid');
const { resolveUrl, UA } = require('./urlresolve');

const VIDEO_EXT = new Set([
  '.mp4', '.m4v', '.mkv', '.webm', '.mov', '.avi', '.ts', '.m2ts', '.wmv', '.flv', '.mpg', '.mpeg', '.ogv', '.3gp'
]);
const SUB_EXT = new Set(['.srt', '.vtt', '.ass', '.ssa']);
const MIME = {
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm',
  '.mkv': 'video/x-matroska', '.mov': 'video/quicktime', '.avi': 'video/x-msvideo'
};
// Extra fast public trackers: more peers sooner = faster start. Added only to magnets that carry few trackers.
const FAST_TRACKERS = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.tracker.cl:1337/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://open.stealth.si:80/announce',
  'udp://exodus.desync.com:6969/announce',
  'udp://tracker.openbittorrent.com:6969/announce',
  'udp://open.demonii.com:1337/announce',
  'udp://explodie.org:6969/announce',
  'udp://opentracker.io:6969/announce',
  'udp://tracker.dler.org:6969/announce',
  'https://tracker.tamersunion.org:443/announce'
];
const CACHE_DIR = path.join(os.tmpdir(), 'streamlite-cache');
const HEAD_BYTES = 4 * 1024 * 1024;
const TAIL_BYTES = 3 * 1024 * 1024;

const rmPath = (p) =>
  fs.promises.rm(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
const rmCache = (dir = this.cacheDir) => rmPath(dir);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function dirSize(dir) {
  let total = 0;
  let entries;
  try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return 0; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) total += await dirSize(full);
    else if (e.isFile()) {
      try { total += (await fs.promises.stat(full)).size; } catch { /* ignore */ }
    }
  }
  return total;
}

function canPlayDirect(ext, info) {
  if (!info) return ext === '.mp4' || ext === '.m4v' || ext === '.webm';
  const { video, audio, tenBit, hdr, audioTracks } = info;
  if (!video || tenBit || hdr) return false;
  if (audioTracks && audioTracks.length > 1) return false;
  if (ext === '.mp4' || ext === '.m4v') {
    return (video === 'h264' || video === 'av1') && (!audio || audio === 'aac' || audio === 'mp3');
  }
  if (ext === '.webm') {
    return ['vp8', 'vp9', 'av1'].includes(video) && (!audio || audio === 'opus' || audio === 'vorbis');
  }
  return false;
}

function buildPlan(info) {
  if (!info) return { video: 'x264', audio: 'aac', tenBit: false, hdr: false };
  return {
    video: info.video === 'h264' && !info.tenBit && !info.hdr ? 'copy' : 'x264',
    audio: !info.audio ? 'none' : info.audio === 'aac' ? 'copy' : 'aac',
    tenBit: !!info.tenBit,
    hdr: !!info.hdr
  };
}

function planLabel(plan, hw) {
  const audio = plan.audio === 'aac' ? ' + audio converted to AAC' : '';
  if (plan.video === 'copy') return `Remux, video copied${audio}`;
  return `Transcode (${hw === 'cpu' ? 'CPU' : 'GPU if available'})${audio}`;
}

function readTorrentFileText(file) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const s = file.createReadStream();
    const timer = setTimeout(() => { s.destroy(); reject(new Error('Subtitle read timeout')); }, 20000);
    s.on('data', (c) => chunks.push(c));
    s.on('end', () => { clearTimeout(timer); resolve(Buffer.concat(chunks).toString('utf8')); });
    s.on('error', (e) => { clearTimeout(timer); reject(e); });
  });
}

class Engine {
  constructor({ onStats, onStatus, cacheLimitGb = 0, downLimitKbps = 0, upLimitKbps = 0, cacheDir = '', customTrackers = [] }) {
    this.onStats = onStats || (() => {});
    this.onStatus = onStatus || (() => {});
    this.cacheLimitGb = Number(cacheLimitGb) || 0;
    this.downLimitKbps = Math.max(0, Number(downLimitKbps) || 0);
    this.upLimitKbps = Math.max(0, Number(upLimitKbps) || 0);
    this.cacheDir = (cacheDir && String(cacheDir).trim()) || CACHE_DIR;
    this.customTrackers = Array.isArray(customTrackers) ? customTrackers : [];
    this.session = 0;
    this.active = null;
    this.activeExternalUrl = null;
    this.torrent = null;
    this.client = null;
    this.server = null;
    this.port = 0;
    this.timer = null;
    this.probeCtrl = null;
    this._td = Promise.resolve();
  }

  async init() {
    const { default: WebTorrent } = await import('webtorrent');
    this.client = new WebTorrent({ utp: false, maxConns: 55 });
    this.client.on('error', (err) => console.error('[webtorrent]', err.message));
    this.setBandwidthLimits({ downKbps: this.downLimitKbps, upKbps: this.upLimitKbps });

    if (this.cacheLimitGb <= 0) await rmCache(this.cacheDir);
    await fs.promises.mkdir(this.cacheDir, { recursive: true });
    if (this.cacheLimitGb > 0) await this.pruneCache();

    await new Promise((resolve, reject) => {
      this.server = http.createServer((req, res) => this._handle(req, res));
      this.server.once('error', reject);
      this.server.listen(0, '127.0.0.1', () => {
        this.port = this.server.address().port;
        resolve();
      });
    });

    this.timer = setInterval(() => this._emitStats(), 1000);
  }

  setBandwidthLimits({ downKbps = 0, upKbps = 0 } = {}) {
    this.downLimitKbps = Math.max(0, Number(downKbps) || 0);
    this.upLimitKbps = Math.max(0, Number(upKbps) || 0);
    if (this.client) {
      try {
        if (typeof this.client.throttleDownload === 'function') {
          this.client.throttleDownload(this.downLimitKbps > 0 ? this.downLimitKbps * 1024 : -1);
        }
        if (typeof this.client.throttleUpload === 'function') {
          this.client.throttleUpload(this.upLimitKbps > 0 ? this.upLimitKbps * 1024 : -1);
        }
      } catch { /* ignore */ }
    }
    return { downKbps: this.downLimitKbps, upKbps: this.upLimitKbps };
  }

  async setCacheLimit(gb) {
    this.cacheLimitGb = Math.max(0, Number(gb) || 0);
    if (this.cacheLimitGb === 0 && !this.torrent) {
      await rmCache(this.cacheDir);
      await fs.promises.mkdir(this.cacheDir, { recursive: true }).catch(() => {});
    } else if (this.cacheLimitGb > 0) {
      await this.pruneCache();
    }
    return this.getCacheInfo();
  }

  async getCacheInfo() {
    const bytes = await dirSize(this.cacheDir);
    return { limitGb: this.cacheLimitGb, bytes };
  }

  async clearCache() {
    if (!this.torrent) {
      await rmCache(this.cacheDir);
      await fs.promises.mkdir(this.cacheDir, { recursive: true }).catch(() => {});
    }
    return this.getCacheInfo();
  }

  async pruneCache(keepDirName = null) {
    if (this.cacheLimitGb <= 0) return;
    const maxBytes = this.cacheLimitGb * 1024 * 1024 * 1024;
    let entries;
    try { entries = await fs.promises.readdir(this.cacheDir, { withFileTypes: true }); } catch { return; }
    const items = [];
    let total = 0;
    for (const e of entries) {
      const full = path.join(this.cacheDir, e.name);
      try {
        const st = await fs.promises.stat(full);
        const sz = e.isDirectory() ? await dirSize(full) : st.size;
        total += sz;
        items.push({ name: e.name, full, mtimeMs: st.mtimeMs, size: sz });
      } catch { /* ignore */ }
    }
    if (total <= maxBytes) return;
    items.sort((a, b) => a.mtimeMs - b.mtimeMs);
    for (const it of items) {
      if (total <= maxBytes) break;
      if (keepDirName && it.name === keepDirName) continue;
      await rmPath(it.full);
      total -= it.size;
    }
  }

  _status(text) {
    try { this.onStatus(text); } catch { /* window gone */ }
  }


  setCustomTrackers(list) {
    this.customTrackers = Array.isArray(list) ? list.map((s) => String(s).trim()).filter(Boolean) : [];
    return this.customTrackers;
  }

  async setCacheDir(dir) {
    const clean = String(dir || '').trim() || CACHE_DIR;
    this.cacheDir = clean;
    await fs.promises.mkdir(this.cacheDir, { recursive: true }).catch(() => {});
    return this.getCacheInfo();
  }

  async startLocalFile({ filePath, hw = 'auto' }) {
    if (!filePath || !fs.existsSync(filePath)) throw new Error('Local file not found.');
    const id = ++this.session;
    await this._teardown();
    if (id !== this.session) throw new Error('Cancelled');

    const stat = await fs.promises.stat(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const base = filePath.slice(0, -ext.length);
    const localSubs = [];
    for (const sExt of ['.srt', '.vtt', '.ass', '.ssa']) {
      if (fs.existsSync(base + sExt)) localSubs.push(base + sExt);
    }

    const fileUrl = `http://127.0.0.1:${this.port}/local/${id}`;
    this.active = {
      id,
      torrent: null,
      file: { name: path.basename(filePath), length: stat.size, localPath: filePath },
      ext,
      hw,
      plan: null,
      fileUrl,
      subFiles: localSubs.map((p) => ({ name: path.basename(p), localPath: p })),
      embeddedSubs: [],
      cacheSubDir: null
    };

    const ctl = new AbortController();
    this.probeCtrl = ctl;
    const info = await probe(fileUrl, 30000, ctl.signal);
    if (this.probeCtrl === ctl) this.probeCtrl = null;
    if (id !== this.session) throw new Error('Cancelled');

    const direct = canPlayDirect(ext, info);
    const plan = buildPlan(info);
    const embeddedSubs = info ? info.subtitleTracks : [];
    Object.assign(this.active, { plan, embeddedSubs });

    const torrentSubs = this.active.subFiles.map((sf, idx) => ({
      id: `tor_${idx}`,
      lang: 'EXT',
      label: sf.name,
      source: 'local',
      url: `http://127.0.0.1:${this.port}/subtitle/${id}/tor_${idx}`
    }));
    const embSubs = embeddedSubs.map((s) => ({
      id: s.id,
      lang: s.lang,
      label: s.label,
      source: 'embedded',
      url: `http://127.0.0.1:${this.port}/subtitle/${id}/${s.id}`
    }));

    return {
      name: path.basename(filePath),
      size: stat.size,
      duration: info ? info.duration : 0,
      resolution: info ? info.resolution : '',
      videoCodec: info && info.video ? info.video.toUpperCase() : '',
      directUrl: direct ? fileUrl : null,
      fileUrl,
      streamUrl: `http://127.0.0.1:${this.port}/stream/${id}`,
      downloadUrl: fileUrl,
      modeLabel: direct ? 'Local Direct Play' : planLabel(plan, hw),
      audioTracks: info ? info.audioTracks : [],
      subtitles: [...torrentSubs, ...embSubs]
    };
  }

  /** Stream any web link: direct video file, HLS playlist, or a page (YouTube, Vimeo…) via yt-dlp. */
  async startUrl({ url, hw = 'auto', debrid = null }) {
    const id = ++this.session;
    await this._teardown();
    if (id !== this.session) throw new Error('Cancelled');
    this._status('Checking link…');
    const media = await resolveUrl(url, {
      dir: path.join(os.homedir(), '.streamlite-bin'),
      onStatus: (m) => this._status(m)
    });
    if (id !== this.session) throw new Error('Cancelled');
    if (media.kind === 'torrent') return this.start({ source: media.url, hw, debrid, _torrent: true });

    const hdrObj = media.headers || {};
    const hdrString = Object.entries(hdrObj).map(([k, v]) => `${k}: ${v}\r\n`).join('');
    const hls = media.kind === 'hls';
    const ext = hls ? '.m3u8' : (media.ext || '.mp4');
    const fileUrl = hls ? media.url : `http://127.0.0.1:${this.port}/ext/${id}`;
    this.active = {
      id, torrent: null,
      file: { name: media.title || 'Video', length: media.length || 0 },
      ext, hw, plan: null, fileUrl,
      headers: hls ? hdrString : '',
      audioInput: media.audioUrl ? `http://127.0.0.1:${this.port}/extaudio/${id}` : '',
      remote: hls ? null : { url: media.url, audioUrl: media.audioUrl || '', headers: hdrObj },
      subFiles: [], embeddedSubs: [], cacheSubDir: null
    };

    this._status('Reading video & audio tracks...');
    const ctl = new AbortController();
    this.probeCtrl = ctl;
    const info = await probe(fileUrl, 30000, ctl.signal, this.active.headers);
    if (this.probeCtrl === ctl) this.probeCtrl = null;
    if (id !== this.session) throw new Error('Cancelled');
    if (info && !info.video && !media.audioUrl) throw new Error('This link has no video track.');

    const split = !!media.audioUrl;
    const direct = !hls && !split && canPlayDirect(ext, info);
    const plan = buildPlan(info);
    if (split) plan.audio = 'aac';        // audio comes from a second stream: always normalise
    Object.assign(this.active, { plan, embeddedSubs: info ? info.subtitleTracks : [] });
    const embSubs = this.active.embeddedSubs.map((s) => ({
      id: s.id, lang: s.lang, label: s.label, source: 'embedded',
      url: `http://127.0.0.1:${this.port}/subtitle/${id}/${s.id}`
    }));
    const dlName = (media.title || 'video').replace(/[\\/:*?"<>|\r\n]/g, '_') + (split || hls ? '.mp4' : ext);
    this.active.file.dlName = dlName;
    return {
      name: media.title || 'Video',
      size: media.length || 0,
      duration: (info && info.duration) || media.duration || 0,
      resolution: info ? info.resolution : '',
      videoCodec: info && info.video ? info.video.toUpperCase() : 'WEB',
      directUrl: direct ? fileUrl : null,
      fileUrl,
      streamUrl: `http://127.0.0.1:${this.port}/stream/${id}`,
      downloadUrl: `http://127.0.0.1:${this.port}/download/${id}`,
      modeLabel: direct ? 'Direct play, no re-encoding' : hls ? 'Web stream (HLS)' : planLabel(plan, hw),
      audioTracks: info ? info.audioTracks : [],
      subtitles: embSubs
    };
  }

  async start({ source, hw = 'auto', debrid = null, _torrent = false }) {
    if (typeof source !== 'string' || !/^(magnet:|https?:\/\/)/i.test(source)) {
      throw new Error('Unsupported link.');
    }
    if (!_torrent && /^https?:\/\//i.test(source) && !/\.torrent(\?|#|$)/i.test(source)) {
      return this.startUrl({ url: source, hw, debrid });
    }
    const id = ++this.session;
    await this._teardown();
    if (id !== this.session) throw new Error('Cancelled');

    // Optional Debrid direct HTTPS instant streaming (with multi-account fallback)
    if (debrid && ((debrid.provider && debrid.provider !== 'none' && debrid.apiKey) || (Array.isArray(debrid.accounts) && debrid.accounts.length))) {
      try {
        const resolved = await resolveDebrid({
          provider: debrid.provider,
          apiKey: debrid.apiKey,
          accounts: debrid.accounts,
          source,
          onStatus: (msg) => this._status(msg)
        });
        if (id !== this.session) throw new Error('Cancelled');
        if (resolved && resolved.url) {
          this.activeExternalUrl = resolved.url;
          return {
            name: resolved.name,
            size: resolved.size || 0,
            duration: 0,
            resolution: '',
            videoCodec: 'HTTPS',
            directUrl: resolved.url,
            fileUrl: resolved.url,
            streamUrl: resolved.url,
            downloadUrl: resolved.url,
            isDebrid: true,
            modeLabel: `${resolved.providerLabel} HTTPS (Instant)`,
            audioTracks: [],
            subtitles: []
          };
        }
      } catch (err) {
        if (id !== this.session) throw new Error('Cancelled');
        this._status(`Debrid fallback (${err.message || 'not cached'}) — switching to P2P...`);
      }
    }

    try {
      this._status('Finding peers...');
      const hash = extractHash(source);
      const targetDir = this.cacheLimitGb > 0 && hash
        ? path.join(this.cacheDir, hash.slice(0, 16))
        : this.cacheDir;
      await fs.promises.mkdir(targetDir, { recursive: true });
      let finalSource = source;
      if (/^magnet:/i.test(finalSource)) {
        const have = (finalSource.match(/[?&]tr=/g) || []).length;
        const extra = [...this.customTrackers, ...(have < 6 ? FAST_TRACKERS : [])]
          .filter((t) => !finalSource.includes(encodeURIComponent(t)));
        finalSource += extra.map((t) => `&tr=${encodeURIComponent(t)}`).join('');
      }
      const torrent = await this._addTorrent(finalSource, targetDir);
      if (id !== this.session) throw new Error('Cancelled');

      const videos = torrent.files.filter((f) => VIDEO_EXT.has(path.extname(f.name).toLowerCase()));
      if (!videos.length) throw new Error('This release has no playable video file.');
      const file = videos.reduce((a, b) => (b.length > a.length ? b : a));
      const ext = path.extname(file.name).toLowerCase();

      const subFiles = torrent.files.filter((f) => SUB_EXT.has(path.extname(f.name).toLowerCase()));
      torrent.files.forEach((f) => {
        if (f === file || subFiles.includes(f)) f.select();
        else f.deselect();
      });

      const pl = torrent.pieceLength;
      const first = Math.floor(file.offset / pl);
      const last = Math.floor((file.offset + file.length - 1) / pl);
      torrent.critical(first, Math.min(last, first + Math.ceil(HEAD_BYTES / pl) - 1));
      torrent.critical(Math.max(first, last - Math.ceil(TAIL_BYTES / pl) + 1), last);

      const fileUrl = `http://127.0.0.1:${this.port}/file/${id}`;
      this.active = {
        id, torrent, file, ext, hw, plan: null, fileUrl, subFiles, embeddedSubs: [],
        cacheSubDir: this.cacheLimitGb > 0 && hash ? hash.slice(0, 16) : null
      };

      this._status('Reading video & subtitle tracks...');
      const ctl = new AbortController();
      this.probeCtrl = ctl;
      const info = await probe(fileUrl, 30000, ctl.signal);
      if (this.probeCtrl === ctl) this.probeCtrl = null;
      if (id !== this.session) throw new Error('Cancelled');

      if (info && !info.video) throw new Error('This file has no video track.');
      const direct = canPlayDirect(ext, info);
      const plan = buildPlan(info);
      const embeddedSubs = info ? info.subtitleTracks : [];
      Object.assign(this.active, { plan, embeddedSubs });

      const torrentSubs = subFiles.map((sf, idx) => ({
        id: `tor_${idx}`,
        lang: 'EXT',
        label: path.basename(sf.name),
        source: 'torrent',
        url: `http://127.0.0.1:${this.port}/subtitle/${id}/tor_${idx}`
      }));
      const embSubs = embeddedSubs.map((s) => ({
        id: s.id,
        lang: s.lang,
        label: s.label,
        source: 'embedded',
        url: `http://127.0.0.1:${this.port}/subtitle/${id}/${s.id}`
      }));

      return {
        name: file.name,
        size: file.length,
        duration: info ? info.duration : 0,
        resolution: info ? info.resolution : '',
        videoCodec: info && info.video ? info.video.toUpperCase() : '',
        directUrl: direct ? fileUrl : null,
        fileUrl,
        streamUrl: `http://127.0.0.1:${this.port}/stream/${id}`,
        downloadUrl: `http://127.0.0.1:${this.port}/download/${id}`,
        modeLabel: direct ? 'Direct play, no re-encoding' : planLabel(plan, hw),
        audioTracks: info ? info.audioTracks : [],
        subtitles: [...torrentSubs, ...embSubs]
      };
    } catch (err) {
      if (id === this.session) await this._teardown();
      throw err;
    }
  }

  _addTorrent(source, targetDir) {
    return new Promise((resolve, reject) => {
      let settled = false;
      let timer = null;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      };
      const t = this.client.add(source, { path: targetDir || this.cacheDir, deselect: true });
      this.torrent = t;
      timer = setTimeout(
        () => fail(new Error('No peers responded. This release may be dead; try one with more seeders.')),
        60000
      );
      t.once('ready', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(t);
      });
      t.once('error', fail);
      t.once('close', () => fail(new Error('Cancelled')));
    });
  }

  async stop() {
    this.session += 1;
    await this._teardown();
  }

  _teardown() {
    const keepSub = this.active && this.active.cacheSubDir;
    this.active = null;
    this.activeExternalUrl = null;
    if (this.probeCtrl) { this.probeCtrl.abort(); this.probeCtrl = null; }
    const t = this.torrent;
    this.torrent = null;
    const keepCache = this.cacheLimitGb > 0;
    const run = async () => {
      if (t) {
        await Promise.race([
          new Promise((resolve) => {
            try { t.destroy({ destroyStore: !keepCache }, () => resolve()); } catch { resolve(); }
          }),
          sleep(3000)
        ]);
      }
      if (this.torrent) return;
      if (!keepCache) {
        await rmCache(this.cacheDir);
        await fs.promises.mkdir(this.cacheDir, { recursive: true }).catch(() => {});
      } else {
        await this.pruneCache(keepSub);
      }
    };
    this._td = this._td.then(run, run);
    return this._td;
  }

  async destroy() {
    clearInterval(this.timer);
    this.session += 1;
    await this._teardown();
    if (this.server) this.server.close();
    if (this.client) {
      await Promise.race([new Promise((resolve) => this.client.destroy(() => resolve())), sleep(3000)]);
    }
    if (this.cacheLimitGb <= 0) await rmCache(this.cacheDir);
    else await this.pruneCache();
  }

  _emitStats() {
    const a = this.active;
    const t = a ? a.torrent : this.torrent;
    if (!t) return;
    this.onStats({
      downSpeed: t.downloadSpeed,
      upSpeed: t.uploadSpeed,
      peers: t.numPeers,
      progress: a ? a.file.progress : 0,
      downloaded: a ? a.file.downloaded : t.downloaded
    });
  }

  _handle(req, res) {
    const host = req.headers.host || '';
    if (!host.startsWith('127.0.0.1:') && !host.startsWith('localhost:')) {
      res.writeHead(403);
      return res.end();
    }
    return this.route(req, res);
  }

  route(req, res) {
    const url = new URL(req.url, 'http://127.0.0.1');
    const subM = /^\/subtitle\/(\d+)\/([a-zA-Z0-9_]+)$/.exec(url.pathname);
    if (subM && this.active && String(this.active.id) === subM[1]) {
      return this._serveSubtitle(res, subM[2]);
    }

    const m = /^\/(file|stream|download|local|ext|extaudio)\/(\d+)$/.exec(url.pathname);
    if (!m || !this.active || String(this.active.id) !== m[2]) {
      res.writeHead(404);
      return res.end();
    }
    if (m[1] === 'ext' || m[1] === 'extaudio') return this._serveRemote(req, res, false, m[1] === 'extaudio');
    if (m[1] === 'file' || m[1] === 'local') return this._serveFile(req, res, false);
    if (m[1] === 'download') {
      const a = this.active;
      if (a.remote && a.audioInput) {
        // video + audio live in two streams: mux them while downloading
        return serveTranscode(res, {
          input: a.fileUrl, audioInput: a.audioInput, start: 0, plan: a.plan, hw: a.hw,
          extraHeaders: { 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(a.file.dlName || 'video.mp4')}` }
        });
      }
      if (a.remote) return this._serveRemote(req, res, true, false);
      if (!a.file.length && !a.file.localPath && !a.torrent) {
        return serveTranscode(res, {
          input: a.fileUrl, headers: a.headers, start: 0, plan: a.plan, hw: a.hw,
          extraHeaders: { 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(a.file.dlName || 'video.mp4')}` }
        });
      }
      return this._serveFile(req, res, true);
    }

    const start = Math.max(0, parseFloat(url.searchParams.get('start')) || 0);
    const audioIndex = Math.max(0, parseInt(url.searchParams.get('a'), 10) || 0);
    return serveTranscode(res, {
      input: this.active.fileUrl,
      start,
      plan: this.active.plan,
      hw: this.active.hw,
      audioIndex,
      headers: this.active.headers || '',
      audioInput: this.active.audioInput || ''
    });
  }

  /** Proxy for web media: adds the headers/referer a site wants and forwards Range requests. */
  async _serveRemote(req, res, download, audio) {
    const r = this.active && this.active.remote;
    const target = r ? (audio ? r.audioUrl : r.url) : '';
    if (!target) { res.writeHead(404); return res.end(); }
    const headers = { 'User-Agent': UA, ...r.headers };
    if (req.headers.range) headers.Range = req.headers.range;
    const ac = new AbortController();
    res.on('close', () => ac.abort());
    let up;
    try {
      up = await fetch(target, { headers, redirect: 'follow', signal: ac.signal });
    } catch {
      if (!res.headersSent) res.writeHead(502);
      return res.end();
    }
    const upType = up.headers.get('content-type') || '';
    const out = {
      'Content-Type': download ? 'application/octet-stream' : (/octet-stream|text\/plain/i.test(upType) || !upType ? (MIME[this.active.ext] || 'video/mp4') : upType),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store'
    };
    const cl = up.headers.get('content-length');
    const cr = up.headers.get('content-range');
    if (cl) out['Content-Length'] = cl;
    if (cr) out['Content-Range'] = cr;
    if (download) {
      const safe = (this.active.file.dlName || this.active.file.name || 'video').replace(/[\\/:*?"<>|\r\n]/g, '_');
      out['Content-Disposition'] = `attachment; filename="${safe.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(safe)}`;
    }
    res.writeHead(up.status === 200 || up.status === 206 || up.status === 416 ? up.status : 502, out);
    if (req.method === 'HEAD' || !up.body) { try { await up.body?.cancel(); } catch { /* ignore */ } return res.end(); }
    const stream = Readable.fromWeb(up.body);
    pipeline(stream, res, () => {});
    res.on('close', () => stream.destroy());
  }

  async _serveSubtitle(res, subId) {
    try {
      let vtt = '';
      if (subId.startsWith('tor_')) {
        const idx = Number(subId.slice(4));
        const sf = this.active.subFiles[idx];
        if (!sf) { res.writeHead(404); return res.end(); }
        const ext = path.extname(sf.name).toLowerCase();
        const raw = sf.localPath ? await fs.promises.readFile(sf.localPath, 'utf8') : await readTorrentFileText(sf);
        vtt = ext === '.vtt' ? raw : (ext === '.ass' || ext === '.ssa') ? assToVtt(raw) : srtToVtt(raw);
      } else if (subId.startsWith('emb_')) {
        const streamIndex = Number(subId.slice(4));
        vtt = await extractSubtitleVtt(this.active.fileUrl, streamIndex);
      } else {
        res.writeHead(404);
        return res.end();
      }
      res.writeHead(200, { 'Content-Type': 'text/vtt; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(vtt);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end(err.message || 'Subtitle error');
    }
  }

  _serveFile(req, res, download) {
    const { file, ext } = this.active;
    const total = file.length;
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store'
    };
    if (download) {
      const safe = file.name.replace(/[\\/:*?"<>|\r\n]/g, '_');
      headers['Content-Type'] = 'application/octet-stream';
      headers['Content-Disposition'] =
        `attachment; filename="${safe.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(safe)}`;
    }

    let start = 0;
    let end = total - 1;
    let status = 200;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (range && (range[1] !== '' || range[2] !== '')) {
      if (range[1] === '') {
        start = Math.max(0, total - parseInt(range[2], 10));
      } else {
        start = parseInt(range[1], 10);
        if (range[2] !== '') end = Math.min(parseInt(range[2], 10), total - 1);
      }
      if (start > end || start >= total) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        return res.end();
      }
      status = 206;
      headers['Content-Range'] = `bytes ${start}-${end}/${total}`;
    }
    headers['Content-Length'] = end - start + 1;
    res.writeHead(status, headers);
    if (req.method === 'HEAD') return res.end();

    const stream = file.localPath ? fs.createReadStream(file.localPath, { start, end }) : file.createReadStream({ start, end });
    pipeline(stream, res, () => {});
    res.on('close', () => stream.destroy());
  }
}

module.exports = { Engine, canPlayDirect, buildPlan };
