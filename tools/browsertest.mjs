// Drives a local Chrome against the dev server to test the build without a human:
// collects page + worker console output and takes screenshots.
//
//   node tools/browsertest.mjs [--url http://127.0.0.1:8080/] [--play] [--seconds 60]
//        [--shots 10] [--headful] [--script steps.json]
//
// steps.json: [{"wait":5},{"key":"Enter"},{"click":[640,360]},{"type":"abc"},{"shot":"name"}]
// The Chrome profile lives in .tools/chrome-profile so OPFS (game assets, saves) persists.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(ROOT, '.tools/harness/package.json'));
const puppeteer = require('puppeteer-core');

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return def;
  const v = args[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
};

const url = opt('url', 'http://127.0.0.1:8080/');
const seconds = Number(opt('seconds', 60));
const shotEvery = Number(opt('shots', 10));
const outDir = path.join(ROOT, '.tools/run');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const logFile = path.join(outDir, 'console.log');
fs.writeFileSync(logFile, '');
const t0 = Date.now();
const log = (src, text) => {
  const line = `[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}] ${src} ${text}`;
  fs.appendFileSync(logFile, line + '\n');
  if (!opt('quiet', false)) console.log(line.length > 400 ? line.slice(0, 400) + '...' : line);
};

const deadline = Number(opt('deadline', 300));
setTimeout(async () => {
  log('info', `deadline of ${deadline}s reached, closing`);
  try { await browser.close(); } catch {}
  process.exit(2);
}, deadline * 1000).unref();

const browser = await puppeteer.launch({
  executablePath: opt('chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe'),
  headless: opt('headful', false) ? false : 'new',
  userDataDir: path.join(ROOT, '.tools/chrome-profile'),
  defaultViewport: { width: Number(opt('width', 1280)), height: Number(opt('height', 720)) },
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required', `--window-size=${opt('width', 1280)},${Number(opt('height', 720)) + 90}`],
  protocolTimeout: 0,
});
const page = (await browser.pages())[0] || (await browser.newPage());
page.on('console', (m) => log('page', m.text()));
page.on('pageerror', (e) => log('ERROR', e.stack || e.message));
const workers = [];
page.on('workercreated', (w) => {
  workers.push(w);
  w.on('console', (m) => log('wrkr', m.text()));
});

// --profile <startSec>:<durationSec>  CPU-profiles every worker and prints the hottest functions.
async function profileWorkers(duration) {
  const sessions = [];
  for (const w of workers) {
    try {
      const c = w.client;
      await c.send('Profiler.enable');
      await c.send('Profiler.setSamplingInterval', { interval: 1000 });
      await c.send('Profiler.start');
      sessions.push(c);
    } catch (e) { log('prof', 'attach failed ' + e.message); }
  }
  log('prof', `profiling ${sessions.length} workers for ${duration}s`);
  await new Promise((r) => setTimeout(r, duration * 1000));
  const self = new Map();
  let total = 0;
  for (const c of sessions) {
    try {
      const { profile } = await c.send('Profiler.stop');
      const dt = new Map();
      for (let i = 0; i < profile.samples.length; i++) {
        const id = profile.samples[i];
        dt.set(id, (dt.get(id) || 0) + (profile.timeDeltas[i] || 0));
      }
      for (const n of profile.nodes) {
        const t = dt.get(n.id) || 0;
        const name = n.callFrame.functionName || '(anon)';
        if (name === '(idle)' || name === '(program)' || name === '(garbage collector)') continue;
        self.set(name, (self.get(name) || 0) + t);
        total += t;
      }
    } catch (e) { log('prof', 'stop failed ' + e.message); }
  }
  const top = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, Number(opt('top', 40)));
  log('prof', `busy samples total ${(total / 1e6).toFixed(1)}s`);
  for (const [name, t] of top) log('prof', `${(t / 1e6).toFixed(2).padStart(7)}s ${name}`);
}
page.on('requestfailed', (r) => log('NETFAIL', r.url() + ' ' + r.failure()?.errorText));

let shotN = 0;
const shot = async (name) => {
  const file = path.join(outDir, `${String(shotN++).padStart(2, '0')}-${name}.png`);
  await page.screenshot({ path: file }).catch((e) => log('shot', 'failed ' + e.message));
  log('shot', file);
};

if (process.argv.includes('--mobile')) {
  await page.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1');
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
}
await page.goto(url, { waitUntil: 'load' });
log('info', `crossOriginIsolated=${await page.evaluate(() => crossOriginIsolated)}`);

if (opt('play', false)) {
  await page.waitForFunction(() => !document.getElementById('play').disabled, { timeout: 0, polling: 1000 });
  log('info', 'play enabled: ' + (await page.$eval('#detail', (e) => e.textContent)));
  await shot('launcher');
  await page.click('#play');
}

const prof = opt('profile', null);
if (prof) {
  const [start, dur] = String(prof).split(':').map(Number);
  await new Promise((r) => setTimeout(r, start * 1000));
  await profileWorkers(dur);
}

const script = opt('script', null);
if (script) {
  for (const step of JSON.parse(fs.readFileSync(script, 'utf8'))) {
    if (step.wait) await new Promise((r) => setTimeout(r, step.wait * 1000));
    if (step.key) await page.keyboard.press(step.key);
    if (step.type) await page.keyboard.type(step.type, { delay: 60 });
    if (step.click) { await page.mouse.click(step.click[0], step.click[1], { delay: step.hold ?? 90 }); }
    if (step.down) { await page.keyboard.down(step.down); }
    if (step.mousedown) { await page.mouse.down(); }
    // {"lifecycle":"frozen"|"active"}: what Chrome does to background tabs
    if (step.lifecycle) {
      const c = await page.createCDPSession();
      await c.send('Page.setWebLifecycleState', { state: step.lifecycle });
      log('lifecycle', step.lifecycle);
    }
    // {"hidden":true|false}: page visibility as when switching tabs
    if (step.hidden !== undefined) {
      const c = await page.createCDPSession();
      await c.send('Emulation.setFocusEmulationEnabled', { enabled: !step.hidden });
      await page.evaluate((h) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
        document.dispatchEvent(new Event('visibilitychange'));
      }, step.hidden);
      log('hidden', String(step.hidden));
    }
    if (step.mouseup) { await page.mouse.up(); }
    if (step.up) { await page.keyboard.up(step.up); }
    if (step.move) { await page.mouse.move(step.move[0], step.move[1]); }
    if (step.shot) await shot(step.shot);
    if (step.eval) log('eval', JSON.stringify(await page.evaluate(step.eval)));
    if (step.listeners) {
      const cdp = await page.createCDPSession();
      for (const expr of ['document.getElementById("canvas")', 'document', 'window']) {
        const { result } = await cdp.send('Runtime.evaluate', { expression: expr });
        const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId });
        log('listeners', `${expr}: ${listeners.map((l) => l.type).sort().join(',')}`);
      }
    }
  }
}

const end = Date.now() + seconds * 1000;
let next = Date.now();
while (Date.now() < end) {
  if (shotEvery > 0 && Date.now() >= next) {
    await shot('t' + Math.round((Date.now() - t0) / 1000));
    next = Date.now() + shotEvery * 1000;
  }
  await new Promise((r) => setTimeout(r, 500));
}
await shot('final');
await browser.close();
