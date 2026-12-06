#!/usr/bin/env bash
# Decompiles your copy of Terraria (GOG Linux build) and applies the browser patches to src/game.
#   usage: bash tools/decompile.sh <extracted GOG game dir (data/noarch/game)>
#   VANILLA=<dir>  where the clean decompile goes (default .tools/vanilla)
#   NOPATCH=1      only decompile, leave src/game alone (tools/port.sh)
#   ILSPY=<cmd>    decompiler; keep the version in tools/decompiler-version.txt, another version
#                  formats code differently and the patches would not apply
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
GAME=${1:?usage: decompile.sh <gog game dir>}
ILSPY=${ILSPY:-ilspycmd}
WORK="$ROOT/.tools/decomp"
G=${VANILLA:-$ROOT/.tools/vanilla}
rm -rf "$WORK" && mkdir -p "$WORK/libs"

"$ILSPY" -p -o "$WORK/raw" "$GAME/Terraria.exe" > /dev/null
for f in "$WORK"/raw/Terraria.Libraries.*.dll; do
  n=${f##*/Terraria.Libraries.}; n=${n#*.}; n=${n#NET.}; n=${n#Linux.}
  cp "$f" "$WORK/libs/$n"
done
cp "$GAME/FNA.dll" "$WORK/libs/"

"$ILSPY" --nested-directories -r "$WORK/libs" -lv CSharp11_0 -p -o "$WORK/Terraria" "$GAME/Terraria.exe" > "$WORK/terraria.log"
"$ILSPY" --nested-directories -r "$WORK/libs" -lv CSharp11_0 -p -o "$WORK/ReLogic" "$WORK/libs/ReLogic.dll" > "$WORK/relogic.log"

rm -rf "$G" && mkdir -p "$G/Resources" "$ROOT/src/libs"
cp -r "$WORK/Terraria/Terraria" "$WORK/Terraria/BCrypt" "$G/"
cp "$WORK"/Terraria/*.cs "$G/"
cp -r "$WORK/ReLogic/ReLogic" "$G/"
cp "$WORK"/Terraria/*.json "$WORK"/Terraria/*.tsv "$WORK/Terraria/Microsoft.Xna.Framework.RuntimeProfile" "$G/Resources/"
cp "$WORK/Terraria/app.ico" "$ROOT/web/" 2>/dev/null || true
for l in CsvHelper Ionic.Zip.CF MP3Sharp NVorbis Newtonsoft.Json System.ValueTuple Steamworks.NET RailSDK.Net SteelSeriesEngineWrapper; do cp "$WORK/libs/$l.dll" "$ROOT/src/libs/"; done
cp "$GAME/OpenNAT.dll" "$ROOT/src/libs/"
# LF everywhere (ilspycmd writes CRLF on Windows), so decompiles of every release compare cleanly
python -I -c "
import pathlib, sys
for p in pathlib.Path(sys.argv[1]).rglob('*'):
    if p.is_file() and p.suffix in ('.cs', '.json', '.tsv'):
        b = p.read_bytes()
        if b'\r\n' in b:
            p.write_bytes(b.replace(b'\r\n', b'\n'))
" "$G"
echo "decompiled: $(find "$G" -name '*.cs' | wc -l) files"

[ "${NOPATCH:-}" = 1 ] || python -I "$ROOT/tools/gamepatch.py" apply "$G" "$ROOT/src/game"
