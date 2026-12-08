// terraria-wasm relay: GET /api/servers, POST /api/feedback, WS /connect?host=&port=[&proxy=0], /bridge/<id>, /host, /join/<room>.

import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';
import { createPolicy } from './netpolicy.mjs';
import { createFeedback } from './feedback.mjs';
import { ProxyPool } from './proxypool.mjs';
import { socksConnect } from './socks5.mjs';
import { DEFAULT_FULL_PATTERNS, isFullKick, isHello, isServerReply } from './terraria.mjs';

const config = JSON.parse(fs.readFileSync(process.argv[2] || new URL('./config.json', import.meta.url), 'utf8'));
const L = {
  maxConnsPerIp: 12,
  maxRoomsPerIp: 2,
  maxRooms: 300,
  maxPlayersPerRoom: 16,
  maxBridgeConns: 200,
  maxFrameBytes: 1 << 20,
  bytesPerSecond: 2 << 20, // sustained per connection
  burstBytes: 16 << 20, // a world download is a few MB at once
  idleMs: 10 * 60 * 1000,
  helloTimeoutMs: 15000,
  connectsPerMinute: 20, // new outgoing connections per player IP
  connectTimeoutMs: 8000,
  ...config.limits,
};

const log = (...a) => console.log(new Date().toISOString(), ...a);

const policy = createPolicy(config, log);
const proxies = new ProxyPool(config.proxies, {
  isPublic: policy.isPublic,
  log,
  stateFile: config.proxies?.stateFile,
  selfAddresses: config.ownAddresses || [],
});
const feedback = createFeedback(config.feedback, log);
const fullPatterns = (config.proxies?.fullPatterns || DEFAULT_FULL_PATTERNS).map((p) => new RegExp(p, 'i'));

const connsByIp = new Map();
function clientIp(req) {
  return String(req.headers['x-client-ip'] || req.socket.remoteAddress || '?').slice(0, 64);
}
function acquire(ip) {
  const n = connsByIp.get(ip) || 0;
  if (n >= L.maxConnsPerIp) return false;
  connsByIp.set(ip, n + 1);
  return true;
}
function release(ip) {
  const n = (connsByIp.get(ip) || 1) - 1;
  if (n <= 0) connsByIp.delete(ip);
  else connsByIp.set(ip, n);
}

function budget() {
  let tokens = L.burstBytes;
  let last = Date.now();
  return (n) => {
    const now = Date.now();
    tokens = Math.min(L.burstBytes, tokens + ((now - last) / 1000) * L.bytesPerSecond);
    last = now;
    tokens -= n;
    return tokens >= 0;
  };
}

function originAllowed(req) {
  const origin = req.headers.origin;
  return typeof origin === 'string' && config.allowedOrigins.includes(origin);
}

function clean(s, max) {
  return String(s ?? '')
    .replace(/[^\p{L}\p{N} '._\-!?()&:#+]/gu, '')
    .trim()
    .slice(0, max);
}

const rooms = new Map(); // id -> room
let nextConnId = 1;

function roomInfo(r) {
  return {
    id: r.id,
    kind: 'room',
    name: r.name,
    world: r.world,
    players: r.players,
    max: r.max,
    password: r.password,
    version: r.version,
    worldSize: r.worldSize,
    gameMode: r.gameMode,
    corruption: r.corruption,
    hardMode: r.hardMode,
    since: r.since,
  };
}

function bridgeInfo(id, b) {
  return { id, kind: 'bridge', name: b.name, world: b.world || '', players: -1, max: b.max || 0, password: !!b.password, version: b.version || '' };
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const cors = {
    'Access-Control-Allow-Origin': config.allowedOrigins.includes(req.headers.origin) ? req.headers.origin : config.allowedOrigins[0],
    'Cross-Origin-Resource-Policy': 'cross-origin',
    Vary: 'Origin',
  };
  if (req.method === 'GET' && url.pathname === '/api/servers') {
    const list = [
      ...Object.entries(config.bridges || {}).map(([id, b]) => bridgeInfo(id, b)),
      ...[...rooms.values()].filter((r) => r.ready).map(roomInfo),
    ];
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors });
    res.end(JSON.stringify({ servers: list }));
    return;
  }
  if (url.pathname === '/api/feedback') {
    if (!originAllowed(req)) {
      res.writeHead(403, cors);
      return res.end();
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' });
      return res.end();
    }
    if (req.method === 'POST') return void feedback(req, res, clientIp(req), cors);
  }
  if (req.method === 'GET' && url.pathname === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, proxies: proxies.stats() }));
    return;
  }
  res.writeHead(404, cors);
  res.end();
});

