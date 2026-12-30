/**
 * Zero-dependency LAN + 4G/5G Static + Native WebSocket (RFC 6455) + SSE Relay Server (Node.js)
 * - WebSocket (/ws?role=tv|play&id=...): หน่วงต่ำสุด (~20ms บน 4G/5G + Cloudflare Tunnel) ส่งจอยสติ๊ก 30-60Hz ลื่นไม่มีค้าง!
 * - Single Primary TV Lock: กันแท็บจอ TV เปิดซ้อนกันส่งผลลัพธ์ชนกัน
 * - /api/state: Snapshot สำรองให้มือถือซิงก์ผลสรุปคะแนนได้ 100% ไม่มีวันค้างหน้าจอย
 * - /api/info: ส่งลิงก์ Public 4G/5G Tunnel (.tunnel-url) หรือ Wi-Fi LAN IP ให้จอ TV สร้าง QR อัตโนมัติ
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const mobileMode = process.argv.includes('--mobile') || process.argv.includes('--local-tv');
const PORT = Number(process.env.PORT) || (mobileMode ? 8767 : 8765);
const ROOT = __dirname;
let mobileUrl = '';
let mobileStatus = 'off';
let stopTunnel = null;
let phoneServer = null;
const WS_MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

// The tunnel leads to a separate loopback listener. Only the controller and
// the files it imports may be served here, never the TV, docs or server source.
const phonePaths = new Set([
  '/', '/play.html', '/favicon.ico', '/css/play.css', '/css/shared.css',
  '/js/play/play-app.js', '/js/play/paper-fold-3d.js', '/js/play/swipe.js',
  '/js/play/frame-budget.js', '/js/play/live-view.js', '/css/arena.css',
  '/js/tv/broadcast-camera.js', '/js/tv/arena.js', '/js/tv/arcade.js', '/js/tv/arcade-scene.js', '/js/tv/race-skills.js', '/js/tv/tv-physics.js',
  '/js/tv/tv-scene.js', '/js/tv/tv-route.js', '/js/tv/tv-world.js', '/js/tv/spectacle.js', '/js/tv/flight-fx.js',
  '/js/play/result-card.js', '/js/audio.js', '/js/config.js', '/js/transport.js',
  '/js/utils.js', '/js/plane-models.js', '/vendor/three.r170.min.js',
  '/vendor/three.LICENSE.txt', '/vendor/prompt.LICENSE.txt',
  '/api/state', '/api/events',
]);

function isPhoneEvent(event, clientId) {
  if (event?.role !== 'play' || !/^play_[a-z0-9_]{1,80}$/.test(event.sender)) return false;
  if (clientId && event.sender !== clientId) return false;
  if (event.type === 'ping') return true;
  const data = event.payload;
  if (!data || data.clientId !== event.sender || typeof data.launchId !== 'string') return false;
  if (event.type === 'steer_input') return [0, 1, 2].includes(data.lane) && Number.isSafeInteger(data.seq);
  if (event.type !== 'launch_request') return false;
  return !data.textureUrl || (typeof data.textureUrl === 'string' &&
    data.textureUrl.startsWith('data:image/jpeg;base64,') && data.textureUrl.length <= 65536);
}

// เชื่อมต่อทั้งหมด: WebSocket (หลัก, ลื่นสุด) + SSE (สำรอง)
const wsClients = new Map();  // socket -> { socket, role, clientId, buf }
const sseClients = new Map(); // res    -> { res, role, clientId }
let activeTvId = null;

// Snapshot สถานะล่าสุดจาก Primary TV
let latestAirspaceState = null;
const latestResultsByClient = new Map(); // clientId -> { payload, ts }

function pickFallbackTv() {
  let latest = null;
  for (const meta of wsClients.values()) {
    if (meta.role === 'tv' && meta.clientId) latest = meta.clientId;
  }
  if (!latest) {
    for (const meta of sseClients.values()) {
      if (meta.role === 'tv' && meta.clientId) latest = meta.clientId;
    }
  }
  activeTvId = latest;
}

/* ==========================================================================
   Native Zero-Dependency RFC 6455 WebSocket Frame Encoder / Decoder
   ========================================================================== */

