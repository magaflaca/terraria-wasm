// OPFS storage: Content/ (game assets) and Terraria/ (saves), mounted in the game at /opfs.
import { fileHandle, planUnits, streamUnit } from './content-units.js';

export const CONTENT_DIR = 'Content';
export const SAVE_DIR = 'Terraria';
const CONTENT_STAMP = '.installed.json';

export async function root() {
  return navigator.storage.getDirectory();
}

export async function requestPersistence() {
  if (!navigator.storage?.persist) return false;
  if (await navigator.storage.persisted()) return true;
  return navigator.storage.persist();
}

export async function estimate() {
  return navigator.storage?.estimate ? navigator.storage.estimate() : { usage: 0, quota: 0 };
}

async function dirAt(base, path, create) {
  let dir = base;
  for (const part of path.split('/').filter(Boolean)) {
    dir = await dir.getDirectoryHandle(part, { create });
  }
  return dir;
}

async function writeFile(base, path, data) {
  const parts = path.split('/');
  const name = parts.pop();
  const dir = await dirAt(base, parts.join('/'), true);
  const handle = await dir.getFileHandle(name, { create: true });
  const w = await handle.createWritable();
  await w.write(data);
  await w.close();
}

async function tryGetFile(base, path) {
  try {
    const parts = path.split('/');
    const name = parts.pop();
    const dir = await dirAt(base, parts.join('/'), false);
    return await (await dir.getFileHandle(name)).getFile();
  } catch {
    return null;
  }
}

export async function contentStatus(manifest) {
  const r = await root();
  const stamp = await tryGetFile(r, `${CONTENT_DIR}/${CONTENT_STAMP}`);
  if (!stamp) return 'missing';
  try {
    const info = JSON.parse(await stamp.text());
    return info.version === manifest.version ? 'ok' : 'outdated';
  } catch {
    return 'outdated';
  }
}

/** Copies the server's Content folder into OPFS; resumable (files with the right size are skipped). */
export async function installContent(manifest, onProgress) {
  const r = await root();
  const contentRoot = await r.getDirectoryHandle(CONTENT_DIR, { create: true });
  const files = manifest.files;
  let doneBytes = 0;
  let doneFiles = 0;
  const report = (name) => onProgress?.({ doneBytes, total: manifest.total, doneFiles, files: files.length, name });

  const todo = [];
  let checked = 0;
  let nextCheck = 0;
  let lastReport = 0;
  const checker = async () => {
    while (nextCheck < files.length) {
      const entry = files[nextCheck++];
      const f = await tryGetFile(contentRoot, entry[0]);
      if (f && f.size === entry[1]) {
        doneBytes += entry[1];
        doneFiles++;
      } else {
        todo.push(entry);
      }
      checked++;
      if (performance.now() - lastReport > 200) {
        lastReport = performance.now();
        onProgress?.({ checking: true, checked, files: files.length });
      }
    }
  };
  await Promise.all(Array.from({ length: 16 }, checker));
  report('');

  const finished = new Set();
  const fileDone = (path, size) => {
    if (finished.has(path)) return;
    finished.add(path);
    doneBytes += size;
    doneFiles++;
    report(path);
  };

  // Worker with sync access handles first, restarted when it stalls (OPFS calls can hang without
  // failing); whatever it leaves undone goes through the main thread.
  const runWorker = (units) => new Promise((resolve, reject) => {
    const w = new Worker(new URL('./install-worker.js', import.meta.url), { type: 'module' });
    let last = Date.now();
    const stop = (error) => {
      clearInterval(watchdog);
      w.terminate();
      error ? reject(error) : resolve();
    };
    const watchdog = setInterval(() => {
      if (Date.now() - last > 30000) stop(new Error('stalled'));
    }, 5000);
    w.onmessage = ({ data }) => {
      last = Date.now();
      if (data.type === 'file') fileDone(data.path, data.size);
      else if (data.type === 'done') stop();
      else if (data.type === 'error') stop(new Error(data.message));
    };
    w.onerror = (e) => stop(new Error(e.message || 'install worker failed'));
    w.postMessage({ units, concurrency: 8 });
  });
  for (let round = 0; round < 5; round++) {
    const left = todo.filter(([path]) => !finished.has(path));
    if (!left.length) break;
    try {
      await runWorker(planUnits(left, manifest));
      break;
    } catch (e) {
      console.warn('[js] install worker:', e.message, `- ${left.length} files left, restarting`);
    }
  }

  const units = planUnits(todo.filter(([path]) => !finished.has(path)), manifest);
  const writer = async (path) => {
    const writable = await (await fileHandle(contentRoot, path)).createWritable();
    return { write: (bytes) => writable.write(bytes), close: () => writable.close() };
  };
  let next = 0;
  const worker = async () => {
    while (next < units.length) {
      const unit = units[next++];
      let lastError;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          await streamUnit({ ...unit, files: unit.files.filter(([path]) => !finished.has(path)) }, writer, fileDone);
          lastError = null;
          break;
        } catch (e) {
          lastError = e;
        }
      }
      if (lastError) throw lastError;
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  await writeFile(contentRoot, CONTENT_STAMP, JSON.stringify({ version: manifest.version, at: Date.now() }));
}

