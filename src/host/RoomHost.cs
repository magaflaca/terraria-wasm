using System;
using System.Collections.Concurrent;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Terraria.Net;
using Terraria.Net.Sockets;

// Listening socket of a browser-hosted server: one WebSocket to the relay's /host, one RoomConnection per player.
public sealed class RoomHostSocket : ISocket
{
	public static string RoomName = "Terraria";
	public static string WorldName = "";
	public static int MaxPlayers = 8;
	public static bool HasPassword;

	private NativeWebSocket _ws;
	private SocketConnectionAccepted _accept;
	private readonly ConcurrentDictionary<uint, RoomConnection> _conns = new ConcurrentDictionary<uint, RoomConnection>();
	private readonly object _sendLock = new object();
	private volatile bool _closed;

	public bool StartListening(SocketConnectionAccepted callback)
	{
		_accept = callback;
		var thread = new Thread(Run)
		{
			Name = "Room Relay Thread",
			IsBackground = true,
		};
		thread.Start();
		return true;
	}

	private void Run()
	{
		try
		{
			_ws = new NativeWebSocket(RelaySocket.RelayUrl + "/host", NativeWebSocket.Mode.Messages);
			SendText(Hello("hello"));
			var lastUpdate = DateTime.UtcNow;
			while (!_closed)
			{
				byte[] message = _ws.ReceiveMessage(out bool gone);
				if (gone)
				{
					break;
				}
				if (message == null)
				{
					if ((DateTime.UtcNow - lastUpdate).TotalSeconds >= 5)
					{
						lastUpdate = DateTime.UtcNow;
						SendText(Hello("update"));
					}
					Thread.Sleep(2);
					continue;
				}
				if (message[0] == 1)
				{
					OnControl(message.AsSpan(1).ToArray());
				}
				else if (message.Length >= 5)
				{
					uint id = BitConverter.ToUInt32(message, 1);
					if (_conns.TryGetValue(id, out RoomConnection conn))
					{
						conn.Deliver(new ArraySegment<byte>(message, 5, message.Length - 5));
					}
				}
			}
		}
		catch (Exception e)
		{
			if (!_closed)
			{
				WasmHost.Log("[room] relay connection failed: " + e.Message);
				WasmHost.RoomEvent("{\"type\":\"error\",\"message\":" + Json.Str(e.Message) + "}");
			}
		}
		foreach (RoomConnection c in _conns.Values)
		{
			c.MarkClosed();
		}
		if (!_closed)
		{
			WasmHost.RoomEvent("{\"type\":\"lost\"}");
		}
	}

	private void OnControl(byte[] data)
	{
		using JsonDocument doc = JsonDocument.Parse(data);
		JsonElement root = doc.RootElement;
		string type = root.GetProperty("type").GetString();
		if (type == "ready")
		{
			string id = root.GetProperty("id").GetString();
			WasmHost.Log("[room] open as " + id);
			WasmHost.RoomEvent("{\"type\":\"ready\",\"id\":" + Json.Str(id) + "}");
		}
		else if (type == "open")
		{
			uint conn = root.GetProperty("conn").GetUInt32();
			var socket = new RoomConnection(this, conn);
			_conns[conn] = socket;
			_accept?.Invoke(socket);
		}
		else if (type == "close")
		{
			uint conn = root.GetProperty("conn").GetUInt32();
			if (_conns.TryRemove(conn, out RoomConnection socket))
			{
				socket.MarkClosed();
			}
		}
	}

	private static string Hello(string type)
	{
		int players = 0;
		for (int i = 0; i < 255; i++)
		{
			if (Terraria.Main.player[i] != null && Terraria.Main.player[i].active)
			{
				players++;
			}
		}
		string world = string.IsNullOrEmpty(Terraria.Main.worldName) ? WorldName : Terraria.Main.worldName;
		return "{\"type\":" + Json.Str(type)
			+ ",\"name\":" + Json.Str(RoomName)
			+ ",\"world\":" + Json.Str(world)
			+ ",\"max\":" + MaxPlayers
			+ ",\"players\":" + players
			+ ",\"password\":" + Json.Bool(HasPassword)
			+ ",\"version\":" + Json.Str(Terraria.Main.versionNumber)
			+ ",\"worldSize\":" + Terraria.Main.maxTilesX
			+ ",\"gameMode\":" + Terraria.Main.GameMode
			+ ",\"corruption\":" + Json.Bool(!Terraria.WorldGen.crimson)
			+ ",\"hardMode\":" + Json.Bool(Terraria.Main.hardMode)
			+ "}";
	}

	private void SendText(string json)
	{
		lock (_sendLock)
		{
			_ws?.SendText(json);
		}
	}

