'use strict';

// Internet Archive: public-domain and openly licensed films, with official .torrent files.
module.exports = {
  id: 'archive',
  label: 'Internet Archive',

  async search(query) {
    // Strip Lucene operators so input like "mission: impossible" or "spider-man" can't break the query.
    const words = query.replace(/[^\p{L}\p{N}\s']/gu, ' ').split(/\s+/).filter((w) => w && !/^(AND|OR|NOT)$/.test(w));
    if (!words.length) return [];
    const url =
      'https://archive.org/advancedsearch.php?q=' +
      encodeURIComponent(`title:(${words.join(' AND ')}) AND mediatype:movies`) +
      '&fl[]=identifier&fl[]=title&fl[]=item_size&sort[]=downloads%20desc&rows=40&output=json';

    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();

    return ((json.response && json.response.docs) || []).map((d) => ({
      id: d.identifier,
      title: Array.isArray(d.title) ? d.title[0] : d.title || d.identifier,
      size: Number(d.item_size) || 0,
      seeders: null,
      leechers: null,
      link: `https://archive.org/download/${d.identifier}/${d.identifier}_archive.torrent`
    }));
  }
};