function encodeWsFrame(text, opcode = 0x1) {
  const payload = Buffer.isBuffer(text) ? text : Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function sendWsText(socket, text) {
  if (!socket || socket.destroyed || !socket.writable) return false;
  try {
    socket.write(encodeWsFrame(text, 0x1));
    return true;
  } catch {
    return false;
  }
}

function consumeWsFrames(meta, onTextMessage) {
  let buf = meta.buf;
  while (buf.length >= 2) {
    const b0 = buf[0];
    const b1 = buf[1];
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let payloadLen = b1 & 0x7f;
    let offset = 2;

    if (payloadLen === 126) {
      if (buf.length < 4) break;
      payloadLen = buf.readUInt16BE(2);
      offset = 4;
    } else if (payloadLen === 127) {
      if (buf.length < 10) break;
      payloadLen = Number(buf.readBigUInt64BE(2));
      offset = 10;
    }

    if (payloadLen > 262144) {
      // ป้องกัน payload เกิน 256KB
      meta.socket.destroy();
      return;
    }

    const maskLen = masked ? 4 : 0;
    const frameTotal = offset + maskLen + payloadLen;
    if (buf.length < frameTotal) break;

    let payload = buf.subarray(offset + maskLen, frameTotal);
    if (masked) {
      const maskKey = buf.subarray(offset, offset + 4);
      const unmasked = Buffer.allocUnsafe(payloadLen);
      for (let i = 0; i < payloadLen; i++) {
        unmasked[i] = payload[i] ^ maskKey[i & 3];
      }
      payload = unmasked;
    }

    buf = buf.subarray(frameTotal);

    if (opcode === 0x8) {
      // Close frame
      try { meta.socket.end(encodeWsFrame(Buffer.alloc(0), 0x8)); } catch {}
      meta.socket.destroy();
      return;
    } else if (opcode === 0x9) {
      // Ping -> reply Pong
      try { meta.socket.write(encodeWsFrame(payload, 0xa)); } catch {}
    } else if (opcode === 0x1) {
      // Text frame
      onTextMessage(payload.toString('utf8'));
    }
  }
  meta.buf = buf;
}

/* ==========================================================================
   Unified Event Router (WebSocket + SSE + Primary-TV Lock + /api/state Cache)
   ========================================================================== */

function routeEvent(jsonText, parsed, excludeSocket = null) {
  if (!parsed || typeof parsed !== 'object') return;

  if (parsed.type === 'tv_claim' && parsed.role === 'tv' && parsed.sender) {
    activeTvId = parsed.sender;
  }

  // กันจอ TV แท็บเก่าที่เปิดค้างอยู่เบื้องหลังส่งผลลัพธ์/คิวไปกวนมือถือ
  if (parsed.role === 'tv' && activeTvId && parsed.sender && parsed.sender !== activeTvId) {
    return;
  }

  // อัปเดต Snapshot สำหรับ /api/state
  if (parsed.role === 'tv' && parsed.payload) {
    if (parsed.type === 'airspace_status') {
      latestAirspaceState = parsed.payload;
      if (parsed.payload.lastResult && parsed.payload.lastResult.clientId) {
        latestResultsByClient.set(parsed.payload.lastResult.clientId, {
          payload: parsed.payload.lastResult,
          ts: Date.now(),
        });
      }
    } else if (parsed.type === 'plane_result' && parsed.payload.clientId) {
      latestResultsByClient.set(parsed.payload.clientId, {
        payload: parsed.payload,
        ts: Date.now(),
      });
    } else if (parsed.type === 'plane_started' && parsed.payload.clientId) {
      latestResultsByClient.delete(parsed.payload.clientId);
    }
  }

  const wsFrame = encodeWsFrame(jsonText, 0x1);
  const wsTvClientIds = new Set();

  for (const [sock, meta] of wsClients.entries()) {
    if (sock === excludeSocket) continue;
    if (parsed.role === 'play' && meta.role !== 'tv') continue;
    // ห้ามบล็อก steer_input ไม่ให้ถึง TV ที่กำลังบินอยู่! (TV จะตรวจ clientId ของลำที่บินอยู่เอง)
    if (
      parsed.type !== 'steer_input' &&
      parsed.role === 'play' &&
      meta.role === 'tv' &&
      activeTvId &&
      meta.clientId !== activeTvId
    ) {
      continue;
    }
    if (parsed.type === 'steer_input' && meta.role !== 'tv') {
      continue;
    }
    if (sock.destroyed || !sock.writable) {
      wsClients.delete(sock);
      if (meta.clientId === activeTvId) pickFallbackTv();
      continue;
    }
    if (meta.role === 'tv' && meta.clientId) {
      wsTvClientIds.add(meta.clientId);
    }
    try {
      sock.write(wsFrame);
    } catch {
      wsClients.delete(sock);
      if (meta.clientId === activeTvId) pickFallbackTv();
    }
  }

  // ส่งให้ SSE clients สำรองด้วย (แต่ไม่ส่ง steer_input ซ้ำให้ TV ที่ต่อ WebSocket อยู่แล้ว!)
  if (sseClients.size > 0) {
    const sseFrame = `data: ${jsonText}\n\n`;
    for (const [res, meta] of sseClients.entries()) {
      if (parsed.role === 'play' && meta.role !== 'tv') continue;
      if (
        parsed.type !== 'steer_input' &&
        parsed.role === 'play' &&
        meta.role === 'tv' &&
        activeTvId &&
        meta.clientId !== activeTvId
      ) {
        continue;
      }
      if (parsed.type === 'steer_input') {
        if (meta.role !== 'tv') continue;
        if (meta.clientId && wsTvClientIds.has(meta.clientId)) continue;
      }
      try {
        res.write(sseFrame);
      } catch {
        sseClients.delete(res);
        if (meta.clientId === activeTvId) pickFallbackTv();
      }
    }
  }
}

/* ==========================================================================
   HTTP Server + Static Files + Fallback REST/SSE Endpoints
   ========================================================================== */

function handleRequest(req, res, phoneOnly = false) {
  const urlPath = (req.url || '/').split('?')[0];
  if (phoneOnly) {
    const font = /^\/vendor\/prompt-(thai|latin)-(400|600|700|800)-normal\.woff2$/.test(urlPath);
    const allowed = req.method === 'GET' ? phonePaths.has(urlPath) || font :
      req.method === 'POST' && urlPath === '/api/events';
    if (!allowed) return res.writeHead(404).end();
  }

  // Only a click from the local TV page can turn internet access on or off.
  if (urlPath === '/api/mobile' && mobileMode && !phoneOnly) {
    const host = req.headers.host;
    if (req.method !== 'POST' || req.socket.remoteAddress !== '127.0.0.1' ||
        !['127.0.0.1:' + PORT, 'localhost:' + PORT].includes(host) ||
        req.headers.origin !== 'http://' + host || req.headers['x-trang-tv'] !== '1') {
      return res.writeHead(403).end();
    }
    const action = new URL(req.url, 'http://127.0.0.1').searchParams.get('action');
    if (action === 'start') enablePhones();
    else if (action === 'stop') disablePhones();
    else return res.writeHead(400).end();
    return res.writeHead(204).end();
  }

  // 0. /api/info
  if (urlPath === '/api/info' && req.method === 'GET') {
    const ips = getLanIps();
    const primary = ips[0] || null;
    let publicBase = mobileMode ? mobileUrl : (process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '');
    if (!mobileMode && !publicBase) {
      try {
        const tunnelFile = path.join(ROOT, '.tunnel-url');
        if (fs.existsSync(tunnelFile)) {
          publicBase = fs.readFileSync(tunnelFile, 'utf8').trim().replace(/\/+$/, '');
        }
      } catch {}
    }
    const payload = {
      port: PORT,
      primaryIp: primary ? primary.address : null,
      lanIps: ips,
      publicUrl: publicBase || null,
      mobileMode,
      mobileStatus,
      playUrl: publicBase
        ? `${publicBase}/play.html`
        : !mobileMode && primary
          ? `http://${primary.address}:${PORT}/play.html`
          : null,
      tvUrl: mobileMode ? `http://127.0.0.1:${PORT}/tv.html` : publicBase
        ? `${publicBase}/tv.html`
        : primary
          ? `http://${primary.address}:${PORT}/tv.html`
          : null,
    };
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(JSON.stringify(payload));
    return;
  }

  // 0.5 /api/state
  if (urlPath === '/api/state' && req.method === 'GET') {
    const reqUrl = new URL(req.url || '/api/state', `http://127.0.0.1:${PORT}`);
    const cid = reqUrl.searchParams.get('clientId') || '';
    const rec = cid ? latestResultsByClient.get(cid) : null;
    const validResult = rec && Date.now() - rec.ts < 90000 ? rec.payload : null;
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(JSON.stringify({ airspace: latestAirspaceState, result: validResult }));
    return;
  }

  // 1. SSE Endpoint (สำรอง)
  if (urlPath === '/api/events' && req.method === 'GET') {
    const reqUrl = new URL(req.url || '/api/events', `http://127.0.0.1:${PORT}`);
    const role = reqUrl.searchParams.get('role') || 'unknown';
    const clientId = reqUrl.searchParams.get('id') || '';
    if (phoneOnly && (role !== 'play' || !/^play_[a-z0-9_]{1,80}$/.test(clientId))) {
      return res.writeHead(403).end();
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'Access-Control-Allow-Origin': '*',
    });
    res.write(': connected\n\n');
    sseClients.set(res, { res, role, clientId });
    // ไม่แย่งสิทธิ์ activeTvId กลางอากาศถ้าจอหลักกำลังบินอยู่!
    const tvMidFlight =
      latestAirspaceState &&
      (latestAirspaceState.phase === 'flying' || latestAirspaceState.phase === 'countdown');
    if (role === 'tv' && clientId && (!activeTvId || !tvMidFlight)) {
      activeTvId = clientId;
    }

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(res);
        if (clientId && clientId === activeTvId) pickFallbackTv();
      }
    }, 15000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
      if (clientId && clientId === activeTvId) pickFallbackTv();
    });
    return;
  }

  // 2. POST /api/events (สำรอง)
  if (urlPath === '/api/events' && req.method === 'POST') {
    let body = '';
    let aborted = false;
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 262144) {
        aborted = true;
        res.writeHead(413);
        res.end('Payload too large');
        req.destroy();
      }
    });
    req.on('end', () => {
      if (aborted) return;
      try {
        const parsed = JSON.parse(body);
        if (phoneOnly && !isPhoneEvent(parsed)) return res.writeHead(403).end();
        routeEvent(JSON.stringify(parsed), parsed, null);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
      } catch {
        res.writeHead(400);
        res.end('Invalid JSON');
      }
    });
    return;
  }

  // 3. Static File Server (ปิด Cache เข้มงวดให้มือถือและจอ TV โหลดโค้ดล่าสุดทันที!)
  if (urlPath === '/favicon.ico') {
    res.writeHead(204);
    res.end();
    return;
  }

  const relPath = urlPath === '/' ? (phoneOnly ? '/play.html' : '/tv.html') : urlPath;
  const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(ROOT, safePath);

  if (!fullPath.startsWith(ROOT)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(fullPath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      Pragma: 'no-cache',
      Expires: '0',
    });
    res.end(data);
  });
}

