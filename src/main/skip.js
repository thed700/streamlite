'use strict';

// Skip Intro / Skip Outro lookup via AniSkip (Anime) and IntroDB (TV Series).
async function fetchAniSkip(malId, episode) {
  if (!malId || !episode) return null;
  const url = `https://api.aniskip.com/v2/skip-times/${encodeURIComponent(malId)}/${Number(episode)}?types=op&types=ed&episodeLength=0`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'StreamLite/2.0' },
    signal: AbortSignal.timeout(6000)
  });
  if (!res.ok) return null;
  const json = await res.json();
  if (!json || !json.found || !Array.isArray(json.results)) return null;
  const out = {};
  for (const r of json.results) {
    if (!r.interval) continue;
    if (r.skipType === 'op') out.intro = { start: r.interval.startTime, end: r.interval.endTime };
    if (r.skipType === 'ed') out.outro = { start: r.interval.startTime, end: r.interval.endTime };
  }
  return Object.keys(out).length ? out : null;
}

async function fetchIntroDb(imdbId, season, episode) {
  if (!imdbId || season == null || episode == null) return null;
  const url = `https://api.introdb.app/v1/segments?imdb=${encodeURIComponent(imdbId)}&season=${Number(season)}&episode=${Number(episode)}`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'StreamLite/2.0' },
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

async function getSkipSegments({ imdbId, malId, season, episode } = {}) {
  const tasks = [];
  if (malId && episode) tasks.push(fetchAniSkip(malId, episode));
  if (imdbId && season != null && episode != null) tasks.push(fetchIntroDb(imdbId, season, episode));
  if (!tasks.length) return null;
  const settled = await Promise.allSettled(tasks);
  for (const r of settled) {
    if (r.status === 'fulfilled' && r.value) return r.value;
  }
  return null;
}

module.exports = { getSkipSegments, fetchAniSkip, fetchIntroDb };
