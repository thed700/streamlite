'use strict';
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { searchOnline, fetchSubtitleVtt } = require('./subtitles');
const { testDebrid, checkInstant } = require('./debrid');
const { checkForUpdates } = require('./updater');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8'
};
const COOKIE = 'sl_token';
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function wsEncodeText(str) {
  const payload = Buffer.from(String(str), 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function wsDecodeFrames(buf) {
  const msgs = [];
  let off = 0;
  while (off + 2 <= buf.length) {
    const opcode = buf[off] & 0x0f;
    const masked = (buf[off + 1] & 0x80) !== 0;
    let len = buf[off + 1] & 0x7f;
    let pos = off + 2;
    if (len === 126) {
      if (pos + 2 > buf.length) break;
      len = buf.readUInt16BE(pos);
      pos += 2;
    } else if (len === 127) {
      if (pos + 8 > buf.length) break;
      len = Number(buf.readBigUInt64BE(pos));
      pos += 8;
    }
    const maskPos = pos;
    if (masked) pos += 4;
    if (pos + len > buf.length) break;
    const data = Buffer.from(buf.subarray(pos, pos + len));
    if (masked) {
      for (let i = 0; i < data.length; i++) data[i] ^= buf[maskPos + (i % 4)];
    }
    if (opcode === 0x8) { msgs.push({ close: true }); }
    else if (opcode === 0x1) { msgs.push({ text: data.toString('utf8') }); }
    off = pos + len;
  }
  return { msgs, rest: buf.subarray(off) };
}


class Remote {
  constructor({ engine, providers, rendererDir, configPath, appVersion = '2.0.0' }) {
    this.engine = engine;
    this.providers = providers;
    this.rendererDir = rendererDir;
    this.configPath = configPath;
    this.appVersion = appVersion;
    this.server = null;
    this.clients = new Set();
    this.partyRooms = new Map();
    this.cfg = { enabled: false, port: 8765, token: '' };
    try {
      Object.assign(this.cfg, JSON.parse(fs.readFileSync(configPath, 'utf8')));
    } catch { /* first run */ }
    if (!/^[0-9a-f]{32}$/.test(this.cfg.token)) {
      this.cfg.token = crypto.randomBytes(16).toString('hex');
      this._save();
    }
  }

  _save() {
    try {
      fs.mkdirSync(path.dirname(this.configPath), { recursive: true });
      fs.writeFileSync(this.configPath, JSON.stringify(this.cfg));
    } catch { /* non-fatal */ }
  }

  info() {
    const ips = [];
    for (const list of Object.values(os.networkInterfaces())) {
      for (const n of list || []) if (n.family === 'IPv4' && !n.internal) ips.push(n.address);
    }
    return {
      enabled: !!this.server,
      port: this.cfg.port,
      links: ips.map((ip) => `http://${ip}:${this.cfg.port}/?t=${this.cfg.token}`)
    };
  }

  async setEnabled(on) {
    if (on && !this.server) await this._listen();
    if (!on && this.server) await this._close();
    this.cfg.enabled = !!this.server;
    this._save();
    return this.info();
  }

  _listen() {
    return new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => this._handle(req, res));
      srv.on('upgrade', (req, socket) => this._handleUpgrade(req, socket));
      srv.once('error', (err) => {
        reject(new Error(err.code === 'EADDRINUSE' ? `Port ${this.cfg.port} is already in use.` : err.message));
      });
      srv.listen(this.cfg.port, '0.0.0.0', () => {
        this.server = srv;
        resolve();
      });
    });
  }

  _close() {
    const srv = this.server;
    this.server = null;
    for (const c of this.clients) c.end();
    this.clients.clear();
    return new Promise((resolve) => {
      srv.close(() => resolve());
      if (srv.closeAllConnections) srv.closeAllConnections();
    });
  }

  stop() {
    return this.server ? this._close() : Promise.resolve();
  }

  broadcast(event, data) {
    if (!this.clients.size) return;
    const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const c of this.clients) c.write(msg);
  }


  _handleUpgrade(req, socket) {
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname !== '/ws/party') { socket.destroy(); return; }
      const key = req.headers['sec-websocket-key'];
      if (!key) { socket.destroy(); return; }
      const room = (url.searchParams.get('room') || 'default').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'default';
      const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
      socket.write(
        'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
      );
      if (!this.partyRooms.has(room)) this.partyRooms.set(room, new Set());
      const peers = this.partyRooms.get(room);
      peers.add(socket);

      let pending = Buffer.alloc(0);
      socket.on('data', (chunk) => {
        pending = Buffer.concat([pending, chunk]);
        const { msgs, rest } = wsDecodeFrames(pending);
        pending = rest;
        for (const m of msgs) {
          if (m.close) { socket.end(); return; }
          if (m.text) {
            const frame = wsEncodeText(m.text);
            for (const peer of peers) {
              if (peer !== socket && !peer.destroyed) peer.write(frame);
            }
          }
        }
      });
      const cleanup = () => {
        peers.delete(socket);
        if (!peers.size) this.partyRooms.delete(room);
      };
      socket.on('close', cleanup);
      socket.on('error', cleanup);
    } catch {
      try { socket.destroy(); } catch {}
    }
  }

  _authed(req) {
    const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([0-9a-f]+)`).exec(req.headers.cookie || '');
    const given = Buffer.from(m ? m[1] : '');
    const want = Buffer.from(this.cfg.token);
    return given.length === want.length && crypto.timingSafeEqual(given, want);
  }

  _readJson(req) {
    return new Promise((resolve, reject) => {
      if (!/json/i.test(req.headers['content-type'] || '')) return reject(new Error('Bad request'));
      let body = '';
      req.on('data', (d) => {
        body += d;
        if (body.length > 65536) { req.destroy(); reject(new Error('Too large')); }
      });
      req.on('end', () => { try { resolve(JSON.parse(body || '{}')); } catch { reject(new Error('Bad JSON')); } });
      req.on('error', reject);
    });
  }

  _rewrite(data) {
    if (!data || data.isDebrid) return data;
    const p = (u) => {
      if (!u) return u;
      if (/^https:\/\//i.test(u)) return u;
      const x = new URL(u);
      return x.pathname + x.search;
    };
    const subtitles = Array.isArray(data.subtitles)
      ? data.subtitles.map((s) => ({ ...s, url: p(s.url) }))
      : [];
    return {
      ...data,
      directUrl: p(data.directUrl),
      fileUrl: p(data.fileUrl),
      streamUrl: p(data.streamUrl),
      downloadUrl: p(data.downloadUrl),
      subtitles
    };
  }

  async _handle(req, res) {
    const url = new URL(req.url, 'http://x');

    const t = url.searchParams.get('t');
    if (t !== null) {
      const ok = t.length === this.cfg.token.length && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(this.cfg.token));
      if (ok) {
        url.searchParams.delete('t');
        res.writeHead(302, {
          'Set-Cookie': `${COOKIE}=${this.cfg.token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000`,
          Location: url.pathname + (url.search || '')
        });
        return res.end();
      }
    }
    if (!this._authed(req)) {
      res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('StreamLite: open the link shown in the desktop app (Phone access).');
    }

    try {
      if (/^\/(file|stream|download)\/\d+$/.test(url.pathname)) return this.engine.route(req, res);
      if (/^\/subtitle\/\d+\/[a-zA-Z0-9_]+$/.test(url.pathname)) return this.engine.route(req, res);

      if (url.pathname === '/api/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
        res.write(': ok\n\n');
        this.clients.add(res);
        req.on('close', () => this.clients.delete(res));
        return;
      }

      if (url.pathname.startsWith('/api/')) return await this._api(req, res, url.pathname);

      const name = url.pathname === '/' ? 'index.html' : path.basename(url.pathname);
      const file = path.join(this.rendererDir, name);
      if (!MIME[path.extname(name)] || !fs.existsSync(file)) {
        res.writeHead(404);
        return res.end();
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(name)], 'Cache-Control': 'no-cache' });
      fs.createReadStream(file).pipe(res);
    } catch {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  }

  async _api(req, res, pathname) {
    const reply = (obj, code = 200) => {
      res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(obj));
    };
    try {
      if (pathname === '/api/providers' && req.method === 'GET') return reply({ ok: true, data: this.providers.list() });
      if (pathname === '/api/addons/list' && req.method === 'GET') return reply({ ok: true, data: this.providers.getCustomAddons() });
      if (pathname === '/api/version' && req.method === 'GET') return reply({ ok: true, data: this.appVersion });
      if (pathname === '/api/update/check' && req.method === 'GET') {
        return reply({ ok: true, data: await checkForUpdates(this.appVersion) });
      }
      if (req.method !== 'POST') return reply({ ok: false, error: 'Not found' }, 404);
      const body = await this._readJson(req);
      if (pathname === '/api/search') {
        return reply({ ok: true, data: await this.providers.search(String(body.provider || 'all'), String(body.query || '')) });
      }
      if (pathname === '/api/start') {
        const data = await this.engine.start({ source: body.source, hw: body.hw || 'auto', debrid: body.debrid || null });
        return reply({ ok: true, data: this._rewrite(data) });
      }
      if (pathname === '/api/stop') {
        await this.engine.stop();
        return reply({ ok: true, data: null });
      }
      if (pathname === '/api/subtitles/search') {
        return reply({ ok: true, data: await searchOnline(String(body.query || '')) });
      }
      if (pathname === '/api/subtitles/fetch') {
        return reply({ ok: true, data: await fetchSubtitleVtt(String(body.url || '')) });
      }
      if (pathname === '/api/debrid/test') {
        return reply({ ok: true, data: await testDebrid(body) });
      }
      if (pathname === '/api/debrid/check') {
        return reply({ ok: true, data: await checkInstant(body) });
      }
      if (pathname === '/api/bandwidth/set') {
        return reply({ ok: true, data: this.engine.setBandwidthLimits(body) });
      }
      return reply({ ok: false, error: 'Not found' }, 404);
    } catch (err) {
      return reply({ ok: false, error: (err && err.message) || String(err) });
    }
  }
}

module.exports = { Remote };