const wss = new WebSocketServer({ noServer: true, maxPayload: L.maxFrameBytes, perMessageDeflate: false });

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://x');
  const ip = clientIp(req);
  const reject = (code, why) => {
    socket.write(`HTTP/1.1 ${code} ${why}\r\nConnection: close\r\n\r\n`);
    socket.destroy();
  };
  if (!originAllowed(req)) return reject(403, 'Forbidden');
  const parts = url.pathname.split('/').filter(Boolean);
  const route = parts[0];
  if (!['bridge', 'host', 'join', 'connect'].includes(route)) return reject(404, 'Not Found');
  if (!acquire(ip)) return reject(429, 'Too Many Requests');
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.on('close', () => release(ip));
    keepAlive(ws);
    if (route === 'connect') onConnect(ws, ip, url.searchParams.get('host'), url.searchParams.get('port'), url.searchParams.get('proxy') !== '0');
    else if (route === 'bridge') onBridge(ws, ip, parts[1]);
    else if (route === 'host') onHost(ws, ip);
    else onJoin(ws, ip, parts[1]);
  });
});

function keepAlive(ws) {
  ws.alive = true;
  ws.lastData = Date.now();
  ws.on('pong', () => (ws.alive = true));
}
setInterval(() => {
  const now = Date.now();
  for (const ws of wss.clients) {
    if (!ws.alive || now - ws.lastData > L.idleMs) {
      ws.terminate();
      continue;
    }
    ws.alive = false;
    ws.ping();
  }
}, 30000).unref();

function forward(tcp, ws) {
  tcp.on('data', (d) => {
    ws.lastData = Date.now();
    ws.send(d, { binary: true });
    if (ws.bufferedAmount > 4 << 20) {
      tcp.pause();
      const wait = setInterval(() => {
        if (ws.bufferedAmount < 1 << 20 || ws.readyState !== 1) {
          clearInterval(wait);
          tcp.resume();
        }
      }, 50);
    }
  });
}

let bridgeConns = 0;
function onBridge(ws, ip, id) {
  const target = (config.bridges || {})[id];
  if (!target || bridgeConns >= L.maxBridgeConns) return ws.close(1008, 'unknown server');
  bridgeConns++;
  const ok = budget();
  const tcp = net.connect({ host: target.host, port: target.port });
  tcp.setNoDelay(true);
  let open = true;
  const done = () => {
    if (!open) return;
    open = false;
    bridgeConns--;
    tcp.destroy();
    if (ws.readyState <= 1) ws.close();
  };
  log('bridge open', id, ip);
  forward(tcp, ws);
  ws.on('message', (d, isBinary) => {
    ws.lastData = Date.now();
    if (!isBinary || !ok(d.length)) return done();
    tcp.write(d);
  });
  tcp.on('close', done);
  tcp.on('error', done);
  ws.on('close', done);
  ws.on('error', done);
}

const recentConnects = new Map(); // ip -> timestamps
function connectAllowed(ip) {
  const now = Date.now();
  const list = (recentConnects.get(ip) || []).filter((t) => now - t < 60000);
  if (list.length >= L.connectsPerMinute) return false;
  list.push(now);
  recentConnects.set(ip, list);
  return true;
}
setInterval(() => {
  const now = Date.now();
  for (const [ip, list] of recentConnects) if (!list.some((t) => now - t < 60000)) recentConnects.delete(ip);
}, 60000).unref();

