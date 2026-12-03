// The game's pictures (#948): small images drawn once on canvases, which the graphics card
// stamps as sprites wherever something is. Light on a dark table, top down, no words.

const SIZE = 64;

function canvas(size = SIZE) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

function rgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/./g, (c) => c + c) : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgba(hex, a) {
  const [r, g, b] = rgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

/** A soft round glow in `colour`, bright in the middle. */
export function glow(colour, core = 0.35) {
  const c = canvas();
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, rgba(colour, 1));
  grad.addColorStop(core, rgba(colour, 0.55));
  grad.addColorStop(1, rgba(colour, 0));
  g.fillStyle = grad;
  g.fillRect(0, 0, SIZE, SIZE);
  return c;
}

/** A thin ring, for shock waves and ripples. */
export function ring(colour, width = 4) {
  const c = canvas();
  const g = c.getContext('2d');
  g.strokeStyle = rgba(colour, 1);
  g.lineWidth = width;
  g.shadowColor = rgba(colour, 0.9);
  g.shadowBlur = 6;
  g.beginPath();
  g.arc(32, 32, 32 - width - 4, 0, Math.PI * 2);
  g.stroke();
  return c;
}

/** A tree crown from above: a soft shadow, clustered leaf blobs lit from one side, and blossom. */
export function crown(blossom = false) {
  const size = 96;
  const c = canvas(size);
  const g = c.getContext('2d');
  g.translate(size / 2, size / 2);
  const R = size * 0.36;
  g.fillStyle = 'rgba(0,0,0,0.4)';
  g.beginPath();
  g.ellipse(R * 0.2, R * 0.25, R * 1.05, R * 0.98, 0, 0, Math.PI * 2);
  g.fill();
  const blobs = [[0, 0, 1]];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + (i * 0.37) % 1;
    blobs.push([Math.cos(a) * 0.55, Math.sin(a) * 0.55, 0.5 + ((i * 0.53) % 0.2)]);
  }
  for (const [bx, by, br] of blobs) {
    const grad = g.createRadialGradient((bx - 0.25) * R, (by - 0.3) * R, 0, bx * R, by * R, br * R);
    grad.addColorStop(0, '#c4f890');
    grad.addColorStop(0.55, '#45a852');
    grad.addColorStop(1, 'rgba(20,70,35,0.95)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(bx * R, by * R, br * R, 0, Math.PI * 2);
    g.fill();
  }
  if (blossom) {
    for (let i = 0; i < 16; i++) {
      const a = i * 2.4;
      const d = R * 0.85 * Math.sqrt((i + 0.5) / 16);
      g.fillStyle = i % 2 ? '#ffc4dc' : '#fff0f6';
      g.beginPath();
      g.arc(Math.cos(a) * d, Math.sin(a) * d, R * 0.075, 0, Math.PI * 2);
      g.fill();
    }
  }
  return c;
}

/** A streak of falling rain, slanted by the wind. */
export function streak() {
  const c = canvas(32);
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(20, 2, 12, 30);
  grad.addColorStop(0, 'rgba(190,225,255,0)');
  grad.addColorStop(0.6, 'rgba(190,225,255,0.9)');
  grad.addColorStop(1, 'rgba(230,245,255,1)');
  g.strokeStyle = grad;
  g.lineWidth = 1.6;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(20, 2);
  g.lineTo(12, 30);
  g.stroke();
  return c;
}

/** A puddle: a flat blue blot with a lit rim. */
export function puddle() {
  const c = canvas();
  const g = c.getContext('2d');
  g.translate(32, 32);
  g.beginPath();
  for (let k = 0; k <= 40; k++) {
    const a = (k / 40) * Math.PI * 2;
    const r = 24 * (1 + 0.14 * Math.sin(2 * a + 1) + 0.09 * Math.sin(3 * a + 2));
    if (k) g.lineTo(Math.cos(a) * r, Math.sin(a) * r * 0.7);
    else g.moveTo(Math.cos(a) * r, Math.sin(a) * r * 0.7);
  }
  g.closePath();
  const grad = g.createRadialGradient(-6, -6, 2, 0, 0, 28);
  grad.addColorStop(0, 'rgba(110,190,250,0.85)');
  grad.addColorStop(1, 'rgba(30,90,170,0.7)');
  g.fillStyle = grad;
  g.fill();
  g.strokeStyle = 'rgba(190,230,255,0.6)';
  g.lineWidth = 1.5;
  g.stroke();
  return c;
}

