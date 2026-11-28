'use strict';
// Used in browser (PC Remote mode) OR standalone inside the Android app (window.StreamLiteNative).
(() => {
  if (window.api) return;

  // Standalone Android mode: runs directly on the phone without needing a PC!
  if (window.StreamLiteNative) {
    const listeners = { stats: [], status: [] };
    window.__slStats = (s) => listeners.stats.forEach((cb) => { try { cb(s); } catch {} });
    window.__slStatus = (t) => listeners.status.forEach((cb) => { try { cb(t); } catch {} });

    const callNative = (method, arg) => {
      try {
        const res = arg === undefined ? window.StreamLiteNative[method]() : window.StreamLiteNative[method](JSON.stringify(arg));
        return JSON.parse(res);
      } catch (err) {
        return { ok: false, error: (err && err.message) || String(err) };
      }
    };

    const callNativeAsync = (method, arg) => new Promise((resolve) => {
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
      download: async (url) => callNative('download', { url }),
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
    download: async (url) => {
      const a = document.createElement('a');
      a.href = url;
      a.download = '';
      document.body.append(a);
      a.click();
      a.remove();
      return { ok: true };
    },
    onStats: (cb) => listeners.stats.push(cb),
    onStatus: (cb) => listeners.status.push(cb),
    onDownload: () => {}
  };
})();
