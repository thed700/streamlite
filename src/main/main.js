'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { Engine } = require('./engine');
const { Remote } = require('./remote');
const { DiscordRPC } = require('./discord');
const { testDebrid, checkInstant } = require('./debrid');
const { checkForUpdates } = require('./updater');
const providers = require('./providers');
const { searchOnline, fetchSubtitleVtt } = require('./subtitles');

let win = null;
let engine = null;
let remote = null;
let discord = null;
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

function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function loadAppSettings() {
  try { return JSON.parse(fs.readFileSync(settingsPath(), 'utf8')); }
  catch { return { cacheLimitGb: 0, discordRpc: false }; }
}

function saveAppSettings(patch) {
  const cur = loadAppSettings();
  const next = { ...cur, ...patch };
  try {
    fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
    fs.writeFileSync(settingsPath(), JSON.stringify(next));
  } catch { /* non-fatal */ }
  return next;
}

function launchExternalPlayer(streamUrl) {
  const isLocal = typeof streamUrl === 'string' && streamUrl.startsWith(`http://127.0.0.1:${engine.port}/`);
  const isDebrid = typeof streamUrl === 'string' && engine.activeExternalUrl && streamUrl === engine.activeExternalUrl;
  if (!isLocal && !isDebrid) {
    throw new Error('Invalid stream URL.');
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
      const child = spawn(bin, [streamUrl], { detached: true, stdio: 'ignore', windowsHide: false });
      child.unref();
      return { launched: path.basename(bin) };
    } catch { /* try next */ }
  }
  shell.openExternal(streamUrl);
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
    const savedSettings = loadAppSettings();

    engine = new Engine({
      cacheLimitGb: savedSettings.cacheLimitGb || 0,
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

    discord = new DiscordRPC();
    discord.setEnabled(!!savedSettings.discordRpc);

    remote = new Remote({
      engine,
      providers,
      rendererDir: path.join(__dirname, '..', 'renderer'),
      configPath: path.join(app.getPath('userData'), 'remote.json'),
      appVersion: app.getVersion()
    });
    if (remote.cfg.enabled) remote.setEnabled(true).catch(() => { remote.cfg.enabled = false; });

    ipcMain.handle('providers:list', wrap(() => providers.list()));
    ipcMain.handle('search', wrap((id, query) => providers.search(id, String(query || ''))));
    ipcMain.handle('stream:start', wrap((opts) => engine.start(opts || {})));
    ipcMain.handle('stream:stop', wrap(async () => {
      if (discord) discord.clearActivity();
      return engine.stop();
    }));
    ipcMain.handle('subtitles:search', wrap((query) => searchOnline(query)));
    ipcMain.handle('subtitles:fetch', wrap((url) => fetchSubtitleVtt(url)));
    ipcMain.handle('player:vlc', wrap((url) => launchExternalPlayer(url)));
    ipcMain.handle('remote:info', wrap(() => remote.info()));
    ipcMain.handle('remote:set', wrap((on) => remote.setEnabled(!!on)));
    ipcMain.handle('download:start', wrap((url) => {
      const isLocal = typeof url === 'string' && url.startsWith(`http://127.0.0.1:${engine.port}/download/`);
      const isDebrid = typeof url === 'string' && engine.activeExternalUrl && url === engine.activeExternalUrl;
      if (!isLocal && !isDebrid) {
        throw new Error('Invalid download link.');
      }
      if (!win) throw new Error('No window.');
      win.webContents.downloadURL(url);
    }));

    // v2.0 IPC: Cache, Discord RPC, Debrid, Updates
    ipcMain.handle('cache:info', wrap(() => engine.getCacheInfo()));
    ipcMain.handle('cache:set', wrap((gb) => {
      saveAppSettings({ cacheLimitGb: Number(gb) || 0 });
      return engine.setCacheLimit(gb);
    }));
    ipcMain.handle('cache:clear', wrap(() => engine.clearCache()));

    ipcMain.handle('discord:set', wrap((on) => {
      saveAppSettings({ discordRpc: !!on });
      if (discord) discord.setEnabled(!!on);
      return { enabled: !!on };
    }));
    ipcMain.handle('discord:update', wrap((payload) => {
      if (discord) return discord.setActivity(payload || {});
      return false;
    }));
    ipcMain.handle('discord:clear', wrap(() => {
      if (discord) discord.clearActivity();
      return true;
    }));

    ipcMain.handle('debrid:test', wrap((opts) => testDebrid(opts || {})));
    ipcMain.handle('debrid:check', wrap((opts) => checkInstant(opts || {})));

    ipcMain.handle('app:version', wrap(() => app.getVersion()));
    ipcMain.handle('app:checkUpdate', wrap(() => checkForUpdates(app.getVersion())));
    ipcMain.handle('app:openExternal', wrap((url) => {
      if (typeof url === 'string' && /^https?:\/\//i.test(url)) shell.openExternal(url);
      return true;
    }));

    createWindow();
  });

  app.on('window-all-closed', () => app.quit());

  app.on('before-quit', (event) => {
    if (quitting || !engine) return;
    event.preventDefault();
    quitting = true;
    if (discord) discord.disconnect();
    Promise.resolve(remote && remote.stop())
      .then(() => engine.destroy())
      .catch(() => {})
      .finally(() => app.exit(0));
  });
}