/** A rain garden from above: a pool with planted rings. */
export function garden() {
  const c = canvas();
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(120,230,255,0.95)');
  grad.addColorStop(0.55, 'rgba(40,150,230,0.75)');
  grad.addColorStop(0.8, 'rgba(60,200,140,0.7)');
  grad.addColorStop(1, 'rgba(40,160,110,0)');
  g.fillStyle = grad;
  g.beginPath();
  g.arc(32, 32, 30, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(160,255,170,0.9)';
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    g.beginPath();
    g.arc(32 + Math.cos(a) * 22, 32 + Math.sin(a) * 22, 3, 0, Math.PI * 2);
    g.fill();
  }
  return c;
}

/** Solar panels: a dark blue grid that catches the light. */
export function solar() {
  const c = canvas();
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(30,60,140,0.95)';
  g.fillRect(8, 14, 48, 36);
  g.strokeStyle = 'rgba(150,200,255,0.9)';
  g.lineWidth = 1.5;
  for (let x = 8; x <= 56; x += 12) {
    g.beginPath();
    g.moveTo(x, 14);
    g.lineTo(x, 50);
    g.stroke();
  }
  for (let y = 14; y <= 50; y += 12) {
    g.beginPath();
    g.moveTo(8, y);
    g.lineTo(56, y);
    g.stroke();
  }
  return c;
}

/** A four-pointed glint. */
export function glint() {
  const c = canvas();
  const g = c.getContext('2d');
  g.translate(32, 32);
  for (const [w, l] of [[3, 30], [2, 18]]) {
    g.fillStyle = 'rgba(255,250,210,1)';
    g.shadowColor = 'rgba(255,220,120,1)';
    g.shadowBlur = 8;
    g.beginPath();
    g.moveTo(0, -l);
    g.lineTo(w, 0);
    g.lineTo(0, l);
    g.lineTo(-w, 0);
    g.closePath();
    g.fill();
    g.rotate(Math.PI / 2);
    g.beginPath();
    g.moveTo(0, -l);
    g.lineTo(w, 0);
    g.lineTo(0, l);
    g.lineTo(-w, 0);
    g.closePath();
    g.fill();
    g.rotate(Math.PI / 4);
  }
  return c;
}

/** A gold coin seen from above. */
export function coin() {
  const c = canvas();
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(26, 24, 2, 32, 32, 26);
  grad.addColorStop(0, '#fff6c0');
  grad.addColorStop(0.5, '#ffcc33');
  grad.addColorStop(1, '#b37400');
  g.fillStyle = grad;
  g.beginPath();
  g.arc(32, 32, 24, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(255,240,170,0.9)';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(32, 32, 17, 0, Math.PI * 2);
  g.stroke();
  return c;
}

/** A bird from above, wings spread: drawn pointing up (the sprite's angle turns it). */
export function bird() {
  const c = canvas();
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,0.95)';
  g.beginPath();
  g.moveTo(32, 14);
  g.quadraticCurveTo(46, 26, 60, 30);
  g.quadraticCurveTo(44, 34, 35, 34);
  g.lineTo(34, 50);
  g.lineTo(32, 46);
  g.lineTo(30, 50);
  g.lineTo(29, 34);
  g.quadraticCurveTo(20, 34, 4, 30);
  g.quadraticCurveTo(18, 26, 32, 14);
  g.fill();
  return c;
}

/** A rain drop's splash: a bright dot in a faint ring. */
export function splash() {
  const c = canvas();
  const g = c.getContext('2d');
  g.strokeStyle = 'rgba(170,225,255,0.85)';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(32, 32, 22, 0, Math.PI * 2);
  g.stroke();
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 10);
  grad.addColorStop(0, 'rgba(230,248,255,1)');
  grad.addColorStop(1, 'rgba(120,200,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, SIZE, SIZE);
  return c;
}

