import * as storage from './storage.js';
import { Scene, OreBar, drawText } from './scene.js';
import { textWidth } from './pixelfont.js';
import { t, lang, gameCulture, applyStatic } from './i18n.js';
import { initFeedback } from './feedback.js';
import { applyCursors } from './cursors.js';
import { initRooms } from './rooms.js';
import { withChunks } from './chunks.js';

applyStatic();
fetch('version.json', { cache: 'no-store' })
  .then((r) => (r.ok ? r.json() : null))
  .then((v) => v?.version && (document.querySelector('.sub').textContent = v.version))
  .catch(() => {});

const $ = (id) => document.getElementById(id);
const ui = {
  launcher: $('launcher'),
  status: $('status'),
  percent: $('percent'),
  detail: $('detail'),
  tip: $('tip'),
  play: $('play'),
  exportBtn: $('export'),
  importBtn: $('import'),
  importFile: $('import-file'),
  saves: $('saves'),
  storage: $('storage'),
  egg: $('egg'),
  resetContent: $('reset-content'),
  canvas: $('canvas'),
  fullscreen: $('fullscreen'),
};

const params = new URLSearchParams(location.search);
const mb = (n) => `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB`;
const fileSize = (n) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : mb(n));

applyCursors();

function drawTitle() {
  const c = $('title');
  const ctx = c.getContext('2d');
  const text = 'TERRARIA';
  const w = textWidth(text, 2, 1) + 6;
  c.width = w;
  c.height = 22;
  const letters = document.createElement('canvas');
  letters.width = w;
  letters.height = 22;
  const lctx = letters.getContext('2d');
  drawText(lctx, text, 3, 3, { scale: 2, color: '#8fdc5a', outline: null });
  lctx.globalCompositeOperation = 'source-atop';
  lctx.fillStyle = '#5fa83a';
  lctx.fillRect(0, 9, w, 3);
  lctx.fillStyle = '#a66a38';
  lctx.fillRect(0, 12, w, 10);
  lctx.fillStyle = '#7d4c26';
  lctx.fillRect(0, 15, w, 1);
  drawText(ctx, text, 3, 3, { scale: 2, color: '#1b1430', outline: '#1b1430' });
  ctx.drawImage(letters, 0, 0);
}
drawTitle();

const scene = new Scene($("scene"));
globalThis.launcherScene = scene;
scene.start();
const bar = new OreBar($('ore-bar'));
bar.start();

let trees = 0;
const TIPS = t.tips;
const KEEPER_LINES = t.keeper;

let tipIndex = Math.floor(Math.random() * TIPS.length);
function nextTip() {
  ui.tip.classList.add('fade');
  setTimeout(() => {
    tipIndex = (tipIndex + 1 + Math.floor(Math.random() * 3)) % TIPS.length;
    ui.tip.textContent = TIPS[tipIndex];
    ui.tip.classList.remove('fade');
  }, 350);
}
ui.tip.textContent = TIPS[tipIndex];
let tipTimer = setInterval(nextTip, 5500);

let eggTimer = 0;
function egg(text) {
  ui.egg.textContent = text;
  clearTimeout(eggTimer);
  eggTimer = setTimeout(() => (ui.egg.textContent = ''), 4000);
}

scene.onEvent = (kind, n) => {
  if (kind === 'slime') {
    if (n === 1) egg(t.eggFirstSlime);
    else if (n === 10) egg(t.eggTenSlimes);
    else if (n === 50) egg(t.eggFiftySlimes);
    else egg(t.eggSlimes(n));
  } else if (kind === 'keeper') {
    scene.say(KEEPER_LINES[Math.floor(Math.random() * KEEPER_LINES.length)]);
  } else if (kind === 'betsy') {
    egg(t.eggBetsy);
    scene.say(t.keeperBetsy);
  } else if (kind === 'mug') {
    egg(t.eggMug);
    scene.say(t.keeperMug);
    toggleFullscreen();
  } else if (kind === 'door') {
    scene.say(t.keeperDoor, 3);
    window.open('https://store.steampowered.com/app/105600/Terraria/', '_blank', 'noopener');
  } else if (kind === 'window') {
    scene.say(t.keeperWindow, 3);
    window.open('https://github.com/magaflaca/terraria-wasm', '_blank', 'noopener');
  } else if (kind === 'barrel') {
    egg(t.eggBarrel);
    scene.say(t.keeperBarrel, 3);
    toggleFullscreen();
  } else if (kind === 'tree') {
    trees++;
    if (trees === 1 || trees % 10 === 0) egg(t.eggTree(trees));
  } else if (kind === 'sun') {
    egg(t.eggSun);
  } else if (kind === 'moon') {
    egg(t.eggMoon);
  }
};
setInterval(() => {
  if (Math.random() < 0.5) scene.say(KEEPER_LINES[Math.floor(Math.random() * KEEPER_LINES.length)], 3);
}, 9000);

