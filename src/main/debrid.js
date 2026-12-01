'use strict';

// Real-Debrid, TorBox, AllDebrid, and Premiumize HTTPS instant streaming client.
// Zero external dependencies — uses built-in Node 22 fetch.
const VIDEO_EXT_RE = /\.(mp4|m4v|mkv|webm|mov|avi|ts|m2ts|wmv|flv|mpg|mpeg)$/i;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function extractHash(source) {
  const s = String(source || '').trim();
  if (/^[a-f0-9]{40}$/i.test(s)) return s.toLowerCase();
  const m = /btih:([a-f0-9]{40})/i.exec(s);
  return m ? m[1].toLowerCase() : null;
}

function toMagnet(source) {
  const s = String(source || '').trim();
  if (/^magnet:\?/i.test(s)) return s;
  const h = extractHash(s);
  return h ? `magnet:?xt=urn:btih:${h}` : null;
}

async function fetchJson(url, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    signal: AbortSignal.timeout(opts.timeout || 15000)
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-json */ }
  if (!res.ok) {
    const msg = (json && (json.error && (json.error.message || json.error) || json.detail || json.message)) || `HTTP ${res.status}`;
    const err = new Error(String(msg));
    err.status = res.status;
    throw err;
  }
  return json;
}

/* ---------- Real-Debrid ---------- */
async function rdTest(apiKey) {
  const u = await fetchJson('https://api.real-debrid.com/rest/1.0/user', {
    headers: { Authorization: `Bearer ${apiKey}` }
  });
  return {
    provider: 'realdebrid',
    username: u.username || u.email || 'Connected',
    plan: u.type || 'premium',
    expires: u.expiration || ''
  };
}

async function rdCheckInstant(apiKey, hashes) {
  const cached = {};
  const clean = [...new Set((hashes || []).map((h) => String(h || '').toLowerCase()).filter((h) => /^[a-f0-9]{40}$/.test(h)))];
  for (let i = 0; i < clean.length; i += 40) {
    const chunk = clean.slice(i, i + 40);
    try {
      const data = await fetchJson(
        `https://api.real-debrid.com/rest/1.0/torrents/instantAvailability/${chunk.join('/')}`,
        { headers: { Authorization: `Bearer ${apiKey}` }, timeout: 8000 }
      );
      if (data && typeof data === 'object') {
        for (const h of chunk) {
          const entry = data[h];
          if (entry && Array.isArray(entry.rd) && entry.rd.length > 0) cached[h] = true;
        }
      }
    } catch {
      break;
    }
  }
  return cached;
}

async function rdResolve(apiKey, source, onStatus) {
  const magnet = toMagnet(source);
  if (!magnet) throw new Error('Debrid requires a magnet link or infoHash.');
  const auth = { Authorization: `Bearer ${apiKey}` };

  if (onStatus) onStatus('Sending torrent to Real-Debrid...');
  const added = await fetchJson('https://api.real-debrid.com/rest/1.0/torrents/addMagnet', {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ magnet }).toString()
  });
  const torrentId = added && added.id;
  if (!torrentId) throw new Error('Real-Debrid did not return a torrent ID.');

  try {
    let info = await fetchJson(`https://api.real-debrid.com/rest/1.0/torrents/info/${torrentId}`, { headers: auth });
    const files = Array.isArray(info.files) ? info.files : [];
    const videos = files.filter((f) => VIDEO_EXT_RE.test(f.path || ''));
    const target = (videos.length ? videos : files).reduce((a, b) => ((b.bytes || 0) > (a.bytes || 0) ? b : a), files[0]);
    const fileSel = target && target.id != null ? String(target.id) : 'all';

    await fetchJson(`https://api.real-debrid.com/rest/1.0/torrents/selectFiles/${torrentId}`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ files: fileSel }).toString()
    });

    if (onStatus) onStatus('Checking Real-Debrid instant cache...');
    for (let i = 0; i < 12; i++) {
      info = await fetchJson(`https://api.real-debrid.com/rest/1.0/torrents/info/${torrentId}`, { headers: auth });
      if (info.status === 'downloaded' && Array.isArray(info.links) && info.links.length) break;
      if (['magnet_error', 'error', 'virus', 'dead'].includes(info.status)) {
        throw new Error(`Real-Debrid status: ${info.status}`);
      }
      await sleep(1000);
    }

    if (!info.links || !info.links.length) {
      throw new Error('Not instantly cached on Real-Debrid.');
    }

    if (onStatus) onStatus('Unrestricting HTTPS stream link...');
    const unres = await fetchJson('https://api.real-debrid.com/rest/1.0/unrestrict/link', {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ link: info.links[0] }).toString()
    });
    if (!unres || !unres.download) throw new Error('Real-Debrid failed to unrestrict stream link.');

    return {
      url: unres.download,
      name: unres.filename || (target && target.path ? target.path.split('/').pop() : 'Real-Debrid Stream'),
      size: unres.filesize || (target && target.bytes) || 0,
      providerLabel: 'Real-Debrid'
    };
  } catch (err) {
    // Clean up uncached magnet from RD queue
    fetch(`https://api.real-debrid.com/rest/1.0/torrents/delete/${torrentId}`, {
      method: 'DELETE',
      headers: auth,
      signal: AbortSignal.timeout(4000)
    }).catch(() => {});
    throw err;
  }
}

