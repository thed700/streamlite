'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { Engine } = require('./engine');
const { Remote } = require('./remote');
const providers = require('./providers');
const { searchOnline, fetchSubtitleVtt } = require('./subtitles');

let win = null;
let engine = null;
let remote = null;
let quitting = false;

const send = (channel, data) => {
  if (win && !win.isDestroyed()) win.webContents.send(channel, data);
};

const wrap = (fn) => async (_event, ...args) => {
  try {
    return { ok: true, data: await fn(...args) };
  } catch (err) {
    return { ok: false, error: (err && err.message) || String(err) };
  }
};

async function launchExternalPlayer(streamUrl) {
  if (typeof streamUrl !== 'string' || !streamUrl.startsWith(`http://127.0.0.1:${engine.port}/`)) {
    throw new Error('Invalid local stream URL.');
  }
  const candidates = process.platform === 'win32'
    ? [
        'C:\\Program Files\\VideoLAN\\VLC\\vlc.exe',
        'C:\\Program Files (x86)\\VideoLAN\\VLC\\vlc.exe',
        'vlc',
        'mpv'
      ]
    : ['vlc', 'mpv', 'celluloid', 'totem'];

  for (const bin of candidates) {
    if (bin.includes('\\') && !fs.existsSync(bin)) continue;
    try {
      await new Promise((resolve, reject) => {
        const child = spawn(bin, [streamUrl], { detached: true, stdio: 'ignore', windowsHide: false });
        child.once('error', reject);
        child.once('spawn', () => {
          child.unref();
          resolve();
        });
      });
      return { launched: path.basename(bin) };
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  await shell.openExternal(streamUrl);
  return { launched: 'system' };
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 880,
    minHeight: 580,
    show: false,
    backgroundColor: '#0c0c10',
    autoHideMenuBar: true,
    title: 'StreamLite',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      autoplayPolicy: 'no-user-gesture-required'
    }
  });
  win.setMenuBarVisibility(false);
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());

  win.webContents.session.on('will-download', (_e, item) => {
    const name = item.getFilename();
    send('download', { state: 'started', name });
    item.on('updated', () => send('download', { state: 'progress', name, received: item.getReceivedBytes(), total: item.getTotalBytes() }));
    item.once('done', (_ev, state) => send('download', { state, name, path: item.getSavePath() }));
  });

  win.on('closed', () => { win = null; });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(async () => {
    engine = new Engine({
      onStats: (s) => { send('stats', s); if (remote) remote.broadcast('stats', s); },
      onStatus: (s) => { send('status', s); if (remote) remote.broadcast('status', s); }
    });
    try {
      await engine.init();
    } catch (err) {
      dialog.showErrorBox('StreamLite could not start', (err && err.message) || String(err));
      app.exit(1);
      return;
    }

    remote = new Remote({
      engine,
      providers,
      rendererDir: path.join(__dirname, '..', 'renderer'),
      configPath: path.join(app.getPath('userData'), 'remote.json')
    });
    if (remote.cfg.enabled) remote.setEnabled(true).catch(() => { remote.cfg.enabled = false; });

    ipcMain.handle('providers:list', wrap(() => providers.list()));
    ipcMain.handle('search', wrap((id, query) => providers.search(id, String(query || ''))));
    ipcMain.handle('stream:start', wrap((opts) => engine.start(opts || {})));
    ipcMain.handle('stream:stop', wrap(() => engine.stop()));
    ipcMain.handle('subtitles:search', wrap((query) => searchOnline(query)));
    ipcMain.handle('subtitles:fetch', wrap((url) => fetchSubtitleVtt(url)));
    ipcMain.handle('player:vlc', wrap((url) => launchExternalPlayer(url)));
    ipcMain.handle('remote:info', wrap(() => remote.info()));
    ipcMain.handle('remote:set', wrap((on) => remote.setEnabled(!!on)));
    ipcMain.handle('download:start', wrap((url) => {
      if (typeof url !== 'string' || !url.startsWith(`http://127.0.0.1:${engine.port}/download/`)) {
        throw new Error('Invalid download link.');
      }
      if (!win) throw new Error('No window.');
      win.webContents.downloadURL(url);
    }));

    createWindow();
  });

  app.on('window-all-closed', () => app.quit());

  app.on('before-quit', (event) => {
    if (quitting || !engine) return;
    event.preventDefault();
    quitting = true;
    Promise.resolve(remote && remote.stop())
      .then(() => engine.destroy())
      .catch(() => {})
      .finally(() => app.exit(0));
  });
}