const bubble = $('bubble');
const bubbleCtx = bubble.getContext('2d');
let bubbleText = null;
const panelEl = document.querySelector('.panel');
scene.onBubble = (text, x, y) => {
  if (!text) {
    if (bubbleText !== null) bubble.hidden = true;
    bubbleText = null;
    return;
  }
  const S = 2;
  if (text !== bubbleText) {
    bubbleText = text;
    const tw = textWidth(text, 1, 1);
    const w = tw + 8;
    const h = 13;
    bubble.width = w * S;
    bubble.height = (h + 4) * S;
    bubbleCtx.setTransform(S, 0, 0, S, 0, 0);
    bubbleCtx.clearRect(0, 0, w, h + 4);
    bubbleCtx.fillStyle = '#1b1430';
    bubbleCtx.fillRect(0, 0, w, h);
    bubbleCtx.fillStyle = '#fff8e8';
    bubbleCtx.fillRect(1, 1, w - 2, h - 2);
    bubbleCtx.fillStyle = '#1b1430';
    bubbleCtx.fillRect(Math.floor(w / 2) - 2, h - 1, 4, 2);
    bubbleCtx.fillRect(Math.floor(w / 2) - 1, h + 1, 2, 2);
    bubbleCtx.fillStyle = '#fff8e8';
    bubbleCtx.fillRect(Math.floor(w / 2) - 1, h - 1, 2, 2);
    drawText(bubbleCtx, text, 4, 3, { color: '#3a2412', outline: null });
    bubble.hidden = false;
  }
  const pr = panelEl.getBoundingClientRect();
  const bw = bubble.width;
  let left = x;
  if (left - bw / 2 < pr.right + 8 && left + bw / 2 > pr.left - 8) left = pr.right + 8 + bw / 2;
  const fits = x <= window.innerWidth && left + bw / 2 <= window.innerWidth - 4;
  bubble.style.visibility = fits ? 'visible' : 'hidden';
  bubble.style.left = `${Math.round(left)}px`;
  bubble.style.top = `${Math.round(y)}px`;
};

const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'KeyB', 'KeyA'];
let konami = 0;
window.addEventListener('keydown', (e) => {
  if (ui.launcher.classList.contains('hidden')) return;
  konami = e.code === KONAMI[konami] ? konami + 1 : e.code === KONAMI[0] ? 1 : 0;
  if (konami === KONAMI.length) {
    konami = 0;
    scene.setParty(!scene.party);
    egg(scene.party ? t.eggParty : t.eggPartyOver);
    scene.say(scene.party ? t.keeperParty : t.keeperSleep, 3);
  }
});

function setStatus(text, fraction = null, detail = '') {
  ui.status.textContent = text;
  if (fraction !== null) {
    bar.set(fraction);
    ui.percent.textContent = `${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%`;
  }
  ui.detail.textContent = detail;
}

function showCrash(err) {
  // Managed errors: .stack would call back into C# synchronously, which is not allowed here.
  $('crash-text').textContent = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  $('crash').hidden = false;
}

async function refreshStorageInfo() {
  const est = await storage.estimate();
  const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : false;
  ui.storage.textContent = t.storage(mb(est.usage || 0), persisted);
}

async function refreshSaves() {
  const saves = await storage.listSaves();
  const rows = saves
    .filter((s) => /\.(plr|wld)$/i.test(s.path))
    .map((s) => {
      const world = s.path.startsWith('Worlds/');
      const tr = document.createElement('tr');
      const kind = document.createElement('td');
      kind.className = 'kind';
      const tag = document.createElement('span');
      tag.textContent = world ? t.world : t.character;
      if (world) tag.className = 'world';
      kind.append(tag);
      const name = document.createElement('td');
      name.className = 'name';
      name.textContent = s.path.split('/').pop().replace(/\.(plr|wld)$/i, '');
      const size = document.createElement('td');
      size.className = 'size';
      size.textContent = fileSize(s.file.size);
      tr.append(kind, name, size);
      return tr;
    });
  ui.saves.replaceChildren();
  if (rows.length) {
    const table = document.createElement('table');
    table.append(...rows);
    ui.saves.append(table);
  } else {
    ui.saves.textContent = t.noSaves;
  }
}

