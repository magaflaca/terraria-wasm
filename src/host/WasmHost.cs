using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.JavaScript;
using System.Threading;
using System.Threading.Tasks;
using Terraria;
using Terraria.Initializers;
using Terraria.Localization;
using Terraria.Social;

// Browser entry points, called in order: runMain() -> MountStorage() -> Start(width, height).
public static partial class WasmHost
{
	public const string StorageRoot = "/opfs";

	public static string ContentPath => StorageRoot + "/Content";

	public static string SavePath => StorageRoot + "/Terraria";

	private static Terraria.Main game;

	private static long frames;

	private static readonly System.Diagnostics.Stopwatch clock = System.Diagnostics.Stopwatch.StartNew();

	[DllImport("wasmfs")]
	private static extern void terraria_log(string msg);

	// Console output of background threads may not show
	public static void Log(string msg) => terraria_log(msg);

	private static void Step(string what)
	{
		string line = $"[host] {clock.Elapsed.TotalSeconds,7:F2}s {what} (thread {Environment.CurrentManagedThreadId})";
		terraria_log(line);
		try
		{
			File.AppendAllText(SavePath + "/trace.txt", line + Environment.NewLine);
		}
		catch
		{
		}
	}

	[DllImport("wasmfs")]
	private static extern void terraria_request_fullscreen(int on);

	// ignored until the first frame: the saved setting must not request fullscreen without a user gesture
	private static readonly System.Diagnostics.Stopwatch fullscreenClock = System.Diagnostics.Stopwatch.StartNew();
	private static long lastFullscreenRequest = -10000;

	// target of the last request, until the page confirms it
	public static bool? PendingBrowserFullscreen;

	public static void RequestBrowserFullscreen(bool on)
	{
		if (frames == 0) return;
		long now = fullscreenClock.ElapsedMilliseconds;
		if (now - lastFullscreenRequest < 800)
		{
			terraria_log($"fullscreen request {(on ? "on" : "off")} ignored (repeat within {now - lastFullscreenRequest} ms)");
			return;
		}
		lastFullscreenRequest = now;
		PendingBrowserFullscreen = on;
		terraria_log($"fullscreen request {(on ? "on" : "off")}");
		terraria_request_fullscreen(on ? 1 : 0);
	}

	[JSExport]
	internal static Task SetFullscreenState(bool on)
	{
		Terraria.Main.BrowserFullscreen = on;
		PendingBrowserFullscreen = null;
		return Task.CompletedTask;
	}

	private static int pendingWidth;

	private static int pendingHeight;

	[JSExport]
	internal static Task Resize(int width, int height)
	{
		Interlocked.Exchange(ref pendingHeight, height);
		Interlocked.Exchange(ref pendingWidth, width);
		return Task.CompletedTask;
	}

	private static void ApplyPendingResize()
	{
		int width = Interlocked.Exchange(ref pendingWidth, 0);
		int height = pendingHeight;
		if (width <= 0 || height <= 0)
		{
			return;
		}
		Terraria.Main.BrowserViewportWidth = width;
		Terraria.Main.BrowserViewportHeight = height;
		Terraria.Main.maxScreenW = Math.Max(Terraria.Main.maxScreenW, width);
		Terraria.Main.maxScreenH = Math.Max(Terraria.Main.maxScreenH, height);
		if (width != Terraria.Main.screenWidth || height != Terraria.Main.screenHeight)
		{
			Terraria.Main.SetDisplayMode(width, height, fullscreen: false);
		}
	}

	[DllImport("wasmfs")]
	private static extern void terraria_watch_gl();

	[DllImport("audio")]
	private static extern void terraria_audio_pump();

	[DllImport("wasmfs")]
	private static extern int terraria_gl_lost();

	[DllImport("wasmfs")]
	private static extern void terraria_graphics_lost();

	private static bool graphicsLostHandled;

	// Chrome may drop a background tab's WebGL context and FNA cannot rebuild it: save, then reload.
	private static void CheckGraphics()
	{
		if (graphicsLostHandled || terraria_gl_lost() == 0)
		{
			return;
		}
		graphicsLostHandled = true;
		terraria_log("[gl] context lost: saving and reloading");
		try
		{
			if (!Terraria.Main.gameMenu)
			{
				if (Terraria.Main.netMode == 0)
				{
					Terraria.IO.WorldFile.SaveWorld();
				}
				Terraria.Player.SavePlayer(Terraria.Main.ActivePlayerFileData);
			}
			Terraria.Main.SaveSettings();
		}
		catch (Exception e)
		{
			terraria_log("[gl] saving failed: " + e.Message);
		}
		terraria_graphics_lost();
	}

	private static void Heartbeat(Microsoft.Xna.Framework.GameTime time)
	{
		if (frames == 1)
		{
			terraria_watch_gl();
		}
		ApplyPendingResize();
		if (++frames % 600 == 0)
		{
			Console.WriteLine($"[host] frame {frames}, {frames / clock.Elapsed.TotalSeconds:F1} fps avg, menuMode {Terraria.Main.menuMode}");
		}
	}

	[DllImport("wasmfs")]
	private static extern int terraria_mount_opfs(string path);

	[DllImport("wasmfs")]
	private static extern void terraria_open_url(string url);

	[DllImport("wasmfs")]
	private static extern void terraria_open_folder(string path);

	public static void OpenUrl(string url)
	{
		terraria_log("open url " + url);
		terraria_open_url(url);
	}

	[DllImport("wasmfs")]
	private static extern void terraria_exit_to_launcher();

	public static void ExitToLauncher()
	{
		terraria_log("exit to launcher");
		terraria_exit_to_launcher();
	}

