#!/usr/bin/env bash
# Builds the browser bundle into web/_framework.
#   usage: bash tools/build.sh [--aot] [--dev]
#   --aot  Mono AOT (needed: the interpreter asserts inside Newtonsoft.Json); slow, the first run
#          compiles every assembly to wasm objects, later runs reuse unchanged ones.
#   --dev  link with -O1 instead of -O3 (wasm-opt -O3 on the ~120 MB module takes ~30 minutes).
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"
. tools/common.sh
export DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
DOTNET=.tools/dotnet9/dotnet
AOT=false
LINKOPT=-O3
for a in "$@"; do
  case "$a" in
    --aot) AOT=true ;;
    --dev) LINKOPT=-O1 ;;
  esac
done
rm -rf .tools/publish
"$DOTNET" publish src/Terraria.Wasm.csproj -c Release -p:TerrariaAot=$AOT -p:DisableParallelEmccCompile=$AOT -p:EmccLinkOptimizationFlag=$LINKOPT --nodereuse:false -o .tools/publish
rm -rf web/_framework
cp -r .tools/publish/wwwroot/_framework web/_framework
VERSION=$(game_version src/game/Terraria/Main.cs)
printf '{"version":"%s"}\n' "$VERSION" > web/version.json
# WASMFS: the .NET runtime creates /usr/share with an absolute child path, which WASMFS rejects.
sed -i 's/FS_createPath("\/","usr\/share",!0,!0)/FS_createPath("\/usr","share",!0,!0)/' web/_framework/dotnet.runtime.*.js
# SDL3 probes window.matchMedia, which does not exist inside the worker that runs the game.
sed -i 's/!window.matchMedia/!self.matchMedia/' web/_framework/dotnet.native.*.js
# hand the page canvas to the first pthread (the .NET deputy thread, which runs the game loop)
sed -i 's/var offscreenCanvases = {};/var offscreenCanvases = {};if(globalThis.window\&\&!window.TERRARIA_CANVAS_SENT){transferredCanvasNames=[".canvas"];window.TERRARIA_CANVAS_SENT=true;}/' web/_framework/dotnet.native.*.js
grep -q TERRARIA_CANVAS_SENT web/_framework/dotnet.native.*.js || { echo "canvas transfer patch did not apply"; exit 1; }
# SDL3 mixes audio on the page's main thread, which hung Firefox: move it off (src/native/audio.c).
for f in web/_framework/dotnet.native.*.js; do
  case "$f" in *worker*) continue ;; esac
  python -I tools/patch_audio.py "$f" || exit 1
done
echo "bundle: $(du -sh web/_framework | cut -f1)"
