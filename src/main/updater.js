'use strict';

// GitHub Releases update checker & platform asset resolver (zero dependencies).
const REPO = 'thed700/streamlite';

function parseSemver(v) {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(v || ''));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
}

function isNewer(latest, current) {
  const a = parseSemver(latest);
  const b = parseSemver(current);
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return false;
}

function pickAssetUrl(assets = []) {
  if (!Array.isArray(assets) || !assets.length) return null;
  const plat = process.platform;
  const match = assets.find((a) => {
    const n = String(a.name || '').toLowerCase();
    if (plat === 'win32') return n.endsWith('.exe') && n.includes('setup');
    if (plat === 'linux') return n.endsWith('.deb');
    if (plat === 'darwin') return n.endsWith('.dmg');
    return false;
  }) || assets.find((a) => plat === 'win32' && String(a.name || '').toLowerCase().endsWith('.exe'));
  return match ? match.browser_download_url : null;
}

async function checkForUpdates(currentVersion) {
  const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': `StreamLite/${currentVersion}`
    },
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) throw new Error(`GitHub Releases returned HTTP ${res.status}`);
  const data = await res.json();
  const latestTag = String(data.tag_name || '').trim();
  const updateAvailable = !!latestTag && isNewer(latestTag, currentVersion);
  return {
    currentVersion,
    latestVersion: latestTag.replace(/^v/i, '') || currentVersion,
    tagName: latestTag,
    updateAvailable,
    releaseUrl: data.html_url || `https://github.com/${REPO}/releases`,
    downloadUrl: pickAssetUrl(data.assets) || data.html_url || `https://github.com/${REPO}/releases`,
    notes: String(data.body || '').slice(0, 500)
  };
}

module.exports = { checkForUpdates, isNewer, REPO };
