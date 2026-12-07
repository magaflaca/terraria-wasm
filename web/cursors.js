// '#' outline, 'a' bright, 'b' mid, 'c' shade.
const ARROW = [
  '##..........',
  '#a#.........',
  '#aa#........',
  '#aab#.......',
  '#aabb#......',
  '#abbbb#.....',
  '#abbbbc#....',
  '#abbbccc#...',
  '#abbcc####..',
  '#abcc#......',
  '#bc#........',
  '##..........',
];

// Chrome drops custom cursors over 32 device pixels near the page edge: size them in device pixels, at most 24x24.
const CURSORS = {
  '--cursor': [{ outline: '#2a0f08', a: '#ffb08a', b: '#f0562e', c: '#b8321a' }, 'default'],
  '--cursor-hover': [{ outline: '#2a1d04', a: '#fff1a6', b: '#e8c547', c: '#a8800f' }, 'pointer'],
  '--cursor-grab': [{ outline: '#10240f', a: '#d9ffc9', b: '#6fd35a', c: '#2f8a2a' }, 'grab'],
};

function makeCursor(colors, fallback) {
  const dpr = window.devicePixelRatio || 1;
  const cell = Math.max(1, Math.min(2, Math.floor(32 / ARROW.length)));
  const c = document.createElement('canvas');
  c.width = ARROW[0].length * cell;
  c.height = ARROW.length * cell;
  const ctx = c.getContext('2d');
  ARROW.forEach((row, y) => [...row].forEach((k, x) => {
    if (k === '.') return;
    ctx.fillStyle = k === '#' ? colors.outline : colors[k];
    ctx.fillRect(x * cell, y * cell, cell, cell);
  }));
  const url = `url(${c.toDataURL()})`;
  return dpr <= 1 ? `${url} 0 0, ${fallback}` : `image-set(${url} ${dpr}x) 0 0, ${fallback}`;
}

export function applyCursors() {
  for (const [name, [colors, fallback]] of Object.entries(CURSORS)) {
    document.documentElement.style.setProperty(name, makeCursor(colors, fallback));
  }
  matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener('change', applyCursors, { once: true });
}
