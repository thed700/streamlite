'use strict';

// Converts SubRip (.srt) text to WebVTT (.vtt)
function srtToVtt(srt) {
  const clean = String(srt || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (/^\s*\[Script Info\]/i.test(clean) || /^Dialogue:\s*/m.test(clean)) {
    return assToVtt(clean);
  }
  const body = clean.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  return 'WEBVTT\n\n' + body.trim() + '\n';
}

// Converts SubStation Alpha (.ass / .ssa) text to WebVTT (.vtt)
function assToVtt(ass) {
  const lines = String(ass || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const cues = [];
  const normTime = (t) => {
    const m = /^(\d+):(\d{2}):(\d{2})\.(\d{2,3})$/.exec(t.trim());
    if (!m) return null;
    const h = m[1].padStart(2, '0');
    const ms = m[4].length === 2 ? m[4] + '0' : m[4];
    return `${h}:${m[2]}:${m[3]}.${ms}`;
  };
  let formatFields = null;
  for (const line of lines) {
    if (/^Format:/i.test(line) && !formatFields) {
      formatFields = line.slice(7).split(',').map((s) => s.trim().toLowerCase());
      continue;
    }
    if (!/^Dialogue:/i.test(line)) continue;
    const raw = line.slice(9).trim();
    const parts = raw.split(',');
    const startIdx = formatFields ? formatFields.indexOf('start') : 1;
    const endIdx = formatFields ? formatFields.indexOf('end') : 2;
    const textIdx = formatFields ? formatFields.indexOf('text') : 9;
    if (parts.length <= Math.max(startIdx, endIdx, textIdx)) continue;
    const start = normTime(parts[startIdx]);
    const end = normTime(parts[endIdx]);
    if (!start || !end) continue;
    const text = parts.slice(textIdx).join(',')
      .replace(/\{[^}]*\}/g, '')
      .replace(/\\N/gi, '\n')
      .replace(/\\n/g, '\n')
      .replace(/\\h/g, ' ')
      .trim();
    if (text) cues.push(`${start} --> ${end}\n${text}`);
  }
  return 'WEBVTT\n\n' + cues.join('\n\n') + '\n';
}

function parseEpisodeInfo(query) {
  const q = String(query || '').trim();
  const ttEp = /(tt\d{6,}):(\d+):(\d+)/i.exec(q);
  if (ttEp) {
    return { imdbId: ttEp[1].toLowerCase(), season: Number(ttEp[2]), episode: Number(ttEp[3]) };
  }
  const se = /\bS(\d{1,2})E(\d{1,2})\b/i.exec(q) || /\b(\d{1,2})x(\d{1,2})\b/i.exec(q);
  return {
    imdbId: null,
    season: se ? Number(se[1]) : null,
    episode: se ? Number(se[2]) : null
  };
}

async function resolveImdbTarget(query) {
  const q = String(query || '').trim();
  const ep = parseEpisodeInfo(q);
  if (ep.imdbId) {
    return { imdbId: ep.imdbId, type: 'series', season: ep.season, episode: ep.episode };
  }

  const direct = /(tt\d{6,})/i.exec(q);
  if (direct) {
    return {
      imdbId: direct[1].toLowerCase(),
      type: ep.season != null ? 'series' : 'movie',
      season: ep.season,
      episode: ep.episode
    };
  }

  // Strip release tags & episode markers for cleaner Cinemeta search
  const cleaned = q
    .replace(/[._]/g, ' ')
    .replace(/\bS\d{1,2}E\d{1,2}\b.*/i, '')
    .replace(/\b\d{1,2}x\d{1,2}\b.*/i, '')
    .replace(/\b(2160p|1080p|720p|480p|4k|uhd|web[- ]?dl|webrip|bluray|bdrip|brrip|hdtv|x264|x265|hevc|h\.?264|h\.?265|av1|aac|ac3|dts|hdr\d*|10bit|yts|eztv|rarbg|nyaa)\b.*/i, '')
    .replace(/\(\d{4}\)|\[\d{4}\]/g, '')
    .trim();
  if (!cleaned) return null;

  const order = ep.season != null ? ['series', 'movie'] : ['movie', 'series'];
  for (const type of order) {
    try {
      const res = await fetch(
        `https://v3-cinemeta.strem.io/catalog/${type}/top/search=${encodeURIComponent(cleaned)}.json`,
        { signal: AbortSignal.timeout(8000) }
      );
      if (!res.ok) continue;
      const json = await res.json();
      const first = json && Array.isArray(json.metas) && json.metas[0];
      if (first && first.imdb_id) {
        return { imdbId: first.imdb_id, type, season: ep.season, episode: ep.episode };
      }
    } catch { /* try next */ }
  }
  return null;
}

async function searchWyzie(target) {
  let url = `https://sub.wyzie.ru/search?id=${encodeURIComponent(target.imdbId)}`;
  if (target.season != null && target.episode != null) {
    url += `&season=${target.season}&episode=${target.episode}`;
  }
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'StreamLite/2.0' },
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) return [];
  const data = await res.json();
  if (!Array.isArray(data)) return [];
  return data
    .filter((s) => s && s.url)
    .map((s, i) => ({
      id: `wyzie_${i}`,
      lang: s.language || s.display || 'Unknown',
      label: `${s.display || s.language || 'Subtitle'}${s.isHearingImpaired ? ' [CC]' : ''}`,
      url: s.url
    }))
    .slice(0, 30);
}

async function searchOpenSubsStremio(target) {
  const stremioType = target.season != null && target.episode != null ? 'series' : (target.type || 'movie');
  const stremioId = target.season != null && target.episode != null
    ? `${target.imdbId}:${target.season}:${target.episode}`
    : target.imdbId;
  const url = `https://opensubtitles-v3.strem.io/subtitles/${stremioType}/${encodeURIComponent(stremioId)}.json`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'StreamLite/2.0' },
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) return [];
  const data = await res.json();
  const subs = (data && Array.isArray(data.subtitles)) ? data.subtitles : [];
  return subs
    .filter((s) => s && s.url)
    .map((s, i) => ({
      id: `os_${i}`,
      lang: s.lang || 'Unknown',
      label: `${(s.lang || 'SUB').toUpperCase()} (OpenSubtitles)`,
      url: s.url
    }))
    .slice(0, 30);
}

async function searchOnline(query) {
  const target = await resolveImdbTarget(query);
  if (!target) return [];
  const [wyzie, os] = await Promise.allSettled([
    searchWyzie(target),
    searchOpenSubsStremio(target)
  ]);
  const out = [];
  if (wyzie.status === 'fulfilled') out.push(...wyzie.value);
  if (os.status === 'fulfilled') out.push(...os.value);
  const prefRank = (s) => {
    const l = String(s.lang || s.label || '').toLowerCase();
    if (/\b(uz|uzb|uzbek)\b/.test(l)) return 0;
    if (/\b(en|eng|english)\b/.test(l)) return 1;
    if (/\b(ru|rus|russian)\b/.test(l)) return 2;
    return 3;
  };
  return out.sort((a, b) => prefRank(a) - prefRank(b)).slice(0, 40);
}

async function fetchSubtitleVtt(url) {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
    throw new Error('Invalid subtitle URL');
  }
  const res = await fetch(url, {
    headers: { 'User-Agent': 'StreamLite/2.0' },
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  if (/^\s*WEBVTT/i.test(text)) return text;
  if (/^\s*\[Script Info\]/i.test(text) || /^Dialogue:\s*/m.test(text)) return assToVtt(text);
  return srtToVtt(text);
}

module.exports = { srtToVtt, assToVtt, searchOnline, fetchSubtitleVtt };