	internal bool SendTo(uint conn, byte[] payload, int offset, int count)
	{
		byte[] frame = new byte[count + 4];
		BitConverter.GetBytes(conn).CopyTo(frame, 0);
		Buffer.BlockCopy(payload, offset, frame, 4, count);
		lock (_sendLock)
		{
			return _ws != null && _ws.Send(frame, 0, frame.Length);
		}
	}

	internal void Drop(uint conn)
	{
		if (_conns.TryRemove(conn, out _))
		{
			SendText("{\"type\":\"close\",\"conn\":" + conn + "}");
		}
	}

	public void StopListening()
	{
		Close();
	}

	public void Close()
	{
		if (_closed)
		{
			return;
		}
		_closed = true;
		_ws?.Close();
	}

	public bool IsConnected() => _ws != null && _ws.IsOpen;

	public void Connect(RemoteAddress address) => throw new NotSupportedException();

	public void AsyncSend(byte[] data, int offset, int size, SocketSendCallback callback, object state = null) => throw new NotSupportedException();

	public void AsyncReceive(byte[] data, int offset, int size, SocketReceiveCallback callback, object state = null) => throw new NotSupportedException();

	public bool IsDataAvailable() => false;

	public RemoteAddress GetRemoteAddress() => new TcpAddress(IPAddress.Any, RoomDirectory.Port);
}

public sealed class RoomConnection : ISocket
{
	private readonly RoomHostSocket _host;
	private readonly uint _id;
	private readonly ConcurrentQueue<ArraySegment<byte>> _incoming = new ConcurrentQueue<ArraySegment<byte>>();
	private ArraySegment<byte> _current;
	private readonly object _readLock = new object();
	private volatile bool _closed;

	internal RoomConnection(RoomHostSocket host, uint id)
	{
		_host = host;
		_id = id;
	}

	internal void Deliver(ArraySegment<byte> data)
	{
		byte[] copy = new byte[data.Count];
		Buffer.BlockCopy(data.Array, data.Offset, copy, 0, data.Count);
		_incoming.Enqueue(new ArraySegment<byte>(copy));
	}

	internal void MarkClosed() => _closed = true;

	public void Close()
	{
		if (!_closed)
		{
			_closed = true;
			_host.Drop(_id);
		}
	}

	public bool IsConnected() => !_closed;

	public bool IsDataAvailable() => _current.Count > 0 || !_incoming.IsEmpty || _closed;

	public void AsyncReceive(byte[] data, int offset, int size, SocketReceiveCallback callback, object state = null)
	{
		int read = 0;
		lock (_readLock)
		{
			while (read < size)
			{
				if (_current.Count == 0 && !_incoming.TryDequeue(out _current))
				{
					break;
				}
				int n = Math.Min(size - read, _current.Count);
				Buffer.BlockCopy(_current.Array, _current.Offset, data, offset + read, n);
				_current = new ArraySegment<byte>(_current.Array, _current.Offset + n, _current.Count - n);
				read += n;
			}
		}
		callback(state, read);
	}

	public void AsyncSend(byte[] data, int offset, int size, SocketSendCallback callback, object state = null)
	{
		if (!_closed && !_host.SendTo(_id, data, offset, size))
		{
			_closed = true;
		}
		callback(state);
	}

	public void Connect(RemoteAddress address) => throw new NotSupportedException();

	public bool StartListening(SocketConnectionAccepted callback) => false;

	public void StopListening()
	{
	}

	public RemoteAddress GetRemoteAddress() => new TcpAddress(new IPAddress(new byte[] { 10, 251, (byte)(_id >> 8), (byte)_id }), RoomDirectory.Port);
}

public static class WasmConsole
{
	public static string Title
	{
		get => OperatingSystem.IsBrowser() ? "" : Console.Title;
		set
		{
			if (!OperatingSystem.IsBrowser())
			{
				Console.Title = value;
			}
		}
	}

	public static void Clear()
	{
		if (!OperatingSystem.IsBrowser())
		{
			Console.Clear();
		}
	}
}

// no reflection: trimmed builds disable reflection-based System.Text.Json
public static class Json
{
	public static string Bool(bool b) => b ? "true" : "false";

	public static string Str(string s)
	{
		var sb = new StringBuilder(s == null ? 2 : s.Length + 2);
		sb.Append('"');
		foreach (char c in s ?? "")
		{
			switch (c)
			{
			case '"':
				sb.Append("\\\"");
				break;
			case '\\':
				sb.Append("\\\\");
				break;
			default:
				if (c < 0x20)
				{
					sb.Append("\\u").Append(((int)c).ToString("x4"));
				}
				else
				{
					sb.Append(c);
				}
				break;
			}
		}
		return sb.Append('"').ToString();
	}
}
