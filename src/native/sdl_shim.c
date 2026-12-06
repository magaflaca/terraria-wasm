// 32-bit window flags: the interpreter's pinvoke wrappers get SDL3's 64-bit enum wrong.
#include <stdint.h>

void *SDL_CreateWindow(const char *title, int w, int h, uint64_t flags);
uint64_t SDL_GetWindowFlags(void *window);

void *SDL__CreateWindow(const char *title, int w, int h, uint32_t flags) {
	return SDL_CreateWindow(title, w, h, (uint64_t)flags);
}

uint32_t SDL__GetWindowFlags(void *window) {
	return (uint32_t)SDL_GetWindowFlags(window);
}
