// Hidden "Host & Play" frame: a second .NET runtime running a dedicated server on a relay room (RoomHost.cs).

import { withChunks } from './chunks.js';

const post = (data) => parent.postMessage({ terrariaRoom: data }, location.origin);

async function start() {
  const request = JSON.parse(decodeURIComponent(location.hash.slice(1)));
  const { dotnet } = await import('./_framework/dotnet.js');
  const runtime = await (await withChunks(dotnet))
    .withConfig({ pthreadPoolInitialSize: 12 })
    .withEnvironmentVariable('MONO_SLEEP_ABORT_LIMIT', '99999')
    .withEnvironmentVariable('MONO_LOG_LEVEL', 'error')
    .withEnvironmentVariable('SDL_AUDIO_DRIVER', 'dummy')
    .create();
  const api = await runtime.getAssemblyExports(runtime.getConfig().mainAssemblyName);
  await runtime.runMain();
  await api.WasmHost.MountStorage();
  console.log('[server] starting');
  await api.WasmHost.StartServer(JSON.stringify(request));
}

start().catch((e) => {
  console.error('[server] failed:', e);
  post({ type: 'error', message: String(e?.message || e) });
});
