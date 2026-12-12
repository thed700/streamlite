'use strict';
// Turns "any link the user pastes" into something the player can stream:
//   direct file (mp4/mkv/webm...)  -> kind "file"
//   HLS playlist (.m3u8)           -> kind "hls"
//   .torrent file                  -> kind "torrent"
//   web page (YouTube, Vimeo, X…)  -> yt-dlp extracts the real media URL(s)
// yt-dlp is NOT bundled (keeps the installer small): it is downloaded once on first use.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const MEDIA_EXT = /\.(mp4|m4v|mkv|webm|mov|avi|ts|m2ts|flv|wmv|mpg|mpeg|3gp|ogv|mp3|m4a|aac|ogg|opus|flac|wav)(\?|#|$)/i;
const HLS_EXT = /\.m3u8(\?|#|$)/i;

function normalizeUrl(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(s) && !/\s/.test(s)) s = 'https://' + s;
  return s;
}

function extOf(u) {
  try {
    const m = MEDIA_EXT.exec(new URL(u).pathname + '?');
    return m ? '.' + m[1].toLowerCase() : '';
  } catch { return ''; }
}

function nameFromUrl(u) {
  try {
    const last = decodeURIComponent(new URL(u).pathname.split('/').filter(Boolean).pop() || '');
    return last || new URL(u).hostname;
  } catch { return 'Video'; }
}

/** One tiny ranged request: tells us what the URL really is, and the file size. */
async function sniff(url) {
  const res = await fetch(url, {
    method: 'GET',
    headers: { 'User-Agent': UA, Range: 'bytes=0-1023', Accept: '*/*' },
    redirect: 'follow',
    signal: AbortSignal.timeout(9000)
  });
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  let length = 0;
  const cr = /\/(\d+)\s*$/.exec(res.headers.get('content-range') || '');
  if (cr) length = Number(cr[1]);
  else if (res.status === 200) length = Number(res.headers.get('content-length')) || 0;
  let head = '';
  if (/text|mpegurl|json|xml/.test(ct)) {
    try { head = (await res.text()).slice(0, 1024); } catch { /* ignore */ }
  } else {
    try { await res.body.cancel(); } catch { /* ignore */ }
  }
  return { ok: res.ok || res.status === 206, status: res.status, ct, length, finalUrl: res.url || url, head };
}

function classify(s, url) {
  const fin = s.finalUrl || url;
  if (/bittorrent/.test(s.ct) || /\.torrent(\?|#|$)/i.test(fin)) return 'torrent';
  if (/mpegurl/.test(s.ct) || HLS_EXT.test(fin) || /^#EXTM3U/.test(s.head)) return 'hls';
  if (/^(video|audio)\//.test(s.ct)) return 'file';
  if (/octet-stream|download/.test(s.ct) && MEDIA_EXT.test(fin)) return 'file';
  if (/text\/html|xhtml/.test(s.ct)) return 'page';
  if (MEDIA_EXT.test(fin)) return 'file';
  return 'page';
}

// ---------------- yt-dlp ----------------
function ytdlpAsset() {
  if (process.platform === 'win32') return 'yt-dlp.exe';
  if (process.platform === 'darwin') return 'yt-dlp_macos';
  return 'yt-dlp_linux';
}

function run(cmd, args, timeoutMs, onChunk) {
  return new Promise((resolve) => {
    let out = '';
    let err = '';
    let child;
    try { child = spawn(cmd, args, { windowsHide: true }); } catch (e) { return resolve({ code: -1, out, err: String(e) }); }
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* ignore */ } }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; if (onChunk) onChunk(d); });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, out, err: String(e) }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, out, err }); });
  });
}

async function downloadYtdlp(dir, onStatus) {
  await fs.promises.mkdir(dir, { recursive: true });
  const dest = path.join(dir, ytdlpAsset());
  onStatus('Downloading the video extractor (one time only)…');
  const res = await fetch(`https://github.com/yt-dlp/yt-dlp/releases/latest/download/${ytdlpAsset()}`, {
    redirect: 'follow', signal: AbortSignal.timeout(120000)
  });
  if (!res.ok) throw new Error('Could not download the video extractor (HTTP ' + res.status + ').');
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 1024 * 1024) throw new Error('Video extractor download looks incomplete.');
  const tmp = dest + '.part';
  await fs.promises.writeFile(tmp, buf);
  if (process.platform !== 'win32') await fs.promises.chmod(tmp, 0o755);
  await fs.promises.rename(tmp, dest);
  return dest;
}

