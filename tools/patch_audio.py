"""Rewrites SDL3's emscripten playback code in the built dotnet.native.js (see src/native/audio.c).

SDL3 is a prebuilt static library, so its JavaScript (EM_ASM) is replaced after linking:
- opening a playback device calls _terraria_audio_open instead of creating a ScriptProcessorNode
  whose callback mixed on the page's main thread;
- copying a mixed buffer to Web Audio calls _terraria_audio_push (writes the shared ring);
- closing the device stops the pump.
Fails loudly if SDL's code is not found, so a new SDL build cannot silently skip the patch.
Usage: python -I tools/patch_audio.py web/_framework/dotnet.native.<hash>.js
"""
import re
import sys

path = sys.argv[1]
s = open(path, encoding='utf-8', newline='').read()
if '_terraria_audio_open(' in s:
    print('audio patch: already applied')
    sys.exit(0)


def replace_entry(marker, new_body):
    """Replaces the body of the ASM_CONSTS entry that contains marker."""
    global s
    at = s.find(marker)
    if at < 0 or s.find(marker, at + 1) >= 0:
        sys.exit(f'audio patch: expected exactly one "{marker}"')
    heads = list(re.finditer(r'\n (\d+): (\([^)]*\)) => \{\n', s[:at]))
    if not heads:
        sys.exit(f'audio patch: no ASM_CONSTS entry around "{marker}"')
    head = heads[-1]
    end = s.find('\n },\n', at)
    if end < 0:
        sys.exit(f'audio patch: entry end not found for "{marker}"')
    s = s[:head.end()] + new_body + s[end:]


replace_entry('SDL3.audio_playback.scriptProcessorNode = SDL3.audioContext["createScriptProcessor"]',
              '  _terraria_audio_open($0, $1, $2, $3);')
replace_entry('var numChannels = SDL3.audio_playback.currentPlaybackBuffer["numberOfChannels"];',
              '  _terraria_audio_push($0, $1);')
close = 'SDL3.audio_playback = undefined;'
if s.count(close) != 1:
    sys.exit('audio patch: SDL close code not found')
s = s.replace(close, '_terraria_audio_close();\n   if (SDL3.terrariaAudioNode) { SDL3.terrariaAudioNode.disconnect(); SDL3.terrariaAudioNode = undefined; }\n   ' + close)
open(path, 'w', encoding='utf-8', newline='').write(s)
print('audio patch: applied')
