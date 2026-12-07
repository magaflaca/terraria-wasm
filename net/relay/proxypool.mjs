// Pool of working public SOCKS5 proxies, tested by fetching a Cloudflare trace page through them (exit ip=...).
import fs from 'node:fs';
import dns from 'node:dns/promises';
import { socksConnect } from './socks5.mjs';

export const DEFAULT_SOURCES = [
  'https://raw.githubusercontent.com/monosans/proxy-list/main/proxies/socks5.txt',
  'https://raw.githubusercontent.com/proxifly/free-proxy-list/main/proxies/protocols/socks5/data.txt',
  'https://raw.githubusercontent.com/TheSpeedX/PROXY-List/master/socks5.txt',
  'https://raw.githubusercontent.com/vakhov/fresh-proxy-list/master/socks5.txt',
  'https://raw.githubusercontent.com/zloi-user/hideip.me/main/socks5.txt',
];

const DEFAULTS = {
  enabled: false,
  sources: DEFAULT_SOURCES,
  target: 40, // pool size to keep
  refreshMinutes: 60, // reload the lists
  tickSeconds: 60, // maintenance cadence
  batch: 60, // candidates tested per tick while the pool is short
  concurrency: 12, // sockets open at once while testing
  testTimeoutMs: 6000,
  recheckMinutes: 20, // re-test members this old
  maxFails: 2, // failures (tests or real use) before a member is dropped
  maxRttMs: 2500,
  maxUsesPerProxy: 6, // players through one proxy at once
  probe: { host: 'wasmnet.hacks.win', port: 80, path: '/cdn-cgi/trace' },
};

const key = (p) => `${p.host}:${p.port}`;

export class ProxyPool {
  constructor(options, { isPublic, log, stateFile, selfAddresses = [] }) {
    this.o = { ...DEFAULTS, ...options, probe: { ...DEFAULTS.probe, ...(options?.probe || {}) } };
    this.isPublic = isPublic;
    this.log = log;
    this.stateFile = stateFile;
    this.self = new Set(selfAddresses);
    this.members = new Map(); // key -> { host, port, exit, rtt, checkedAt, fails, uses }
    this.candidates = []; // untested { host, port }
    this.tested = new Set(); // keys tested since the last list refresh
    this.lastRefresh = 0;
    this.busy = false;
  }

  get enabled() {
    return this.o.enabled;
  }

  start() {
    if (!this.o.enabled) return;
    this.load();
    const tick = () => this.tick().catch((e) => this.log('proxy pool:', e.message));
    tick();
    setInterval(tick, this.o.tickSeconds * 1000).unref();
  }

  stats() {
    return { enabled: this.o.enabled, members: this.members.size, candidates: this.candidates.length };
  }