/* ---------- TorBox ---------- */
async function tbTest(apiKey) {
  const res = await fetchJson('https://api.torbox.app/v1/api/user/me?settings=false', {
    headers: { Authorization: `Bearer ${apiKey}` }
  });
  const d = (res && res.data) || {};
  return {
    provider: 'torbox',
    username: d.email || d.customer || 'Connected',
    plan: d.plan != null ? `Plan ${d.plan}` : 'Active',
    expires: d.premium_expires_at || ''
  };
}

async function tbCheckInstant(apiKey, hashes) {
  const cached = {};
  const clean = [...new Set((hashes || []).map((h) => String(h || '').toLowerCase()).filter((h) => /^[a-f0-9]{40}$/.test(h)))];
  for (let i = 0; i < clean.length; i += 40) {
    const chunk = clean.slice(i, i + 40);
    try {
      const data = await fetchJson(
        `https://api.torbox.app/v1/api/torrents/checkcached?hash=${encodeURIComponent(chunk.join(','))}&format=object`,
        { headers: { Authorization: `Bearer ${apiKey}` }, timeout: 8000 }
      );
      const map = data && data.data;
      if (map && typeof map === 'object') {
        for (const h of chunk) {
          if (map[h]) cached[h] = true;
        }
      }
    } catch {
      break;
    }
  }
  return cached;
}

async function tbResolve(apiKey, source, onStatus) {
  const magnet = toMagnet(source);
  if (!magnet) throw new Error('Debrid requires a magnet link or infoHash.');
  const auth = { Authorization: `Bearer ${apiKey}` };

  if (onStatus) onStatus('Sending torrent to TorBox...');
  const form = new FormData();
  form.append('magnet', magnet);
  form.append('seed', '1');
  form.append('allow_zip', 'false');

  const created = await fetchJson('https://api.torbox.app/v1/api/torrents/createtorrent', {
    method: 'POST',
    headers: auth,
    body: form
  });
  const torrentId = created && created.data && (created.data.torrent_id || created.data.id);
  if (!torrentId) throw new Error('TorBox did not return a torrent ID.');

  if (onStatus) onStatus('Checking TorBox instant cache...');
  let targetFile = null;
  for (let i = 0; i < 10; i++) {
    const list = await fetchJson(`https://api.torbox.app/v1/api/torrents/mylist?id=${torrentId}&bypass_cache=true`, {
      headers: auth
    });
    const item = Array.isArray(list.data) ? list.data[0] : list.data;
    if (item && (item.download_finished || item.cached) && Array.isArray(item.files) && item.files.length) {
      const videos = item.files.filter((f) => VIDEO_EXT_RE.test(f.name || f.short_name || ''));
      targetFile = (videos.length ? videos : item.files).reduce((a, b) => ((b.size || 0) > (a.size || 0) ? b : a));
      break;
    }
    await sleep(1000);
  }

  if (!targetFile) throw new Error('Not instantly cached on TorBox.');

  if (onStatus) onStatus('Requesting TorBox HTTPS stream link...');
  const dl = await fetchJson(
    `https://api.torbox.app/v1/api/torrents/requestdl?token=${encodeURIComponent(apiKey)}&torrent_id=${torrentId}&file_id=${targetFile.id}&zip_link=false`,
    { headers: auth }
  );
  if (!dl || !dl.data) throw new Error('TorBox failed to generate stream link.');

  return {
    url: dl.data,
    name: targetFile.short_name || targetFile.name || 'TorBox Stream',
    size: targetFile.size || 0,
    providerLabel: 'TorBox'
  };
}

