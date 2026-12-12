'use strict';
// Used in browser (PC Remote mode) OR standalone inside the Android app (window.StreamLiteNative).
(() => {
  if (window.api) return;

  const FALLBACK_VERSION = '2.4.0';
  const GITHUB_RELEASES_URL = 'https://api.github.com/repos/thed700/streamlite/releases/latest';

  function parseSemver(v) {
    const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(v || ''));
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
  }

  function isNewerVersion(latest, current) {
    const a = parseSemver(latest);
    const b = parseSemver(current);
    for (let i = 0; i < 3; i++) {
      if (a[i] > b[i]) return true;
      if (a[i] < b[i]) return false;
    }
    return false;
  }

  async function clientCheckUpdate(currentVersion) {
    try {
      const res = await fetch(GITHUB_RELEASES_URL, {
        headers: { Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(8000)
      });
      if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
      const data = await res.json();
      const tag = String(data.tag_name || '').trim();
      return {
        ok: true,
        data: {
          currentVersion,
          latestVersion: tag.replace(/^v/i, '') || currentVersion,
          tagName: tag,
          updateAvailable: !!tag && isNewerVersion(tag, currentVersion),
          releaseUrl: data.html_url || 'https://github.com/thed700/streamlite/releases',
          notes: String(data.body || '').slice(0, 500)
        }
      };
    } catch (err) {
      return { ok: false, error: (err && err.message) || 'Update check failed' };
    }
  }


  async function clientIptvLoad({ m3uUrl }) {
    try {
      const res = await fetch(m3uUrl, { signal: AbortSignal.timeout(12000) });
      if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
      const lines = (await res.text()).replace(/\r\n?/g, '\n').split('\n');
      const channels = [];
      let cur = null;
      for (const raw of lines) {
        const line = raw.trim();
        if (!line) continue;
        if (line.startsWith('#EXTINF:')) {
          const nameM = /,([^,]+)$/.exec(line);
          const logoM = /tvg-logo="([^"]*)"/i.exec(line);
          const groupM = /group-title="([^"]*)"/i.exec(line);
          cur = { name: nameM ? nameM[1].trim() : 'Channel', logo: logoM ? logoM[1].trim() : '', group: groupM ? groupM[1].trim() : 'Live TV' };
        } else if (!line.startsWith('#') && /^https?:\/\//i.test(line)) {
          channels.push({ id: `iptv_${channels.length}`, name: (cur && cur.name) || `Channel ${channels.length + 1}`, logo: (cur && cur.logo) || '', group: (cur && cur.group) || 'Live TV', url: line });
          cur = null;
        }
      }
      return { ok: true, data: channels.slice(0, 500) };
    } catch (e) {
      return { ok: false, error: (e && e.message) || 'IPTV load failed' };
    }
  }

  // Standalone Android mode: runs directly on the phone/TV without needing a PC!
  if (window.StreamLiteNative) {
    const listeners = { stats: [], status: [] };
    window.__slStats = (s) => listeners.stats.forEach((cb) => { try { cb(s); } catch {} });
    window.__slStatus = (t) => listeners.status.forEach((cb) => { try { cb(t); } catch {} });

    const callNative = (method, arg) => {
      try {
        if (typeof window.StreamLiteNative[method] !== 'function') {
          return { ok: false, error: 'Unsupported on this Android build' };
        }
        const res = arg === undefined
          ? window.StreamLiteNative[method]()
          : window.StreamLiteNative[method](JSON.stringify(arg));
        return JSON.parse(res);
      } catch (err) {
        return { ok: false, error: (err && err.message) || String(err) };
      }
    };

    const callNativeAsync = (method, arg) => new Promise((resolve) => {
      if (typeof window.StreamLiteNative[method] !== 'function') {
        resolve({ ok: false, error: 'Unsupported on this Android build' });
        return;
      }
      const cbId = 'cb_' + Math.random().toString(36).slice(2);
      window[cbId] = (jsonStr) => {
        delete window[cbId];
        try { resolve(JSON.parse(jsonStr)); } catch (e) { resolve({ ok: false, error: String(e) }); }
      };
      window.StreamLiteNative[method](JSON.stringify(arg || {}), cbId);
    });

    window.api = {
      isDesktop: false,
      isAndroidStandalone: true,
      providers: async () => callNative('providers'),
      search: (provider, query) => callNativeAsync('searchAsync', { provider, query }),
      start: (opts) => callNativeAsync('startAsync', opts),
      stop: async () => callNative('stop'),
      searchSubtitles: (query) => callNativeAsync('searchSubtitlesAsync', { query }),
      fetchSubtitle: (url) => callNativeAsync('fetchSubtitleAsync', { url }),
      openVlc: async (url) => callNative('openVlc', { url }),
      castStream: async (url, title) => callNative('castStream', { url, title }),
      download: async (url) => callNative('download', { url }),
      cacheInfo: async () => callNative('cacheInfo'),
      cacheSet: async (gb) => callNative('setCacheLimit', { limitGb: Number(gb) || 0 }),
      cacheClear: async () => callNative('clearCache'),
      bandwidthSet: async () => ({ ok: true, data: { downKbps: 0, upKbps: 0 } }),
      addonsList: async () => ({ ok: true, data: [] }),
      addonsAdd: async () => ({ ok: false, error: 'Custom addons are available on Desktop.' }),
      addonsRemove: async () => ({ ok: true, data: [] }),
      skipSegments: async () => ({ ok: true, data: null }),
      iptvLoad: clientIptvLoad,
      networkSet: async () => ({ ok: true }),
      trackersSet: async () => ({ ok: true }),
      cacheSetDir: async () => ({ ok: false, error: 'Desktop only' }),
      dlnaDiscover: async () => ({ ok: true, data: [] }),
      dlnaCast: async () => ({ ok: false, error: 'Use Cast button on Android' }),
      localPickFolder: async () => ({ ok: false, error: 'Desktop only' }),
      localScan: async () => ({ ok: true, data: [] }),
      traktTest: async () => ({ ok: false, error: 'Desktop only' }),
      traktScrobble: async () => ({ ok: true }),
      traktSync: async () => ({ ok: true, data: [] }),
      anilistTest: async () => ({ ok: false, error: 'Desktop only' }),
      anilistUpdate: async () => ({ ok: true }),
      downloadUpdate: async (u) => { window.open(u, '_blank'); return { ok: true }; },
      discordSet: async () => ({ ok: true, data: { enabled: false } }),
      discordUpdate: async () => ({ ok: true }),
      discordClear: async () => ({ ok: true }),
      debridTest: (opts) => callNativeAsync('debridTestAsync', opts),
      debridCheck: (opts) => callNativeAsync('debridCheckAsync', opts),
      appVersion: async () => ({ ok: true, data: FALLBACK_VERSION }),
      checkUpdate: () => clientCheckUpdate(FALLBACK_VERSION),
      openExternal: async (url) => {
        window.open(url, '_blank');
        return { ok: true };
      },
      onStats: (cb) => listeners.stats.push(cb),
      onStatus: (cb) => listeners.status.push(cb),
      downloadCtl: async () => ({ ok: true }),
      onDownload: () => {}
    };
    return;
  }

  // PC Remote Mode (browser or Android connected to PC)
  const call = async (path, body) => {
    try {
      const res = await fetch(path, body === undefined ? {} : {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (res.status === 401) return { ok: false, error: 'Not authorised. Open the link from the desktop app again.' };
      return await res.json();
    } catch {
      return { ok: false, error: 'Cannot reach the StreamLite desktop app. Is it running and on the same network?' };
    }
  };

  const listeners = { stats: [], status: [] };
  const es = new EventSource('/api/events');
  ['stats', 'status'].forEach((name) =>
    es.addEventListener(name, (e) => listeners[name].forEach((cb) => { try { cb(JSON.parse(e.data)); } catch {} })));

  window.api = {
    isDesktop: false,
    providers: () => call('/api/providers'),
    search: (provider, query) => call('/api/search', { provider, query }),
    start: (opts) => call('/api/start', opts),
    stop: () => call('/api/stop', {}),
    searchSubtitles: (query) => call('/api/subtitles/search', { query }),
    fetchSubtitle: (url) => call('/api/subtitles/fetch', { url }),
    openVlc: async () => ({ ok: false, error: 'Open in VLC is only available on Desktop or Android Standalone.' }),
    castStream: async () => ({ ok: false, error: 'Cast is available in the Android app.' }),
    download: async (url) => {
      const a = document.createElement('a');
      a.href = url;
      a.download = '';
      document.body.append(a);
      a.click();
      a.remove();
      return { ok: true };
    },
    cacheInfo: async () => ({ ok: true, data: { limitGb: 0, bytes: 0 } }),
    cacheSet: async () => ({ ok: true, data: { limitGb: 0, bytes: 0 } }),
    cacheClear: async () => ({ ok: true, data: { limitGb: 0, bytes: 0 } }),
    bandwidthSet: (opts) => call('/api/bandwidth/set', opts),
    addonsList: () => call('/api/addons/list'),
    addonsAdd: async () => ({ ok: false, error: 'Manage addons on Desktop.' }),
    addonsRemove: async () => ({ ok: false, error: 'Manage addons on Desktop.' }),
      skipSegments: async () => ({ ok: true, data: null }),
      iptvLoad: clientIptvLoad,
      networkSet: async () => ({ ok: true }),
      trackersSet: async () => ({ ok: true }),
      cacheSetDir: async () => ({ ok: false, error: 'Desktop only' }),
      dlnaDiscover: async () => ({ ok: true, data: [] }),
      dlnaCast: async () => ({ ok: false, error: 'Use Cast button on Android' }),
      localPickFolder: async () => ({ ok: false, error: 'Desktop only' }),
      localScan: async () => ({ ok: true, data: [] }),
      traktTest: async () => ({ ok: false, error: 'Desktop only' }),
      traktScrobble: async () => ({ ok: true }),
      traktSync: async () => ({ ok: true, data: [] }),
      anilistTest: async () => ({ ok: false, error: 'Desktop only' }),
      anilistUpdate: async () => ({ ok: true }),
      downloadUpdate: async (u) => { window.open(u, '_blank'); return { ok: true }; },
    discordSet: async () => ({ ok: true, data: { enabled: false } }),
    discordUpdate: async () => ({ ok: true }),
    discordClear: async () => ({ ok: true }),
    debridTest: (opts) => call('/api/debrid/test', opts),
    debridCheck: (opts) => call('/api/debrid/check', opts),
    appVersion: () => call('/api/version'),
    checkUpdate: () => call('/api/update/check'),
    openExternal: async (url) => { window.open(url, '_blank'); return { ok: true }; },
    onStats: (cb) => listeners.stats.push(cb),
    onStatus: (cb) => listeners.status.push(cb),
    downloadCtl: async () => ({ ok: true }),
    onDownload: () => {}
  };
})();
