using System;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.Text;
using Terraria;

// Optional network trace (server: -nettrace; client: WasmHost.DebugTrace).
public static class NetTrace
{
	public static volatile bool Enabled;

	private static readonly ConcurrentDictionary<int, int> _counts = new ConcurrentDictionary<int, int>();
	private static readonly Stopwatch _clock = Stopwatch.StartNew();
	private static long _lastSummary;

	public static void Message(bool sent, int id, int who, int length)
	{
		if (!Enabled)
		{
			return;
		}
		int key = (sent ? 1000 : 0) + id;
		int n = _counts.AddOrUpdate(key, 1, (_, c) => c + 1);
		if (n <= 3)
		{
			WasmHost.Log($"[trace] {(Main.dedServ ? "server" : "client")} {(sent ? "sent" : "got")} {id} ({length} bytes) {(sent ? "to" : "from")} {who}");
		}
		Summary();
	}

	public static void Summary()
	{
		if (!Enabled)
		{
			return;
		}
		long now = _clock.ElapsedMilliseconds;
		if (now - _lastSummary < 5000)
		{
			return;
		}
		_lastSummary = now;
		var sb = new StringBuilder("[trace] ");
		sb.Append(Main.dedServ ? "server" : "client");
		sb.Append(" sent ").Append(Total(true)).Append(", got ").Append(Total(false));
		if (Main.dedServ)
		{
			for (int i = 0; i < 255; i++)
			{
				RemoteClient c = Netplay.Clients[i];
				if (c != null && c.IsActive)
				{
					sb.Append($" | client {i}: state {c.State}, name '{Main.player[i]?.name}', host {Main.player[i]?.host}, timeout {c.TimeOutTimer}");
				}
			}
		}
		else
		{
			sb.Append($" | state {Netplay.Connection?.State}, status '{Main.statusText}'");
		}
		WasmHost.Log(sb.ToString());
	}

	private static int Total(bool sent)
	{
		int t = 0;
		foreach (var kv in _counts)
		{
			if ((kv.Key >= 1000) == sent)
			{
				t += kv.Value;
			}
		}
		return t;
	}
}
