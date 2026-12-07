// Writes game files into OPFS with sync access handles (createWritable is far slower in Firefox).

async function dirAt(base, parts) {
  let dir = base;
  for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true });
  return dir;
}

async function fetchInto(contentRoot, path, size) {
  const url = 'content/' + path.split('/').map(encodeURIComponent).join('/');
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 30000 + size / 100);
  try {
    await download(contentRoot, url, path, size, abort.signal);
  } finally {
    clearTimeout(timer);
  }
}

const stages = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [path, [stage, at]] of stages) if (now - at > 10000) console.warn('[install] waiting', ((now - at) / 1000).toFixed(0) + 's', stage, path);
}, 10000);

async function download(contentRoot, url, path, size, signal) {
  const mark = (stage) => stages.set(path, [stage, Date.now()]);
  mark('fetch');
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const parts = path.split('/');
  const name = parts.pop();
  const dir = await dirAt(contentRoot, parts);
  mark('open');
  const handle = await dir.getFileHandle(name, { create: true });
  mark('lock');
  const access = await handle.createSyncAccessHandle();
  mark('body');
  try {
    access.truncate(0);
    let at = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      at += access.write(value, { at });
    }
    access.flush();
    if (at !== size) throw new Error(`size mismatch for ${path}`);
  } finally {
    access.close();
    stages.delete(path);
  }
}

self.onmessage = async ({ data }) => {
  try {
    const root = await navigator.storage.getDirectory();
    const contentRoot = await root.getDirectoryHandle('Content', { create: true });
    const todo = data.todo;
    let next = 0;
    const worker = async () => {
      while (next < todo.length) {
        const [path, size] = todo[next++];
        let lastError = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            await fetchInto(contentRoot, path, size);
            lastError = null;
            break;
          } catch (e) {
            lastError = e;
          }
        }
        if (lastError) throw lastError;
        self.postMessage({ type: 'file', path, size });
      }
    };
    await Promise.all(Array.from({ length: data.concurrency || 8 }, worker));
    self.postMessage({ type: 'done' });
  } catch (e) {
    self.postMessage({ type: 'error', message: String(e && e.message || e) });
  }
};
