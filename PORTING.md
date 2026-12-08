# Porting to another Terraria release

This project never ships the game. The code is decompiled from your own `Terraria.exe` and the
assets are served from your own `Content` folder. That is also how it moves to a new release.

## How the patches are kept

- `.tools/vanilla/`: the clean decompile of the current release (written by `tools/decompile.sh`).
- `patches/terraria.patch`: every change to the game's code, as a diff against that decompile.
  `patches/terraria-removed.txt`: files of the game left out of the build.
- `src/game/`: vanilla + patches, what gets compiled. `python tools/gamepatch.py make` turns
  edits there back into `patches/`; `python tools/gamepatch.py apply` rebuilds it.

Moving to a new release is a three-way merge: the old decompile is the base, the patched tree is
one side, the new release's decompile is the other. Every patch re-applies on its own wherever the
game did not change; only lines the new release also changed need a hand.

## Steps

1. Have the current release decompiled (`bash tools/decompile.sh <current game dir>`), so
   `.tools/vanilla` exists.
2. Download the GOG Linux installer of the new release (`terraria_v1_4_x_x_NNNNN.sh`).
3. Make sure the decompiler is the one in `tools/decompiler-version.txt`
   (`dotnet tool install -g ilspycmd --version 11.2.0.10050`). Another version formats code
   differently and every patch would conflict.
4. Run:

   ```
   bash tools/port.sh ~/Downloads/terraria_v1_4_x_x_NNNNN.sh
   ```

   It extracts the installer into `.tools/gog/`, decompiles it and merges the patches in a scratch
   repository under `.tools/port/repo`. With no conflicts it finishes by itself: `src/game`,
   `.tools/vanilla` and `patches/` now target the new release.
5. If it reports conflicts, open each file listed under `.tools/port/repo`, keep the game's new code
   and re-apply our change (all of them are small and guarded by `OperatingSystem.IsBrowser()` or
   marked as browser changes), `git add` them there, then run `bash tools/port.sh --finish`.
6. Build and run against the new assets:

   ```
   bash tools/build.sh --aot --dev
   python tools/serve.py --content .tools/gog/<installer name>/data/noarch/game/Content
   ```

   The launcher notices the new assets and downloads them into the browser again; saves are kept.
7. Commit `patches/`.

## What can break

- A release that changes the same code the patches touch: a conflict to resolve by hand.
- A release that bumps FNA: compare the `FNA.dll` version in the game folder with `FNA/` (25.02)
  and update the clone plus `patches/FNA.patch` if needed (`tools/setup.sh` applies it).
- New platform code (Steam, Windows APIs, processes, raw sockets) reached at runtime: it shows up
  as a crash in the browser console; guard it with `OperatingSystem.IsBrowser()` like the existing
  patches.
- A new network protocol version: nothing to do in the relay, it only checks for a Terraria hello.
