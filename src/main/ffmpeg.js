'use strict';
const { spawn } = require('child_process');

let FFMPEG = require('ffmpeg-static') || 'ffmpeg';
// Packaged builds keep the binary outside the asar archive.
FFMPEG = FFMPEG.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');

function parseProbe(text) {
  let video = null;
  let audio = null;
  let tenBit = false;

  for (const line of text.split(/\r?\n/)) {
    let m;
    if (!video && !/attached pic/i.test(line) && (m = /Stream #\S+.*?: Video: (\w+)(.*)$/.exec(line))) {
      video = m[1].toLowerCase();
      tenBit = /p10|10le|10be/.test(m[2]);
    } else if (!audio && (m = /Stream #\S+.*?: Audio: (\w+)/.exec(line))) {
      audio = m[1].toLowerCase();
    }
  }

  const d = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text);
  const duration = d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + parseFloat(d[3]) : 0;

  if (!video && !audio) return null;
  return { video, audio, tenBit, duration };
}

// Reads container/codec info by letting ffmpeg open the stream (no ffprobe binary needed).
function probe(url, timeoutMs = 60000, signal = null) {
  return new Promise((resolve) => {
    if (signal && signal.aborted) return resolve(null);
    let err = '';
    let child;
    try {
      child = spawn(FFMPEG, ['-hide_banner', '-nostdin', '-i', url], { windowsHide: true });
    } catch {
      return resolve(null);
    }
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    // Cancelled (Back pressed / new stream started): stop ffmpeg now instead of waiting for the timeout.
    if (signal) signal.addEventListener('abort', () => child.kill('SIGKILL'), { once: true });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', () => { clearTimeout(timer); resolve(null); });
    child.on('close', () => { clearTimeout(timer); resolve(parseProbe(err)); });
  });
}

const scale = (h) => `scale=-2:'min(${h},ih)'`;

function encoderOrder(hw) {
  const map = { qsv: 'h264_qsv', nvenc: 'h264_nvenc', amf: 'h264_amf' };
  if (hw === 'cpu') return ['libx264'];
  if (map[hw]) return [map[hw], 'libx264'];
  return ['h264_qsv', 'h264_nvenc', 'h264_amf', 'libx264']; // auto: try GPUs, fall back to CPU
}

function videoArgs(enc) {
  switch (enc) {
    case 'copy':
      return ['-c:v', 'copy'];
    case 'h264_qsv':
      return ['-vf', scale(1080), '-c:v', 'h264_qsv', '-preset', 'veryfast', '-global_quality', '26', '-pix_fmt', 'nv12', '-g', '60'];
    case 'h264_nvenc':
      return ['-vf', scale(1080), '-c:v', 'h264_nvenc', '-preset', 'p2', '-tune', 'll', '-rc', 'vbr', '-cq', '26', '-pix_fmt', 'yuv420p', '-g', '60'];
    case 'h264_amf':
      return ['-vf', scale(1080), '-c:v', 'h264_amf', '-usage', 'lowlatency', '-quality', 'speed', '-pix_fmt', 'yuv420p', '-g', '60'];
    default:
      return ['-vf', scale(720), '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-crf', '24', '-pix_fmt', 'yuv420p', '-g', '48'];
  }
}

function buildArgs({ input, start, plan, encoder }) {
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-fflags', '+genpts'];
  if (start > 0) args.push('-ss', String(start));
  args.push('-i', input, '-map', '0:v:0', '-map', '0:a:0?', '-sn', '-dn');
  args.push(...videoArgs(plan.video === 'copy' ? 'copy' : encoder));
  if (plan.audio === 'copy') args.push('-c:a', 'copy');
  else if (plan.audio === 'aac') args.push('-c:a', 'aac', '-b:a', '160k', '-ac', '2');
  else args.push('-an');
  args.push(
    '-avoid_negative_ts', 'make_zero',
    '-max_muxing_queue_size', '1024',
    '-f', 'mp4',
    '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
    'pipe:1'
  );
  return args;
}

// Streams a fragmented MP4 into the HTTP response. Tries each encoder in turn
// if one fails before producing output (e.g. no GPU present).
function serveTranscode(res, { input, start, plan, hw }) {
  const encoders = plan.video === 'copy' ? ['copy'] : encoderOrder(hw);
  let index = 0;
  let child = null;
  let wrote = false;
  let closed = false;

  res.writeHead(200, {
    'Content-Type': 'video/mp4',
    'Cache-Control': 'no-store'
  });

  const attempt = () => {
    child = spawn(FFMPEG, buildArgs({ input, start, plan, encoder: encoders[index] }), {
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

module.exports = { probe, serveTranscode, parseProbe };
