# terraria-wasm

Terraria 1.4.6.2 running natively in the browser. The real game code on .NET 9 WebAssembly
(multithreaded, AOT), FNA + SDL3 on WebGL2, saves in OPFS. No emulator, no streaming.

No game code or assets in this repo: bring your own copy (GOG Linux build). The build decompiles
it and applies `patches/terraria.patch`.

## Build

Windows + Git Bash, Python 3, Node, ilspycmd 11.2.0.10050.

```
bash tools/setup.sh                              # .NET 9 + wasm-tools, FNA, emscripten statics
bash tools/decompile.sh <gog>/data/noarch/game   # -> src/game (decompile + patches)
bash tools/build.sh --aot --dev                  # -> web/_framework
python tools/serve.py --content <gog>/data/noarch/game/Content
```

Open http://127.0.0.1:8080. The GOG `.sh` installer is a zip, extract it with anything.

Static hosting (Cloudflare Pages and the like): `python tools/pages.py --content <Content>` builds
`.tools/pages-dist`, with files over 24 MiB split into parts and small Content files packed when the
site would go over 20k files. The page joins them back on load.

Changed something in `src/game`? `python tools/gamepatch.py make` updates the patch.
New Terraria release? See [PORTING.md](PORTING.md).

## Layout

```
patches/     game patch (+ files dropped) and FNA patch
src/host/    browser entry points, relay sockets, rooms, AES, PNG
src/native/  C glue: OPFS mount, WebSockets, AudioWorklet, SDL shims
web/         launcher: installs Content into OPFS, save import/export
net/relay/   WebSocket relay for multiplayer
tools/       setup, decompile, build, port, dev server, headless test
```

## Multiplayer

Browsers can't do TCP, so everything goes through `net/relay` (`wss://wasmnet.hacks.win`):

- Join via IP: WebSocket to the relay, relay dials the server. Terraria traffic only, public addresses only.
- Host & Play: a dedicated server runs in a hidden iframe and listens on a relay room. Shows up as a LAN game.
- Servers often cap connections per IP. When one refuses, the relay retries through a public
  SOCKS5 proxy from its pool (launcher toggle, on by default, not encrypted).

The launcher's bug/idea form posts to the relay, which forwards it to a Discord webhook kept in its config.

Deploy: `net/relay/deploy/install.sh` (systemd + nginx, Cloudflare only). Settings in `config.example.json`.
