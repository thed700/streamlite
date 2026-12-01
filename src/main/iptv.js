'use strict';

// IPTV M3U / M3U8 Playlist & XMLTV EPG parser (zero dependencies).
function parseM3U(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  const channels = [];
  let cur = null;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF:')) {
      const nameM = /,([^,]+)$/.exec(line);
      const logoM = /tvg-logo="([^"]*)"/i.exec(line);
      const groupM = /group-title="([^"]*)"/i.exec(line);
      const idM = /tvg-id="([^"]*)"/i.exec(line);
      cur = {
        name: nameM ? nameM[1].trim() : 'Channel',
        logo: logoM ? logoM[1].trim() : '',
        group: groupM ? groupM[1].trim() : 'Live TV',
        tvgId: idM ? idM[1].trim() : ''
      };
    } else if (!line.startsWith('#') && /^https?:\/\//i.test(line)) {
      channels.push({
        id: `iptv_${channels.length}`,
        name: (cur && cur.name) || `Channel ${channels.length + 1}`,
        logo: (cur && cur.logo) || '',
        group: (cur && cur.group) || 'Live TV',
        tvgId: (cur && cur.tvgId) || '',
        url: line
      });
      cur = null;
    }
  }
  return channels.slice(0, 1000);
}

function parseXmltvTime(str) {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/.exec(String(str || '').trim());
  if (!m) return 0;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
}

function parseEPG(xml) {
  const now = Date.now();
  const map = new Map();
  const progs = String(xml || '').match(/<programme\b[^>]*>[\s\S]*?<\/programme>/gi) || [];
  for (const p of progs) {
    const chM = /channel="([^"]+)"/i.exec(p);
    const stM = /start="([^"]+)"/i.exec(p);
    const spM = /stop="([^"]+)"/i.exec(p);
    const tM = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(p);
    if (!chM || !stM || !spM || !tM) continue;
    const start = parseXmltvTime(stM[1]);
    const stop = parseXmltvTime(spM[1]);
    if (now >= start && now <= stop) {
      map.set(chM[1], tM[1].replace(/<[^>]+>/g, '').trim());
    }
  }
  return map;
}

async function loadIptvPlaylist({ m3uUrl, epgUrl = '' }) {
  if (!m3uUrl || !/^https?:\/\//i.test(m3uUrl)) throw new Error('Invalid M3U/M3U8 playlist URL.');
  const res = await fetch(m3uUrl, {
    headers: { 'User-Agent': 'StreamLite/2.0' },
    signal: AbortSignal.timeout(15000)
  });
  if (!res.ok) throw new Error(`Playlist HTTP ${res.status}`);
  const channels = parseM3U(await res.text());

  if (epgUrl && /^https?:\/\//i.test(epgUrl)) {
    try {
      const eRes = await fetch(epgUrl, { signal: AbortSignal.timeout(15000) });
      if (eRes.ok) {
        const epg = parseEPG(await eRes.text());
        for (const ch of channels) {
          if (ch.tvgId && epg.has(ch.tvgId)) ch.nowPlaying = epg.get(ch.tvgId);
        }
      }
    } catch { /* non-fatal */ }
  }
  return channels;
}

module.exports = { loadIptvPlaylist, parseM3U, parseEPG };