function isFullscreen() {
  return !!document.fullscreenElement;
}

async function toggleFullscreen() {
  try {
    if (isFullscreen()) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
  } catch (e) {
    console.warn('fullscreen:', e.message);
  }
}

// SDL would mark its window fullscreen and FNA would immediately leave it: keep the event from SDL.
window.addEventListener('fullscreenchange', async (e) => {
  e.stopImmediatePropagation();
  e.stopPropagation();
  const on = isFullscreen();
  // Escape stays with the game; holding it still leaves fullscreen.
  try {
    if (on) await navigator.keyboard?.lock?.();
    else navigator.keyboard?.unlock?.();
  } catch {}
  exportsApi?.WasmHost.SetFullscreenState?.(on);
}, true);

ui.fullscreen.addEventListener('click', () => {
  toggleFullscreen();
  ui.canvas.focus();
});

let fsHideTimer = 0;
window.addEventListener('pointermove', (e) => {
  if (ui.fullscreen.hidden) return;
  if (e.clientX > window.innerWidth - 120 && e.clientY < 90) {
    ui.fullscreen.classList.add('visible');
    clearTimeout(fsHideTimer);
    fsHideTimer = setTimeout(() => ui.fullscreen.classList.remove('visible'), 1800);
  }
});

let runtime = null;
let exportsApi = null;

// Game resolution = viewport in CSS pixels, so the UI keeps its size on HiDPI screens.
function sizeCanvas() {
  const w = Math.round(window.innerWidth) & ~1;
  const h = Math.round(window.innerHeight) & ~1;
  return { w, h };
}

let resizeTimer = 0;
window.addEventListener('resize', () => {
  if (!exportsApi || !ui.launcher.classList.contains('hidden')) return;
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const { w, h } = sizeCanvas();
    exportsApi.WasmHost.Resize(w, h);
  }, 150);
});

async function bootRuntime() {
  setStatus(t.booting, 0.05, t.bootingDetail);
  const { w, h } = sizeCanvas();
  ui.canvas.width = w;
  ui.canvas.height = h;

  const { dotnet } = await import('./_framework/dotnet.js');
  runtime = await (await withChunks(dotnet))
    .withConfig({ pthreadPoolInitialSize: 16 })
    .withEnvironmentVariable('MONO_SLEEP_ABORT_LIMIT', '99999')
    .withEnvironmentVariable('SDL_AUDIO_DRIVER', params.get('sdlaudio') || '')
    .withEnvironmentVariable('MONO_LOG_LEVEL', params.get('monolog') || 'error')
    .withEnvironmentVariable('MONO_LOG_MASK', params.get('monomask') || 'all')
    .withRuntimeOptions([
      ...(params.get('interp') ? [`--interp=${params.get('interp')}`] : []),
      '--jiterpreter-minimum-trace-hit-count=500',
      '--jiterpreter-trace-monitoring-period=100',
      '--jiterpreter-trace-monitoring-max-average-penalty=150',
      `--jiterpreter-wasm-bytes-limit=${64 * 1024 * 1024}`,
      `--jiterpreter-table-size=${32 * 1024}`,
    ])
    .create();
  setStatus(t.tavern, 0.5);
  const config = runtime.getConfig();
  exportsApi = await runtime.getAssemblyExports(config.mainAssemblyName);
  globalThis.terraria = { runtime, exports: exportsApi };
  await runtime.runMain();
  setStatus(t.mounting, 0.8);
  await exportsApi.WasmHost.MountStorage();
  applyNetworkOptions();
}

async function play() {
  ui.play.disabled = ui.exportBtn.disabled = ui.importBtn.disabled = ui.resetContent.disabled = true;
  try {
    if (pendingInstall) await installPending();
    await bootRuntime();
    setStatus(t.entering, 1);
    ui.launcher.classList.add('hidden');
    scene.stop();
    bar.stop();
    clearInterval(tipTimer);
    ui.fullscreen.hidden = false;
    ui.canvas.focus();
    const { w, h } = sizeCanvas();
    if (params.has('nostart')) return;
    console.log(`[js] Start(${w}, ${h})`);
    await exportsApi.WasmHost.Start(w, h, gameCulture());
    console.log('[js] game loop registered');
  } catch (e) {
    console.error('[js] play failed:', e instanceof Error ? `${e.name}: ${e.message}` : e);
    showCrash(e);
  }
}

