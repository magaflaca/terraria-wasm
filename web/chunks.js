// Static hosts cap the file size (Cloudflare Pages: 25 MiB), so tools/pages.py splits big runtime
// files into name.0, name.1, ... and lists them in _framework/chunks.json. Locally there is none.
async function part(url, attempts = 4) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      return await res.blob();
    } catch (e) {
      if (i >= attempts) throw e;
      await new Promise((r) => setTimeout(r, 500 * i));
    }
  }
}

export async function withChunks(builder) {
  let chunks = {};
  try {
    const res = await fetch(new URL('_framework/chunks.json', location.href), { cache: 'no-store' });
    if (res.ok) chunks = await res.json();
  } catch {}
  if (!Object.keys(chunks).length) return builder;
  return builder.withResourceLoader((type, name, defaultUri) => {
    const parts = chunks[name];
    if (!parts) return defaultUri;
    return Promise.all(Array.from({ length: parts }, (_, i) => part(`${defaultUri}.${i}`))).then((blobs) => new Response(new Blob(blobs), {
      headers: { 'Content-Type': name.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' },
    }));
  });
}
