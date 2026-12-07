// Launcher backdrop, drawn at W x H and scaled up with nearest-neighbour filtering.
import { drawText, textWidth } from './pixelfont.js';

const W = 320;
const H = 180;
const TILE = 4;
const DAY_LENGTH = 150; // seconds per full day/night cycle

function sprite(rows, palette) {
  return { w: rows[0].length, h: rows.length, rows, palette };
}

function drawSprite(ctx, s, x, y, { flip = false, palette = null, scaleY = 1 } = {}) {
  const pal = palette || s.palette;
  const h = Math.max(1, Math.round(s.h * scaleY));
  for (let r = 0; r < h; r++) {
    const row = s.rows[Math.min(s.h - 1, Math.floor(r / scaleY))];
    for (let c = 0; c < s.w; c++) {
      const k = row[flip ? s.w - 1 - c : c];
      if (k === '.' || !pal[k]) continue;
      ctx.fillStyle = pal[k];
      ctx.fillRect(Math.round(x) + c, Math.round(y) + r + (s.h - h), 1, 1);
    }
  }
}

const SLIME = sprite([
  '...oooo...',
  '..oBBBBo..',
  '.oBhBBBBo.',
  'oBhBBBBBBo',
  'oBBeBBeBBo',
  'oBBBBBBBBo',
  'oBBBBBBBBo',
  '.oooooooo.',
], { o: '#1d4a1f', B: '#5fbf4a', h: '#b8f0a0', e: '#10240f' });
const SLIME_BLUE = { o: '#1b2f63', B: '#4f86e0', h: '#b9d4ff', e: '#0b1430' };
const SLIME_PINK = { o: '#5e1f45', B: '#e86fae', h: '#ffd0ea', e: '#2c0a1d' };

const KEEPER = sprite([
  '...ssss...',
  '..ssssss..',
  '..sesses..',
  '..ssssss..',
  '..mmmmmm..',
  '...ssss...',
  '.bbbbbbbb.',
  'sbwwwwwwbs',
  'sbwwwwwwbs',
  '.bwwwwwwb.',
  '.bwwwwwwb.',
  '..pp..pp..',
  '..pp..pp..',
  '..kk..kk..',
], { s: '#e9b48a', e: '#2a1a12', m: '#7a4a24', b: '#8a4b2a', w: '#efe6d2', p: '#4a3326', k: '#24160f' });

const MUG = sprite([
  '.fff.',
  'fffff.',
  'wmmmwh',
  'wmmmw.h',
  'wmmmwh',
  'wwwww.',
], { f: '#fffbe6', w: '#9a6234', m: '#e8a52c', h: '#9a6234' });

const BETSY = [
  sprite([
    '..........ww...........',
    '........wwwww..........',
    '......wwwwwww..........',
    '....wwwwwwwww....rr....',
    '..ooooooooooooooorryy..',
    'ttoooooooooooooooooy...',
    't...oo....oo...........',
  ], { o: '#d9632b', w: '#8e2f1d', r: '#f0a35a', y: '#ffd76a', t: '#d9632b' }),
  sprite([
    '.......................',
    '.......................',
    '.................rr....',
    '..ooooooooooooooorryy..',
    'ttoooowwwwwwwooooooy...',
    't...oowwwwwwwwo........',
    '......wwwwwww..........',
  ], { o: '#d9632b', w: '#8e2f1d', r: '#f0a35a', y: '#ffd76a', t: '#d9632b' }),
];

const MINER = [
  sprite([
    '..hhh...',
    '.hhhhh..',
    '.sese...',
    '.ssss.ii',
    '.bbbb.i.',
    'sbbbbs..',
    '.pppp...',
    '.k..k...',
  ], { h: '#c9a227', s: '#e9b48a', e: '#2a1a12', b: '#3f6fb0', p: '#5a3a24', k: '#24160f', i: '#9aa4b1' }),
  sprite([
    '..hhh...',
    '.hhhhh..',
    '.sese...',
    '.ssss...',
    '.bbbbiii',
    'sbbbbs..',
    '.pppp...',
    '.k..k...',
  ], { h: '#c9a227', s: '#e9b48a', e: '#2a1a12', b: '#3f6fb0', p: '#5a3a24', k: '#24160f', i: '#9aa4b1' }),
];

