using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.JavaScript;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Terraria;
using Terraria.Initializers;
using Terraria.Localization;
using Terraria.Social;

public static partial class WasmHost
{
	[DllImport("wasmfs")]
	private static extern void terraria_start_room_server(string json);

	[DllImport("wasmfs")]
	private static extern void terraria_room_event(string json);

	public static void StartRoomServer(string args, string hostName, string worldName, bool password)
	{
		string json = "{\"args\":" + Json.Str(args) + ",\"name\":" + Json.Str(hostName) + ",\"world\":" + Json.Str(worldName) + ",\"password\":" + Json.Bool(password) + "}";
		terraria_log("starting room server");
		terraria_start_room_server(json);
	}

	[JSExport]
	internal static Task OnRoomReady(string roomId)
	{
		string alias = RoomDirectory.AliasFor(roomId);
		Terraria.Main.QueueMainThreadAction(() =>
		{
			Netplay.SetRemoteIP(alias);
			Netplay.ListenPort = RoomDirectory.Port;
			Netplay.IsHostAndPlay = true;
			Terraria.Main.autoPass = true;
			Terraria.Main.statusText = Lang.menu[8].Value;
			Netplay.StartTcpClient();
			Terraria.Main.menuMode = 10;
		});
		return Task.CompletedTask;
	}

	[JSExport]
	internal static Task OnRoomFailed(string message)
	{
		Terraria.Main.QueueMainThreadAction(() =>
		{
			if (Terraria.Main.gameMenu)
			{
				Terraria.Main.statusText = (Language.ActiveCulture.Name.StartsWith("es") ? "No se pudo abrir la sala: " : "Could not open the room: ") + message;
				Terraria.Main.menuMode = 15;
			}
		});
		return Task.CompletedTask;
	}

	[JSExport]
	internal static Task SetRoomList(string json)
	{
		try
		{
			var results = new List<ServerAutoFinder.SearchServerResult>();
			using JsonDocument doc = JsonDocument.Parse(json);
			foreach (JsonElement s in doc.RootElement.EnumerateArray())
			{
				if (s.GetProperty("kind").GetString() != "room")
				{
					continue;
				}
				string id = s.GetProperty("id").GetString();
				var r = new ServerAutoFinder.SearchServerResult();
				r.WorldName = Str(s, "world");
				r.HostName = Str(s, "name");
				r.ServerAddress = System.Net.IPAddress.Parse(RoomDirectory.AliasFor(id));
				r.ServerPort = RoomDirectory.Port;
				r.NumberOfPlayers = Int(s, "players");
				r.MaxPlayers = Int(s, "max");
				r.WorldXSize = (ushort)Int(s, "worldSize");
				r.GameMode = (short)Int(s, "gameMode");
				r.Corruption = Bool(s, "corruption");
				r.HardMode = Bool(s, "hardMode");
				r.Crossplay = true;
				r.LastRecieved = DateTime.Now;
				results.Add(r);
			}
			ServerAutoFinder.SetBrowserResults(results);
		}
		catch (Exception e)
		{
			terraria_log("room list: " + e.Message);
		}
		return Task.CompletedTask;
	}

	private static string Str(JsonElement e, string name) => e.TryGetProperty(name, out JsonElement v) && v.ValueKind == JsonValueKind.String ? v.GetString() : "";

	private static int Int(JsonElement e, string name) => e.TryGetProperty(name, out JsonElement v) && v.ValueKind == JsonValueKind.Number ? v.GetInt32() : 0;

	private static bool Bool(JsonElement e, string name) => e.TryGetProperty(name, out JsonElement v) && v.ValueKind == JsonValueKind.True;

	[JSExport]
	internal static Task SetNetworkOptions(bool proxyFallback)
	{
		RelaySocket.ProxyFallback = proxyFallback;
		return Task.CompletedTask;
	}

	[JSExport]
	internal static Task DebugJoin(string host, int port)
	{
		Terraria.Main.QueueMainThreadAction(() =>
		{
			Netplay.SetRemoteIP(host);
			Netplay.ListenPort = port;
			Terraria.Main.statusText = Lang.menu[8].Value;
			Netplay.StartTcpClient();
			Terraria.Main.menuMode = 10;
		});
		return Task.CompletedTask;
	}

	[JSExport]
	internal static Task DebugHost(string args)
	{
		Netplay.HostToken = "debughost";
		StartRoomServer(args + " -autoshutdown -nettrace -hosttoken debughost -port " + RoomDirectory.Port, "Debug host", "", password: false);
		return Task.CompletedTask;
	}

