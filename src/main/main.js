'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const path = require('path');
const { Engine } = require('./engine');
const providers = require('./providers');

let win = null;
let engine = null;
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
    backgroundColor: '#0f1218',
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
      onStats: (s) => send('stats', s),
      onStatus: (s) => send('status', s)
    });
    try {
      await engine.init();
    } catch (err) {
      dialog.showErrorBox('StreamLite could not start', (err && err.message) || String(err));
      app.exit(1);
      return;
    }

    ipcMain.handle('providers:list', wrap(() => providers.list()));
    ipcMain.handle('search', wrap((id, query) => providers.search(id, String(query || ''))));
    ipcMain.handle('stream:start', wrap((opts) => engine.start(opts || {})));
    ipcMain.handle('stream:stop', wrap(() => engine.stop()));

    createWindow();
  });

  app.on('window-all-closed', () => app.quit());

  // Remove the torrent and wipe the temp cache before the process exits.
  app.on('before-quit', (event) => {
    if (quitting || !engine) return;
    event.preventDefault();
    quitting = true;
    engine.destroy().catch(() => {}).finally(() => app.exit(0));
  });
}