/** Content/.files.txt lets the game list its assets without walking OPFS. */
export async function writeContentIndex(manifest) {
  const r = await root();
  const contentRoot = await r.getDirectoryHandle(CONTENT_DIR, { create: true });
  const text = manifest.files.map(([path]) => path + String.fromCharCode(10)).join('');
  const existing = await tryGetFile(contentRoot, '.files.txt');
  if (existing && existing.size === new Blob([text]).size) return;
  await writeFile(contentRoot, '.files.txt', text);
}

export async function removeContent() {
  const r = await root();
  await r.removeEntry(CONTENT_DIR, { recursive: true }).catch(() => {});
}

export async function wipe(everything) {
  const r = await root();
  if (!everything) return removeContent();
  const names = [];
  for await (const [name] of r.entries()) names.push(name);
  for (const name of names) await r.removeEntry(name, { recursive: true }).catch(() => {});
}

async function walk(dir, prefix, out) {
  for await (const [name, handle] of dir.entries()) {
    const path = prefix ? `${prefix}/${name}` : name;
    if (handle.kind === 'directory') await walk(handle, path, out);
    else out.push({ path, file: await handle.getFile() });
  }
  return out;
}

export async function listSaves() {
  const r = await root();
  try {
    const dir = await r.getDirectoryHandle(SAVE_DIR);
    return await walk(dir, '', []);
  } catch {
    return [];
  }
}

export async function exportSaves() {
  const entries = await listSaves();
  const files = [];
  for (const e of entries) {
    files.push({ name: `${SAVE_DIR}/${e.path}`, data: new Uint8Array(await e.file.arrayBuffer()), time: e.file.lastModified });
  }
  return new Blob([zipStore(files)], { type: 'application/zip' });
}

/** Imports .plr/.wld files (with .bak/.map companions) or a zip of a save folder. */
export async function importFiles(fileList) {
  const r = await root();
  const saveRoot = await r.getDirectoryHandle(SAVE_DIR, { create: true });
  const imported = [];
  for (const file of fileList) {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.zip')) {
      for (const entry of await unzip(new Uint8Array(await file.arrayBuffer()))) {
        const path = normaliseSavePath(entry.name);
        if (!path) continue;
        await writeFile(saveRoot, path, entry.data);
        imported.push(path);
      }
      continue;
    }
    const path = normaliseSavePath(file.name);
    if (!path) continue;
    await writeFile(saveRoot, path, await file.arrayBuffer());
    imported.push(path);
  }
  return imported;
}

export async function zipFolder(relPath) {
  const r = await root();
  let entries;
  try {
    entries = await walk(await dirAt(r, relPath, false), '', []);
  } catch {
    return null;
  }
  if (!entries.length) return null;
  const files = [];
  for (const e of entries) {
    files.push({ name: e.path, data: new Uint8Array(await e.file.arrayBuffer()), time: e.file.lastModified });
  }
  return new Blob([zipStore(files)], { type: 'application/zip' });
}

export async function importInto(relPath, fileList) {
  const dir = await dirAt(await root(), relPath, true);
  const names = [];
  for (const file of fileList) {
    const rel = (file.webkitRelativePath || file.name).replace(/\\/g, '/');
    if (rel.split('/').some((p) => p === '..' || p === '')) continue;
    await writeFile(dir, rel, await file.arrayBuffer());
    names.push(rel.split('/')[0]);
  }
  return [...new Set(names)];
}

function normaliseSavePath(name) {
  let p = name.replace(/\\/g, '/').replace(/^\/+/, '');
  if (p.endsWith('/')) return null;
  const marker = p.indexOf(`${SAVE_DIR}/`);
  if (marker >= 0) p = p.slice(marker + SAVE_DIR.length + 1);
  if (p.split('/').some((s) => s === '..')) return null;
  const base = p.split('/').pop();
  const lower = base.toLowerCase();
  if (!p.includes('/')) {
    if (/\.plr(\.bak)?$/.test(lower)) return `Players/${base}`;
    if (/\.(wld|twld)(\.bak)?$/.test(lower)) return `Worlds/${base}`;
  }
  return p;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(data) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosTime(ms) {
  const d = new Date(ms || Date.now());
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

function zipStore(files) {
  const enc = new TextEncoder();
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const { time, date } = dosTime(f.time);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, f.data.length, true);
    local.setUint32(22, f.data.length, true);
    local.setUint16(26, name.length, true);
    chunks.push(new Uint8Array(local.buffer), name, f.data);

    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(12, time, true);
    cd.setUint16(14, date, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, f.data.length, true);
    cd.setUint32(24, f.data.length, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + f.data.length;
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...chunks, ...central, new Uint8Array(end.buffer)]);
}

async function inflateRaw(data) {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function unzip(buf) {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a zip file');
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out = [];
  for (let i = 0; i < count; i++) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new Error('corrupt zip directory');
    const method = view.getUint16(p + 10, true);
    const compSize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOff = view.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    const lNameLen = view.getUint16(localOff + 26, true);
    const lExtraLen = view.getUint16(localOff + 28, true);
    const start = localOff + 30 + lNameLen + lExtraLen;
    const raw = buf.subarray(start, start + compSize);
    if (method === 0) out.push({ name, data: raw.slice() });
    else if (method === 8) out.push({ name, data: await inflateRaw(raw) });
    else throw new Error(`unsupported zip method ${method} (${name})`);
  }
  return out;
}
