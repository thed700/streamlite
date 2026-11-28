'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const path = require('path');
const { Engine } = require('./engine');
const { Remote } = require('./remote');
const providers = require('./providers');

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

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 780,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#0b0e14',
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
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  // Dropping a file on the window must not navigate away from the app.
  win.webContents.on('will-navigate', (e) => e.preventDefault());

  // Downloads: Electron shows the "Save as" dialog; we report progress to the page.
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
    ipcMain.handle('remote:info', wrap(() => remote.info()));
    ipcMain.handle('remote:set', wrap((on) => remote.setEnabled(!!on)));
    ipcMain.handle('download:start', wrap((url) => {
      // Only our own loopback download endpoint may be fetched.
      if (typeof url !== 'string' || !url.startsWith(`http://127.0.0.1:${engine.port}/download/`)) {
        throw new Error('Invalid download link.');
      }
      if (!win) throw new Error('No window.');
      win.webContents.downloadURL(url);
    }));

    createWindow();
  });

  app.on('window-all-closed', () => app.quit());

  // Remove the torrent and wipe the temp cache before the process exits.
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