/** Dials the server (directly or through `proxy`), sends the hello and waits for its first packet: { tcp, first, sent }. */
async function dial(address, port, hello, proxy) {
  const tcp = proxy
    ? await socksConnect(proxy, address, port, L.connectTimeoutMs)
    : await new Promise((resolve, reject) => {
      const t = net.connect({ host: address, port }, () => resolve(t));
      t.once('error', (e) => reject(new Error(e.code || 'unreachable')));
    });
  tcp.setNoDelay(true);
  try {
    const first = await new Promise((resolve, reject) => {
      let got = Buffer.alloc(0);
      const onData = (d) => {
        got = Buffer.concat([got, d]);
        if (got.length >= 2 && got.length >= got.readUInt16LE(0)) finish(null, got);
      };
      const finish = (err, value) => {
        tcp.removeListener('data', onData);
        tcp.setTimeout(0);
        if (err) reject(err);
        else resolve(value);
      };
      tcp.on('data', onData);
      tcp.once('error', (e) => finish(new Error(e.code || 'unreachable')));
      tcp.once('close', () => finish(new Error('closed')));
      tcp.setTimeout(L.connectTimeoutMs, () => finish(new Error('timeout')));
      for (const p of hello) tcp.write(p);
    });
    if (!isServerReply(first)) throw new Error('not a terraria server');
    tcp.removeAllListeners('error');
    tcp.removeAllListeners('close');
    return { tcp, first, sent: hello.length };
  } catch (e) {
    tcp.destroy();
    throw e;
  }
}

function onConnect(ws, ip, host, portText, proxyAllowed) {
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return ws.close(1008, 'bad port');
  if (!connectAllowed(ip)) return ws.close(1008, 'slow down');
  const ok = budget();
  let tcp = null;
  let lease = null;
  let started = false;
  let closed = false;
  const early = []; // what the client sent before the server answered
  const done = (why) => {
    if (closed) return;
    closed = true;
    tcp?.destroy();
    lease?.release(true);
    if (ws.readyState <= 1) ws.close(1000, why || '');
  };
  ws.on('close', () => done());
  ws.on('error', () => done());
  ws.on('message', (d, isBinary) => {
    ws.lastData = Date.now();
    if (!isBinary || !ok(d.length)) return done('rate');
    if (tcp) return tcp.write(d);
    early.push(d);
    if (started) return;
    started = true;
    if (!isHello(d)) return done('not terraria');
    establish().catch((e) => done(e.message));
  });
  setTimeout(() => !started && done('no hello'), L.helloTimeoutMs).unref();

  async function establish() {
    const target = await policy.resolvePublic(host, port);
    if (!target) throw new Error('host not allowed');
    if (closed) return;
    log('connect', ip, '->', host, target.address, port);
    let conn = await dial(target.address, port, early.slice(), null);
    // Refused for connection limits: retry leaving from another address (never for servers on this machine).
    const tried = new Set();
    const viaProxy = proxyAllowed && proxies.enabled && !target.local;
    for (let attempt = 0; viaProxy && isFullKick(conn.first, fullPatterns) && attempt < (config.proxies?.maxAttempts || 3); attempt++) {
      const next = proxies.acquire(`${target.address}:${port}`, tried);
      if (!next || closed) break;
      tried.add(`${next.proxy.host}:${next.proxy.port}`);
      try {
        const viaConn = await dial(target.address, port, early.slice(), next.proxy);
        conn.tcp.destroy();
        lease?.release(true);
        conn = viaConn;
        lease = next;
        log('connect', ip, '->', host, port, 'through a proxy, leaving from', next.exit);
      } catch (e) {
        next.release(false);
      }
    }
    if (closed) return conn.tcp.destroy();
    tcp = conn.tcp;
    for (const p of early.slice(conn.sent)) tcp.write(p); // sent by the client while dialing
    ws.send(conn.first, { binary: true });
    forward(tcp, ws);
    tcp.on('error', () => done('unreachable'));
    tcp.on('close', () => done());
  }
}

