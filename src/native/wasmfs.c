#include <emscripten/wasmfs.h>
#include <emscripten/console.h>

// must run on a worker thread (OPFS sync access handles)
int terraria_mount_opfs(const char *path) {
	backend_t opfs = wasmfs_create_opfs_backend();
	if (!opfs) {
		emscripten_console_error("terraria_mount_opfs: no OPFS backend");
		return -1;
	}
	return wasmfs_create_directory(path, 0777, opfs);
}

void terraria_log(const char *msg) {
	emscripten_console_log(msg);
}

#include <emscripten/threading.h>

// main thread, within the user gesture that just happened there
void terraria_request_fullscreen(int on) {
	MAIN_THREAD_ASYNC_EM_ASM({
		if ($0) {
			if (!document.fullscreenElement) document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch((e) => console.warn('fullscreen refused:', e.message));
		} else if (document.fullscreenElement) {
			document.exitFullscreen().catch(() => {});
		}
	}, on);
}

/* synchronous: the string only lives for the call, and the click's user activation is still fresh */
void terraria_open_url(const char* url) {
	MAIN_THREAD_EM_ASM({
		const url = UTF8ToString($0);
		const low = url.toLowerCase();
		if (low.startsWith('https:') || low.startsWith('http:')) window.open(url, '_blank', 'noopener');
	}, url);
}

void terraria_open_folder(const char* path) {
	MAIN_THREAD_EM_ASM({
		const path = UTF8ToString($0);
		if (window.terrariaOpenFolder) window.terrariaOpenFolder(path);
	}, path);
}

void terraria_exit_to_launcher(void) {
	MAIN_THREAD_ASYNC_EM_ASM({
		if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
		location.reload();
	});
}

/* Rooms: synchronous proxies, the strings only live for the duration of the call. */
void terraria_start_room_server(const char* json) {
	MAIN_THREAD_EM_ASM({
		const data = JSON.parse(UTF8ToString($0));
		if (window.terrariaStartRoomServer) window.terrariaStartRoomServer(data);
	}, json);
}

void terraria_room_event(const char* json) {
	MAIN_THREAD_EM_ASM({
		const data = JSON.parse(UTF8ToString($0));
		if (window.parent && window.parent !== window) window.parent.postMessage({ terrariaRoom: data }, location.origin);
	}, json);
}

/* WebGL context loss: FNA cannot rebuild its textures, so the game saves and the page reloads. */
static volatile int gl_lost = 0;

EMSCRIPTEN_KEEPALIVE void terraria_mark_gl_lost(void) {
	gl_lost = 1;
}

int terraria_gl_lost(void) {
	return gl_lost;
}

void terraria_watch_gl(void) {
	EM_ASM({
		const canvas = (typeof GLctx !== 'undefined' && GLctx) ? GLctx.canvas : null;
		if (!canvas || canvas.terrariaWatched) return;
		canvas.terrariaWatched = true;
		canvas.addEventListener('webglcontextlost', (e) => {
			e.preventDefault();
			console.warn('[gl] WebGL context lost');
			_terraria_mark_gl_lost();
		});
	});
}

void terraria_graphics_lost(void) {
	MAIN_THREAD_ASYNC_EM_ASM({
		if (window.terrariaGraphicsLost) window.terrariaGraphicsLost();
		else location.reload();
	});
}
