'use strict';

// Converts SubRip (.srt) text to WebVTT (.vtt)
function srtToVtt(srt) {
  const clean = String(srt || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const body = clean.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  return 'WEBVTT\n\n' + body.trim() + '\n';
}

async function resolveImdbId(query) {
  const q = String(query || '').trim();
  const direct = /(tt\d{6,})/i.exec(q);
  if (direct) return direct[1].toLowerCase();

  // Strip release tags like 1080p, BluRay, x264, year, etc. for cleaner catalog search
  const cleaned = q
    .replace(/[._]/g, ' ')
    .replace(/\b(2160p|1080p|720p|480p|4k|uhd|web[- ]?dl|webrip|bluray|bdrip|brrip|hdtv|x264|x265|hevc|h\.?264|h\.?265|av1|aac|ac3|dts|hdr\d*|10bit|yts|eztv|rarbg|nyaa)\b.*/i, '')
    .replace(/\(\d{4}\)|\[\d{4}\]/g, '')
    .trim();
  if (!cleaned) return null;

  for (const type of ['movie', 'series']) {
    try {
      const res = await fetch(
        `https://v3-cinemeta.strem.io/catalog/${type}/top/search=${encodeURIComponent(cleaned)}.json`,
        { signal: AbortSignal.timeout(8000) }
      );
      if (!res.ok) continue;
      const json = await res.json();
      const first = json && Array.isArray(json.metas) && json.metas[0];
      if (first && first.imdb_id) return first.imdb_id;
    } catch { /* try next */ }
  }
  return null;
}

async function searchWyzie(imdbId) {
  const url = `https://sub.wyzie.ru/search?id=${encodeURIComponent(imdbId)}`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'StreamLite/1.2' },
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

async function searchOpenSubsStremio(imdbId) {
  const url = `https://opensubtitles-v3.strem.io/subtitles/movie/${encodeURIComponent(imdbId)}.json`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'StreamLite/1.2' },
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
  const imdbId = await resolveImdbId(query);
  if (!imdbId) return [];
  const [wyzie, os] = await Promise.allSettled([
    searchWyzie(imdbId),
    searchOpenSubsStremio(imdbId)
  ]);
  const out = [];
  if (wyzie.status === 'fulfilled') out.push(...wyzie.value);
  if (os.status === 'fulfilled') out.push(...os.value);
  return out.slice(0, 40);
}

async function fetchSubtitleVtt(url) {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
    throw new Error('Invalid subtitle URL');
  }
  const res = await fetch(url, {
    headers: { 'User-Agent': 'StreamLite/1.2' },
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  if (/^\s*WEBVTT/i.test(text)) return text;
  return srtToVtt(text);
}

module.exports = { srtToVtt, searchOnline, fetchSubtitleVtt };