/** A heat shimmer: a wavering orange smudge. */
export function shimmer() {
  const c = canvas();
  const g = c.getContext('2d');
  for (let i = 0; i < 3; i++) {
    const grad = g.createRadialGradient(32, 20 + i * 12, 0, 32, 20 + i * 12, 18);
    grad.addColorStop(0, 'rgba(255,170,60,0.55)');
    grad.addColorStop(1, 'rgba(255,90,20,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, SIZE, SIZE);
  }
  return c;
}

/** A spark of electricity: a jagged bright line. */
export function spark() {
  const c = canvas();
  const g = c.getContext('2d');
  g.strokeStyle = 'rgba(200,230,255,1)';
  g.shadowColor = 'rgba(120,180,255,1)';
  g.shadowBlur = 8;
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(32, 4);
  g.lineTo(24, 26);
  g.lineTo(38, 30);
  g.lineTo(28, 60);
  g.stroke();
  return c;
}

// ---- The card illustrations (#948, mocked up and agreed 2026-12-03) ----

const TAU = Math.PI * 2;
const FLOWERS = ['#ff8fc7', '#c792ff', '#ffd36e', '#fff1e6', '#ff9f7a', '#8fd3ff'];
const clamp = (x) => Math.min(1, Math.max(0, x));

function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shade(hex, amount) {
  const [r, g, b] = rgb(hex);
  const f = (c) => Math.round(Math.min(255, Math.max(0, amount < 0 ? c * (1 + amount) : c + (255 - c) * amount)));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

function leaf(g, len, wid, rot) {
  g.save();
  g.rotate(rot);
  g.beginPath();
  g.moveTo(0, 0);
  g.quadraticCurveTo(wid, -len * 0.5, 0, -len);
  g.quadraticCurveTo(-wid, -len * 0.5, 0, 0);
  const grad = g.createLinearGradient(0, 0, 0, -len);
  grad.addColorStop(0, '#1f6b3a');
  grad.addColorStop(1, '#7fd67a');
  g.fillStyle = grad;
  g.fill();
  g.strokeStyle = 'rgba(210,255,190,0.35)';
  g.lineWidth = Math.max(0.6, wid * 0.12);
  g.beginPath();
  g.moveTo(0, -len * 0.08);
  g.lineTo(0, -len * 0.85);
  g.stroke();
  g.restore();
}

/** One flower from above: a bud while `open` is small, five petals once it opens. */
function flower(g, x, y, s, colour, open, rot) {
  if (open <= 0) return;
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  if (open < 0.3) {
    const k = open / 0.3;
    g.fillStyle = '#3f9a52';
    g.beginPath();
    g.ellipse(0, 0, s * 0.28 * k, s * 0.36 * k, 0, 0, TAU);
    g.fill();
    g.fillStyle = colour;
    g.beginPath();
    g.ellipse(0, -s * 0.08 * k, s * 0.16 * k, s * 0.24 * k, 0, 0, TAU);
    g.fill();
  } else {
    const pr = s * (0.35 + 0.65 * ((open - 0.3) / 0.7));
    for (let i = 0; i < 5; i++) {
      g.save();
      g.rotate((i * TAU) / 5);
      const grad = g.createRadialGradient(0, -pr * 0.15, 0, 0, -pr * 0.5, pr * 0.7);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.35, colour);
      grad.addColorStop(1, shade(colour, -0.35));
      g.fillStyle = grad;
      g.beginPath();
      g.ellipse(0, -pr * 0.52, pr * 0.36, pr * 0.55, 0, 0, TAU);
      g.fill();
      g.restore();
    }
    const c = g.createRadialGradient(-pr * 0.05, -pr * 0.05, 0, 0, 0, pr * 0.24);
    c.addColorStop(0, '#fff6b8');
    c.addColorStop(1, '#e09a1e');
    g.fillStyle = c;
    g.beginPath();
    g.arc(0, 0, pr * 0.22, 0, TAU);
    g.fill();
  }
  g.restore();
}

/**
 * A rain garden from above: a living bed, grasses, leaf rosettes, a stone-rimmed basin of water
 * and flowers in six colours. `bloom` 0 to 1 takes the flowers from buds to full heads.
 * The basin's radius is a quarter of the picture.
 */
export function gardenBed(seed, bloom) {
  const size = 160;
  const c = canvas(size);
  const g = c.getContext('2d');
  const r = seededRandom(seed * 977 + 13);
  const R = size * 0.25;
  g.translate(size / 2, size / 2);
  const bed = g.createRadialGradient(0, 0, R * 0.4, 0, 0, R * 1.95);
  bed.addColorStop(0, 'rgba(30,70,45,0.95)');
  bed.addColorStop(0.7, 'rgba(18,48,30,0.75)');
  bed.addColorStop(1, 'rgba(10,30,20,0)');
  g.fillStyle = bed;
  g.beginPath();
  g.arc(0, 0, R * 1.95, 0, TAU);
  g.fill();
  g.strokeStyle = 'rgba(120,200,110,0.75)';
  g.lineWidth = 1.2;
  for (let i = 0; i < 44; i++) {
    const a = r() * TAU;
    const d = R * (1.05 + r() * 0.65);
    const l = R * (0.18 + r() * 0.2);
    const b = a + (r() - 0.5);
    const [x, y] = [Math.cos(a) * d, Math.sin(a) * d];
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + Math.cos(b) * l * 0.5, y + Math.sin(a) * l * 0.5, x + Math.cos(b) * l, y + Math.sin(b) * l);
    g.stroke();
  }
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU + r() * 0.35;
    const d = R * (1.02 + r() * 0.18);
    const s = R * (0.3 + r() * 0.14);
    const rot = r() * TAU;
    const n = 5 + Math.floor(r() * 3);
    g.save();
    g.translate(Math.cos(a) * d, Math.sin(a) * d);
    for (let k = 0; k < n; k++) leaf(g, s, s * 0.38, rot + (k * TAU) / n);
    g.restore();
  }
  const ph = [r() * TAU, r() * TAU];
  const basin = (rr) => {
    g.beginPath();
    for (let k = 0; k <= 60; k++) {
      const a = (k / 60) * TAU;
      const q = rr * (1 + 0.12 * Math.sin(2 * a + ph[0]) + 0.07 * Math.sin(3 * a + ph[1]));
      const [x, y] = [Math.cos(a) * q, Math.sin(a) * q * 0.82];
      if (k) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.closePath();
  };
  basin(R * 1.08);
  g.fillStyle = '#56616a';
  g.fill();
  basin(R * 1.02);
  g.fillStyle = '#8b969c';
  g.fill();
  basin(R * 0.94);
  const water = g.createRadialGradient(-R * 0.3, -R * 0.3, R * 0.05, 0, 0, R);
  water.addColorStop(0, 'rgba(150,235,255,0.95)');
  water.addColorStop(0.5, 'rgba(40,140,210,0.95)');
  water.addColorStop(1, 'rgba(10,55,100,1)');
  g.fillStyle = water;
  g.fill();
  g.strokeStyle = 'rgba(220,250,255,0.4)';
  g.lineWidth = 1.2;
  for (let i = 0; i < 3; i++) {
    g.beginPath();
    g.arc((r() - 0.5) * R * 0.7, (r() - 0.5) * R * 0.5, R * (0.22 + r() * 0.1), 0.2, 1.6);
    g.stroke();
  }
  const flowers = [];
  for (let i = 0; i < 26; i++) {
    const a = r() * TAU;
    const d = R * (0.98 + r() * 0.6);
    flowers.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, s: R * (0.15 + r() * 0.1), c: FLOWERS[Math.floor(r() * FLOWERS.length)], rot: r() * TAU, late: r() });
  }
  flowers.sort((a, b) => a.y - b.y);
  for (const f of flowers) flower(g, f.x, f.y, f.s, f.c, clamp(bloom * 1.6 - f.late * 0.6), f.rot);
  return c;
}

