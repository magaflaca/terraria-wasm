using System;
using System.Collections.Generic;
using System.IO;

// Content/.files.txt from the launcher: listing OPFS with Directory.GetFiles takes ~35 s, this is instant.
public static class ContentIndex
{
	public const string FileName = ".files.txt";

	private static string[] cachedLines;

	private static string cachedRoot;

	public static bool TryGetFiles(string root, string extension, out string[] files)
	{
		files = null;
		if (!OperatingSystem.IsBrowser())
		{
			return false;
		}
		string trimmedRoot = root.TrimEnd('/', '\\');
		string indexPath = trimmedRoot + "/" + FileName;
		string[] lines;
		lock (typeof(ContentIndex))
		{
			if (cachedRoot != trimmedRoot)
			{
				if (!File.Exists(indexPath))
				{
					return false;
				}
				cachedLines = File.ReadAllLines(indexPath);
				cachedRoot = trimmedRoot;
			}
			lines = cachedLines;
		}
		List<string> result = new List<string>(lines.Length);
		foreach (string line in lines)
		{
			if (line.Length == 0 || line[0] == '.')
			{
				continue;
			}
			if (extension == null || line.EndsWith(extension, StringComparison.OrdinalIgnoreCase))
			{
				result.Add(trimmedRoot + "/" + line);
			}
		}
		files = result.ToArray();
		return true;
	}
}