	public static void OpenFolder(string path)
	{
		terraria_log("open folder " + path);
		terraria_open_folder(path);
	}

	public static void Main()
	{
		Console.WriteLine("[host] .NET runtime ready");
	}

	[JSExport]
	internal static string Ping()
	{
		return $"pong from thread {Environment.CurrentManagedThreadId}, frames {frames}";
	}

	[JSExport]
	internal static Task<string> InputState()
	{
		float x, y;
		uint buttons = (uint)SDL3.SDL.SDL_GetMouseState(out x, out y);
		var ms = Microsoft.Xna.Framework.Input.Mouse.GetState();
		return Task.FromResult(
			$"sdl=({x:F0},{y:F0}) btn={buttons} focus={SDL3.SDL.SDL_GetMouseFocus() != IntPtr.Zero} kbfocus={SDL3.SDL.SDL_GetKeyboardFocus() != IntPtr.Zero} " +
			$"xna=({ms.X},{ms.Y}) left={ms.LeftButton} game=({Terraria.Main.mouseX},{Terraria.Main.mouseY}) left={Terraria.Main.mouseLeft} " +
			$"active={game?.IsActive} selected={Terraria.FocusHelper.IsSelectedApplication} menu={Terraria.Main.menuMode} frames={frames}");
	}

	[JSExport]
	internal static Task<string> PingAsync()
	{
		return Task.FromResult($"async pong from thread {Environment.CurrentManagedThreadId}, frames {frames}");
	}

	[JSExport]
	internal static Task<string> Probe(int stage)
	{
		var sw = System.Diagnostics.Stopwatch.StartNew();
		switch (stage)
		{
			case 0: P0(); break;
			case 1: P1(); break;
			case 2: P2(); break;
			case 3: P3(); break;
			case 4: P4(); break;
		}
		return Task.FromResult($"stage {stage} ok in {sw.ElapsedMilliseconds} ms on thread {Environment.CurrentManagedThreadId}");
	}

	[System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
	private static void P0() => terraria_log("[probe] native log ok");

	[System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
	private static void P1() => File.AppendAllText(SavePath + "/probe.txt", "x");

	[System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
	private static void P2() { Terraria.Program.SavePath = SavePath; Terraria.Program.LaunchParameters = Utils.ParseArguements(Array.Empty<string>()); }

	[System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
	private static void P3() => LanguageManager.Instance.SetLanguage(GameCulture.DefaultCulture);

	[System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
	private static void P4() => Terraria.Main.BrowserViewportWidth = 1280;

	[JSExport]
	internal static Task MountStorage()
	{
		return Task.Run(() =>
		{
			if (!Directory.Exists(StorageRoot))
			{
				int ret = terraria_mount_opfs(StorageRoot);
				if (ret != 0)
				{
					throw new IOException($"Could not mount OPFS at {StorageRoot} ({ret})");
				}
			}
			Directory.CreateDirectory(SavePath);
			Directory.CreateDirectory(ContentPath);
			if (!Directory.Exists("/Content"))
			{
				Directory.CreateSymbolicLink("/Content", ContentPath);
			}
			Console.WriteLine("[host] storage mounted at " + StorageRoot);
		});
	}

	// Returns a Task so the call runs on the deputy thread, which then stays inside FNA's loop.
	[JSExport]
	internal static Task Start(int width, int height, string culture)
	{
		Step("Start entered");
		try
		{
			Thread.CurrentThread.Name = "Main Thread";
			Environment.SetEnvironmentVariable("FNA_PLATFORM_BACKEND", "SDL3");
			// SavePath must be set before Main's static initializer runs; XNB readers name "ReLogic", compiled into this assembly.
			AppDomain.CurrentDomain.AssemblyResolve += (sender, args) =>
				new System.Reflection.AssemblyName(args.Name).Name == "ReLogic" ? typeof(WasmHost).Assembly : null;
			Terraria.Program.LaunchParameters = Utils.ParseArguements(Array.Empty<string>());
			Terraria.Program.SavePath = SavePath;
			Terraria.Main.BrowserViewportWidth = width;
			Terraria.Main.BrowserViewportHeight = height;
			Terraria.Main.BrowserLanguage = string.IsNullOrEmpty(culture) ? null : culture;
			ThreadPool.SetMinThreads(8, 8);

			Step("start");
			GameCulture startCulture = string.IsNullOrEmpty(culture) ? null : GameCulture.FromName(culture);
			LanguageManager.Instance.SetLanguage(startCulture ?? GameCulture.DefaultCulture);
			Step("language loaded");
			// not disposed: the game keeps running from requestAnimationFrame callbacks on this thread
			game = new Terraria.Main();
			Terraria.Main main = game;
			Step("Main constructed");
			Lang.InitializeLegacyLocalization();
			SocialAPI.Initialize(SocialMode.None);
			LaunchInitializer.LoadParameters(main);
			Step("initialized");
			// Program.StartForceLoad pre-JITs everything; pointless with AOT and it touches System.Diagnostics.Process.
			Terraria.Program.LoadedEverything = true;
			Terraria.Main.OnEngineLoad += () => Console.WriteLine("[host] engine loaded");
			Terraria.Main.OnPostDraw += Heartbeat;
			new Thread(terraria_audio_pump) { Name = "Audio Pump Thread", IsBackground = true }.Start();
			Terraria.Main.OnTickForThirdPartySoftwareOnly += CheckGraphics;
			Console.WriteLine("[host] starting game loop");
			main.Run();
			Console.WriteLine("[host] frame loop registered");
			return Task.CompletedTask;
		}
		catch (Exception e)
		{
			Step("fatal: " + e);
			return Task.FromException(e);
		}
	}
}