function mulberry32(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(c1, c2, t) {
  const a = hexToRgb(c1);
  const b = hexToRgb(c2);
  return `rgb(${Math.round(lerp(a[0], b[0], t))},${Math.round(lerp(a[1], b[1], t))},${Math.round(lerp(a[2], b[2], t))})`;
}

function smoothstep(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function mixRGB(a, b, t) {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

function css(c, alpha = 1) {
  return `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${alpha})`;
}

const C = (h) => hexToRgb(h);

// phase 0 = sunrise, 0.5 = sunset; darkness 0 (day) .. 1 (night), continuous across the wrap.
export function darknessAt(phase) {
  const dusk = smoothstep(0.43, 0.56, phase);
  if (phase < 0.5) return Math.max(1 - smoothstep(-0.06, 0.07, phase), dusk);
  return Math.min(dusk, 1 - smoothstep(0.93, 1.06, phase));
}

function twilightAt(phase) {
  const d = Math.min(Math.abs(phase - 0.5), phase, 1 - phase);
  return Math.exp(-((d / 0.06) ** 2));
}

function skyColors(phase) {
  const dark = darknessAt(phase);
  const glow = twilightAt(phase);
  let top = mixRGB(C('#3f86d8'), C('#060a22'), dark);
  let bottom = mixRGB(C('#a6d6f7'), C('#18204c'), dark);
  top = mixRGB(top, C('#3b3478'), glow * 0.55);
  bottom = mixRGB(bottom, C('#f2894a'), glow * 0.75);
  return [css(top), css(bottom)];
}

export class Scene {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    canvas.width = W;
    canvas.height = H;
    this.rand = mulberry32(1207665503);
    this.t0 = performance.now();
    this.time = 0;
    this.running = false;
    this.party = false;
    this.popped = 0;
    this.particles = [];
    this.bubble = null;
    this.phase = 0.12;
    this.dragging = false;
    this.onEvent = () => {};
    this.onBubble = () => {};
    this.buildWorld();
    canvas.addEventListener('pointerdown', (e) => this.click(e));
    window.addEventListener('pointermove', (e) => this.drag(e));
    window.addEventListener('pointerup', () => this.endDrag());
  }

  buildWorld() {
    const r = this.rand;
    this.cols = W / TILE;
    this.ground = [];
    let h = 9;
    for (let i = 0; i < this.cols; i++) {
      if (i > 0 && r() < 0.35) h += r() < 0.5 ? -1 : 1;
      h = Math.max(7, Math.min(12, h));
      this.ground.push(h);
    }
    this.tavernCol = 62;
    for (let i = this.tavernCol - 2; i < this.tavernCol + 14; i++) this.ground[i] = 9;
    this.tiles = [];
    for (let i = 0; i < this.cols; i++) {
      const col = [];
      for (let j = 0; j < this.ground[i]; j++) {
        const fromTop = this.ground[i] - 1 - j;
        let kind = fromTop === 0 ? 'grass' : fromTop < 4 ? 'dirt' : 'stone';
        if (kind === 'stone' && r() < 0.08) kind = r() < 0.5 ? 'copper' : 'gold';
        col.push({ kind, shade: r() });
      }
      this.tiles.push(col);
    }
    this.trees = [6, 17, 31, 40, 52].map((c) => ({ col: c, height: 6 + Math.floor(r() * 6) }));
    this.hills = [0, 1].map((layer) => {
      const pts = [];
      let y = 0;
      for (let i = 0; i < 160; i++) {
        y += (r() - 0.5) * (layer ? 2.4 : 1.6);
        y *= 0.96;
        pts.push(y);
      }
      return pts;
    });
    this.stars = Array.from({ length: 70 }, () => ({ x: r() * W, y: r() * H * 0.6, p: r() * 6.28, s: r() < 0.15 ? 2 : 1 }));
    this.clouds = Array.from({ length: 5 }, () => ({ x: r() * W, y: 10 + r() * 50, w: 18 + r() * 30, v: 2 + r() * 4 }));
    this.slimes = Array.from({ length: 3 }, (_, i) => this.newSlime(i));
    this.fireflies = Array.from({ length: 14 }, () => ({ x: r() * W, y: 90 + r() * 50, p: r() * 6.28 }));
    this.betsy = null;
    this.nextBetsy = 12;
    this.shooting = null;
    this.keeper = { col: this.tavernCol + 12 };
  }

  newSlime(i = 0) {
    const r = this.rand;
    const palettes = [null, SLIME_BLUE, SLIME_PINK];
    return {
      x: 20 + r() * 260,
      dir: r() < 0.5 ? -1 : 1,
      hopT: r() * 2,
      y: 0,
      vy: 0,
      palette: r() < 0.08 ? SLIME_PINK : palettes[i % 2],
      alive: true,
      respawn: 0,
    };
  }

  groundY(x) {
    const c = Math.max(0, Math.min(this.cols - 1, Math.floor(x / TILE)));
    return H - this.ground[c] * TILE;
  }

  start() {
    if (this.running) return;
    this.running = true;
    const loop = (now) => {
      if (!this.running) return;
      const t = (now - this.t0) / 1000;
      const dt = Math.min(0.05, t - this.time);
      this.time = t;
      this.update(dt);
      this.draw();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
  }

  say(text, seconds = 4) {
    this.bubble = { text, until: this.time + seconds };
  }

  update(dt) {
    const r = this.rand;
    if (!this.dragging) this.phase = (this.phase + dt / DAY_LENGTH) % 1;
    for (const c of this.clouds) {
      c.x += c.v * dt;
      if (c.x > W + 40) c.x = -c.w - 10;
    }
    for (const s of this.slimes) {
      if (!s.alive) {
        s.respawn -= dt;
        if (s.respawn <= 0) Object.assign(s, this.newSlime(Math.floor(r() * 3)), { x: r() < 0.5 ? -10 : W + 2 });
        continue;
      }
      s.hopT -= dt;
      if (s.y === 0 && s.hopT <= 0) {
        s.vy = this.party ? 95 : 55 + r() * 25;
        s.hopT = 0.8 + r() * 1.6;
        if (r() < 0.2) s.dir = -s.dir;
      }
      if (s.y > 0 || s.vy > 0) {
        s.vy -= 220 * dt;
        s.y += s.vy * dt;
        s.x += s.dir * 22 * dt;
        if (s.y <= 0) {
          s.y = 0;
          s.vy = 0;
          s.land = this.time;
        }
      }
      if (s.x < -12) s.x = W + 2;
      if (s.x > W + 12) s.x = -10;
    }
    this.nextBetsy -= dt;
    if (!this.betsy && this.nextBetsy <= 0) {
      this.betsy = { x: -30, y: 18 + r() * 40, v: 38 + r() * 20, dropped: false };
    }
    if (this.betsy) {
      this.betsy.x += this.betsy.v * dt;
      if (this.betsy.x > W + 30) {
        this.betsy = null;
        this.nextBetsy = 25 + r() * 30;
      }
    }
    const night = this.nightAmount();
    if (!this.shooting && night > 0.6 && r() < dt * 0.15) {
      this.shooting = { x: 40 + r() * 200, y: 5 + r() * 30, life: 1 };
    }
    if (this.shooting) {
      this.shooting.x += 140 * dt;
      this.shooting.y += 50 * dt;
      this.shooting.life -= dt * 1.4;
      if (this.shooting.life <= 0) this.shooting = null;
    }
    for (const p of this.particles) {
      p.vy += (p.g ?? 120) * dt;
      if (p.drag) p.vy = Math.min(p.vy, p.drag);
      p.x += (p.vx + (p.sway ? Math.sin(this.time * 5 + p.sway) * 10 : 0)) * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.lands && p.vy > 0 && p.y >= this.groundY(p.x) - 1) p.life = 0;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    if (this.party && r() < dt * 30) {
      const colors = ['#ff5a7a', '#ffd34a', '#5ad1ff', '#8aff7a', '#c98aff'];
      this.particles.push({ x: r() * W, y: -2, vx: (r() - 0.5) * 20, vy: 10 + r() * 20, g: 15, life: 6, c: colors[Math.floor(r() * colors.length)] });
    }
    if (this.bubble && this.time > this.bubble.until) this.bubble = null;
  }

  nightAmount() {
    return darknessAt(this.phase);
  }

  orbit() {
    const sun = this.phase < 0.5;
    const u = sun ? this.phase / 0.5 : (this.phase - 0.5) / 0.5;
    return { sun, x: -12 + u * (W + 24), y: 104 - Math.sin(u * Math.PI) * 86 };
  }

  celestial() {
    const o = this.orbit();
    if (this.dragging) return { sun: this.dragSun, x: this.held.x, y: this.held.y };
    if (this.released) {
      const k = Math.min(1, (this.time - this.released.t) / 0.9);
      const e = 1 - (1 - k) ** 3;
      if (k >= 1) this.released = null;
      else return { sun: o.sun, x: lerp(this.released.x, o.x, e), y: lerp(this.released.y, o.y, e) };
    }
    return o;
  }

  drag(e) {
    const [x, y] = this.toScene(e);
    if (!this.dragging) {
      const b = this.celestial();
      this.canvas.style.cursor = Math.hypot(x - b.x, y - b.y) < 10 ? 'var(--cursor-grab)' : '';
      return;
    }
    this.held = { x: Math.max(0, Math.min(W, x)), y: Math.max(0, Math.min(H - 20, y)) };
    const u = Math.max(0.002, Math.min(0.998, (this.held.x + 12) / (W + 24)));
    this.phase = this.dragSun ? u * 0.5 : 0.5 + u * 0.5;
  }

  endDrag() {
    if (!this.dragging) return;
    this.onEvent(this.dragSun ? 'sun' : 'moon');
    this.released = { x: this.held.x, y: this.held.y, t: this.time };
    this.dragging = false;
    this.canvas.style.cursor = '';
  }

  toScreen(x, y) {
    const rect = this.canvas.getBoundingClientRect();
    const scale = Math.max(rect.width / W, rect.height / H);
    const ox = (rect.width - W * scale) / 2;
    const oy = (rect.height - H * scale) / 2;
    return [rect.left + ox + x * scale, rect.top + oy + y * scale, scale];
  }

  burst(x, y, color, n = 14) {
    const r = this.rand;
    for (let i = 0; i < n; i++) {
      this.particles.push({ x, y, vx: (r() - 0.5) * 90, vy: -30 - r() * 60, life: 0.6 + r() * 0.6, c: color });
    }
  }

  toScene(e) {
    const rect = this.canvas.getBoundingClientRect();
    // the canvas uses object-fit: cover
    const scale = Math.max(rect.width / W, rect.height / H);
    const ox = (rect.width - W * scale) / 2;
    const oy = (rect.height - H * scale) / 2;
    return [(e.clientX - rect.left - ox) / scale, (e.clientY - rect.top - oy) / scale];
  }

  click(e) {
    const [x, y] = this.toScene(e);
    const body = this.celestial();
    if (Math.hypot(x - body.x, y - body.y) < 10) {
      this.dragging = true;
      this.dragSun = body.sun;
      this.held = { x: body.x, y: body.y };
      this.released = null;
      this.canvas.style.cursor = 'var(--cursor-grab)';
      return;
    }
    for (const s of this.slimes) {
      if (!s.alive) continue;
      const sy = this.groundY(s.x + 5) - SLIME.h - s.y;
      if (x >= s.x - 2 && x <= s.x + SLIME.w + 2 && y >= sy - 2 && y <= sy + SLIME.h + 2) {
        s.alive = false;
        s.respawn = 2 + this.rand() * 3;
        this.popped++;
        this.burst(s.x + 5, sy + 4, (s.palette || SLIME.palette).B, 18);
        this.onEvent('slime', this.popped);
        return;
      }
    }
    const kx = this.keeper.col * TILE;
    const ky = this.groundY(kx) - KEEPER.h;
    if (x >= kx - 2 && x <= kx + KEEPER.w + 2 && y >= ky - 2 && y <= ky + KEEPER.h) {
      this.onEvent('keeper');
      return;
    }
    if (this.betsy) {
      const b = this.betsy;
      if (x >= b.x && x <= b.x + 23 && y >= b.y - 2 && y <= b.y + 9) {
        this.burst(b.x + 12, b.y + 4, '#ffb347', 24);
        b.v *= 2.2;
        this.onEvent('betsy');
        return;
      }
    }
    const tx = this.tavernCol * TILE;
    const mugY = this.groundY(tx) - 13;
    if (x >= tx - 10 && x <= tx - 1 && y >= mugY - 2 && y <= mugY + 13) {
      this.burst(tx - 5, mugY, '#fffbe6', 10);
      this.onEvent('barrel');
      return;
    }
    for (const t of this.trees) {
      const bx = t.col * TILE;
      const gy = this.groundY(bx);
      const top = gy - t.height * 4 - 10;
      if (x >= bx - 6 && x <= bx + 11 && y >= top && y <= gy) {
        this.shakeTree(t);
        this.onEvent('tree');
        return;
      }
    }
    const top = this.groundY(tx) - 26;
    const inRect = (rx, ry, rw, rh) => x >= rx - 1 && x <= rx + rw && y >= ry - 1 && y <= ry + rh;
    if (inRect(tx + 6, top + 13, 8, 13)) {
      this.onEvent('door');
      return;
    }
    if (inRect(tx + 20, top + 6, 9, 8) || inRect(tx + 32, top + 6, 9, 8)) {
      this.onEvent('window');
      return;
    }
    const signX = this.tavernCol * TILE + 22;
    const signY = this.groundY(signX) - 34;
    if (x >= signX - 2 && x <= signX + 10 && y >= signY - 2 && y <= signY + 10) {
      this.burst(signX + 4, signY + 3, '#fffbe6', 12);
      this.onEvent('mug');
    }
  }

  shakeTree(t) {
    const r = this.rand;
    t.shakeAt = this.time;
    const bx = t.col * TILE;
    const ty = this.groundY(bx) - t.height * 4 - 6;
    const leaves = ['#2f7a34', '#41a046', '#5cc35a', '#8fd16a'];
    const n = 12 + Math.floor(r() * 7);
    for (let i = 0; i < n; i++) {
      const fruit = r() < 0.25;
      this.particles.push({
        x: bx - 4 + r() * 13,
        y: ty - 2 + r() * 8,
        vx: (r() - 0.5) * 10,
        vy: -10 - r() * 15,
        g: fruit ? 140 : 40,
        drag: fruit ? 0 : 14 + r() * 8,
        sway: fruit ? 0 : r() * 6.28,
        lands: true,
        life: 12,
        w: fruit ? 2 : 2,
        h: fruit ? 2 : 1,
        c: fruit ? (r() < 0.5 ? '#d8402e' : '#f0b030') : leaves[Math.floor(r() * leaves.length)],
      });
    }
  }

  setParty(on) {
    this.party = on;
  }

  draw() {
    const ctx = this.ctx;
    const phase = this.phase;
    const night = this.nightAmount();
    const [top, bottom] = skyColors(phase);
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, top);
    g.addColorStop(1, bottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    if (night > 0) {
      for (const s of this.stars) {
        const a = night * (0.55 + 0.45 * Math.sin(this.time * 2 + s.p));
        ctx.fillStyle = `rgba(255,250,220,${a.toFixed(3)})`;
        ctx.fillRect(Math.round(s.x), Math.round(s.y), s.s, s.s);
      }
    }
    if (this.shooting) {
      const s = this.shooting;
      for (let i = 0; i < 10; i++) {
        ctx.fillStyle = `rgba(255,240,190,${(s.life * (1 - i / 10)).toFixed(3)})`;
        ctx.fillRect(Math.round(s.x - i * 2.8), Math.round(s.y - i), 1, 1);
      }
    }

    const body = this.celestial();
    const lifted = this.dragging || this.released;
    if (!lifted) {
      if (body.sun) this.drawSun(body.x, body.y);
      else this.drawMoon(body.x, body.y);
    }

    for (const c of this.clouds) {
      ctx.fillStyle = css(mixRGB([255, 255, 255], [62, 72, 120], night), lerp(0.88, 0.6, night).toFixed(3));
      const x = Math.round(c.x);
      const y = Math.round(c.y);
      const w = Math.round(c.w);
      ctx.fillRect(x, y + 3, w, 5);
      ctx.fillRect(x + 4, y, w - 10, 4);
      ctx.fillRect(x + w / 3, y - 2, w / 3, 3);
    }

    const hillColors = [css(mixRGB(C('#6aa6c9'), C('#17223f'), night)), css(mixRGB(C('#4f8f6f'), C('#121c33'), night))];
    this.hills.forEach((pts, layer) => {
      const speed = layer ? 5 : 2.5;
      const base = layer ? 128 : 112;
      const amp = layer ? 9 : 14;
      ctx.fillStyle = hillColors[layer];
      const off = (this.time * speed) % (pts.length * 4);
      for (let x = 0; x < W; x += 2) {
        const i = Math.floor(((x + off) / 4) % pts.length);
        const y = Math.round(base + pts[i] * amp * 0.3 - Math.sin((x + off) / 37 + layer) * amp * 0.5);
        ctx.fillRect(x, y, 2, H - y);
      }
    });

    for (const t of this.trees) this.drawTree(t.col * TILE, this.groundY(t.col * TILE), t.height, t.shakeAt);

    this.drawTavern(this.tavernCol * TILE, this.groundY(this.tavernCol * TILE), night);

    for (let i = 0; i < this.cols; i++) {
      const col = this.tiles[i];
      for (let j = 0; j < col.length; j++) {
        const t = col[j];
        const x = i * TILE;
        const y = H - (j + 1) * TILE;
        this.drawTile(x, y, t);
      }
    }

    const kx = this.keeper.col * TILE;
    drawSprite(ctx, KEEPER, kx, this.groundY(kx) - KEEPER.h, { flip: Math.sin(this.time * 0.3) > 0.6 });

    for (const s of this.slimes) {
      if (!s.alive) continue;
      const squash = s.y === 0 && this.time - (s.land || 0) < 0.12 ? 0.75 : s.vy > 20 ? 1.15 : 1;
      const gy = this.groundY(s.x + 5);
      drawSprite(ctx, SLIME, s.x, gy - SLIME.h - s.y, { palette: s.palette, flip: s.dir < 0, scaleY: squash });
      if (this.party) {
        ctx.fillStyle = '#ff5a7a';
        ctx.fillRect(Math.round(s.x) + 4, Math.round(gy - SLIME.h - s.y) - 3, 2, 3);
        ctx.fillStyle = '#ffd34a';
        ctx.fillRect(Math.round(s.x) + 4, Math.round(gy - SLIME.h - s.y) - 4, 2, 1);
      }
    }

    if (this.betsy) {
      const frame = Math.floor(this.time * 6) % 2;
      drawSprite(ctx, BETSY[frame], this.betsy.x, this.betsy.y + Math.sin(this.time * 3) * 2);
    }

    if (night > 0.3) {
      for (const f of this.fireflies) {
        const x = f.x + Math.sin(this.time * 0.7 + f.p) * 12;
        const y = f.y + Math.cos(this.time * 0.9 + f.p * 2) * 6;
        const a = night * (0.5 + 0.5 * Math.sin(this.time * 3 + f.p));
        ctx.fillStyle = `rgba(220,255,120,${a.toFixed(3)})`;
        ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
      }
    }

    for (const p of this.particles) {
      ctx.fillStyle = p.c;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.w || 1, p.h || 1);
    }

    if (night > 0) {
      ctx.fillStyle = `rgba(6,9,30,${(night * 0.45).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }

    if (lifted) {
      if (body.sun) this.drawSun(body.x, body.y);
      else this.drawMoon(body.x, body.y);
    }

    if (this.bubble) {
      const [bx, by] = this.toScreen(kx + KEEPER.w / 2, this.groundY(kx) - KEEPER.h - 2);
      this.onBubble(this.bubble.text, bx, by);
    } else {
      this.onBubble(null);
    }
  }

  drawSun(x, y) {
    if (y > H) return;
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(255,230,120,0.25)';
    ctx.fillRect(Math.round(x) - 9, Math.round(y) - 9, 18, 18);
    ctx.fillStyle = '#ffe066';
    ctx.fillRect(Math.round(x) - 6, Math.round(y) - 6, 12, 12);
    ctx.fillStyle = '#fff3a8';
    ctx.fillRect(Math.round(x) - 4, Math.round(y) - 4, 6, 6);
  }

  drawMoon(x, y) {
    if (y > H) return;
    const ctx = this.ctx;
    const X = Math.round(x);
    const Y = Math.round(y);
    ctx.fillStyle = '#eef0f8';
    ctx.fillRect(X - 5, Y - 6, 10, 12);
    ctx.fillRect(X - 6, Y - 5, 12, 10);
    ctx.fillStyle = '#c9cde0';
    ctx.fillRect(X - 2, Y - 3, 3, 3);
    ctx.fillRect(X + 2, Y + 2, 2, 2);
    ctx.fillRect(X - 4, Y + 2, 2, 2);
  }

  drawTile(x, y, t) {
    const ctx = this.ctx;
    const colors = {
      grass: ['#3f9b3a', '#56b84a'],
      dirt: ['#7a4f2c', '#8c5d36'],
      stone: ['#6b6f78', '#7d828c'],
      copper: ['#6b6f78', '#d07a3a'],
      gold: ['#6b6f78', '#e8c547'],
    }[t.kind];
    ctx.fillStyle = colors[0];
    ctx.fillRect(x, y, TILE, TILE);
    ctx.fillStyle = colors[1];
    if (t.kind === 'grass') {
      ctx.fillRect(x, y, TILE, 1);
      ctx.fillStyle = '#7a4f2c';
      ctx.fillRect(x, y + 3, TILE, 1);
      if (t.shade > 0.8) {
        ctx.fillStyle = '#56b84a';
        ctx.fillRect(x + 1, y - 1, 1, 1);
      }
    } else if (t.kind === 'copper' || t.kind === 'gold') {
      ctx.fillRect(x + 1, y + 1, 1, 1);
      ctx.fillRect(x + 2, y + 2, 1, 1);
    } else if (t.shade > 0.5) {
      ctx.fillRect(x + (t.shade > 0.75 ? 2 : 0), y + 1, 2, 1);
    }
  }

  drawTree(x0, gy, height, shakeAt = -10) {
    const ctx = this.ctx;
    ctx.fillStyle = '#6a4325';
    ctx.fillRect(x0 + 1, gy - height * 4, 3, height * 4);
    ctx.fillStyle = '#563419';
    ctx.fillRect(x0 + 1, gy - height * 4, 1, height * 4);
    const k = this.time - shakeAt;
    const x = k < 1.2 ? x0 + Math.round(Math.sin(k * 28) * 2 * (1 - k / 1.2)) : x0;
    const ty = gy - height * 4 - 6;
    ctx.fillStyle = '#2f7a34';
    ctx.fillRect(x - 5, ty, 15, 8);
    ctx.fillRect(x - 3, ty - 4, 11, 4);
    ctx.fillStyle = '#41a046';
    ctx.fillRect(x - 3, ty + 1, 6, 3);
    ctx.fillRect(x - 1, ty - 3, 5, 2);
  }

  drawTavern(x, gy, night) {
    const ctx = this.ctx;
    const w = 44;
    const h = 26;
    const top = gy - h;
    ctx.fillStyle = '#8a5a32';
    ctx.fillRect(x, top, w, h);
    ctx.fillStyle = '#74492a';
    for (let yy = top + 3; yy < gy; yy += 4) ctx.fillRect(x, yy, w, 1);
    ctx.fillStyle = '#7d2f2a';
    for (let i = 0; i < 9; i++) ctx.fillRect(x - 4 + i * 1, top - 1 - i, w + 8 - i * 2, 1);
    ctx.fillStyle = '#5e211d';
    ctx.fillRect(x - 4, top - 1, w + 8, 1);
    ctx.fillStyle = '#6b6f78';
    ctx.fillRect(x + 32, top - 12, 5, 8);
    for (let i = 0; i < 4; i++) {
      const p = (this.time * 0.6 + i * 0.25) % 1;
      ctx.fillStyle = `rgba(200,200,210,${(0.5 * (1 - p)).toFixed(3)})`;
      ctx.fillRect(Math.round(x + 34 + Math.sin(p * 6 + i) * 2), Math.round(top - 14 - p * 16), 2, 2);
    }
    ctx.fillStyle = '#4a2c17';
    ctx.fillRect(x + 6, gy - 13, 8, 13);
    ctx.fillStyle = '#e8c547';
    ctx.fillRect(x + 12, gy - 7, 1, 1);
    const glow = css(mixRGB(C('#9fd0f5'), C('#ffd36b'), smoothstep(0.2, 0.6, night)));
    ctx.fillStyle = '#3a2412';
    ctx.fillRect(x + 20, top + 6, 9, 8);
    ctx.fillRect(x + 32, top + 6, 9, 8);
    ctx.fillStyle = glow;
    ctx.fillRect(x + 21, top + 7, 3, 3);
    ctx.fillRect(x + 25, top + 7, 3, 3);
    ctx.fillRect(x + 21, top + 11, 3, 2);
    ctx.fillRect(x + 25, top + 11, 3, 2);
    ctx.fillRect(x + 33, top + 7, 3, 3);
    ctx.fillRect(x + 37, top + 7, 3, 3);
    ctx.fillRect(x + 33, top + 11, 3, 2);
    ctx.fillRect(x + 37, top + 11, 3, 2);
    if (night > 0.3) {
      ctx.fillStyle = 'rgba(255,211,107,0.12)';
      ctx.fillRect(x + 16, gy - 4, 30, 4);
    }
    const sx = x + 22;
    const sy = gy - 34;
    ctx.fillStyle = '#4a2c17';
    ctx.fillRect(sx - 3, sy - 3, 15, 1);
    ctx.fillRect(sx - 3, sy - 3, 1, 3);
    ctx.fillStyle = '#c8955a';
    ctx.fillRect(sx - 1, sy - 1, 11, 9);
    drawSprite(ctx, MUG, sx + 2, sy + 1);
    ctx.fillStyle = '#7a4a24';
    ctx.fillRect(x - 8, gy - 7, 6, 7);
    ctx.fillStyle = '#4a2c17';
    ctx.fillRect(x - 8, gy - 6, 6, 1);
    ctx.fillRect(x - 8, gy - 2, 6, 1);
    drawSprite(ctx, MUG, x - 8, gy - 13);
  }
}

// Loading bar: an ore vein mined by a little miner.

export class OreBar {
  constructor(canvas, blocks = 40) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.blocks = blocks;
    canvas.width = blocks * 6 + 4;
    canvas.height = 28; // headroom so the miner can hop without being clipped
    this.progress = 0;
    this.shown = 0;
    this.sparks = [];
    this.rand = mulberry32(42);
    this.cracks = Array.from({ length: blocks }, () => this.rand());
    this.running = false;
  }

  set(fraction) {
    this.progress = Math.max(0, Math.min(1, fraction));
  }

  start() {
    if (this.running) return;
    this.running = true;
    let last = performance.now();
    const loop = (now) => {
      if (!this.running) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      this.shown += (this.progress - this.shown) * Math.min(1, dt * 6);
      this.draw(now / 1000, dt);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
  }

  draw(t, dt) {
    const ctx = this.ctx;
    const n = this.blocks;
    const cw = this.canvas.width;
    ctx.clearRect(0, 0, cw, this.canvas.height);
    ctx.fillStyle = '#1b1430';
    ctx.fillRect(0, 14, cw, 14);
    const filled = this.shown * n;
    const front = Math.floor(filled);
    for (let i = 0; i < n; i++) {
      const x = 2 + i * 6;
      const y = 16;
      if (i < front) {
        ctx.fillStyle = '#c9971f';
        ctx.fillRect(x, y, 6, 10);
        ctx.fillStyle = '#e8c547';
        ctx.fillRect(x, y, 5, 9);
        ctx.fillStyle = '#fff1a6';
        ctx.fillRect(x + 1, y + 1, 2, 1);
        const shimmer = (t * 18) % (n * 6 + 40) - 20;
        const d = Math.abs(x - shimmer);
        if (d < 5) {
          ctx.fillStyle = `rgba(255,255,255,${(0.7 * (1 - d / 5)).toFixed(3)})`;
          ctx.fillRect(x, y, 6, 9);
        }
      } else {
        ctx.fillStyle = '#5a5e68';
        ctx.fillRect(x, y, 6, 10);
        ctx.fillStyle = '#6b6f78';
        ctx.fillRect(x, y, 5, 9);
        ctx.fillStyle = '#d6b04a';
        if (this.cracks[i] > 0.5) ctx.fillRect(x + 2, y + 3, 1, 1);
        if (this.cracks[i] > 0.8) ctx.fillRect(x + 3, y + 6, 1, 1);
        if (i === front) {
          const partial = filled - front;
          ctx.fillStyle = '#2b2d33';
          if (partial > 0.2) ctx.fillRect(x + 1, y + 2, 1, 3);
          if (partial > 0.45) ctx.fillRect(x + 2, y + 4, 2, 1);
          if (partial > 0.7) ctx.fillRect(x + 4, y + 5, 1, 3);
        }
      }
    }
    if (this.shown < 0.999) {
      const mx = 2 + Math.min(front, n - 1) * 6 - 7;
      const frame = Math.floor(t * 5) % 2;
      drawSprite(ctx, MINER[frame], Math.max(0, mx), 7);
      if (frame === 1 && this.rand() < 0.5) {
        this.sparks.push({ x: mx + 8, y: 16, vx: (this.rand() - 0.2) * 30, vy: -15 - this.rand() * 20, life: 0.4 });
      }
    } else {
      const hop = Math.abs(Math.sin(t * 6)) * 3;
      drawSprite(ctx, MINER[0], cw - 12, 7 - hop);
    }
    for (const s of this.sparks) {
      s.vy += 80 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.life -= dt;
      ctx.fillStyle = s.life > 0.2 ? '#fff1a6' : '#e8a52c';
      ctx.fillRect(Math.round(s.x), Math.round(s.y), 1, 1);
    }
    this.sparks = this.sparks.filter((s) => s.life > 0);
  }
}

export { drawText };
