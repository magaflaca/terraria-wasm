using System;
using System.Collections.Generic;
using System.Net;
using System.Threading;
using Terraria.Net;
using Terraria.Net.Sockets;

// Client socket for the browser: Terraria bytes in a WebSocket to the relay, which dials the server or a room.
public sealed class RelaySocket : ISocket
{
	public static string RelayUrl = "wss://wasmnet.hacks.win";

	public static bool ProxyFallback = true;

	private NativeWebSocket _ws;
	private RemoteAddress _remote;
	private volatile bool _closed;
	private readonly object _sendLock = new object();

	public static string UrlFor(string host, int port)
	{
		if (RoomDirectory.TryGetRoom(host, port, out string room))
		{
			return RelayUrl + "/join/" + Uri.EscapeDataString(room);
		}
		return RelayUrl + "/connect?host=" + Uri.EscapeDataString(host) + "&port=" + port + (ProxyFallback ? "" : "&proxy=0");
	}

	public void Connect(RemoteAddress address)
	{
		_remote = address;
		TcpAddress tcp = (TcpAddress)address;
		// the relay resolves hostnames (no DNS in a browser)
		string host = string.IsNullOrEmpty(Terraria.Netplay.ServerIPText) ? tcp.Address.ToString() : Terraria.Netplay.ServerIPText;
		string url = UrlFor(host, tcp.Port);
		WasmHost.Log("[net] connecting to " + host + ":" + tcp.Port + " through the relay");
		try
		{
			_ws = new NativeWebSocket(url, NativeWebSocket.Mode.Stream);
			WasmHost.Log("[net] relay connected");
		}
		catch (Exception e)
		{
			_closed = true;
			WasmHost.Log("[net] relay connection failed: " + e.Message);
			throw new System.Net.Sockets.SocketException((int)System.Net.Sockets.SocketError.ConnectionRefused);
		}
	}

	public void Close()
	{
		_closed = true;
		_ws?.Close();
	}

	public bool IsConnected()
	{
		return _ws != null && !_closed && _ws.IsOpen;
	}

	// also true once closed, so the next AsyncReceive returns 0 and the game sees the disconnect
	public bool IsDataAvailable()
	{
		return _ws == null || _closed || _ws.Available() != 0;
	}

	public void AsyncReceive(byte[] data, int offset, int size, SocketReceiveCallback callback, object state = null)
	{
		int n = (_ws == null || _closed) ? -1 : _ws.Receive(data, offset, size);
		if (n < 0)
		{
			_closed = true;
			n = 0;
		}
		callback(state, n);
	}

	public void AsyncSend(byte[] data, int offset, int size, SocketSendCallback callback, object state = null)
	{
		lock (_sendLock)
		{
			if (_ws == null || _closed || !_ws.Send(data, offset, size))
			{
				_closed = true;
			}
		}
		callback(state);
	}

	public bool StartListening(SocketConnectionAccepted callback)
	{
		throw new NotSupportedException("Browser servers listen through RoomHostSocket.");
	}

	public void StopListening()
	{
	}

	public RemoteAddress GetRemoteAddress()
	{
		return _remote;
	}
}

// Rooms listed by the relay, each with a stand-in LAN address (10.250.x.y:7777) for the game's lobby.
public static class RoomDirectory
{
	private static readonly Dictionary<string, string> _byAlias = new Dictionary<string, string>();
	private static readonly Dictionary<string, string> _byRoom = new Dictionary<string, string>();
	private static int _next = 1;

	public const int Port = 7777;

	public static string AliasFor(string room)
	{
		lock (_byAlias)
		{
			if (!_byRoom.TryGetValue(room, out string alias))
			{
				int n = _next++;
				alias = "10.250." + ((n >> 8) & 255) + "." + (n & 255);
				_byRoom[room] = alias;
				_byAlias[alias] = room;
			}
			return alias;
		}
	}

	public static bool TryGetRoom(string host, int port, out string room)
	{
		lock (_byAlias)
		{
			return _byAlias.TryGetValue(host + "", out room) && port == Port;
		}
	}
}
