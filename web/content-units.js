// A manifest entry is [path, size] (served as content/<path>) or [path, size, pack, offset]: bytes
// [offset, offset + size) of manifest.packs[pack], whose parts (urls) are concatenated in order.
// A unit is what one download writes: { urls, bytes, files: [[path, size, offset], ...] }.

export const contentUrl = (path) => 'content/' + path.split('/').map(encodeURIComponent).join('/');

export function planUnits(todo, manifest) {
  const loose = [];
  const packed = new Map();
  for (const [path, size, pack, offset] of todo) {
    if (pack === undefined) {
      loose.push({ urls: [contentUrl(path)], bytes: size, files: [[path, size, 0]] });
      continue;
    }
    if (!packed.has(pack)) packed.set(pack, { urls: manifest.packs[pack].urls.map((u) => 'content/' + u), bytes: manifest.packs[pack].size, files: [] });
    packed.get(pack).files.push([path, size, offset]);
  }
  for (const unit of packed.values()) unit.files.sort((a, b) => a[2] - b[2]);
  return [...packed.values(), ...loose];
}

/**
 * Streams a unit into its files. open(path) resolves to { write(bytes), close() }; done(path, size)
 * is called once per finished file. Bytes outside the listed files are skipped.
 */
export async function streamUnit(unit, open, done, signal) {
  const files = unit.files;
  let next = 0;
  let current = null;
  let end = 0;
  let pos = 0;

  const finish = async () => {
    await current.close();
    done(files[next][0], files[next][1]);
    current = null;
    next++;
  };
  const advance = async () => {
    while (!current && next < files.length && files[next][2] <= pos) {
      const [path, size, offset] = files[next];
      if (offset < pos) throw new Error(`overlapping entries at ${path}`);
      current = await open(path);
      end = offset + size;
      if (size === 0) await finish();
    }
  };

  try {
    await advance();
    for (const url of unit.urls) {
      if (next >= files.length) break;
      const res = await fetch(url, { signal });
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      const reader = res.body.getReader();
      for (;;) {
        const { done: ended, value } = await reader.read();
        if (ended) break;
        let i = 0;
        while (i < value.length) {
          if (!current) {
            const skip = next < files.length ? Math.min(files[next][2] - pos, value.length - i) : value.length - i;
            i += skip;
            pos += skip;
            await advance();
            continue;
          }
          const n = Math.min(end - pos, value.length - i);
          await current.write(value.subarray(i, i + n));
          i += n;
          pos += n;
          if (pos === end) {
            await finish();
            await advance();
          }
        }
      }
    }
  } catch (e) {
    try {
      await current?.close();
    } catch {}
    throw e;
  }
  if (current) await current.close();
  if (next < files.length) throw new Error(`truncated download for ${files[next][0]}`);
}

export async function dirAt(base, parts, create = true) {
  let dir = base;
  for (const part of parts) dir = await dir.getDirectoryHandle(part, { create });
  return dir;
}

export async function fileHandle(contentRoot, path) {
  const parts = path.split('/');
  const name = parts.pop();
  return (await dirAt(contentRoot, parts)).getFileHandle(name, { create: true });
}
