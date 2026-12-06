using System;
using System.Security.Cryptography;

// RijndaelManaged stand-in (.NET has no AES in the browser), byte-identical so saves move to and from desktop.
public sealed class ManagedRijndael : SymmetricAlgorithm
{
	public ManagedRijndael()
	{
		LegalBlockSizesValue = new[] { new KeySizes(128, 128, 0) };
		LegalKeySizesValue = new[] { new KeySizes(128, 256, 64) };
		BlockSizeValue = 128;
		KeySizeValue = 256;
		ModeValue = CipherMode.CBC;
		PaddingValue = PaddingMode.PKCS7;
	}

	public override ICryptoTransform CreateEncryptor(byte[] rgbKey, byte[] rgbIV) => new Transform(rgbKey, rgbIV, encrypt: true, Padding);

	public override ICryptoTransform CreateDecryptor(byte[] rgbKey, byte[] rgbIV) => new Transform(rgbKey, rgbIV, encrypt: false, Padding);

	public override void GenerateIV() => IVValue = RandomNumberGenerator.GetBytes(16);

	public override void GenerateKey() => KeyValue = RandomNumberGenerator.GetBytes(KeySizeValue / 8);

	private sealed class Transform : ICryptoTransform
	{
		private readonly AesBlock _aes;
		private readonly bool _encrypt;
		private readonly PaddingMode _padding;
		private readonly byte[] _chain = new byte[16];
		private byte[] _heldBack; // decrypt + padding: last block is kept until the final call

		public Transform(byte[] key, byte[] iv, bool encrypt, PaddingMode padding)
		{
			if (iv == null || iv.Length < 16)
			{
				throw new CryptographicException("IV must be 16 bytes");
			}
			if (padding != PaddingMode.PKCS7 && padding != PaddingMode.None && padding != PaddingMode.Zeros)
			{
				throw new NotSupportedException("Padding " + padding);
			}
			_aes = new AesBlock(key);
			_encrypt = encrypt;
			_padding = padding;
			Buffer.BlockCopy(iv, 0, _chain, 0, 16);
		}

		public int InputBlockSize => 16;
		public int OutputBlockSize => 16;
		public bool CanTransformMultipleBlocks => true;
		public bool CanReuseTransform => false;

		public int TransformBlock(byte[] input, int inOff, int count, byte[] output, int outOff)
		{
			if (count % 16 != 0)
			{
				throw new CryptographicException("Partial block");
			}
			if (_encrypt)
			{
				for (int i = 0; i < count; i += 16)
				{
					EncryptBlock(input, inOff + i, output, outOff + i);
				}
				return count;
			}
			if (_padding == PaddingMode.None)
			{
				for (int i = 0; i < count; i += 16)
				{
					DecryptBlock(input, inOff + i, output, outOff + i);
				}
				return count;
			}
			// the last block may hold the padding
			int written = 0;
			if (_heldBack != null)
			{
				DecryptBlock(_heldBack, 0, output, outOff);
				written = 16;
			}
			for (int i = 0; i < count - 16; i += 16)
			{
				DecryptBlock(input, inOff + i, output, outOff + written);
				written += 16;
			}
			_heldBack ??= new byte[16];
			Buffer.BlockCopy(input, inOff + count - 16, _heldBack, 0, 16);
			return written;
		}

