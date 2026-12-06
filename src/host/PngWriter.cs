using System;
using System.IO;
using System.IO.Compression;

public static class PngWriter
{
	private static readonly uint[] CrcTable = BuildCrcTable();

	public static void Write(Stream output, int width, int height, byte[] rgba)
	{
		if ((long)width * height * 4 > rgba.Length)
		{
			throw new IndexOutOfRangeException();
		}
		output.Write(new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A });

		byte[] ihdr = new byte[13];
		WriteBigEndian(ihdr, 0, (uint)width);
		WriteBigEndian(ihdr, 4, (uint)height);
		ihdr[8] = 8;  // bit depth
		ihdr[9] = 6;  // colour type: RGBA
		WriteChunk(output, "IHDR", ihdr);

		using (MemoryStream compressed = new MemoryStream())
		{
			using (ZLibStream z = new ZLibStream(compressed, CompressionLevel.Fastest, leaveOpen: true))
			{
				int stride = width * 4;
				for (int y = 0; y < height; y++)
				{
					z.WriteByte(0); // filter: none
					z.Write(rgba, y * stride, stride);
				}
			}
			WriteChunk(output, "IDAT", compressed.ToArray());
		}
		WriteChunk(output, "IEND", Array.Empty<byte>());
	}

	public static void Save(string path, int width, int height, byte[] rgba)
	{
		using FileStream fs = File.Create(path);
		Write(fs, width, height, rgba);
	}

	private static void WriteChunk(Stream output, string type, byte[] data)
	{
		byte[] header = new byte[8];
		WriteBigEndian(header, 0, (uint)data.Length);
		for (int i = 0; i < 4; i++)
		{
			header[4 + i] = (byte)type[i];
		}
		output.Write(header, 0, 8);
		output.Write(data, 0, data.Length);
		uint crc = 0xFFFFFFFFu;
		crc = UpdateCrc(crc, header, 4, 4);
		crc = UpdateCrc(crc, data, 0, data.Length);
		byte[] crcBytes = new byte[4];
		WriteBigEndian(crcBytes, 0, crc ^ 0xFFFFFFFFu);
		output.Write(crcBytes, 0, 4);
	}

	private static void WriteBigEndian(byte[] buffer, int offset, uint value)
	{
		buffer[offset] = (byte)(value >> 24);
		buffer[offset + 1] = (byte)(value >> 16);
		buffer[offset + 2] = (byte)(value >> 8);
		buffer[offset + 3] = (byte)value;
	}

	private static uint UpdateCrc(uint crc, byte[] data, int offset, int count)
	{
		for (int i = offset; i < offset + count; i++)
		{
			crc = CrcTable[(crc ^ data[i]) & 0xFF] ^ (crc >> 8);
		}
		return crc;
	}

	private static uint[] BuildCrcTable()
	{
		uint[] table = new uint[256];
		for (uint n = 0; n < 256; n++)
		{
			uint c = n;
			for (int k = 0; k < 8; k++)
			{
				c = (c & 1) != 0 ? 0xEDB88320u ^ (c >> 1) : c >> 1;
			}
			table[n] = c;
		}
		return table;
	}
}