/** A butterfly from above, wings open, pointing up. Flapping is the sprite's width shrinking. */
export function butterfly(colour) {
  const c = canvas();
  const g = c.getContext('2d');
  g.translate(32, 32);
  const s = 26;
  for (const side of [-1, 1]) {
    g.save();
    g.scale(side, 1);
    const grad = g.createLinearGradient(0, 0, s, 0);
    grad.addColorStop(0, shade(colour, -0.3));
    grad.addColorStop(1, colour);
    g.fillStyle = grad;
    g.beginPath();
    g.ellipse(s * 0.55, -s * 0.28, s * 0.55, s * 0.42, -0.35, 0, TAU);
    g.fill();
    g.beginPath();
    g.ellipse(s * 0.42, s * 0.32, s * 0.36, s * 0.3, 0.4, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.beginPath();
    g.arc(s * 0.75, -s * 0.35, s * 0.1, 0, TAU);
    g.fill();
    g.restore();
  }
  g.strokeStyle = '#1a1208';
  g.lineWidth = 3.5;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(0, -s * 0.45);
  g.lineTo(0, s * 0.5);
  g.stroke();
  return c;
}

/** A petal, for drifting off grown gardens. */
export function petal(colour) {
  const c = canvas(32);
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(13, 14, 1, 16, 16, 14);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.4, colour);
  grad.addColorStop(1, shade(colour, -0.3));
  g.fillStyle = grad;
  g.beginPath();
  g.ellipse(16, 16, 13, 7, 0, 0, TAU);
  g.fill();
  return c;
}

