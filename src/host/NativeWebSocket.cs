using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

// WebSocket owned by the page's main thread (websocket.c), usable synchronously from any .NET thread.
public sealed unsafe class NativeWebSocket : IDisposable
{
	[DllImport("websocket")]
	private static extern int terraria_ws_open(string url, int mode);

	[DllImport("websocket")]
	private static extern int terraria_ws_state(int id);

	[DllImport("websocket")]
	private static extern int terraria_ws_available(int id);

	[DllImport("websocket")]
	private static extern int terraria_ws_recv(int id, byte* buf, int max);

	[DllImport("websocket")]
	private static extern int terraria_ws_send(int id, byte* data, int len, int text);

	[DllImport("websocket")]
	private static extern void terraria_ws_close(int id);

	public enum Mode
	{
		Stream = 0,
		Messages = 1,
	}

	private readonly int _id;
	private volatile bool _closed;

	public NativeWebSocket(string url, Mode mode, int timeoutMs = 20000)
	{
		_id = terraria_ws_open(url, (int)mode);
		int waited = 0;
		int state;
		while ((state = terraria_ws_state(_id)) == 0 && waited < timeoutMs)
		{
			Thread.Sleep(10);
			waited += 10;
		}
		if (state != 1)
		{
			Close();
			throw new InvalidOperationException(state == 0 ? "connection timed out" : "connection refused");
		}
	}

	public bool IsOpen => !_closed && terraria_ws_state(_id) == 1;

	public int Available() => _closed ? -1 : terraria_ws_available(_id);

	public int Receive(byte[] buffer, int offset, int count)
	{
		if (_closed)
		{
			return -1;
		}
		if (count <= 0)
		{
			return 0;
		}
		fixed (byte* p = &buffer[offset])
		{
			return terraria_ws_recv(_id, p, count);
		}
	}

	public byte[] ReceiveMessage(out bool closed)
	{
		closed = false;
		int size = Available();
		if (size < 0)
		{
			closed = true;
			return null;
		}
		if (size == 0)
		{
			return null;
		}
		byte[] message = new byte[size];
		fixed (byte* p = message)
		{
			int n = terraria_ws_recv(_id, p, size);
			if (n < 0)
			{
				closed = n == -1;
				return null;
			}
			return n == size ? message : message.AsSpan(0, n).ToArray();
		}
	}

	public bool Send(byte[] data, int offset, int count)
	{
		if (_closed)
		{
			return false;
		}
		if (count == 0)
		{
			return true;
		}
		fixed (byte* p = &data[offset])
		{
			return terraria_ws_send(_id, p, count, 0) >= 0;
		}
	}

	public bool SendText(string text)
	{
		byte[] bytes = Encoding.UTF8.GetBytes(text);
		if (_closed)
		{
			return false;
		}
		fixed (byte* p = bytes)
		{
			return terraria_ws_send(_id, p, bytes.Length, 1) >= 0;
		}
	}

	public void Close()
	{
		if (_closed)
		{
			return;
		}
		_closed = true;
		terraria_ws_close(_id);
	}

	public void Dispose() => Close();
}
