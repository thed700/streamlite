'use strict';

// Two-way sync & scrobbling for Trakt.tv (API v2) and AniList (GraphQL).
async function traktRequest(path, { clientId, accessToken, method = 'GET', body = null }) {
  if (!clientId || !accessToken) throw new Error('Trakt Client ID and Access Token are required.');
  const headers = {
    'Content-Type': 'application/json',
    'trakt-api-version': '2',
    'trakt-api-key': clientId,
    Authorization: `Bearer ${accessToken}`
  };
  const res = await fetch(`https://api.trakt.tv${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) throw new Error(`Trakt HTTP ${res.status}`);
  return res.status === 204 ? {} : res.json();
}

async function traktTest({ clientId, accessToken }) {
  const data = await traktRequest('/users/settings', { clientId, accessToken });
  return { username: (data.user && data.user.username) || 'Connected' };
}

async function traktScrobble({ clientId, accessToken, action = 'start', imdbId, type = 'movie', season, episode, progress = 0 }) {
  const payload = { progress: Math.max(0, Math.min(100, Number(progress) || 0)) };
  if (type === 'series' && season != null && episode != null) {
    payload.show = { ids: { imdb: imdbId } };
    payload.episode = { season: Number(season), number: Number(episode) };
  } else {
    payload.movie = { ids: { imdb: imdbId } };
  }
  return traktRequest(`/scrobble/${action}`, { clientId, accessToken, method: 'POST', body: payload });
}

async function traktSyncWatchlist({ clientId, accessToken, items = [] }) {
  const remoteMovies = await traktRequest('/sync/watchlist/movies', { clientId, accessToken }).catch(() => []);
  const remoteShows = await traktRequest('/sync/watchlist/shows', { clientId, accessToken }).catch(() => []);
  if (items.length) {
    const movies = items.filter((i) => i.type === 'movie' && i.id).map((i) => ({ ids: { imdb: i.id } }));
    const shows = items.filter((i) => i.type === 'series' && i.id).map((i) => ({ ids: { imdb: i.id } }));
    if (movies.length || shows.length) {
      await traktRequest('/sync/watchlist', { clientId, accessToken, method: 'POST', body: { movies, shows } }).catch(() => {});
    }
  }
  const merged = [];
  for (const m of remoteMovies) {
    if (m.movie && m.movie.ids && m.movie.ids.imdb) {
      merged.push({ id: m.movie.ids.imdb, type: 'movie', name: m.movie.title, year: m.movie.year ? String(m.movie.year) : '' });
    }
  }
  for (const s of remoteShows) {
    if (s.show && s.show.ids && s.show.ids.imdb) {
      merged.push({ id: s.show.ids.imdb, type: 'series', name: s.show.title, year: s.show.year ? String(s.show.year) : '' });
    }
  }
  return merged;
}

async function anilistRequest(query, variables, accessToken) {
  if (!accessToken) throw new Error('AniList Access Token is required.');
  const res = await fetch('https://graphql.anilist.co', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${accessToken}`
    },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(10000)
  });
  const json = await res.json();
  if (!res.ok || json.errors) {
    throw new Error((json.errors && json.errors[0] && json.errors[0].message) || `AniList HTTP ${res.status}`);
  }
  return json.data;
}

async function anilistTest({ accessToken }) {
  const data = await anilistRequest('query { Viewer { id name } }', {}, accessToken);
  return { username: (data && data.Viewer && data.Viewer.name) || 'Connected' };
}

async function anilistUpdateProgress({ accessToken, mediaId, progress }) {
  const mutation = `
    mutation ($mediaId: Int, $progress: Int) {
      SaveMediaListEntry (mediaId: $mediaId, progress: $progress, status: CURRENT) {
        id progress status
      }
    }`;
  return anilistRequest(mutation, { mediaId: Number(mediaId), progress: Number(progress) }, accessToken);
}

module.exports = { traktTest, traktScrobble, traktSyncWatchlist, anilistTest, anilistUpdateProgress };