/** One framed solar module from above, long side across (64 × 44). */
export function solarModule() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 44;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 64, 44);
  grad.addColorStop(0, '#2a5fc4');
  grad.addColorStop(0.55, '#123a86');
  grad.addColorStop(1, '#0a2050');
  g.fillStyle = grad;
  g.fillRect(2, 2, 60, 40);
  g.strokeStyle = 'rgba(150,190,255,0.35)';
  g.lineWidth = 1.5;
  for (let i = 1; i < 4; i++) {
    g.beginPath();
    g.moveTo(2 + i * 15, 2);
    g.lineTo(2 + i * 15, 42);
    g.stroke();
  }
  g.beginPath();
  g.moveTo(2, 22);
  g.lineTo(62, 22);
  g.stroke();
  g.strokeStyle = 'rgba(225,235,248,0.95)';
  g.lineWidth = 3;
  g.strokeRect(2.5, 2.5, 59, 39);
  return c;
}

/** The light catching a module's glass: brightest along a soft diagonal. */
export function sheen() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 44;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 44, 64, 0);
  grad.addColorStop(0, 'rgba(235,245,255,0)');
  grad.addColorStop(0.5, 'rgba(235,245,255,1)');
  grad.addColorStop(1, 'rgba(235,245,255,0)');
  g.fillStyle = grad;
  g.fillRect(2, 2, 60, 40);
  return c;
}

/** A lit window: a small warm pane in its own glow. */
export function windowLight() {
  const c = canvas(32);
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,180,92,0.55)');
  grad.addColorStop(1, 'rgba(255,180,92,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  g.fillStyle = 'rgba(255,214,140,1)';
  g.fillRect(11, 12.5, 10, 7);
  return c;
}

/** A storm cloud from above: heaped dark blobs with a pale lit edge. */
export function cloud() {
  const size = 192;
  const c = canvas(size);
  const g = c.getContext('2d');
  const r = seededRandom(41);
  for (let i = 0; i < 16; i++) {
    const a = r() * TAU;
    const d = r() * size * 0.24;
    const [x, y] = [size / 2 + Math.cos(a) * d * 1.3, size / 2 + Math.sin(a) * d * 0.8];
    const rad = size * (0.14 + r() * 0.12);
    const grad = g.createRadialGradient(x - rad * 0.3, y - rad * 0.3, 0, x, y, rad);
    grad.addColorStop(0, 'rgba(120,135,165,0.55)');
    grad.addColorStop(0.5, 'rgba(48,58,84,0.5)');
    grad.addColorStop(1, 'rgba(20,26,44,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(x, y, rad, 0, TAU);
    g.fill();
  }
  return c;
}

/** The sun's rays: a bright disc with long and short tapered rays. Turned slowly by the game. */
export function rays() {
  const size = 256;
  const c = canvas(size);
  const g = c.getContext('2d');
  g.translate(size / 2, size / 2);
  for (let i = 0; i < 16; i++) {
    const long = i % 2 === 0;
    const len = size * (long ? 0.5 : 0.36);
    const grad = g.createLinearGradient(0, 0, 0, -len);
    grad.addColorStop(0, 'rgba(255,225,140,0.55)');
    grad.addColorStop(1, 'rgba(255,200,90,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(-size * 0.028, 0);
    g.lineTo(0, -len);
    g.lineTo(size * 0.028, 0);
    g.closePath();
    g.fill();
    g.rotate(TAU / 16);
  }
  const disc = g.createRadialGradient(0, 0, 0, 0, 0, size * 0.16);
  disc.addColorStop(0, 'rgba(255,255,235,1)');
  disc.addColorStop(0.55, 'rgba(255,220,120,0.9)');
  disc.addColorStop(1, 'rgba(255,190,80,0)');
  g.fillStyle = disc;
  g.beginPath();
  g.arc(0, 0, size * 0.16, 0, TAU);
  g.fill();
  return c;
}
