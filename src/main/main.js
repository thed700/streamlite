'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog, session } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { Engine } = require('./engine');
// Heavy / rarely used modules load on first use: faster start, lower idle memory.
const lazy = (mod, names) => Object.fromEntries(names.map((n) => [n, (...a) => require(mod)[n](...a)]));
const { testDebrid, checkInstant } = lazy('./debrid', ['testDebrid', 'checkInstant']);
const { checkForUpdates } = lazy('./updater', ['checkForUpdates']);
const providers = require('./providers');
const { searchOnline, fetchSubtitleVtt } = lazy('./subtitles', ['searchOnline', 'fetchSubtitleVtt']);
const { applyElectronNetwork } = require('./network');
const { getSkipSegments } = lazy('./skip', ['getSkipSegments']);
const { traktTest, traktScrobble, traktSyncWatchlist, anilistTest, anilistUpdateProgress } = lazy('./trakt', ['traktTest', 'traktScrobble', 'traktSyncWatchlist', 'anilistTest', 'anilistUpdateProgress']);
const { scanLocalFolders } = lazy('./localmedia', ['scanLocalFolders']);
const { loadIptvPlaylist } = lazy('./iptv', ['loadIptvPlaylist']);
const { discoverDlnaRenderers, castToDlna } = lazy('./dlna', ['discoverDlnaRenderers', 'castToDlna']);

let win = null;
let engine = null;
let remote = null;
let discord = null;
let quitting = false;
const dlItems = new Map();
let dlSeq = 0;
let engineReady = Promise.resolve();

function logCrash(kind, err) {
  try {
    const logPath = path.join(app.getPath('userData'), 'streamlite.log');
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    const msg = `[${new Date().toISOString()}] [${kind}] ${(err && (err.stack || err.message)) || String(err)}\n`;
    fs.appendFileSync(logPath, msg);
  } catch { /* ignore */ }
}

process.on('uncaughtException', (err) => logCrash('uncaughtException', err));
process.on('unhandledRejection', (err) => logCrash('unhandledRejection', err));

const send = (channel, data) => {
  if (win && !win.isDestroyed()) win.webContents.send(channel, data);
};

// wrapNow: never waits for the torrent engine (search / lists answer instantly while the engine warms up)
const wrapNow = (fn) => async (_event, ...args) => {
  try {
    return { ok: true, data: await fn(...args) };
  } catch (err) {
    return { ok: false, error: (err && err.message) || String(err) };
  }
};

