// Browser-hosted rooms: the server runs in a hidden frame (server.html); the relay lists other players' rooms.
export function initRooms({ relay, relayHttp, game, inGame, poll }) {
  let serverFrame = null;
  let roomReady = false;

  window.terrariaStartRoomServer = (request) => {
    stopRoomServer();
    roomReady = false;
    serverFrame = document.createElement('iframe');
    serverFrame.className = 'server-frame';
    serverFrame.setAttribute('aria-hidden', 'true');
    serverFrame.src = 'server.html#' + encodeURIComponent(JSON.stringify({ ...request, relay }));
    document.body.append(serverFrame);
  };

  function stopRoomServer() {
    if (serverFrame) serverFrame.remove();
    serverFrame = null;
  }

  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin || !e.data?.terrariaRoom || e.source !== serverFrame?.contentWindow) return;
    const ev = e.data.terrariaRoom;
    console.log('[room]', JSON.stringify(ev));
    if (ev.type === 'ready') {
      roomReady = true;
      game()?.WasmHost.OnRoomReady(ev.id);
    } else if (ev.type === 'error' || ev.type === 'lost') {
      if (!roomReady) game()?.WasmHost.OnRoomFailed(ev.message || ev.type);
      if (ev.type === 'error') stopRoomServer();
    } else if (ev.type === 'stopped') {
      stopRoomServer();
    }
  });

  async function pollRooms() {
    if (!game() || !inGame()) return;
    try {
      const res = await fetch(relayHttp + '/api/servers', { cache: 'no-store' });
      if (res.ok) game().WasmHost.SetRoomList(JSON.stringify((await res.json()).servers || []));
    } catch {}
  }
  if (poll) setInterval(pollRooms, 4000);
}