	[JSExport]
	internal static Task DebugName(string name)
	{
		Terraria.Main.QueueMainThreadAction(() =>
		{
			Terraria.Player player = Terraria.Main.player[Terraria.Main.myPlayer];
			player.name = name;
			// the map and saves need the player's file data
			Terraria.Main.ActivePlayerFileData = new Terraria.IO.PlayerFileData(Terraria.Main.GetPlayerPathFromName(name, false), false)
			{
				Name = name,
				Player = player,
			};
		});
		return Task.CompletedTask;
	}

	[JSExport]
	internal static Task DebugTrace(bool on)
	{
		NetTrace.Enabled = on;
		return Task.CompletedTask;
	}

	[JSExport]
	internal static Task<string> NetState()
	{
		return Task.FromResult($"menu={Terraria.Main.menuMode} netMode={Terraria.Main.netMode} status={Terraria.Main.statusText} gameMenu={Terraria.Main.gameMenu} connected={Netplay.Connection?.Socket?.IsConnected()} state={Netplay.Connection?.State}");
	}

	[JSExport]
	internal static Task StartServer(string json)
	{
		var done = new TaskCompletionSource();
		try
		{
			using JsonDocument doc = JsonDocument.Parse(json);
			JsonElement root = doc.RootElement;
			string args = root.GetProperty("args").GetString();
			RoomHostSocket.RoomName = Str(root, "name");
			RoomHostSocket.WorldName = Str(root, "world");
			RoomHostSocket.HasPassword = Bool(root, "password");
			RoomHostSocket.MaxPlayers = 16;
			string relay = Str(root, "relay");
			if (relay.Length > 0)
			{
				RelaySocket.RelayUrl = relay;
			}

			Thread.CurrentThread.Name = "Main Thread";
			Environment.SetEnvironmentVariable("FNA_PLATFORM_BACKEND", "SDL3");
			AppDomain.CurrentDomain.AssemblyResolve += (sender, a) =>
				new System.Reflection.AssemblyName(a.Name).Name == "ReLogic" ? typeof(WasmHost).Assembly : null;
			Program.LaunchParameters = Utils.ParseArguements(SplitArgs(args));
			NetTrace.Enabled = Program.LaunchParameters.ContainsKey("-nettrace");
			Program.SavePath = SavePath;
			ThreadPool.SetMinThreads(8, 8);
			LanguageManager.Instance.SetLanguage(GameCulture.DefaultCulture);
			Terraria.Main.dedServ = true;
			Terraria.Main main = new Terraria.Main();
			Lang.InitializeLegacyLocalization();
			SocialAPI.Initialize(SocialMode.None);
			LaunchInitializer.LoadParameters(main);
			Program.LoadedEverything = true;
			var thread = new Thread(() =>
			{
				try
				{
					main.DedServ();
					Console.WriteLine("[server] stopped");
					done.TrySetResult();
				}
				catch (Exception e)
				{
					Console.WriteLine("[server] crashed: " + e);
					done.TrySetException(e);
				}
				RoomEvent("{\"type\":\"stopped\"}");
			}, 16 * 1024 * 1024)
			{
				Name = "Server Main Thread",
				IsBackground = true,
			};
			thread.Start();
		}
		catch (Exception e)
		{
			Console.WriteLine("[server] failed to start: " + e);
			RoomEvent("{\"type\":\"error\",\"message\":" + Json.Str(e.Message) + "}");
			done.TrySetException(e);
		}
		return done.Task;
	}

	// Busy-wait loops never reach a GC safepoint in wasm and froze the server: sleep instead.
	public static void YieldWhileWaiting()
	{
		if (OperatingSystem.IsBrowser())
		{
			Thread.Sleep(20);
		}
	}

	public static void RoomEvent(string json)
	{
		terraria_room_event(json);
	}

	private static string[] SplitArgs(string line)
	{
		var list = new List<string>();
		var current = new StringBuilder();
		bool quoted = false;
		bool any = false;
		foreach (char c in line)
		{
			if (c == '"')
			{
				quoted = !quoted;
				any = true;
			}
			else if (char.IsWhiteSpace(c) && !quoted)
			{
				if (any)
				{
					list.Add(current.ToString());
					current.Clear();
					any = false;
				}
			}
			else
			{
				current.Append(c);
				any = true;
			}
		}
		if (any)
		{
			list.Add(current.ToString());
		}
		return list.ToArray();
	}
}
