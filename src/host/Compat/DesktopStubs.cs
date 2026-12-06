// Compile-only stand-ins for desktop UI types on Windows-only paths; they throw if ever reached.
using System;
using System.Drawing;

namespace System.Windows.Forms
{
	public enum FormBorderStyle { None, FixedSingle, Fixed3D, FixedDialog, Sizable, FixedToolWindow, SizableToolWindow }

	public enum FormWindowState { Normal, Minimized, Maximized }

	public class Form
	{
		private static Exception Unsupported() => new PlatformNotSupportedException("WinForms is not available in the browser build");

		public static Form ActiveForm => null;
		public Point Location { get => throw Unsupported(); set => throw Unsupported(); }
		public FormBorderStyle FormBorderStyle { get => throw Unsupported(); set => throw Unsupported(); }
		public FormWindowState WindowState { get => throw Unsupported(); set => throw Unsupported(); }
		public Size MinimumSize { get => throw Unsupported(); set => throw Unsupported(); }
		public Size ClientSize { get => throw Unsupported(); set => throw Unsupported(); }
		public Rectangle Bounds => throw Unsupported();
		public int Width { get => throw Unsupported(); set => throw Unsupported(); }
		public int Height { get => throw Unsupported(); set => throw Unsupported(); }
		public void BringToFront() => throw Unsupported();
		public void SendToBack() => throw Unsupported();
	}

	public class Screen
	{
		public static Screen FromPoint(Point point) => throw new PlatformNotSupportedException();
		public static Screen[] AllScreens => Array.Empty<Screen>();
		public Rectangle Bounds => throw new PlatformNotSupportedException();
		public string DeviceName => throw new PlatformNotSupportedException();
		public Rectangle WorkingArea => throw new PlatformNotSupportedException();
	}

	public static class Application
	{
		public static event EventHandler ApplicationExit;
	}
}

namespace System.Windows.Threading
{
	public class Dispatcher
	{
		public static Dispatcher CurrentDispatcher => new Dispatcher();

		public void BeginInvoke(Action action) => throw new PlatformNotSupportedException();
	}
}

namespace System.Drawing.Imaging
{
	public sealed class ImageFormat
	{
		public static ImageFormat Png { get; } = new ImageFormat();

		public static ImageFormat Jpeg { get; } = new ImageFormat();
	}

	public enum ImageLockMode { ReadOnly = 1, WriteOnly = 2, ReadWrite = 3 }

	public enum PixelFormat { Format32bppArgb = 2498570, Format32bppPArgb = 925707 }

	public sealed class BitmapData
	{
		public IntPtr Scan0 { get; set; }
	}
}

namespace System.Drawing
{
	using System.Drawing.Imaging;

	public sealed class Bitmap : IDisposable
	{
		public Bitmap(int width, int height) => throw new PlatformNotSupportedException("GDI+ is not available in the browser build");

		public BitmapData LockBits(Rectangle rect, ImageLockMode flags, PixelFormat format) => throw new PlatformNotSupportedException();

		public void UnlockBits(BitmapData data) => throw new PlatformNotSupportedException();

		public void Save(string filename, ImageFormat format) => throw new PlatformNotSupportedException();

		public void Dispose()
		{
		}
	}
}