function roomsOf(ip) {
  let n = 0;
  for (const r of rooms.values()) if (r.ip === ip) n++;
  return n;
}

// Host socket: text frames are JSON control messages, binary frames [u32 LE connection id][Terraria bytes].
function onHost(ws, ip) {
  if (rooms.size >= L.maxRooms || roomsOf(ip) >= L.maxRoomsPerIp) return ws.close(1008, 'too many rooms');
  const id = crypto.randomBytes(6).toString('base64url');
  const room = { id, ip, ws, ready: false, name: '', world: '', players: 0, max: 8, password: false, version: '', since: Date.now(), conns: new Map() };
  rooms.set(id, room);
  const ok = budget();
  const hello = setTimeout(() => !room.ready && ws.close(1008, 'no hello'), L.helloTimeoutMs);

  ws.on('message', (d, isBinary) => {
    ws.lastData = Date.now();
    if (!ok(d.length)) return ws.close(1008, 'rate');
    if (!isBinary) {
      let msg;
      try {
        msg = JSON.parse(d.toString());
      } catch {
        return ws.close(1008, 'bad json');
      }
      if (msg.type === 'hello' || msg.type === 'update') {
        room.name = clean(msg.name, 40) || room.name || 'Terraria';
        room.world = clean(msg.world, 40) || room.world;
        room.version = clean(msg.version, 16) || room.version;
        room.max = Math.max(1, Math.min(L.maxPlayersPerRoom, msg.max | 0 || room.max));
        room.players = Math.max(0, Math.min(255, msg.players | 0));
        room.password = !!msg.password;
        room.worldSize = Math.max(0, Math.min(65535, msg.worldSize | 0));
        room.gameMode = Math.max(0, Math.min(3, msg.gameMode | 0));
        room.corruption = msg.corruption !== false;
        room.hardMode = !!msg.hardMode;
        if (!room.ready) {
          room.ready = true;
          clearTimeout(hello);
          ws.send(JSON.stringify({ type: 'ready', id }));
          log('room open', id, JSON.stringify(room.name), ip);
        }
      } else if (msg.type === 'close') {
        room.conns.get(msg.conn)?.close(1000);
      }
      return;
    }
    if (d.length < 4) return;
    const conn = room.conns.get(d.readUInt32LE(0));
    if (conn && conn.readyState === 1) {
      conn.lastData = Date.now();
      conn.send(d.subarray(4), { binary: true });
    }
  });
  const shut = () => {
    clearTimeout(hello);
    if (rooms.get(id) !== room) return;
    rooms.delete(id);
    for (const c of room.conns.values()) c.close(1001, 'host left');
    log('room closed', id);
  };
  ws.on('close', shut);
  ws.on('error', shut);
}

function onJoin(ws, ip, id) {
  const room = rooms.get(id);
  if (!room || !room.ready) return ws.close(1008, 'no such room');
  if (room.conns.size >= room.max + 2) return ws.close(1008, 'room full');
  const conn = nextConnId++ >>> 0;
  room.conns.set(conn, ws);
  const ok = budget();
  const header = Buffer.alloc(4);
  header.writeUInt32LE(conn, 0);
  room.ws.send(JSON.stringify({ type: 'open', conn }));
  log('join', id, conn, ip);
  ws.on('message', (d, isBinary) => {
    ws.lastData = Date.now();
    if (!isBinary || !ok(d.length)) return ws.close(1008, 'rate');
    if (room.ws.readyState === 1) room.ws.send(Buffer.concat([header, d]), { binary: true });
  });
  const shut = () => {
    if (!room.conns.delete(conn)) return;
    if (room.ws.readyState === 1) room.ws.send(JSON.stringify({ type: 'close', conn }));
  };
  ws.on('close', shut);
  ws.on('error', shut);
}

server.listen(config.port || 8800, config.listen || '127.0.0.1', () => {
  log('relay listening on', config.listen || '127.0.0.1', config.port || 8800);
  proxies.start();
});
