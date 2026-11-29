'use strict';
const net = require('net');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

// Zero-dependency Discord Rich Presence over local Discord IPC socket.
// Only connects when enabled by the user and playback is active.
const DEFAULT_CLIENT_ID = '1214628890123456512';
const OP_HANDSHAKE = 0;
const OP_FRAME = 1;
const OP_CLOSE = 2;

function getIpcPaths() {
  if (process.platform === 'win32') {
    return Array.from({ length: 10 }, (_, i) => `\\\\?\\pipe\\discord-ipc-${i}`);
  }
  const bases = [
    process.env.XDG_RUNTIME_DIR,
    process.env.TMPDIR,
    process.env.TMP,
    process.env.TEMP,
    '/tmp'
  ].filter(Boolean);
  const dirs = [];
  for (const base of [...new Set(bases)]) {
    dirs.push(base);
    dirs.push(path.join(base, 'app', 'com.discordapp.Discord'));
    dirs.push(path.join(base, 'snap.discord'));
  }
  const paths = [];
  for (const dir of dirs) {
    for (let i = 0; i < 10; i++) paths.push(path.join(dir, `discord-ipc-${i}`));
  }
  return paths;
}

function encodeFrame(op, payloadObj) {
  const data = Buffer.from(JSON.stringify(payloadObj), 'utf8');
  const header = Buffer.alloc(8);
  header.writeInt32LE(op, 0);
  header.writeInt32LE(data.length, 4);
  return Buffer.concat([header, data]);
}

class DiscordRPC {
  constructor(clientId = DEFAULT_CLIENT_ID) {
    this.clientId = clientId;
    this.socket = null;
    this.connected = false;
    this.connecting = null;
    this.enabled = false;
  }

  setEnabled(on) {
    this.enabled = !!on;
    if (!this.enabled) this.disconnect();
  }

  async _connect() {
    if (this.connected && this.socket && !this.socket.destroyed) return true;
    if (this.connecting) return this.connecting;

    this.connecting = (async () => {
      for (const ipcPath of getIpcPaths()) {
        const sock = await this._tryPath(ipcPath);
        if (sock) {
          this.socket = sock;
          this.connected = true;
          sock.on('close', () => { this.connected = false; this.socket = null; });
          sock.on('error', () => { this.connected = false; this.socket = null; });
          return true;
        }
      }
      return false;
    })();

    try {
      return await this.connecting;
    } finally {
      this.connecting = null;
    }
  }

  _tryPath(ipcPath) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(val);
      };
      const sock = net.createConnection(ipcPath);
      const timer = setTimeout(() => { sock.destroy(); done(null); }, 1200);

      sock.once('connect', () => {
        try {
          sock.write(encodeFrame(OP_HANDSHAKE, { v: 1, client_id: this.clientId }));
        } catch {
          sock.destroy();
          done(null);
        }
      });

      sock.once('data', (chunk) => {
        if (chunk.length >= 8 && chunk.readInt32LE(0) === OP_FRAME) {
          done(sock);
        } else {
          sock.destroy();
          done(null);
        }
      });

      sock.once('error', () => { sock.destroy(); done(null); });
      sock.once('close', () => done(null));
    });
  }

  async setActivity({ title, state, startTimestamp }) {
    if (!this.enabled) return false;
    const ok = await this._connect();
    if (!ok || !this.socket || this.socket.destroyed) return false;

    const activity = {
      details: String(title || 'Watching on StreamLite').slice(0, 128),
      state: String(state || 'StreamLite v2.0').slice(0, 128),
      type: 3, // Watching
      timestamps: startTimestamp ? { start: Math.floor(startTimestamp / 1000) } : undefined,
      instance: false
    };

    try {
      this.socket.write(encodeFrame(OP_FRAME, {
        cmd: 'SET_ACTIVITY',
        args: { pid: process.pid, activity },
        nonce: crypto.randomUUID()
      }));
      return true;
    } catch {
      this.disconnect();
      return false;
    }
  }

  clearActivity() {
    if (!this.connected || !this.socket || this.socket.destroyed) return;
    try {
      this.socket.write(encodeFrame(OP_FRAME, {
        cmd: 'SET_ACTIVITY',
        args: { pid: process.pid, activity: null },
        nonce: crypto.randomUUID()
      }));
    } catch {
      this.disconnect();
    }
  }

  disconnect() {
    if (this.socket && !this.socket.destroyed) {
      try { this.socket.write(encodeFrame(OP_CLOSE, {})); } catch { /* ignore */ }
      try { this.socket.end(); this.socket.destroy(); } catch { /* ignore */ }
    }
    this.socket = null;
    this.connected = false;
  }
}

module.exports = { DiscordRPC };