/* ---------- AllDebrid ---------- */
async function adTest(apiKey) {
  const res = await fetchJson(`https://api.alldebrid.com/v4/user?agent=StreamLite&apikey=${encodeURIComponent(apiKey)}`);
  if (res && res.status !== 'success') throw new Error((res.error && res.error.message) || 'AllDebrid auth failed');
  const u = (res && res.data && res.data.user) || {};
  return {
    provider: 'alldebrid',
    username: u.username || u.email || 'Connected',
    plan: u.isPremium ? 'Premium' : 'Free',
    expires: u.premiumUntil ? new Date(u.premiumUntil * 1000).toISOString() : ''
  };
}

async function adCheckInstant(apiKey, hashes) {
  const cached = {};
  const clean = [...new Set((hashes || []).map((h) => String(h || '').toLowerCase()).filter((h) => /^[a-f0-9]{40}$/.test(h)))];
  for (let i = 0; i < clean.length; i += 25) {
    const chunk = clean.slice(i, i + 25);
    try {
      const params = chunk.map((h) => `magnets[]=${encodeURIComponent(h)}`).join('&');
      const data = await fetchJson(
        `https://api.alldebrid.com/v4/magnet/instant?agent=StreamLite&apikey=${encodeURIComponent(apiKey)}&${params}`,
        { timeout: 8000 }
      );
      const list = data && data.data && Array.isArray(data.data.magnets) ? data.data.magnets : [];
      for (const m of list) {
        if (m && m.instant && m.hash) cached[String(m.hash).toLowerCase()] = true;
      }
    } catch {
      break;
    }
  }
  return cached;
}

async function adResolve(apiKey, source, onStatus) {
  const magnet = toMagnet(source);
  if (!magnet) throw new Error('Debrid requires a magnet link or infoHash.');
  if (onStatus) onStatus('Sending torrent to AllDebrid...');
  const up = await fetchJson(
    `https://api.alldebrid.com/v4/magnet/upload?agent=StreamLite&apikey=${encodeURIComponent(apiKey)}&magnets[]=${encodeURIComponent(magnet)}`
  );
  const mag = up && up.data && Array.isArray(up.data.magnets) && up.data.magnets[0];
  if (!mag || !mag.id) throw new Error('AllDebrid did not return a magnet ID.');

  if (!mag.ready) {
    throw new Error('Not instantly cached on AllDebrid.');
  }
  const st = await fetchJson(
    `https://api.alldebrid.com/v4/magnet/status?agent=StreamLite&apikey=${encodeURIComponent(apiKey)}&id=${mag.id}`
  );
  const links = (st && st.data && st.data.magnets && st.data.magnets.links) || [];
  const videos = links.filter((l) => VIDEO_EXT_RE.test(l.filename || ''));
  const target = (videos.length ? videos : links).reduce((a, b) => ((b.size || 0) > (a.size || 0) ? b : a), links[0]);
  if (!target || !target.link) throw new Error('No streamable file in AllDebrid torrent.');

  if (onStatus) onStatus('Unlocking AllDebrid HTTPS stream link...');
  const unlocked = await fetchJson(
    `https://api.alldebrid.com/v4/link/unlock?agent=StreamLite&apikey=${encodeURIComponent(apiKey)}&link=${encodeURIComponent(target.link)}`
  );
  const dl = unlocked && unlocked.data && unlocked.data.link;
  if (!dl) throw new Error('AllDebrid failed to unlock stream link.');
  return {
    url: dl,
    name: unlocked.data.filename || target.filename || 'AllDebrid Stream',
    size: unlocked.data.filesize || target.size || 0,
    providerLabel: 'AllDebrid'
  };
}

/* ---------- Premiumize ---------- */
async function pmTest(apiKey) {
  const res = await fetchJson(`https://www.premiumize.me/api/account/info?apikey=${encodeURIComponent(apiKey)}`);
  if (res && res.status === 'error') throw new Error(res.message || 'Premiumize auth failed');
  return {
    provider: 'premiumize',
    username: res.customer_id ? `ID ${res.customer_id}` : 'Connected',
    plan: res.premium_until ? 'Premium' : 'Active',
    expires: res.premium_until ? new Date(res.premium_until * 1000).toISOString() : ''
  };
}

