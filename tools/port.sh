#!/usr/bin/env bash
# Moves the browser patches to another Terraria release, from your own GOG Linux installer.
#
#   bash tools/port.sh <terraria_v1_4_x_x_NNNNN.sh | extracted .../data/noarch/game>
#   bash tools/port.sh --finish      after resolving conflicts
#
# A scratch git repo in .tools/port holds the current vanilla decompile ("base"), the same plus
# the patches ("patched") and the new release's decompile ("main"). Merging "patched" into "main"
# re-applies every patch where the game did not change and marks conflicts where it did.
# --finish takes the merged tree as src/game, the new decompile as .tools/vanilla and rewrites
# patches/. See PORTING.md.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"
. tools/common.sh
PORT="$ROOT/.tools/port"
die() { echo "port: $*" >&2; exit 1; }
g() { git -C "$PORT/repo" -c core.autocrlf=false -c user.name=port -c user.email=port@localhost "$@"; }

finish() {
  [ -d "$PORT/repo" ] || die "nothing to finish"
  [ -z "$(g diff --name-only --diff-filter=U)" ] || die "unresolved conflicts left in $PORT/repo"
  g rev-parse -q --verify MERGE_HEAD >/dev/null && g commit -q --no-edit -a
  rm -rf .tools/vanilla src/game
  mv "$PORT/new" .tools/vanilla
  mkdir -p src/game
  g archive HEAD | tar -x -C src/game
  python -I tools/gamepatch.py make
  echo "src/game and patches/ now target Terraria $(cat "$PORT/version")."
  echo "Next: bash tools/build.sh --aot --dev, then commit patches/."
  rm -rf "$PORT"
}

[ "${1:-}" = --finish ] && { finish; exit; }
SRC=${1:?usage: port.sh <GOG installer .sh | extracted game dir> | --finish}
[ -f .tools/vanilla/Terraria/Main.cs ] || die "no current vanilla decompile: run tools/decompile.sh with the current release first"

if [ -f "$SRC" ]; then
  OUT="$ROOT/.tools/gog/$(basename "$SRC" .sh)"
  if [ ! -d "$OUT/data/noarch/game" ]; then
    echo "extracting $SRC"
    mkdir -p "$OUT"
    python -I -c "import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])" "$SRC" "$OUT"
  fi
  GAME="$OUT/data/noarch/game"
else
  GAME=$(cd "$SRC" && pwd)
fi
[ -f "$GAME/Terraria.exe" ] || die "no Terraria.exe in $GAME"

WANT=$(cat tools/decompiler-version.txt)
HAVE="ilspycmd $(${ILSPY:-ilspycmd} --version 2>/dev/null | head -1 | sed 's/^ilspycmd: //')"
if [ "$WANT" != "$HAVE" ]; then
  echo "warning: decompiler is '$HAVE', the patches were made with '$WANT'."
  echo "         install it with: dotnet tool install -g ilspycmd --version ${WANT#ilspycmd }"
  [ "${FORCE:-}" = 1 ] || die "set FORCE=1 to continue anyway"
fi

rm -rf "$PORT" && mkdir -p "$PORT/repo"
VANILLA="$PORT/new" NOPATCH=1 bash tools/decompile.sh "$GAME"
VERSION=$(game_version "$PORT/new/Terraria/Main.cs")
echo "$VERSION" > "$PORT/version"

g init -q -b base
cp -r .tools/vanilla/. "$PORT/repo/"
g add -A && g commit -q -m "vanilla (current)"
g switch -q -c patched
python -I tools/gamepatch.py apply .tools/vanilla "$PORT/patched"
find "$PORT/repo" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
cp -r "$PORT/patched/." "$PORT/repo/" && rm -rf "$PORT/patched"
g add -A && g commit -q -m "browser patches"
g switch -q -c main base
find "$PORT/repo" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
cp -r "$PORT/new/." "$PORT/repo/"
g add -A && g commit -q --allow-empty -m "vanilla $VERSION"

if g merge -q --no-edit patched; then
  echo "Terraria $VERSION: patches applied cleanly."
  finish
else
  echo
  echo "Terraria $VERSION changed code the patches also change. Resolve these in $PORT/repo"
  echo "(keep the game's new code and re-apply our change), git add them, then: bash tools/port.sh --finish"
  g diff --name-only --diff-filter=U | sed 's/^/  /'
  exit 2
fi
