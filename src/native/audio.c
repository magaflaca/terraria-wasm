/* SDL's audio mixing hung Firefox's main thread: a pump thread fills this ring, an AudioWorklet plays it (tools/patch_audio.py). No double slashes inside EM_ASM. */
#include <emscripten.h>
#include <emscripten/threading.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

typedef int (*iterate_fn)(void*);

static float* ring;                 /* interleaved float samples */
static uint32_t ring_frames;
static int channels;
static uint32_t chunk;              /* frames SDL mixes per iteration */
static _Atomic uint32_t write_pos;  /* frames written, wraps */
static _Atomic uint32_t read_pos;   /* frames played (advanced by the worklet), wraps */
static _Atomic(iterate_fn) iterate;
static void* _Atomic iterate_arg;

EMSCRIPTEN_KEEPALIVE void terraria_audio_open(int ch, int frames, int fn, int arg) {
	channels = ch;
	chunk = (uint32_t)frames;
	ring_frames = chunk * 4;
	ring = (float*)calloc((size_t)ring_frames * (size_t)ch, sizeof(float));
	atomic_store(&write_pos, 0);
	atomic_store(&read_pos, 0);
	atomic_store(&iterate_arg, (void*)(intptr_t)arg);
	atomic_store(&iterate, (iterate_fn)(intptr_t)fn);

	EM_ASM({
		const SDL3 = Module['SDL3'];
		const ctx = SDL3.audioContext;
		const source = ([
			'class TerrariaAudio extends AudioWorkletProcessor {',
			'  constructor(o) { super(); const p = o.processorOptions; this.p = p;',
			'    this.f = new Float32Array(p.memory); this.i = new Int32Array(p.memory); }',
			'  process(inputs, outputs) {',
			'    const out = outputs[0], n = out[0].length, p = this.p;',
			'    const r = Atomics.load(this.i, p.readAt), w = Atomics.load(this.i, p.writeAt);',
			'    const take = Math.min(n, Math.max(0, (w - r) | 0));',
			'    for (let j = 0; j < take; j++) {',
			'      const base = p.ring + (((r + j) >>> 0) % p.frames) * p.channels;',
			'      for (let c = 0; c < out.length; c++) out[c][j] = this.f[base + Math.min(c, p.channels - 1)];',
			'    }',
			'    for (let c = 0; c < out.length; c++) out[c].fill(0, take);',
			'    Atomics.store(this.i, p.readAt, (r + take) | 0);',
			'    return true;',
			'  }',
			'}',
			'registerProcessor(\'terraria-audio\', TerrariaAudio);',
		]).join(String.fromCharCode(10));
		const url = URL.createObjectURL(new Blob([source], ({ type: 'text/javascript' })));
		const options = ({ memory: wasmMemory.buffer, ring: $0 >> 2, frames: $1, channels: $2, readAt: $3 >> 2, writeAt: $4 >> 2 });
		ctx.audioWorklet.addModule(url).then(() => {
			const node = new AudioWorkletNode(ctx, 'terraria-audio', ({ numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [$2], processorOptions: options }));
			node.connect(ctx.destination);
			SDL3.terrariaAudioNode = node;
		}).catch((e) => console.warn('[audio] worklet failed:', e && e.message));
		const resume = () => { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); };
		resume();
		for (const type of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(type, resume, ({ capture: true }));
		console.log('[audio] mixing off the main thread', $2, 'channels', ctx.sampleRate, 'Hz');
	}, ring, ring_frames, channels, &read_pos, &write_pos);
}

EMSCRIPTEN_KEEPALIVE void terraria_audio_push(const float* buf, int frames) {
	if (!ring) return;
	uint32_t w = atomic_load(&write_pos);
	for (int done = 0; done < frames;) {
		uint32_t at = w % ring_frames;
		uint32_t n = ring_frames - at;
		if (n > (uint32_t)(frames - done)) n = (uint32_t)(frames - done);
		memcpy(ring + (size_t)at * channels, buf + (size_t)done * channels, (size_t)n * channels * sizeof(float));
		done += (int)n;
		w += n;
	}
	atomic_store(&write_pos, w);
}

EMSCRIPTEN_KEEPALIVE void terraria_audio_close(void) {
	atomic_store(&iterate, (iterate_fn)0);
}

void terraria_audio_pump(void) {
	for (;;) {
		iterate_fn fn = atomic_load(&iterate);
		if (fn) {
			uint32_t queued = atomic_load(&write_pos) - atomic_load(&read_pos);
			if (queued <= chunk) {
				fn(atomic_load(&iterate_arg));
				continue;
			}
		}
		usleep(2000);
	}
}
