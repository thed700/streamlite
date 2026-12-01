'use strict';

// Skip Intro / Skip Outro lookup via AniSkip (Anime, with auto MAL ID lookup) and IntroDB (TV Series).
const malCache = new Map();

async function resolveMalId(title) {
  const q = String(title || '').replace(/\b(S\d+E\d+|1080p|720p|4k|x264|x265|hevc)\b.*/i, '').trim();
  if (!q) return null;
  if (malCache.has(q)) return malCache.get(q);
  try {
    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        query: 'query ($s: String) { Media(search: $s, type: ANIME) { idMal } }',
        variables: { s: q }
      }),
      signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) return null;
    const json = await res.json();
    const idMal = json && json.data && json.data.Media && json.data.Media.idMal;
    malCache.set(q, idMal || null);
    return idMal || null;
  } catch {
    return null;
  }
}

async function fetchAniSkip(malId, episode) {
  if (!malId || !episode) return null;
  const url = `https://api.aniskip.com/v2/skip-times/${encodeURIComponent(malId)}/${Number(episode)}?types[]=op&types[]=ed&types[]=mixed-op&types[]=mixed-ed&episodeLength=0`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'StreamLite/2.2' },
    signal: AbortSignal.timeout(6000)
  });
  if (!res.ok) return null;
  const json = await res.json();
  if (!json || !json.found || !Array.isArray(json.results)) return null;
  const out = {};
  for (const r of json.results) {
    if (!r.interval) continue;
    if (r.skipType === 'op' || r.skipType === 'mixed-op') {
      out.intro = { start: r.interval.startTime, end: r.interval.endTime };
    } else if (r.skipType === 'ed' || r.skipType === 'mixed-ed') {
      out.outro = { start: r.interval.startTime, end: r.interval.endTime };
    }
  }
  return Object.keys(out).length ? out : null;
}

async function fetchIntroDb(imdbId, season, episode) {
  if (!imdbId || season == null || episode == null) return null;
  const url = `https://api.introdb.app/v1/segments?imdb=${encodeURIComponent(imdbId)}&season=${Number(season)}&episode=${Number(episode)}`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'StreamLite/2.2' },
    signal: AbortSignal.timeout(6000)
  });
  if (!res.ok) return null;
  const json = await res.json();
  const out = {};
  if (json && json.intro && json.intro.end > json.intro.start) {
    out.intro = { start: Number(json.intro.start), end: Number(json.intro.end) };
  }
  if (json && json.outro && json.outro.end > json.outro.start) {
    out.outro = { start: Number(json.outro.start), end: Number(json.outro.end) };
  }
  return Object.keys(out).length ? out : null;
}

async function getSkipSegments({ imdbId, malId, title, season, episode } = {}) {
  const tasks = [];
  let resolvedMal = malId;
  if (!resolvedMal && title && episode) {
    resolvedMal = await resolveMalId(title);
  }
  if (resolvedMal && episode) tasks.push(fetchAniSkip(resolvedMal, episode));
  if (imdbId && season != null && episode != null) tasks.push(fetchIntroDb(imdbId, season, episode));
  if (!tasks.length) return null;
  const settled = await Promise.allSettled(tasks);
  for (const r of settled) {
    if (r.status === 'fulfilled' && r.value) return r.value;
  }
  return null;
}

module.exports = { getSkipSegments, fetchAniSkip, fetchIntroDb, resolveMalId };
