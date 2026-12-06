#!/usr/bin/env bash
# One-time toolchain setup (no admin rights needed): private .NET 9 SDK + wasm-tools,
# FNA 25.02 (patched) and the emscripten static builds of SDL3/FNA3D/FAudio/mojoshader.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"
STATICS_RELEASE=c93989e1-7585-4b18-ae46-51fceedf9aeb   # r58Playz/FNA-WASM-Build, emscripten 3.1.56 + pthreads

if [ ! -x .tools/dotnet9/dotnet.exe ] && [ ! -x .tools/dotnet9/dotnet ]; then
  mkdir -p .tools
  curl -sSL -o .tools/dotnet-install.ps1 https://dot.net/v1/dotnet-install.ps1
  powershell -NoProfile -ExecutionPolicy Bypass -File .tools/dotnet-install.ps1 -Channel 9.0 -InstallDir .tools/dotnet9
  .tools/dotnet9/dotnet workload install wasm-tools
fi

if [ ! -d FNA ]; then
  git clone --recursive -b 25.02 https://github.com/FNA-XNA/FNA
  (cd FNA && git apply ../patches/FNA.patch)
fi

mkdir -p statics
for f in SDL3.a FNA3D.a FAudio.a libmojoshader.a; do
  [ -f "statics/$f" ] || curl -sSL -o "statics/$f" "https://github.com/r58Playz/FNA-WASM-Build/releases/download/$STATICS_RELEASE/$f"
done
echo "setup done"
