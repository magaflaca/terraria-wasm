/* Sockets live on the page's main thread; synchronous proxies copy bytes straight to wasm memory. mode 0 = stream, 1 = messages (first byte 1 text, 0 binary). No double slashes inside EM_ASM. */
#include <emscripten.h>
#include <emscripten/threading.h>

int terraria_ws_open(const char* url, int mode) {
	return MAIN_THREAD_EM_ASM_INT({
		if (!globalThis.terrariaSockets) globalThis.terrariaSockets = ({ next: 1, all: new Map() });
		const T = globalThis.terrariaSockets;
		const id = T.next++;
		const s = ({ q: [], head: 0, bytes: 0, state: 0, mode: $1, ws: null });
		T.all.set(id, s);
		try {
			const url = UTF8ToString($0);
			console.log('[net] websocket', url.split('?')[0]);
			const ws = new WebSocket(url);
			ws.binaryType = 'arraybuffer';
			ws.onopen = () => { s.state = 1; };
			ws.onclose = () => { s.state = 2; };
			ws.onerror = () => { s.state = 2; };
			ws.onmessage = (e) => {
				let chunk;
				if (typeof e.data === 'string') {
					const text = new TextEncoder().encode(e.data);
					chunk = new Uint8Array(text.length + 1);
					chunk[0] = 1;
					chunk.set(text, 1);
				} else if (s.mode === 1) {
					const bin = new Uint8Array(e.data);
					chunk = new Uint8Array(bin.length + 1);
					chunk.set(bin, 1);
				} else {
					chunk = new Uint8Array(e.data);
				}
				s.q.push(chunk);
				s.bytes += chunk.length;
			};
			s.ws = ws;
		} catch (err) {
			console.warn('[net] websocket failed:', err.message);
			s.state = 2;
		}
		return id;
	}, url, mode);
}

int terraria_ws_state(int id) {
	return MAIN_THREAD_EM_ASM_INT({
		const s = globalThis.terrariaSockets && globalThis.terrariaSockets.all.get($0);
		return s ? s.state : 2;
	}, id);
}

int terraria_ws_available(int id) {
	return MAIN_THREAD_EM_ASM_INT({
		const s = globalThis.terrariaSockets && globalThis.terrariaSockets.all.get($0);
		if (!s) return -1;
		if (s.q.length === 0) return s.state === 2 ? -1 : 0;
		return s.mode === 1 ? s.q[0].length : s.bytes;
	}, id);
}

/* -2 when the next message does not fit, 0 when nothing is waiting, -1 once closed and drained */
int terraria_ws_recv(int id, void* buf, int max) {
	return MAIN_THREAD_EM_ASM_INT({
		const s = globalThis.terrariaSockets && globalThis.terrariaSockets.all.get($0);
		if (!s) return -1;
		if (s.q.length === 0) return s.state === 2 ? -1 : 0;
		if (HEAPU8.buffer !== wasmMemory.buffer) updateMemoryViews();
		if (s.mode === 1) {
			const m = s.q[0];
			if (m.length > $2) return -2;
			HEAPU8.set(m, $1);
			s.q.shift();
			s.bytes -= m.length;
			return m.length;
		}
		let n = 0;
		while (n < $2 && s.q.length > 0) {
			const c = s.q[0];
			const take = Math.min($2 - n, c.length - s.head);
			HEAPU8.set(c.subarray(s.head, s.head + take), $1 + n);
			n += take;
			s.head += take;
			if (s.head >= c.length) {
				s.q.shift();
				s.head = 0;
			}
		}
		s.bytes -= n;
		return n;
	}, id, buf, max);
}

/* returns bufferedAmount, or -1 if not open */
int terraria_ws_send(int id, const void* data, int len, int text) {
	return MAIN_THREAD_EM_ASM_INT({
		const s = globalThis.terrariaSockets && globalThis.terrariaSockets.all.get($0);
		if (!s || !s.ws || s.state !== 1) return -1;
		if (HEAPU8.buffer !== wasmMemory.buffer) updateMemoryViews();
		const bytes = HEAPU8.slice($1, $1 + $2);
		s.ws.send($3 ? new TextDecoder().decode(bytes) : bytes);
		return s.ws.bufferedAmount;
	}, id, data, len, text);
}

void terraria_ws_close(int id) {
	MAIN_THREAD_EM_ASM({
		const T = globalThis.terrariaSockets;
		const s = T && T.all.get($0);
		if (!s) return;
		T.all.delete($0);
		s.state = 2;
		try { if (s.ws) s.ws.close(); } catch (e) {}
	}, id);
}