  /** Best member for `target` whose exit address that target is not already seeing: { proxy, exit, release(ok) } or null. */
  acquire(target, exclude = new Set()) {
    const busyExits = new Set();
    for (const m of this.members.values()) if (m.targets?.has(target)) busyExits.add(m.exit);
    const best = [...this.members.values()]
      .filter((m) => !exclude.has(key(m)) && m.uses < this.o.maxUsesPerProxy && !busyExits.has(m.exit))
      .sort((a, b) => a.uses - b.uses || a.rtt - b.rtt)[0];
    if (!best) return null;
    best.uses++;
    (best.targets ||= new Map()).set(target, (best.targets.get(target) || 0) + 1);
    let released = false;
    return {
      proxy: { host: best.host, port: best.port },
      exit: best.exit,
      release: (ok = true) => {
        if (released) return;
        released = true;
        best.uses--;
        const n = best.targets.get(target) - 1;
        if (n > 0) best.targets.set(target, n);
        else best.targets.delete(target);
        if (ok) best.fails = 0;
        else this.fail(best);
      },
    };
  }

  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      if (Date.now() - this.lastRefresh > this.o.refreshMinutes * 60000) await this.refresh();
      const stale = [...this.members.values()].filter((m) => m.uses === 0 && Date.now() - m.checkedAt > this.o.recheckMinutes * 60000);
      const short = Math.max(0, this.o.target - this.members.size);
      const fresh = short > 0 ? this.candidates.splice(0, Math.min(this.o.batch, this.candidates.length)) : [];
      if (!stale.length && !fresh.length) return;
      this.probeAddress = (await dns.lookup(this.o.probe.host, { family: 4 })).address;
      await this.testAll([...stale, ...fresh]);
      this.save();
      this.log(`proxy pool: ${this.members.size} members, ${this.candidates.length} candidates left`);
    } finally {
      this.busy = false;
    }
  }

  async refresh() {
    const seen = new Set(this.members.keys());
    const found = [];
    for (const url of this.o.sources) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        for (const m of (await res.text()).matchAll(/(\d{1,3}(?:\.\d{1,3}){3}):(\d{2,5})/g)) {
          const p = { host: m[1], port: Number(m[2]) };
          const k = key(p);
          if (seen.has(k) || p.port < 1 || p.port > 65535 || !this.isPublic(p.host)) continue;
          seen.add(k);
          found.push(p);
        }
      } catch (e) {
        this.log('proxy list', url, 'failed:', e.message);
      }
    }
    for (let i = found.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [found[i], found[j]] = [found[j], found[i]];
    }
    this.candidates = found;
    this.lastRefresh = Date.now();
    this.log(`proxy lists: ${found.length} candidates`);
  }

  async testAll(list) {
    let next = 0;
    const worker = async () => {
      while (next < list.length) {
        const p = list[next++];
        const result = await this.test(p).catch(() => null);
        const k = key(p);
        const member = this.members.get(k);
        if (result) {
          this.members.set(k, { ...(member || { uses: 0, fails: 0 }), host: p.host, port: p.port, ...result, checkedAt: Date.now(), fails: 0 });
        } else if (member) {
          this.fail(member);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(this.o.concurrency, list.length) }, worker));
  }

  async test(p) {
    const { probe } = this.o;
    const started = Date.now();
    const sock = await socksConnect(p, this.probeAddress, probe.port, this.o.testTimeoutMs);
    try {
      const body = await new Promise((resolve, reject) => {
        let text = '';
        sock.setTimeout(this.o.testTimeoutMs, () => reject(new Error('timeout')));
        sock.on('data', (d) => {
          text += d.toString('latin1');
          if (text.length > 4096) sock.destroy();
        });
        sock.on('end', () => resolve(text));
        sock.on('close', () => resolve(text));
        sock.on('error', reject);
        sock.write(`GET ${probe.path} HTTP/1.1\r\nHost: ${probe.host}\r\nConnection: close\r\nUser-Agent: relay-check\r\n\r\n`);
      });
      const exit = /^ip=([0-9a-f.:]+)$/m.exec(body)?.[1];
      const rtt = Date.now() - started;
      if (!exit || this.self.has(exit) || rtt > this.o.maxRttMs) return null;
      return { exit, rtt };
    } finally {
      sock.destroy();
    }
  }

  fail(member) {
    member.fails++;
    if (member.fails >= this.o.maxFails && member.uses === 0) this.members.delete(key(member));
  }

  load() {
    if (!this.stateFile) return;
    try {
      const saved = JSON.parse(fs.readFileSync(this.stateFile, 'utf8'));
      for (const m of saved.members || []) {
        if (this.isPublic(m.host)) this.members.set(key(m), { ...m, uses: 0, fails: 0, checkedAt: 0 });
      }
      this.log(`proxy pool: ${this.members.size} members restored`);
    } catch {}
  }

  save() {
    if (!this.stateFile) return;
    const members = [...this.members.values()].map(({ host, port, exit, rtt }) => ({ host, port, exit, rtt }));
    try {
      fs.writeFileSync(this.stateFile, JSON.stringify({ savedAt: new Date().toISOString(), members }));
    } catch (e) {
      this.log('proxy pool: cannot save state:', e.message);
    }
  }
}
