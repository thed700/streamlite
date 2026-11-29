'use strict';
// Used in browser (PC Remote mode) OR standalone inside the Android app (window.StreamLiteNative).
(() => {
  if (window.api) return;

  const FALLBACK_VERSION = '2.0.0';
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
    onDownload: () => {}
  };
})();
