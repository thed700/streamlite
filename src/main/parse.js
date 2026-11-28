'use strict';

const LANG_PATTERNS = [
  [/\b(multi[- ]?audio|multi[- ]?lang|multi)\b/i, 'Multi'],
  [/\b(dual[- ]?audio)\b/i, 'Dual Audio'],
  [/\b(uzb|uzbek|o'zbek)\b/i, 'UZ'],
  [/\b(rus|russian|ru)\b/i, 'RU'],
  [/\b(eng|english)\b/i, 'EN'],
  [/\b(turk|turkish|tr)\b/i, 'TR'],
  [/\b(jpn|japanese|jap)\b/i, 'JP'],
  [/\b(kor|korean)\b/i, 'KO'],
  [/\b(ger|german|deu)\b/i, 'DE'],
  [/\b(fre|french|fra|vf2?)\b/i, 'FR'],
  [/\b(spa|spanish|esp|lat)\b/i, 'ES'],
  [/\b(ita|italian)\b/i, 'IT'],
  [/\b(hin|hindi)\b/i, 'HI'],
  [/\b(ara|arabic)\b/i, 'AR']
];

function parseTags(title) {
  const t = String(title || '').replace(/[._]/g, ' ');

  let quality = 'Unknown';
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

  const languages = [];
  for (const [re, code] of LANG_PATTERNS) {
    if (re.test(t) && !languages.includes(code)) languages.push(code);
  }
  if (!languages.length) languages.push('EN');

  return { quality, source, codec, hdr, languages };
}

module.exports = { parseTags };