async function pmCheckInstant(apiKey, hashes) {
  const cached = {};
  const clean = [...new Set((hashes || []).map((h) => String(h || '').toLowerCase()).filter((h) => /^[a-f0-9]{40}$/.test(h)))];
  for (let i = 0; i < clean.length; i += 40) {
    const chunk = clean.slice(i, i + 40);
    try {
      const params = chunk.map((h) => `items[]=${encodeURIComponent(h)}`).join('&');
      const data = await fetchJson(
        `https://www.premiumize.me/api/cache/check?apikey=${encodeURIComponent(apiKey)}&${params}`,
        { timeout: 8000 }
      );
      if (data && Array.isArray(data.response)) {
        chunk.forEach((h, idx) => {
          if (data.response[idx]) cached[h] = true;
        });
      }
    } catch {
      break;
    }
  }
  return cached;
}

async function pmResolve(apiKey, source, onStatus) {
  const magnet = toMagnet(source);
  if (!magnet) throw new Error('Debrid requires a magnet link or infoHash.');
  if (onStatus) onStatus('Checking Premiumize direct stream...');
  const res = await fetchJson('https://www.premiumize.me/api/transfer/directdl', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ apikey: apiKey, src: magnet }).toString()
  });
  if (!res || res.status === 'error' || !Array.isArray(res.content) || !res.content.length) {
    throw new Error((res && res.message) || 'Not instantly cached on Premiumize.');
  }
  const videos = res.content.filter((c) => VIDEO_EXT_RE.test(c.path || ''));
  const target = (videos.length ? videos : res.content).reduce((a, b) => ((b.size || 0) > (a.size || 0) ? b : a));
  const dl = target && (target.stream_link || target.link);
  if (!dl) throw new Error('Premiumize did not return a stream URL.');
  return {
    url: dl,
    name: (target.path || 'Premiumize Stream').split('/').pop(),
    size: target.size || 0,
    providerLabel: 'Premiumize'
  };
}

/* ---------- Unified API (Single + Multi-Provider Fallback) ---------- */
async function testDebrid({ provider, apiKey }) {
  const key = String(apiKey || '').trim();
  if (!provider || provider === 'none' || !key) throw new Error('Select a Debrid provider and enter an API key.');
  if (provider === 'realdebrid') return rdTest(key);
  if (provider === 'torbox') return tbTest(key);
  if (provider === 'alldebrid') return adTest(key);
  if (provider === 'premiumize') return pmTest(key);
  throw new Error('Unsupported Debrid provider.');
}

async function checkInstant({ provider, apiKey, hashes, accounts }) {
  if (Array.isArray(accounts) && accounts.length) {
    const valid = accounts.filter((a) => a && a.provider && a.provider !== 'none' && a.apiKey);
    const results = await Promise.allSettled(
      valid.map((a) => checkInstant({ provider: a.provider, apiKey: a.apiKey, hashes }))
    );
    const merged = {};
    for (const r of results) {
      if (r.status === 'fulfilled' && r.value) Object.assign(merged, r.value);
    }
    return merged;
  }
  const key = String(apiKey || '').trim();
  if (!provider || provider === 'none' || !key || !Array.isArray(hashes) || !hashes.length) return {};
  if (provider === 'realdebrid') return rdCheckInstant(key, hashes);
  if (provider === 'torbox') return tbCheckInstant(key, hashes);
  if (provider === 'alldebrid') return adCheckInstant(key, hashes);
  if (provider === 'premiumize') return pmCheckInstant(key, hashes);
  return {};
}

async function resolveSingle({ provider, apiKey, source, onStatus }) {
  const key = String(apiKey || '').trim();
  if (!provider || provider === 'none' || !key) return null;
  if (provider === 'realdebrid') return rdResolve(key, source, onStatus);
  if (provider === 'torbox') return tbResolve(key, source, onStatus);
  if (provider === 'alldebrid') return adResolve(key, source, onStatus);
  if (provider === 'premiumize') return pmResolve(key, source, onStatus);
  return null;
}

async function resolveDebrid({ provider, apiKey, accounts, source, onStatus }) {
  const chain = [];
  if (provider && provider !== 'none' && apiKey) chain.push({ provider, apiKey });
  if (Array.isArray(accounts)) {
    for (const a of accounts) {
      if (a && a.provider && a.provider !== 'none' && a.apiKey && !chain.some((c) => c.provider === a.provider && c.apiKey === a.apiKey)) {
        chain.push(a);
      }
    }
  }
  let lastErr = null;
  for (const acc of chain) {
    try {
      const res = await resolveSingle({ ...acc, source, onStatus });
      if (res && res.url) return res;
    } catch (err) {
      lastErr = err;
    }
  }
  if (lastErr) throw lastErr;
  return null;
}

module.exports = { testDebrid, checkInstant, resolveDebrid, extractHash };