/* ==========================================================================
   WebSocket Upgrade Handler (/ws?role=tv|play&id=...)
   ========================================================================== */

function handleUpgrade(req, socket, phoneOnly = false) {
  if (!req.url?.startsWith('/ws?')) return socket.destroy();
  const reqUrl = new URL(req.url || '/ws', `http://127.0.0.1:${PORT}`);
  if (phoneOnly && (reqUrl.searchParams.get('role') !== 'play' ||
      !/^play_[a-z0-9_]{1,80}$/.test(reqUrl.searchParams.get('id')))) return socket.destroy();
  if (reqUrl.pathname !== '/ws') {
    socket.destroy();
    return;
  }

  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return;
  }

  const accept = crypto.createHash('sha1').update(key + WS_MAGIC).digest('base64');
  const headers = [
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Accept: ${accept}`,
    '\r\n',
  ].join('\r\n');

  socket.setNoDelay(true); // ปิด Nagle Algorithm เพื่อความหน่วงต่ำสุด (Real-time Joystick!)
  socket.write(headers);

  const role = reqUrl.searchParams.get('role') || 'unknown';
  const clientId = reqUrl.searchParams.get('id') || '';
  const meta = { socket, role, clientId, buf: Buffer.alloc(0) };
  wsClients.set(socket, meta);

  const tvMidFlight =
    latestAirspaceState &&
    (latestAirspaceState.phase === 'flying' || latestAirspaceState.phase === 'countdown');
  if (role === 'tv' && clientId && (!activeTvId || !tvMidFlight)) {
    activeTvId = clientId;
  }

  const keepAlive = setInterval(() => {
    if (socket.destroyed || !socket.writable) {
      clearInterval(keepAlive);
      return;
    }
    try {
      socket.write(encodeWsFrame(Buffer.alloc(0), 0x9)); // WS Ping
    } catch {}
  }, 20000);

  socket.on('data', (chunk) => {
    meta.buf = Buffer.concat([meta.buf, chunk]);
    consumeWsFrames(meta, (text) => {
      try {
        const parsed = JSON.parse(text);
        if (phoneOnly && !isPhoneEvent(parsed, clientId)) return;
        routeEvent(JSON.stringify(parsed), parsed, socket);
      } catch {}
    });
  });

  const cleanup = () => {
    clearInterval(keepAlive);
    wsClients.delete(socket);
    if (clientId && clientId === activeTvId) pickFallbackTv();
  };
  socket.on('close', cleanup);
  socket.on('error', cleanup);
}

function createRelay(phoneOnly) {
  const relay = http.createServer((req, res) => handleRequest(req, res, phoneOnly));
  relay.on('upgrade', (req, socket) => handleUpgrade(req, socket, phoneOnly));
  return relay;
}

function getLanIps() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    if (/virtual|wsl|vethernet|loopback|radmin|vpn|zerotier|tailscale|hamachi|bluetooth/i.test(name)) {
      continue;
    }
    for (const net of nets[name] || []) {
      if (
        net.family === 'IPv4' &&
        !net.internal &&
        !net.address.startsWith('169.254.') &&
        !net.address.startsWith('192.168.56.')
      ) {
        const score = /wi-?fi|wlan|wireless/i.test(name) ? 0 : 1;
        ips.push({ name, address: net.address, score });
      }
    }
  }
  ips.sort((a, b) => a.score - b.score);
  return ips.map(({ name, address }) => ({ name, address }));
}

function enablePhones() {
  if (phoneServer) return;
  mobileStatus = 'starting';
  const phones = createRelay(true);
  phoneServer = phones;
  phones.listen(0, '127.0.0.1', () => {
    if (phoneServer !== phones) return;
    const { startTunnel } = require('./mobile-tunnel');
    stopTunnel = startTunnel(phones.address().port, (url, status) => {
      if (phoneServer !== phones) return;
      mobileUrl = url;
      mobileStatus = status;
      if (status === 'error') disablePhones('error');
    });
  });
}

function disablePhones(status = 'off') {
  const phones = phoneServer;
  phoneServer = null;
  mobileUrl = '';
  mobileStatus = status;
  stopTunnel?.();
  stopTunnel = null;
  if (phones) {
    phones.close();
    phones.closeAllConnections();
    for (const socket of wsClients.keys()) if (socket.server === phones) socket.destroy();
  }
}

if (require.main === module) {
  const server = createRelay(false);
  server.listen(PORT, mobileMode ? '127.0.0.1' : '0.0.0.0', () => {
    console.log(`TV http://127.0.0.1:${PORT}/tv.html`);
    if (process.argv.includes('--mobile')) enablePhones();
    if (!mobileMode) {
      for (const item of getLanIps()) console.log(`[${item.name}] Play http://${item.address}:${PORT}/play.html`);
    }
  });
}

module.exports = { createRelay };