const wrap = (fn) => async (_event, ...args) => {
  try {
    await engineReady;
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
  catch {
    return {
      cacheLimitGb: 0, discordRpc: false, downLimitKbps: 0, upLimitKbps: 0,
      customAddons: [], proxyUrl: '', dohProvider: 'none', cacheDir: '', customTrackers: []
    };
  }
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
    const id = ++dlSeq;
    const name = item.getFilename();
    dlItems.set(id, item);
    let lastBytes = 0;
    let lastTime = Date.now();
    let lastSend = 0;
    let speed = 0;
    const snap = (state) => ({
      id, state, name, speed,
      received: item.getReceivedBytes(), total: item.getTotalBytes(),
      paused: item.isPaused(), path: item.getSavePath()
    });
    send('download', snap('started'));
    item.on('updated', (_ev, st) => {
      const now = Date.now();
      if (now - lastTime >= 700) {
        const inst = ((item.getReceivedBytes() - lastBytes) * 1000) / (now - lastTime);
        speed = speed ? speed * 0.6 + inst * 0.4 : inst;   // smoothed
        lastBytes = item.getReceivedBytes();
        lastTime = now;
      }
      if (item.isPaused()) speed = 0;
      if (now - lastSend < 400 && st !== 'interrupted') return;   // keep the UI light: max ~2.5 updates/s
      lastSend = now;
      send('download', snap(st === 'interrupted' ? 'interrupted' : 'progress'));
    });
    item.once('done', (_ev, state) => {
      speed = 0;
      send('download', snap(state));
      dlItems.delete(id);
    });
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
    createWindow(); // show the UI immediately; the torrent engine boots in the background
    const savedSettings = loadAppSettings();
    if (Array.isArray(savedSettings.customAddons)) {
      providers.setCustomAddons(savedSettings.customAddons);
    }
    if (savedSettings.proxyUrl) {
      applyElectronNetwork(session.defaultSession, savedSettings).catch(() => {});
    }

    engine = new Engine({
      cacheLimitGb: savedSettings.cacheLimitGb || 0,
      downLimitKbps: savedSettings.downLimitKbps || 0,
      upLimitKbps: savedSettings.upLimitKbps || 0,
      cacheDir: savedSettings.cacheDir || '',
      customTrackers: savedSettings.customTrackers || [],
      onStats: (s) => { send('stats', s); if (remote) remote.broadcast('stats', s); },
      onStatus: (s) => { send('status', s); if (remote) remote.broadcast('status', s); }
    });
    engineReady = engine.init().then(() => {
      const { DiscordRPC } = require('./discord');
      const { Remote } = require('./remote');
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
    }).catch((err) => {
      logCrash('engine.init', err);
      dialog.showErrorBox('StreamLite could not start', (err && err.message) || String(err));
      app.exit(1);
    });

    ipcMain.handle('providers:list', wrapNow(() => providers.list()));
    ipcMain.handle('search', wrapNow((id, query) => providers.search(id, String(query || ''))));
    ipcMain.handle('stream:start', wrap((opts) => engine.start(opts || {})));
    ipcMain.handle('stream:startLocal', wrap((opts) => engine.startLocalFile(opts || {})));
    ipcMain.handle('stream:stop', wrap(async () => {
      if (discord) discord.clearActivity();
      return engine.stop();
    }));
    ipcMain.handle('subtitles:search', wrapNow((query) => searchOnline(query)));
    ipcMain.handle('subtitles:fetch', wrapNow((url) => fetchSubtitleVtt(url)));
    ipcMain.handle('skip:segments', wrap((opts) => getSkipSegments(opts || {})));
    ipcMain.handle('player:vlc', wrap((url) => launchExternalPlayer(url)));
    ipcMain.handle('remote:info', wrap(() => remote.info()));
    ipcMain.handle('remote:set', wrap((on) => remote.setEnabled(!!on)));
    ipcMain.handle('download:ctl', wrapNow(async (id, action, filePath) => {
      const item = dlItems.get(Number(id));
      if (action === 'pause' && item) item.pause();
      else if (action === 'resume' && item && item.canResume()) item.resume();
      else if (action === 'cancel' && item) item.cancel();
      else if (action === 'show' && filePath && fs.existsSync(filePath)) shell.showItemInFolder(filePath);
      else if (action === 'open' && filePath && fs.existsSync(filePath)) await shell.openPath(filePath);
      return true;
    }));
    ipcMain.handle('download:start', wrap((url) => {
      const isLocal = typeof url === 'string' && url.startsWith(`http://127.0.0.1:${engine.port}/download/`);
      const isDebrid = typeof url === 'string' && engine.activeExternalUrl && url === engine.activeExternalUrl;
      if (!isLocal && !isDebrid) {
        throw new Error('Invalid download link.');
      }
      if (!win) throw new Error('No window.');
      win.webContents.downloadURL(url);
    }));

    // Cache, Bandwidth, Network, Trackers, Addons
    ipcMain.handle('cache:info', wrap(() => engine.getCacheInfo()));
    ipcMain.handle('cache:set', wrap((gb) => {
      saveAppSettings({ cacheLimitGb: Number(gb) || 0 });
      return engine.setCacheLimit(gb);
    }));
    ipcMain.handle('cache:setDir', wrap(async () => {
      const res = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
      if (res.canceled || !res.filePaths.length) return { canceled: true };
      const dir = res.filePaths[0];
      saveAppSettings({ cacheDir: dir });
      await engine.setCacheDir(dir);
      return { dir };
    }));
    ipcMain.handle('cache:clear', wrap(() => engine.clearCache()));

    ipcMain.handle('bandwidth:set', wrap((opts) => {
      const limits = engine.setBandwidthLimits(opts || {});
      saveAppSettings({ downLimitKbps: limits.downKbps, upLimitKbps: limits.upKbps });
      return limits;
    }));
    ipcMain.handle('network:set', wrap(async (opts) => {
      const cfg = await applyElectronNetwork(session.defaultSession, opts || {});
      saveAppSettings(cfg);
      return cfg;
    }));
    ipcMain.handle('trackers:set', wrap((list) => {
      const clean = engine.setCustomTrackers(list);
      saveAppSettings({ customTrackers: clean });
      return clean;
    }));

    ipcMain.handle('addons:list', wrap(() => providers.getCustomAddons()));
    ipcMain.handle('addons:add', wrap(async (manifestUrl) => {
      const entry = await providers.addCustomAddon(manifestUrl);
      saveAppSettings({ customAddons: providers.getCustomAddons() });
      return { entry, list: providers.getCustomAddons() };
    }));
    ipcMain.handle('addons:remove', wrap((id) => {
      const next = providers.getCustomAddons().filter((a) => a.id !== id);
      providers.setCustomAddons(next);
      saveAppSettings({ customAddons: next });
      return next;
    }));

    // Trakt, AniList, Local Media, IPTV, DLNA
    ipcMain.handle('trakt:test', wrap((opts) => traktTest(opts || {})));
    ipcMain.handle('trakt:scrobble', wrap((opts) => traktScrobble(opts || {})));
    ipcMain.handle('trakt:sync', wrap((opts) => traktSyncWatchlist(opts || {})));
    ipcMain.handle('anilist:test', wrap((opts) => anilistTest(opts || {})));
    ipcMain.handle('anilist:update', wrap((opts) => anilistUpdateProgress(opts || {})));
    ipcMain.handle('local:pickFolder', wrap(async () => {
      const res = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
      if (res.canceled || !res.filePaths.length) return { canceled: true };
      return { folder: res.filePaths[0], items: await scanLocalFolders([res.filePaths[0]]) };
    }));
    ipcMain.handle('local:scan', wrap((folders) => scanLocalFolders(folders || [])));
    ipcMain.handle('iptv:load', wrap((opts) => loadIptvPlaylist(opts || {})));
    ipcMain.handle('dlna:discover', wrap(() => discoverDlnaRenderers()));
    ipcMain.handle('dlna:cast', wrap((opts) => castToDlna(opts.location, opts.url, opts.title)));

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
    ipcMain.handle('app:checkUpdate', wrapNow(() => checkForUpdates(app.getVersion())));
    ipcMain.handle('app:downloadUpdate', wrap((url) => {
      if (win && typeof url === 'string' && /^https:\/\//i.test(url)) win.webContents.downloadURL(url);
      return true;
    }));
    ipcMain.handle('app:openExternal', wrap((url) => {
      if (typeof url === 'string' && /^https?:\/\//i.test(url)) shell.openExternal(url);
      return true;
    }));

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
