// Replaces emscripten 3.1.56's html5 callback.c: DOM events are queued to the game thread instead of proxied synchronously (which stalled the page), and the event_data block is freed.
#include <stdlib.h>
#include <emscripten/proxying.h>
#include <emscripten/html5.h>

typedef EM_BOOL (*event_callback)(int event_type, void *event_data, void *user_data);

typedef struct {
	event_callback callback;
	int event_type;
	void *event_data;
	void *user_data;
} queued_event;

static void run_queued_event(void *arg) {
	queued_event *e = (queued_event *)arg;
	e->callback(e->event_type, e->event_data, e->user_data);
	free(e->event_data);
	free(e);
}

void _emscripten_run_callback_on_thread(pthread_t t, event_callback f, int event_type, void *event_data, void *user_data) {
	queued_event *e = (queued_event *)malloc(sizeof(queued_event));
	e->callback = f;
	e->event_type = event_type;
	e->event_data = event_data;
	e->user_data = user_data;
	if (!emscripten_proxy_async(emscripten_proxy_get_system_queue(), t, run_queued_event, e)) {
		free(event_data);
		free(e);
	}
}