const PROXY_KEY = 'terraria.proxyFallback';
const proxyFallback = () => localStorage.getItem(PROXY_KEY) !== '0';
const proxyBox = $('proxy-fallback');
proxyBox.checked = proxyFallback();
// Older game builds lack this export; the relay then keeps proxy fallback on.
const applyNetworkOptions = () => exportsApi?.WasmHost.SetNetworkOptions?.(proxyFallback());
proxyBox.addEventListener('change', () => {
  localStorage.setItem(PROXY_KEY, proxyBox.checked ? '1' : '0');
  applyNetworkOptions();
});

let pendingInstall = null;

async function prepare() {
  if (!globalThis.crossOriginIsolated) {
    setStatus(t.noIsolation, 0);
    return;
  }
  if (!navigator.storage?.getDirectory) {
    setStatus(t.noOpfs, 0);
    return;
  }
  // One tab at a time: the running game holds its OPFS files locked.
  if (navigator.locks) {
    const mine = await new Promise((resolve) => {
      navigator.locks.request('terraria-wasm', { ifAvailable: true }, (lock) => {
        resolve(!!lock);
        return lock ? new Promise(() => {}) : undefined;
      });
    });
    if (!mine) {
      setStatus(t.otherTab, 0, t.otherTabDetail);
      return;
    }
  }
  await refreshStorageInfo();
  await refreshSaves();

  setStatus(t.checking, 0);
  const manifest = await (await fetch('content/manifest.json')).json();
  const state = await storage.contentStatus(manifest);
  if (state === 'ok') {
    await storage.writeContentIndex(manifest);
    setStatus(t.ready, 1, t.readyDetail(manifest.files.length));
  } else {
    pendingInstall = { manifest, state };
    setStatus(state === 'missing' ? t.needsDownload : t.needsUpdate, 0, t.downloadSize(mb(manifest.total)));
  }
  ui.play.disabled = ui.exportBtn.disabled = ui.importBtn.disabled = ui.resetContent.disabled = false;
  ui.play.focus();
}

async function installPending() {
  const { manifest, state } = pendingInstall;
  // Firefox waits for the player's answer here: never block on it.
  storage.requestPersistence().catch(() => {});
  setStatus(state === 'missing' ? t.installing : t.updating, 0);
  const started = performance.now();
  await storage.installContent(manifest, (p) => {
    if (p.checking) {
      setStatus(t.checking, null, t.checkingFiles(p.checked, p.files));
      return;
    }
    if (ui.status.textContent === t.checking) setStatus(state === 'missing' ? t.installing : t.updating, null);
    const secs = (performance.now() - started) / 1000;
    const rate = secs > 1 ? ` · ${mb(p.doneBytes / secs)}/s` : '';
    // Opening thousands of small files dominates: count each file as 1 MB so the bar follows the file count.
    const FILE_COST = 1 << 20;
    const work = (p.doneFiles * FILE_COST + p.doneBytes) / (p.files * FILE_COST + p.total);
    setStatus(ui.status.textContent, work, t.filesProgress(p, mb, rate));
  });
  await storage.writeContentIndex(manifest);
  pendingInstall = null;
  await refreshStorageInfo();
}

ui.play.addEventListener('click', play);

