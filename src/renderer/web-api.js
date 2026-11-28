'use strict';
// Used when the player is opened in a normal browser / the Android app (no Electron preload).
// It talks to the desktop app's remote server instead of Electron IPC.
(() => {
  if (window.api) return;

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
    es.addEventListener(name, (e) => listeners[name].forEach((cb) => { try { cb(JSON.parse(e.data)); } catch { /* ignore */ } })));

  window.api = {
    isDesktop: false,
    providers: () => call('/api/providers'),
    search: (provider, query) => call('/api/search', { provider, query }),
    start: (opts) => call('/api/start', opts),
    stop: () => call('/api/stop', {}),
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
