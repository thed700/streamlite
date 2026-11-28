'use strict';

function parseTags(title) {
  const t = String(title || '').replace(/[._]/g, ' ');

  let quality = 'Unknown';
  // Prefer an explicit pixel height ("1080p") over marketing labels ("UHD" is also used on 1080p BluRay discs).
  const res = /\b(2160p|1080p|1080i|720p|576p|480p|360p)\b/i.exec(t) || /\b(4k|uhd)\b/i.exec(t);
  if (res) {
    const r = res[1].toLowerCase();
    quality = r === '4k' || r === 'uhd' ? '2160p' : r === '1080i' ? '1080p' : r;
  }

  let source = null;
  const src = /\b(WEB[- ]?DL|WEB[- ]?Rip|WEB|Blu[- ]?Ray|BDRip|BRRip|HDRip|HDTV|DVDRip|DVDScr|HDCAM|CAM|Telesync)\b/i.exec(t);
  if (src) {
    const s = src[1].toLowerCase().replace(/[- ]/g, '');
    source = ({
      webdl: 'WEB-DL', webrip: 'WEBRip', web: 'WEB', bluray: 'BluRay', bdrip: 'BDRip',
      brrip: 'BRRip', hdrip: 'HDRip', hdtv: 'HDTV', dvdrip: 'DVDRip', dvdscr: 'DVDScr',
      hdcam: 'CAM', cam: 'CAM', telesync: 'TS'
    })[s] || src[1];
  }

  let codec = null;
  const cod = /\b(x265|HEVC|H ?265|x264|H ?264|AV1|XviD)\b/i.exec(t);
  if (cod) {
    const c = cod[1].toLowerCase().replace(' ', '');
    codec = c === 'x265' || c === 'hevc' || c === 'h265' ? 'HEVC' : c === 'x264' || c === 'h264' ? 'H.264' : cod[1].toUpperCase();
  }

  const hdrMatch = /\b(HDR10\+|HDR10|HDR|Dolby Vision|DV)(?!\w)/i.exec(t);
  const hdr = hdrMatch ? (/^dv$|dolby/i.test(hdrMatch[1]) ? 'Dolby Vision' : hdrMatch[1].toUpperCase()) : null;

  return { quality, source, codec, hdr };
}

module.exports = { parseTags };
