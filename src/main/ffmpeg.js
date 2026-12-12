'use strict';
const { spawn } = require('child_process');

let FFMPEG = 'ffmpeg';
try { FFMPEG = require('ffmpeg-static') || 'ffmpeg'; } catch { FFMPEG = 'ffmpeg'; }
FFMPEG = FFMPEG.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');

const TEXT_SUB_CODECS = new Set(['subrip', 'srt', 'ass', 'ssa', 'mov_text', 'webvtt', 'text']);

function parseProbe(text) {
  let video = null;
  let audio = null;
  let tenBit = false;
  let hdr = false;
  let resolution = '';
  const audioTracks = [];
  const subtitleTracks = [];

  for (const line of text.split(/\r?\n/)) {
    let m;
    if (!video && !/attached pic/i.test(line) && (m = /Stream #0:(\d+)(?:\(([^)]+)\))?.*?: Video: (\w+)(.*)$/.exec(line))) {
      video = m[3].toLowerCase();
      tenBit = /p10|10le|10be/.test(m[4]);
      hdr = /bt2020|smpte2084|arib-std-b67/i.test(m[4]);
      const dim = /\b(\d{3,4})x(\d{3,4})\b/.exec(m[4]);
      if (dim) {
        const w = Number(dim[1]);
        const h = Number(dim[2]);
        if (w >= 3800 || h >= 2100) resolution = '4K (2160p)';
        else if (w >= 1900 || h >= 1060) resolution = '1080p';
        else if (w >= 1260 || h >= 700) resolution = '720p';
        else if (h >= 460) resolution = '480p';
        else resolution = `${w}x${h}`;
      }
    } else if ((m = /Stream #0:(\d+)(?:\(([^)]+)\))?.*?: Audio: (\w+)(.*)$/.exec(line))) {
      const codec = m[3].toLowerCase();
      if (!audio) audio = codec;
      audioTracks.push({
        index: audioTracks.length,
        streamIndex: Number(m[1]),
        lang: (m[2] || 'und').toUpperCase(),
        codec
      });
    } else if ((m = /Stream #0:(\d+)(?:\(([^)]+)\))?.*?: Subtitle: (\w+)(.*)$/.exec(line))) {
      const codec = m[3].toLowerCase();
      if (TEXT_SUB_CODECS.has(codec)) {
        subtitleTracks.push({
          id: `emb_${m[1]}`,
          streamIndex: Number(m[1]),
          lang: (m[2] || 'und').toUpperCase(),
          label: `Embedded ${(m[2] || 'Track ' + (subtitleTracks.length + 1)).toUpperCase()} (${codec})`,
          codec,
          source: 'embedded'
        });
      }
    }
  }

  const d = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text);
  const duration = d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + parseFloat(d[3]) : 0;

  if (!video && !audio) return null;
  return { video, audio, tenBit, hdr, resolution, duration, audioTracks, subtitleTracks };
}

function probe(url, timeoutMs = 45000, signal = null, headers = '') {
  return new Promise((resolve) => {
    if (signal && signal.aborted) return resolve(null);
    let err = '';
    let child;
    try {
      child = spawn(FFMPEG, [
        '-hide_banner', '-nostdin',
        '-probesize', '8M',
        '-analyzeduration', '8M',
        ...(headers ? ['-headers', headers] : []),
        '-i', url
      ], { windowsHide: true });
    } catch {
      return resolve(null);
    }
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    if (signal) signal.addEventListener('abort', () => child.kill('SIGKILL'), { once: true });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', () => { clearTimeout(timer); resolve(null); });
    child.on('close', () => { clearTimeout(timer); resolve(parseProbe(err)); });
  });
}

const scale = (h) => `scale=-2:'min(${h},ih)'`;

function encoderOrder(hw) {
  const map = { qsv: 'h264_qsv', nvenc: 'h264_nvenc', amf: 'h264_amf', vaapi: 'h264_vaapi' };
  if (hw === 'cpu') return ['libx264'];
  if (map[hw]) return [map[hw], 'libx264'];
  if (process.platform === 'linux') return ['h264_vaapi', 'h264_qsv', 'h264_nvenc', 'libx264'];
  return ['h264_qsv', 'h264_nvenc', 'h264_amf', 'libx264'];
}

function videoArgs(enc, hdr = false) {
  const sdrColors = hdr
    ? ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709']
    : [];
  switch (enc) {
    case 'copy':
      return ['-c:v', 'copy'];
    case 'h264_vaapi':
      return ['-vaapi_device', '/dev/dri/renderD128', '-vf', `format=nv12,hwupload,${scale(1080)}`, '-c:v', 'h264_vaapi', '-qp', '24', '-g', '60'];
    case 'h264_qsv':
      return ['-vf', scale(1080), '-c:v', 'h264_qsv', '-preset', 'veryfast', '-global_quality', '26', '-pix_fmt', 'nv12', '-g', '60', ...sdrColors];
    case 'h264_nvenc':
      return ['-vf', scale(1080), '-c:v', 'h264_nvenc', '-preset', 'p2', '-tune', 'll', '-rc', 'vbr', '-cq', '26', '-pix_fmt', 'yuv420p', '-g', '60', ...sdrColors];
    case 'h264_amf':
      return ['-vf', scale(1080), '-c:v', 'h264_amf', '-usage', 'lowlatency', '-quality', 'speed', '-pix_fmt', 'yuv420p', '-g', '60', ...sdrColors];
    default:
      return ['-vf', `${scale(720)},format=yuv420p`, '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-crf', '24', '-pix_fmt', 'yuv420p', '-g', '48', ...sdrColors];
  }
}

function buildArgs({ input, start, plan, encoder, audioIndex = 0, audioInput = '', headers = '' }) {
  const args = [
    '-hide_banner', '-loglevel', 'error', '-nostdin',
    '-probesize', '10M', '-analyzeduration', '10M',
    '-fflags', '+genpts+discardcorrupt'
  ];
  const ss = start > 0 ? ['-ss', String(start)] : [];
  const hdr = headers ? ['-headers', headers] : [];
  args.push(...ss, ...hdr, '-i', input);
  if (audioInput) args.push(...ss, '-i', audioInput, '-map', '0:v:0', '-map', '1:a:0?', '-sn', '-dn');
  else args.push('-map', '0:v:0', '-map', `0:a:${audioIndex}?`, '-sn', '-dn');
  args.push(...videoArgs(plan.video === 'copy' ? 'copy' : encoder, !!(plan && (plan.hdr || plan.tenBit))));
  if (plan.audio === 'copy') {
    args.push('-c:a', 'copy');
  } else if (plan.audio === 'aac') {
    args.push('-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-af', 'aresample=async=1:first_pts=0');
  } else {
    args.push('-an');
  }
  args.push(
    '-avoid_negative_ts', 'make_zero',
    '-max_muxing_queue_size', '2048',
    '-f', 'mp4',
    '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
    'pipe:1'
  );
  return args;
}

function serveTranscode(res, { input, start, plan, hw, audioIndex = 0, audioInput = '', headers = '', extraHeaders = {} }) {
  const encoders = plan.video === 'copy' ? ['copy'] : encoderOrder(hw);
  let index = 0;
  let child = null;
  let wrote = false;
  let closed = false;

  res.writeHead(200, {
    'Content-Type': 'video/mp4',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });

  const attempt = () => {
    child = spawn(FFMPEG, buildArgs({ input, start, plan, encoder: encoders[index], audioIndex, audioInput, headers }), {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });
    child.stderr.on('data', () => {});
    child.stdout.once('data', () => { wrote = true; });
    child.stdout.pipe(res, { end: false });
    child.on('error', () => { if (!closed) res.end(); });
    child.on('close', () => {
      if (closed) return;
      if (!wrote && index < encoders.length - 1) {
        index += 1;
        attempt();
      } else {
        res.end();
      }
    });
  };

  res.on('close', () => {
    closed = true;
    if (child) child.kill('SIGKILL');
  });
  attempt();
}

function extractSubtitleVtt(input, streamIndex) {
  return new Promise((resolve, reject) => {
    let out = '';
    let err = '';
    const child = spawn(FFMPEG, [
      '-hide_banner', '-loglevel', 'error', '-nostdin',
      '-i', input,
      '-map', `0:${streamIndex}`,
      '-f', 'webvtt',
      'pipe:1'
    ], { windowsHide: true });

    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Subtitle extraction timed out')); }, 45000);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (out.trim()) resolve(out);
      else reject(new Error(err.trim() || `ffmpeg exited ${code}`));
    });
  });
}

module.exports = { probe, serveTranscode, parseProbe, extractSubtitleVtt };
