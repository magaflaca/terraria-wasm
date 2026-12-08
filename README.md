# terraria-wasm

Terraria 1.4.6.2 compiled to WebAssembly and run natively in the browser: no emulator, no
streaming. The game's own C#, decompiled from your copy of the GOG Linux build, runs on the .NET 9
multithreaded WebAssembly runtime, drawing through FNA, SDL3 and WebGL2. Single player, Join via
IP and browser-hosted rooms all work.

This repository contains no code or assets from the game. You need your own copy of Terraria:
`tools/decompile.sh` decompiles it and applies the browser patches in `patches/`, and the dev
server serves the assets from your own `Content` folder.

## How it fits together

| Piece | What it does |
|---|---|
| `patches/terraria.patch` | The changes to the game's code for the browser (about 20 files), applied on top of a clean decompile. `terraria-removed.txt` lists the Windows-only files left out. |
| `src/game/` | Generated, not in git: decompile + patches. |
| `src/host/` | Browser entry points (`WasmHost`), rooms, the WebSocket transport, managed AES for `.plr` files, PNG writer, compile-only stand-ins for desktop APIs. |
| `src/native/` | C glue linked into the wasm: OPFS mount, WebSockets, audio worklet, SDL shims, `__Native` for FNA's main loop. |
| `FNA/` | FNA 25.02 with `patches/FNA.patch` (requestAnimationFrame main loop, SDL flag shims). |
| `statics/` | Emscripten builds of SDL3, FNA3D, FAudio, MojoShader (pthreads). |
| `web/` | Launcher page: installs the assets into the browser, imports and exports saves, boots the runtime. |
| `net/relay/` | WebSocket relay for multiplayer, proxy fallback and the feedback form. |
| `tools/` | Setup, decompile and patch, port, build, dev server, headless browser test. |

The game runs on the .NET "deputy" thread (a web worker). The page canvas is transferred to it as
an OffscreenCanvas, so WebGL runs off the main thread; FNA's frame loop is driven by
`requestAnimationFrame` on that worker. Audio is mixed on its own thread into a ring buffer in
shared memory and played by an AudioWorklet.

## Storage

Everything is kept in the browser's Origin Private File System (OPFS), which persists across
reloads and browser restarts:

- `Content/`: the game assets (about 730 MB), downloaded from the server the first time Play is
  pressed.
- `Terraria/`: the normal save folder: `Players/`, `Worlds/`, `config.json`, favorites, captures.

Inside the game this tree is mounted at `/opfs`, so the game uses plain file IO. Player files are
encrypted exactly like the desktop game, so `.plr` and `.wld` files move between the two with the
launcher's Export and Import buttons. "Delete local data" removes the assets, and optionally the
saves.

## Language

The launcher is in English, and in Spanish when the browser language or the time zone is
Spanish-speaking (`?lang=en` or `?lang=es` forces one). On its first run the game starts in the
browser's language when Terraria has it; after that it keeps the language picked in its settings.

## Build and run

Requirements: Windows with Git Bash, Python 3, Node, a Chromium browser or Firefox, and the
decompiler named in `tools/decompiler-version.txt` (`dotnet tool install -g ilspycmd --version 11.2.0.10050`).

```
bash tools/setup.sh                                   # .NET 9 + wasm-tools in .tools/, FNA, statics
bash tools/decompile.sh <gog>/data/noarch/game        # your Terraria.exe -> src/game (patched)
bash tools/build.sh --aot                             # -> web/_framework (optimized, slow link)
bash tools/build.sh --aot --dev                       # same, -O1: much faster to build
python tools/serve.py --content <gog>/data/noarch/game/Content
```

Then open http://127.0.0.1:8080/. The GOG installer (`terraria_*.sh`) is a zip with a shell
header: `python -c "import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])" <installer> <dir>`
extracts it.

After changing code under `src/game`, run `python tools/gamepatch.py make` to update `patches/`.

`bash tools/build.sh` without `--aot` builds the interpreter variant, which builds faster but trips
a Mono interpreter assertion inside Newtonsoft.Json.

### Testing without a person

`node tools/browsertest.mjs --play --seconds 60` opens Chrome headless against the dev server,
clicks Play, records page and worker console output to `.tools/run/console.log` and takes
screenshots. `--script steps.json` replays keys, clicks and JS probes. Its Chrome profile is kept
in `.tools/chrome-profile`, so the installed assets persist between runs.

## Multiplayer

Browsers cannot open TCP connections or listen for them, so multiplayer goes through a small relay
(`net/relay`, deployed at `wss://wasmnet.hacks.win` behind Cloudflare):

- **Join via IP** works like the desktop game: the client's bytes travel in a WebSocket to the
  relay, which dials the server. It only carries Terraria traffic (the first packets must be a
  Terraria hello and a Terraria reply) and never reaches private or internal addresses.
- **Host & Play** starts a dedicated Terraria server in a hidden frame of the page. Its listening
  socket is a room on the relay; other browser players see it in the multiplayer lobby as a LAN
  game and join it. When the host leaves, the server saves the world and stops.

Every browser player reaches outside servers from the relay's one address, and many servers take
only a few connections per address. When a server refuses for that, the relay retries through a
public SOCKS5 proxy whose exit address that server is not already seeing (launcher option "Leave
from another IP when a server is full", on by default). The pool (`net/relay/proxypool.mjs`) takes
candidates from a few public lists, tests a small batch per minute only while it is short,
re-tests members in the background and keeps its state on disk; the service is capped at half a
core. Traffic through a proxy is not encrypted.

The relay limits connections and rooms per address, frame size and bandwidth, and accepts only
the game's own page as origin. `net/relay/deploy/install.sh` installs it on a server (systemd +
nginx, Cloudflare addresses only); `config.example.json` lists the settings.

## Feedback

The launcher's "Bugs and ideas" dialog posts to the relay's `/api/feedback`, which forwards it to
a Discord webhook as an embed. The webhook is only in the relay's config (`feedback.webhook`, plus
`feedback.threadId` for a forum channel), never in the page; the relay checks the origin and
rate-limits per address and overall.

## New Terraria releases

See [PORTING.md](PORTING.md): `tools/port.sh <GOG installer>` decompiles the new release and
re-applies the patches with a three-way merge.
