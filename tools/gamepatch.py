"""Browser patches for the decompiled game.

  python tools/gamepatch.py apply [vanilla] [dest]   vanilla decompile + patches -> src/game
  python tools/gamepatch.py make  [vanilla] [game]   src/game - vanilla -> patches

The vanilla decompile defaults to .tools/vanilla (written by tools/decompile.sh). The patches are
patches/terraria.patch (changed and added files) and patches/terraria-removed.txt (files dropped).
"""
import os
import pathlib
import shutil
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
PATCH = ROOT / 'patches' / 'terraria.patch'
REMOVED = ROOT / 'patches' / 'terraria-removed.txt'
VANILLA = ROOT / '.tools' / 'vanilla'
GAME = ROOT / 'src' / 'game'


def rel(path):
    return pathlib.Path(os.path.relpath(path, ROOT)).as_posix()


def files(root):
    return {p.relative_to(root).as_posix() for p in root.rglob('*') if p.is_file()}


def apply(vanilla, dest):
    if not (vanilla / 'Terraria' / 'Main.cs').is_file():
        sys.exit(f'no vanilla decompile in {vanilla}: run tools/decompile.sh first')
    if dest.exists():
        shutil.rmtree(dest)
    shutil.copytree(vanilla, dest)
    for line in REMOVED.read_text(encoding='utf-8').splitlines():
        if line.strip():
            path = dest / line.strip()
            path.unlink()
            while path.parent != dest and not any(path.parent.iterdir()):
                path = path.parent
                path.rmdir()
    subprocess.run(['git', 'apply', '--whitespace=nowarn', f'--directory={rel(dest)}', PATCH.as_posix()], cwd=ROOT, check=True)
    print(f'patched {dest}')


def make(vanilla, game):
    removed = sorted(files(vanilla) - files(game))
    REMOVED.write_text(''.join(f'{p}\n' for p in removed), encoding='utf-8', newline='\n')
    a, b = rel(vanilla), rel(game)
    out = subprocess.run(['git', 'diff', '--no-index', '--no-color', '--diff-filter=d', a, b], cwd=ROOT, capture_output=True).stdout
    out = out.replace(f'a/{a}/'.encode(), b'a/').replace(f'b/{b}/'.encode(), b'b/').replace(f'a/{b}/'.encode(), b'a/')
    PATCH.write_bytes(out)
    print(f'{PATCH.name}: {out.count(b"diff --git")} files, {len(removed)} removed')


def main():
    if len(sys.argv) < 2 or sys.argv[1] not in ('apply', 'make'):
        sys.exit(__doc__)
    vanilla = pathlib.Path(sys.argv[2]).resolve() if len(sys.argv) > 2 else VANILLA
    target = pathlib.Path(sys.argv[3]).resolve() if len(sys.argv) > 3 else GAME
    (apply if sys.argv[1] == 'apply' else make)(vanilla, target)


if __name__ == '__main__':
    main()
