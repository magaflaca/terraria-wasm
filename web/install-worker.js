// Writes game files into OPFS with sync access handles (createWritable is far slower in Firefox).
import { fileHandle, streamUnit } from './content-units.js';

const stages = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [what, [stage, at]] of stages) if (now - at > 10000) console.warn('[install] waiting', ((now - at) / 1000).toFixed(0) + 's', stage, what);
}, 10000);

let lastAlive = 0;
function alive() {
  const now = Date.now();
  if (now - lastAlive < 1000) return;
  lastAlive = now;
  self.postMessage({ type: 'alive' });
}

async function syncWriter(contentRoot, path) {
  stages.set(path, ['open', Date.now()]);
  const handle = await fileHandle(contentRoot, path);
  // Chrome now and then never settles this; the main thread then writes the file instead.
  const access = await Promise.race([
    handle.createSyncAccessHandle(),
    new Promise((_, reject) => setTimeout(() => reject(new Error(`cannot open ${path}`)), 15000)),
  ]);
  access.truncate(0);
  let at = 0;
  stages.set(path, ['write', Date.now()]);
  return {
    write(bytes) {
      at += access.write(bytes, { at });
      alive();
    },
    close() {
      access.flush();
      access.close();
      stages.delete(path);
    },
  };
}

async function install(contentRoot, unit, finished) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 30000 + unit.bytes / 100);
  try {
    await streamUnit(
      { ...unit, files: unit.files.filter(([path]) => !finished.has(path)) },
      (path) => syncWriter(contentRoot, path),
      (path, size) => {
        finished.add(path);
        self.postMessage({ type: 'file', path, size });
      },
      abort.signal,
    );
  } finally {
    clearTimeout(timer);
  }
}

self.onmessage = async ({ data }) => {
  try {
    const root = await navigator.storage.getDirectory();
    const contentRoot = await root.getDirectoryHandle('Content', { create: true });
    const units = data.units;
    let next = 0;
    const worker = async () => {
      while (next < units.length) {
        const unit = units[next++];
        const finished = new Set();
        let lastError = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            await install(contentRoot, unit, finished);
            lastError = null;
            break;
          } catch (e) {
            lastError = e;
          }
        }
        if (lastError) throw lastError;
      }
    };
    await Promise.all(Array.from({ length: data.concurrency || 8 }, worker));
    self.postMessage({ type: 'done' });
  } catch (e) {
    self.postMessage({ type: 'error', message: String((e && e.message) || e) });
  }
};
