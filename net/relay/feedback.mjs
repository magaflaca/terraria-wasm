// POST /api/feedback -> Discord webhook embed. The webhook URL stays in the relay config.
import crypto from 'node:crypto';

const KINDS = {
  bug: { title: 'Bug report', color: 0xff6a5a },
  idea: { title: 'Suggestion', color: 0xe8c547 },
};

const DEFAULTS = {
  webhook: '',
  threadId: '',
  perIp: 3,
  perIpMinutes: 10,
  perHour: 60,
  maxMessage: 2000,
  maxBody: 8192,
};

const text = (s, max) => String(s ?? '').replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').trim().slice(0, max);
const line = (s, max) => text(s, max).replace(/\s+/g, ' ');
const quiet = (s) => s.replace(/@(everyone|here)/gi, '@​$1').replace(/```/g, '`​``');

function browserOf(ua) {
  const m = /(Firefox|Edg|OPR|Chrome|Safari)\/(\d+)/.exec(ua);
  const name = { Edg: 'Edge', OPR: 'Opera' }[m?.[1]] || m?.[1] || 'Unknown';
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Other';
  return `${name} ${m?.[2] || ''} on ${os}`.replace('  ', ' ');
}

function readBody(req, max) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > max) {
        reject(new Error('too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export function createFeedback(options, log) {
  const o = { ...DEFAULTS, ...options };
  const byIp = new Map();
  const recent = [];
  const salt = crypto.randomBytes(16);

  const allowed = (ip) => {
    const now = Date.now();
    while (recent.length && now - recent[0] > 3600000) recent.shift();
    const mine = (byIp.get(ip) || []).filter((t) => now - t < o.perIpMinutes * 60000);
    if (mine.length >= o.perIp || recent.length >= o.perHour) return false;
    mine.push(now);
    byIp.set(ip, mine);
    recent.push(now);
    if (byIp.size > 5000) byIp.clear();
    return true;
  };

  const embed = (f, ip, ua) => {
    const kind = KINDS[f.kind] || KINDS.idea;
    const fields = [
      { name: 'Version', value: line(f.version, 40) || '?', inline: true },
      { name: 'Language', value: line(f.lang, 20) || '?', inline: true },
      { name: 'Browser', value: browserOf(ua), inline: true },
    ];
    const contact = line(f.contact, 100);
    if (contact) fields.unshift({ name: 'Contact', value: quiet(contact), inline: false });
    const screen = line(f.screen, 20);
    if (screen) fields.push({ name: 'Screen', value: screen, inline: true });
    const sender = crypto.createHash('sha256').update(salt).update(ip).digest('hex').slice(0, 8);
    return {
      title: kind.title,
      color: kind.color,
      description: quiet(text(f.message, o.maxMessage)),
      fields,
      footer: { text: `terraria-wasm  |  sender ${sender}` },
      timestamp: new Date().toISOString(),
    };
  };

  return async function handle(req, res, ip, headers) {
    const reply = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
      res.end(JSON.stringify(body));
    };
    if (!o.webhook) return reply(503, { error: 'disabled' });
    let f;
    try {
      f = JSON.parse(await readBody(req, o.maxBody));
    } catch {
      return reply(400, { error: 'bad request' });
    }
    if (f.website) return reply(200, { ok: true });
    const message = text(f.message, o.maxMessage);
    if (message.length < 10) return reply(400, { error: 'too short' });
    if (!allowed(ip)) return reply(429, { error: 'too many' });
    try {
      const r = await fetch(o.webhook + (o.threadId ? `?thread_id=${encodeURIComponent(o.threadId)}` : ''), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'terraria-wasm', allowed_mentions: { parse: [] }, embeds: [embed(f, ip, String(req.headers['user-agent'] || ''))] }),
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) throw new Error(`discord HTTP ${r.status}`);
      reply(200, { ok: true });
    } catch (e) {
      log('feedback:', e.message);
      reply(502, { error: 'unavailable' });
    }
  };
}
