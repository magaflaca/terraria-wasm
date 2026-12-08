"""Static site for Cloudflare Pages (or any static host): web/ + the game's Content, within the
host's limits. Files over --max-file are split into parts; when the site would exceed --max-files,
small Content files are packed together into --pack-size packs. The page joins them again
(web/chunks.js for the runtime, web/content-units.js for Content).

  python tools/pages.py --content <Terraria/Content> [--out .tools/pages-dist]
"""
import argparse
import json
import os
import pathlib
import shutil

ROOT = pathlib.Path(__file__).resolve().parent.parent
WEB = ROOT / 'web'
MiB = 1024 * 1024
HEADERS = """/*
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Embedder-Policy: require-corp
  Cross-Origin-Resource-Policy: same-origin
/content/*
  Cache-Control: public, max-age=31536000, immutable
/_framework/*
  Cache-Control: no-cache
"""


def place(src, dst):
    dst.parent.mkdir(parents=True, exist_ok=True)
    try:
        os.link(src, dst)
    except OSError:
        shutil.copyfile(src, dst)


def split(src, dst, part):
    """Writes dst.0, dst.1, ...; returns the number of parts."""
    dst.parent.mkdir(parents=True, exist_ok=True)
    n = 0
    with open(src, 'rb') as f:
        while chunk := f.read(part):
            (dst.parent / f'{dst.name}.{n}').write_bytes(chunk)
            n += 1
    return n


def stage_web(out, max_file):
    chunks = {}
    for src in WEB.rglob('*'):
        if not src.is_file():
            continue
        rel = src.relative_to(WEB)
        if src.stat().st_size > max_file:
            chunks[src.name] = split(src, out / rel, max_file)
        else:
            place(src, out / rel)
    (out / '_framework' / 'chunks.json').write_text(json.dumps(chunks))
    (out / '_headers').write_text(HEADERS)
    return sum(1 for p in out.rglob('*') if p.is_file()), chunks


def stage_content(content, out, max_file, pack_size, room):
    files = sorted((p.relative_to(content).as_posix(), p.stat().st_size, p) for p in content.rglob('*') if p.is_file())
    total = sum(size for _, size, _ in files)
    small = [f for f in files if f[1] <= max_file]
    pack_small = len(small) > room
    entries, packs = [], []

    def new_pack():
        packs.append({'urls': [], 'size': 0})
        return len(packs) - 1

    current, buffer = None, None
    for rel, size, src in files:
        if size > max_file:
            index = new_pack()
            name = f'parts/{index}'
            n = split(src, out / 'content' / name, max_file)
            packs[index] = {'urls': [f'{name}.{i}' for i in range(n)], 'size': size}
            entries.append([rel, size, index, 0])
        elif pack_small:
            if current is None or packs[current]['size'] + size > pack_size:
                if buffer:
                    buffer.close()
                current = new_pack()
                packs[current]['urls'] = [f'packs/{current}.bin']
                (out / 'content' / 'packs').mkdir(parents=True, exist_ok=True)
                buffer = open(out / 'content' / 'packs' / f'{current}.bin', 'wb')
            entries.append([rel, size, current, packs[current]['size']])
            buffer.write(src.read_bytes())
            packs[current]['size'] += size
        else:
            place(src, out / 'content' / rel)
            entries.append([rel, size])
    if buffer:
        buffer.close()
    manifest = {'version': f'{len(files)}-{total}', 'total': total, 'files': entries, 'packs': packs}
    (out / 'content' / 'manifest.json').write_text(json.dumps(manifest, separators=(',', ':')))
    return manifest, pack_small


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--content', required=True)
    ap.add_argument('--out', default=str(ROOT / '.tools' / 'pages-dist'))
    ap.add_argument('--max-file', type=int, default=24 * MiB)
    ap.add_argument('--max-files', type=int, default=20000)
    ap.add_argument('--pack-size', type=int, default=20 * MiB)
    a = ap.parse_args()
    out = pathlib.Path(a.out)
    if not (WEB / '_framework' / 'dotnet.js').is_file():
        raise SystemExit('no build in web/_framework: run tools/build.sh first')
    if out.exists():
        shutil.rmtree(out)
    web_files, chunks = stage_web(out, a.max_file)
    manifest, packed = stage_content(pathlib.Path(a.content), out, a.max_file, a.pack_size, a.max_files - web_files - 1)
    count = sum(1 for p in out.rglob('*') if p.is_file())
    print(f'{out}: {count} files; runtime split: {chunks}; content packs: {len(manifest["packs"])}'
          f'{" (small files packed)" if packed else ""}')
    if count > a.max_files:
        raise SystemExit(f'{count} files is over the limit of {a.max_files}')


if __name__ == '__main__':
    main()
