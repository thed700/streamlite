'use strict';

// DNS-over-HTTPS (Cloudflare / Google) & Proxy configuration helper (zero dependencies).
const DOH_ENDPOINTS = {
  cloudflare: 'https://cloudflare-dns.com/dns-query',
  google: 'https://dns.google/resolve'
};

async function resolveDoH(hostname, provider = 'cloudflare') {
  const endpoint = DOH_ENDPOINTS[provider] || DOH_ENDPOINTS.cloudflare;
  const url = `${endpoint}?name=${encodeURIComponent(hostname)}&type=A`;
  const res = await fetch(url, {
    headers: { Accept: 'application/dns-json' },
    signal: AbortSignal.timeout(5000)
  });
  if (!res.ok) throw new Error(`DoH HTTP ${res.status}`);
  const data = await res.json();
  const answers = Array.isArray(data.Answer) ? data.Answer : [];
  return answers.filter((a) => a.type === 1 && a.data).map((a) => a.data);
}

async function applyElectronNetwork(session, { proxyUrl = '', dohProvider = 'none' } = {}) {
  if (!session) return;
  const cleanProxy = String(proxyUrl || '').trim();
  if (cleanProxy && /^(socks5?|https?):\/\//i.test(cleanProxy)) {
    await session.setProxy({ proxyRules: cleanProxy });
  } else {
    await session.setProxy({ mode: 'direct' });
  }
  return { proxyUrl: cleanProxy, dohProvider: dohProvider || 'none' };
}

module.exports = { resolveDoH, applyElectronNetwork, DOH_ENDPOINTS };