		public byte[] TransformFinalBlock(byte[] input, int inOff, int count)
		{
			if (_encrypt)
			{
				int padLen = _padding switch
				{
					PaddingMode.PKCS7 => 16 - count % 16,
					PaddingMode.Zeros => count % 16 == 0 ? 0 : 16 - count % 16,
					_ => 0,
				};
				if (_padding == PaddingMode.None && count % 16 != 0)
				{
					throw new CryptographicException("Partial block");
				}
				byte[] plain = new byte[count + padLen];
				Buffer.BlockCopy(input, inOff, plain, 0, count);
				if (_padding == PaddingMode.PKCS7)
				{
					for (int i = count; i < plain.Length; i++)
					{
						plain[i] = (byte)padLen;
					}
				}
				byte[] result = new byte[plain.Length];
				TransformBlock(plain, 0, plain.Length, result, 0);
				return result;
			}

			if (count % 16 != 0)
			{
				throw new CryptographicException("Partial block");
			}
			if (_padding == PaddingMode.None)
			{
				byte[] raw = new byte[count];
				TransformBlock(input, inOff, count, raw, 0);
				return raw;
			}
			byte[] all = new byte[(_heldBack != null ? 16 : 0) + count];
			int n = 0;
			if (_heldBack != null)
			{
				DecryptBlock(_heldBack, 0, all, 0);
				n = 16;
				_heldBack = null;
			}
			for (int i = 0; i < count; i += 16)
			{
				DecryptBlock(input, inOff + i, all, n);
				n += 16;
			}
			if (_padding == PaddingMode.Zeros || n == 0)
			{
				return all;
			}
			int pad = all[n - 1];
			if (pad < 1 || pad > 16)
			{
				throw new CryptographicException("Padding is invalid and cannot be removed.");
			}
			for (int i = n - pad; i < n; i++)
			{
				if (all[i] != pad)
				{
					throw new CryptographicException("Padding is invalid and cannot be removed.");
				}
			}
			byte[] trimmed = new byte[n - pad];
			Buffer.BlockCopy(all, 0, trimmed, 0, trimmed.Length);
			return trimmed;
		}

		private void EncryptBlock(byte[] input, int inOff, byte[] output, int outOff)
		{
			Span<byte> block = stackalloc byte[16];
			for (int i = 0; i < 16; i++)
			{
				block[i] = (byte)(input[inOff + i] ^ _chain[i]);
			}
			_aes.Encrypt(block);
			for (int i = 0; i < 16; i++)
			{
				_chain[i] = block[i];
				output[outOff + i] = block[i];
			}
		}

		private void DecryptBlock(byte[] input, int inOff, byte[] output, int outOff)
		{
			Span<byte> cipher = stackalloc byte[16];
			Span<byte> block = stackalloc byte[16];
			for (int i = 0; i < 16; i++)
			{
				cipher[i] = input[inOff + i];
				block[i] = cipher[i];
			}
			_aes.Decrypt(block);
			for (int i = 0; i < 16; i++)
			{
				output[outOff + i] = (byte)(block[i] ^ _chain[i]);
				_chain[i] = cipher[i];
			}
		}

		public void Dispose()
		{
		}
	}

	private sealed class AesBlock
	{
		private static readonly byte[] SBox = new byte[256];
		private static readonly byte[] InvSBox = new byte[256];

		private readonly byte[] _roundKeys;
		private readonly int _rounds;

		static AesBlock()
		{
			byte p = 1, q = 1;
			do
			{
				p = (byte)(p ^ (p << 1) ^ ((p & 0x80) != 0 ? 0x1B : 0));
				q ^= (byte)(q << 1);
				q ^= (byte)(q << 2);
				q ^= (byte)(q << 4);
				if ((q & 0x80) != 0)
				{
					q ^= 0x09;
				}
				byte x = (byte)(q ^ Rotl(q, 1) ^ Rotl(q, 2) ^ Rotl(q, 3) ^ Rotl(q, 4) ^ 0x63);
				SBox[p] = x;
			}
			while (p != 1);
			SBox[0] = 0x63;
			for (int i = 0; i < 256; i++)
			{
				InvSBox[SBox[i]] = (byte)i;
			}
		}

		private static byte Rotl(byte v, int s) => (byte)((v << s) | (v >> (8 - s)));

		public AesBlock(byte[] key)
		{
			int nk = key.Length / 4;
			if (key.Length != 16 && key.Length != 24 && key.Length != 32)
			{
				throw new CryptographicException("Invalid AES key size " + key.Length);
			}
			_rounds = nk + 6;
			int total = 16 * (_rounds + 1);
			_roundKeys = new byte[total];
			Buffer.BlockCopy(key, 0, _roundKeys, 0, key.Length);
			byte rcon = 1;
			Span<byte> t = stackalloc byte[4];
			for (int i = key.Length; i < total; i += 4)
			{
				for (int j = 0; j < 4; j++)
				{
					t[j] = _roundKeys[i - 4 + j];
				}
				if (i / 4 % nk == 0)
				{
					byte tmp = t[0];
					t[0] = (byte)(SBox[t[1]] ^ rcon);
					t[1] = SBox[t[2]];
					t[2] = SBox[t[3]];
					t[3] = SBox[tmp];
					rcon = Xtime(rcon);
				}
				else if (nk > 6 && i / 4 % nk == 4)
				{
					for (int j = 0; j < 4; j++)
					{
						t[j] = SBox[t[j]];
					}
				}
				for (int j = 0; j < 4; j++)
				{
					_roundKeys[i + j] = (byte)(_roundKeys[i - key.Length + j] ^ t[j]);
				}
			}
		}