async function ensureYtdlp(dir, onStatus, forceUpdate = false) {
  const local = path.join(dir, ytdlpAsset());
  if (!forceUpdate && fs.existsSync(local)) return local;
  if (!forceUpdate) {
    const sys = await run('yt-dlp', ['--version'], 5000);
    if (sys.code === 0) return 'yt-dlp';
  }
  return downloadYtdlp(dir, onStatus);
}

function parseYtdlp(json) {
  const j = JSON.parse(json);
  const fm = Array.isArray(j.requested_formats) && j.requested_formats.length ? j.requested_formats : [j];
  const hasV = (f) => f.vcodec && f.vcodec !== 'none';
  const hasA = (f) => f.acodec && f.acodec !== 'none';
  const v = fm.find(hasV) || fm[0];
  const a = fm.length > 1 ? fm.find((f) => f !== v && hasA(f) && !hasV(f)) : null;
  if (!v || !v.url) throw new Error('No playable stream found on that page.');
  const hls = /m3u8/.test(v.protocol || '') || HLS_EXT.test(v.url);
  return {
    kind: hls ? 'hls' : 'file',
    url: v.url,
    audioUrl: a && a.url ? a.url : '',
    headers: { ...(j.http_headers || {}), ...(v.http_headers || {}) },
    title: j.title || nameFromUrl(v.url),
    duration: Number(j.duration) || 0,
    ext: '.' + (v.ext || 'mp4'),
    length: Number(v.filesize || v.filesize_approx) || 0,
    live: !!j.is_live
  };
}

const FORMAT_SEL = 'bv*[height<=1080][protocol^=http]+ba[protocol^=http]/b[height<=1080][protocol^=http]/b[height<=1080]/b';

async function extractWithYtdlp(url, dir, onStatus) {
  let bin = await ensureYtdlp(dir, onStatus);
  const args = ['-J', '--no-playlist', '--no-warnings', '--socket-timeout', '15', '-f', FORMAT_SEL, url];
  onStatus('Extracting video…');
  let r = await run(bin, args, 60000);
  if (r.code !== 0 && bin !== 'yt-dlp') {
    // sites change often: update the extractor once and retry
    try {
      onStatus('Updating the video extractor…');
      bin = await ensureYtdlp(dir, onStatus, true);
      r = await run(bin, args, 60000);
    } catch { /* keep first error */ }
  }
  if (r.code !== 0 || !r.out.trim()) {
    const msg = (r.err.split('\n').filter((l) => /ERROR/i.test(l)).pop() || r.err.trim().split('\n').pop() || 'Could not read a video from that link.')
      .replace(/^ERROR:\s*/i, '');
    throw new Error(msg.slice(0, 240));
  }
  return parseYtdlp(r.out);
}

/**
 * @returns {Promise<{kind:'file'|'hls'|'torrent'|'page-failed', url:string, audioUrl?:string, headers:Object, title:string, ext:string, length:number, duration?:number}>}
 */
async function resolveUrl(raw, { dir, onStatus = () => {} } = {}) {
  const url = normalizeUrl(raw);
  if (!/^https?:\/\//i.test(url)) throw new Error('That is not a valid link.');

  // quick wins without any network round trip
  if (HLS_EXT.test(url)) return { kind: 'hls', url, headers: {}, title: nameFromUrl(url), ext: '.m3u8', length: 0 };

  let sn = null;
  try { sn = await sniff(url); } catch { /* the page may still work with yt-dlp */ }
  if (sn && sn.ok) {
    const kind = classify(sn, url);
    if (kind === 'torrent') return { kind, url: sn.finalUrl, headers: {}, title: nameFromUrl(url), ext: '', length: 0 };
    if (kind === 'hls') return { kind, url: sn.finalUrl, headers: {}, title: nameFromUrl(url), ext: '.m3u8', length: 0 };
    if (kind === 'file') {
      return { kind, url: sn.finalUrl, headers: {}, title: nameFromUrl(sn.finalUrl), ext: extOf(sn.finalUrl) || '.mp4', length: sn.length };
    }
  }
  return extractWithYtdlp(url, dir, onStatus);
}

module.exports = { resolveUrl, normalizeUrl, classify, parseYtdlp, UA };
