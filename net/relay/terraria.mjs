// Packet: [u16 length (including itself)][u8 message id][payload].

export function isHello(d) {
  if (d.length < 12 || d[2] !== 1) return false;
  const len = d.readUInt16LE(0);
  if (len > d.length) return false;
  const text = d.subarray(4, 4 + d[3]).toString('latin1');
  return /^Terraria\d{2,4}$/.test(text);
}

// Kick, SetUserSlot, StatusText (multi-version proxies), RequestPassword, chat NetModule
export function isServerReply(d) {
  return d.length >= 3 && [2, 3, 9, 37, 82].includes(d[2]) && d.readUInt16LE(0) >= 3;
}

export function kickReason(d) {
  if (d.length < 4 || d[2] !== 2) return null;
  const end = Math.min(d.length, d.readUInt16LE(0));
  // NetworkText: mode byte + 7-bit length + UTF-8 text; the readable part is enough
  return d.subarray(3, end).toString('utf8').replace(/[\x00-\x1f]/g, ' ').trim();
}

export function isFullKick(d, patterns) {
  const reason = kickReason(d);
  return reason !== null && patterns.some((p) => p.test(reason));
}

// Refusals for connection limits (vanilla, TShock, plugins; English and Spanish). config.proxies.fullPatterns overrides.
export const DEFAULT_FULL_PATTERNS = [
  'server is full', 'full', 'lleno', 'too many', 'demasiad', 'limit', 'l[ií]mite', 'max(imum)? (number of )?(players|connections|clients)',
  'same ip', 'misma ip', 'already connected from', 'ya (est[aá]s )?conectado',
];
