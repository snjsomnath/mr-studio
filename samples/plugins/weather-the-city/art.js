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

/** A tree crown from above: clustered leaf blobs with a lit edge. */
export function crown() {
  const c = canvas();
  const g = c.getContext('2d');
  const blobs = [[32, 32, 20], [20, 26, 12], [44, 24, 12], [24, 44, 12], [44, 42, 13], [32, 18, 10]];
  for (const [x, y, r] of blobs) {
    const grad = g.createRadialGradient(x - r * 0.3, y - r * 0.3, 1, x, y, r);
    grad.addColorStop(0, 'rgba(190,255,150,1)');
    grad.addColorStop(0.6, 'rgba(70,190,90,0.95)');
    grad.addColorStop(1, 'rgba(20,90,50,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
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
