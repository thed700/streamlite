'use strict';
const dgram = require('dgram');
const os = require('os');

// Zero-dependency LAN DLNA / UPnP renderer discovery & media casting.
function getLanIp() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const n of list || []) {
      if (n.family === 'IPv4' && !n.internal) return n.address;
    }
  }
  return '127.0.0.1';
}

function discoverDlnaRenderers(timeoutMs = 2500) {
  return new Promise((resolve) => {
    const found = new Map();
    const sock = dgram.createSocket('udp4');
    const msg = Buffer.from(
      'M-SEARCH * HTTP/1.1\r\n' +
      'HOST: 239.255.255.250:1900\r\n' +
      'MAN: "ssdp:discover"\r\n' +
      'MX: 2\r\n' +
      'ST: urn:schemas-upnp-org:service:AVTransport:1\r\n\r\n'
    );
    sock.on('message', (buf) => {
      const text = buf.toString('utf8');
      const locM = /^LOCATION:\s*(.+)$/im.exec(text);
      const srvM = /^SERVER:\s*(.+)$/im.exec(text);
      if (locM) {
        const location = locM[1].trim();
        if (!found.has(location)) {
          found.set(location, {
            location,
            name: srvM ? srvM[1].trim().split(' ')[0] : new URL(location).hostname
          });
        }
      }
    });
    sock.on('error', () => { try { sock.close(); } catch {} resolve([]); });
    sock.bind(() => {
      try {
        sock.setBroadcast(true);
        sock.send(msg, 0, msg.length, 1900, '239.255.255.250');
      } catch { /* ignore */ }
    });
    setTimeout(() => {
      try { sock.close(); } catch {}
      resolve([...found.values()]);
    }, timeoutMs);
  });
}

async function castToDlna(location, mediaUrl, title = 'StreamLite') {
  const xmlRes = await fetch(location, { signal: AbortSignal.timeout(5000) });
  if (!xmlRes.ok) throw new Error(`DLNA device HTTP ${xmlRes.status}`);
  const desc = await xmlRes.text();
  const ctrlM = /<serviceType>urn:schemas-upnp-org:service:AVTransport:1<\/serviceType>[\s\S]*?<controlURL>([^<]+)<\/controlURL>/i.exec(desc);
  if (!ctrlM) throw new Error('AVTransport service not found on device.');
  const controlUrl = new URL(ctrlM[1].trim(), location).toString();
  const lanUrl = mediaUrl.replace(/^http:\/\/127\.0\.0\.1:/, `http://${getLanIp()}:`);

  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const setUriBody = `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
  <s:Body>
    <u:SetAVTransportURI xmlns:u="urn:schemas-upnp-org:service:AVTransport:1">
      <InstanceID>0</InstanceID>
      <CurrentURI>${esc(lanUrl)}</CurrentURI>
      <CurrentURIMetaData></CurrentURIMetaData>
    </u:SetAVTransportURI>
  </s:Body>
</s:Envelope>`;

  const r1 = await fetch(controlUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/xml; charset="utf-8"',
      SOAPACTION: '"urn:schemas-upnp-org:service:AVTransport:1#SetAVTransportURI"'
    },
    body: setUriBody,
    signal: AbortSignal.timeout(6000)
  });
  if (!r1.ok) throw new Error(`DLNA SetAVTransportURI HTTP ${r1.status}`);

  const playBody = `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
  <s:Body>
    <u:Play xmlns:u="urn:schemas-upnp-org:service:AVTransport:1">
      <InstanceID>0</InstanceID>
      <Speed>1</Speed>
    </u:Play>
  </s:Body>
</s:Envelope>`;
  await fetch(controlUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/xml; charset="utf-8"',
      SOAPACTION: '"urn:schemas-upnp-org:service:AVTransport:1#Play"'
    },
    body: playBody,
    signal: AbortSignal.timeout(6000)
  });
  return { casted: true, title };
}

module.exports = { discoverDlnaRenderers, castToDlna };