ui.exportBtn.addEventListener('click', async () => {
  const blob = await storage.exportSaves();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `terraria-${lang === 'es' ? 'partidas' : 'saves'}-${new Date().toISOString().slice(0, 10)}.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  egg(t.exported);
});

ui.importBtn.addEventListener('click', () => ui.importFile.click());
ui.importFile.addEventListener('change', async () => {
  try {
    const imported = await storage.importFiles(ui.importFile.files);
    setStatus(t.imported(imported.length), 1, imported.slice(0, 6).join(', '));
  } catch (e) {
    setStatus(t.importFailed, null, String(e.message || e));
  }
  ui.importFile.value = '';
  await refreshSaves();
  await refreshStorageInfo();
});

ui.resetContent.addEventListener('click', () => {
  $('wipe-saves').checked = false;
  $('wipe').hidden = false;
});
$('wipe-cancel').addEventListener('click', () => { $('wipe').hidden = true; });
$('wipe-ok').addEventListener('click', async () => {
  const everything = $('wipe-saves').checked;
  $('wipe-ok').disabled = $('wipe-cancel').disabled = true;
  $('wipe-ok').textContent = t.wiping;
  ui.resetContent.disabled = ui.play.disabled = true;
  try {
    await storage.wipe(everything);
    if (globalThis.caches) for (const key of await caches.keys()) await caches.delete(key);
    if (everything) {
      localStorage.clear();
      sessionStorage.clear();
    }
  } catch (e) {
    console.warn('[js] wipe:', e);
  }
  location.reload();
});

// Printable keys stay allowed on keydown: cancelling it would also cancel the keypress SDL reads text from.
const BLOCKED = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'Backspace', 'F1', 'F3', 'F5', 'F7', 'F11']);
window.addEventListener('keydown', (e) => {
  if (e.code === 'F11' || (e.code === 'Enter' && e.altKey)) {
    e.preventDefault();
    if (!e.repeat) toggleFullscreen();
    return;
  }
  if (!ui.launcher.classList.contains('hidden')) return;
  if (BLOCKED.has(e.code) || e.ctrlKey || e.altKey) e.preventDefault();
}, { capture: true });
// Firefox's quick find (/ and ') runs as the keypress default action, after the game got the character.
window.addEventListener('keypress', (e) => {
  if (ui.launcher.classList.contains('hidden')) e.preventDefault();
});
ui.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

function isMobile() {
  if (new URLSearchParams(location.search).has('desktop')) return false;
  if (navigator.userAgentData?.mobile) return true;
  if (/Android|iPhone|iPad|iPod|Mobile|Silk|Kindle/i.test(navigator.userAgent)) return true;
  // iPadOS reports a desktop Mac user agent: touch-only pointer gives it away
  return navigator.maxTouchPoints > 1 && !matchMedia('(any-pointer: fine)').matches;
}

if (isMobile()) {
  const panel = document.querySelector('.panel');
  for (const el of panel.children) {
    if (!el.classList.contains('title') && !el.classList.contains('sub')) el.style.display = 'none';
  }
  const note = document.createElement('section');
  note.className = 'mobile-note';
  const h = document.createElement('h2');
  h.textContent = t.mobileTitle;
  const p = document.createElement('p');
  p.textContent = t.mobileText;
  const p2 = document.createElement('p');
  p2.className = 'mobile-alt';
  p2.textContent = t.mobileAlt;
  const a = document.createElement('a');
  a.className = 'btn primary';
  a.href = 'https://terra.hacks.win';
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = t.mobileAltButton;
  note.append(h, p, p2, a);
  panel.append(note);
} else {
  prepare().catch((e) => {
    console.error(e);
    setStatus(t.prepareError, null, String(e.message || e));
  });
}

const toastEl = document.createElement('div');
toastEl.className = 'toast';
toastEl.hidden = true;
document.body.append(toastEl);
let toastTimer = 0;
function toast(text) {
  toastEl.textContent = text;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastEl.hidden = true), 5000);
}

// Called from wasmfs.c: resource packs open a file picker, any other folder downloads as a zip.
window.terrariaOpenFolder = async (path) => {
  const rel = path.replace(/\\/g, '/').replace(/^\/?opfs\//, '').replace(/\/+$/, '');
  const name = rel.split('/').pop();
  if (name === 'ResourcePacks') {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = '.zip';
    input.addEventListener('change', async () => {
      try {
        const added = await storage.importInto(rel, input.files);
        if (added.length) toast(t.packsAdded(added.join(', ')));
      } catch (e) {
        toast(`${t.importFailed} ${e.message || e}`);
      }
      ui.canvas.focus();
    });
    input.click();
    return;
  }
  const blob = await storage.zipFolder(rel);
  if (!blob) {
    toast(t.folderEmpty);
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `terraria-${name.toLowerCase()}.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  toast(t.folderZipped(a.download));
};

const RELAY = params.get('relay') || 'wss://wasmnet.hacks.win';
const RELAY_HTTP = RELAY.replace(/^ws/, 'http');
initFeedback(RELAY_HTTP);
initRooms({ relay: RELAY, relayHttp: RELAY_HTTP, game: () => exportsApi, inGame: () => ui.launcher.classList.contains('hidden'), poll: !params.has('norooms') });

// The game thread saved everything after Chrome dropped the WebGL context (wasmfs.c): reload.
window.terrariaGraphicsLost = () => {
  try {
    sessionStorage.setItem('terrariaGraphicsLost', '1');
  } catch {}
  location.reload();
};
try {
  if (sessionStorage.getItem('terrariaGraphicsLost')) {
    sessionStorage.removeItem('terrariaGraphicsLost');
    egg(t.graphicsLost);
  }
} catch {}