		private static byte Xtime(byte b) => (byte)((b << 1) ^ ((b & 0x80) != 0 ? 0x1B : 0));

		private static byte Mul(byte a, byte b)
		{
			byte r = 0;
			while (b != 0)
			{
				if ((b & 1) != 0)
				{
					r ^= a;
				}
				a = Xtime(a);
				b >>= 1;
			}
			return r;
		}

		private void AddRoundKey(Span<byte> s, int round)
		{
			int o = round * 16;
			for (int i = 0; i < 16; i++)
			{
				s[i] ^= _roundKeys[o + i];
			}
		}

		public void Encrypt(Span<byte> s)
		{
			AddRoundKey(s, 0);
			for (int round = 1; round <= _rounds; round++)
			{
				for (int i = 0; i < 16; i++)
				{
					s[i] = SBox[s[i]];
				}
				ShiftRows(s);
				if (round != _rounds)
				{
					MixColumns(s);
				}
				AddRoundKey(s, round);
			}
		}

		public void Decrypt(Span<byte> s)
		{
			AddRoundKey(s, _rounds);
			for (int round = _rounds - 1; round >= 0; round--)
			{
				InvShiftRows(s);
				for (int i = 0; i < 16; i++)
				{
					s[i] = InvSBox[s[i]];
				}
				AddRoundKey(s, round);
				if (round != 0)
				{
					InvMixColumns(s);
				}
			}
		}

		// State is column-major: s[row + 4*col].
		private static void ShiftRows(Span<byte> s)
		{
			byte t = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = t;
			t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
			t = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = s[3]; s[3] = t;
		}

		private static void InvShiftRows(Span<byte> s)
		{
			byte t = s[13]; s[13] = s[9]; s[9] = s[5]; s[5] = s[1]; s[1] = t;
			t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
			t = s[3]; s[3] = s[7]; s[7] = s[11]; s[11] = s[15]; s[15] = t;
		}

		private static void MixColumns(Span<byte> s)
		{
			for (int c = 0; c < 16; c += 4)
			{
				byte a0 = s[c], a1 = s[c + 1], a2 = s[c + 2], a3 = s[c + 3];
				s[c] = (byte)(Xtime(a0) ^ Xtime(a1) ^ a1 ^ a2 ^ a3);
				s[c + 1] = (byte)(a0 ^ Xtime(a1) ^ Xtime(a2) ^ a2 ^ a3);
				s[c + 2] = (byte)(a0 ^ a1 ^ Xtime(a2) ^ Xtime(a3) ^ a3);
				s[c + 3] = (byte)(Xtime(a0) ^ a0 ^ a1 ^ a2 ^ Xtime(a3));
			}
		}

		private static void InvMixColumns(Span<byte> s)
		{
			for (int c = 0; c < 16; c += 4)
			{
				byte a0 = s[c], a1 = s[c + 1], a2 = s[c + 2], a3 = s[c + 3];
				s[c] = (byte)(Mul(a0, 14) ^ Mul(a1, 11) ^ Mul(a2, 13) ^ Mul(a3, 9));
				s[c + 1] = (byte)(Mul(a0, 9) ^ Mul(a1, 14) ^ Mul(a2, 11) ^ Mul(a3, 13));
				s[c + 2] = (byte)(Mul(a0, 13) ^ Mul(a1, 9) ^ Mul(a2, 14) ^ Mul(a3, 11));
				s[c + 3] = (byte)(Mul(a0, 11) ^ Mul(a1, 13) ^ Mul(a2, 9) ^ Mul(a3, 14));
			}
		}
	}
}
