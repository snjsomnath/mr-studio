// Event effects (#830): six place motions made for events, beside the twenty-two from
// #161-#163. Each plays within a venue's reach and follows the event's time: a prelude while it
// is coming up, a start moment, the effect while it is on, and a wind-down. The time comes from
// the look's Time motion when it reads a start and an end (a feed of events); on any other point
// GeoJSON each place plays the same sequence in turn on its own, so they work on any points.
// All are 2D and top-down, drawn in design units like the other place motions (place-paint.ts).

import { css } from './blocks/scale.ts';
import type { Rgba } from './blocks/scale.ts';
import type { View } from './blocks/view.ts';
import { Painter, TAU, WHITE, clamp, ease, hexRgba, setup } from './place-paint.ts';
import type { PlaceEnv, PlaceGlow, PlaceKnob, PlaceMotionDef, Scene } from './place-paint.ts';
import type { PlaceData } from './places.ts';

const knob = (key: string, label: string, min: number, max: number, step: number, value: number, unit?: string): PlaceKnob => ({ key, label, min, max, step, value, unit });
const REACH = knob('reach', 'Reach', 0.3, 3, 0.05, 1, '×');
const EXTRA =
  'Each effect has a prelude while its event is coming up, a start moment and a wind-down. It follows the layer’s Time motion when that reads a start and an end (a feed of events); on any other points each place plays it in turn on its own.';

/** Seconds one place's sequence takes when nothing says when its event is on. */
const CYCLE_S = 18;

/** The sequence a place plays on its own (no event times): coming up, start, on, wind-down, rest. */
export function ambientGlow(place: number, time: number): PlaceGlow {
  const t = (((time + place * 4.3) % CYCLE_S) + CYCLE_S) % CYCLE_S;
  const age = t - 3;
  if (t < 3) return { alpha: 0.2 + 0.1 * t, fresh: 0, phase: 'coming', age };
  if (t < 13) {
    const fresh = Math.max(0, 1 - age / 2);
    return { alpha: 1, fresh, phase: fresh > 0 ? 'starting' : 'on', age };
  }
  if (t < 16) return { alpha: 0.8 * (1 - (t - 13) / 3), fresh: 0, phase: 'winding', age };
  return { alpha: 0, fresh: 0, phase: 'off', age };
}

/** A repeatable 0..1 number for (a, b). */
const hash = (a: number, b: number) => {
  const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return v - Math.floor(v);
};
const frac = (v: number) => v - Math.floor(v);

/** A building near a venue, in du. */
interface Near {
  b: number;
  x: number;
  y: number;
  d: number;
  size: number;
}

/** What one effect's place drawer gets each frame. */
interface Ctx {
  p: Painter;
  scene: Scene;
  k: Record<string, number>;
  /** Animation time (draw time × speed). */
  t: number;
  env: PlaceEnv;
  /** Buildings whose centre is within `r` du of (x, y), nearest first. */
  near(x: number, y: number, r: number): Near[];
  /** A venue's reach in du. */
  reach(i: number): number;
  /** Per-venue memo for things worked out once (routes, strings of lights). */
  memo<T>(key: string, make: () => T): T;
}

function nearFinder(scene: Scene) {
  const cache = new Map<string, Near[]>();
  return (x: number, y: number, r: number): Near[] => {
    const key = `${Math.round(x)},${Math.round(y)},${Math.round(r)}`;
    let hit = cache.get(key);
    if (!hit) {
      hit = [];
      scene.buildings.forEach(([bx, by, w, h], b) => {
        const d = Math.hypot(bx - x, by - y);
        if (d < r) hit!.push({ b, x: bx, y: by, d, size: Math.max(w, h) });
      });
      hit.sort((a, b) => a.d - b.d);
      hit = hit.slice(0, 120);
      cache.set(key, hit);
    }
    return hit;
  };
}

type Drawer = (c: Ctx, i: number, g: PlaceGlow) => void;

/** Makes an effect: the drawer runs once per venue whose event shows now. */
function effect(def: Omit<PlaceMotionDef, 'group' | 'data' | 'columns' | 'create'>, drawer: Drawer): PlaceMotionDef {
  return {
    ...def,
    group: 'Event effects',
    data: 'events',
    columns: ['start', 'end', 'group', 'weight'],
    extra: EXTRA,
    create(env) {
      const { scene, k, frame } = setup(this, env);
      const near = nearFinder(scene);
      const glowAt = env.envelope ?? ambientGlow;
      const memo = new Map<string, unknown>();
      const ctxOf = (p: Painter, t: number): Ctx => ({
        p,
        scene,
        k,
        t,
        env,
        near,
        reach: (i) => 90 * k.reach! * (0.75 + 0.5 * scene.places[i]!.w),
        memo: <T>(key: string, make: () => T) => {
          if (!memo.has(key)) memo.set(key, make());
          return memo.get(key) as T;
        },
      });
      return {
        draw(view: View, time: number, alpha: number) {
          // Occurrences at one venue: only the strongest plays, so a venue's effect never doubles up.
          const best = new Map<string, { i: number; g: PlaceGlow }>();
          scene.places.forEach((pl, i) => {
            const g = glowAt(i, time);
            if (g.alpha <= 0.01) return;
            const key = `${Math.round(pl.x)},${Math.round(pl.y)}`;
            const had = best.get(key);
            if (!had || g.alpha + g.fresh > had.g.alpha + had.g.fresh) best.set(key, { i, g });
          });
          if (best.size === 0) return;
          frame(view, time, alpha, (p, t) => {
            const c = ctxOf(p, t);
            // A glow in the kind's colour under each effect, so which kind it is reads at a glance (Sanjay, 2026-12-02).
            for (const { i, g } of best.values()) {
              const pl = scene.places[i]!;
              p.glow(pl.x, pl.y, c.reach(i) * 0.75, pl.c, 0.42 * g.alpha * (g.phase === 'coming' ? 0.5 : 1));
            }
            for (const { i, g } of best.values()) drawer(c, i, g);
          });
        },
      };
    },
  };
}

/** The start moment every effect shares: a ring out to the reach and a white flash. */
function startMoment(c: Ctx, i: number, g: PlaceGlow, R: number) {
  const pl = c.scene.places[i]!;
  if (g.fresh > 0) {
    c.p.ring(pl.x, pl.y, R * ease(1 - g.fresh), WHITE, g.fresh * 0.8, 3);
    c.p.glow(pl.x, pl.y, 46, WHITE, g.fresh * 0.9);
  }
  c.p.glow(pl.x, pl.y, 20, pl.c, 0.55 * g.alpha);
  c.p.dot(pl.x, pl.y, 2.4, WHITE, Math.min(1, 0.4 + g.alpha));
}

/** How far the effect has come: grows through the prelude, full while on, shrinks as it winds down. */
function spread(g: PlaceGlow): number {
  if (g.phase === 'coming') return clamp((g.alpha - 0.2) / 0.3, 0, 1);
  if (g.phase === 'winding') return clamp(g.alpha / 0.8, 0, 1);
  return 1;
}

// ---- Drawing helpers, in pixels ----------------------------------------------------
// The six follow the approved demo (#837): its sizes and speeds are in its own pixels, where a
// venue's reach is 150. `demoPx` turns those into screen pixels for a venue's reach.

const DEMO_R = 150;
const demoPx = (c: Ctx, R: number) => c.p.l(R) / DEMO_R;

/** A soft cone of light from (x, y) in pixels, fading to nothing at `len`. */
function cone(c: Ctx, x: number, y: number, len: number, ang: number, half: number, col: Rgba, a: number) {
  if (len < 1 || a <= 0) return;
  const pen = c.p.pen;
  const gr = pen.createRadialGradient(x, y, 2, x, y, len);
  gr.addColorStop(0, css(col, Math.min(1, a)));
  gr.addColorStop(1, css(col, 0));
  pen.fillStyle = gr;
  pen.beginPath();
  pen.moveTo(x, y);
  pen.arc(x, y, len, ang - half, ang + half);
  pen.closePath();
  pen.fill();
}

/** A soft round glow in pixels. */
function bloom(c: Ctx, x: number, y: number, r: number, inner: Rgba, outer: Rgba, a: number) {
  if (r <= 0.5 || a <= 0) return;
  const pen = c.p.pen;
  const gr = pen.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, css(inner, Math.min(1, a)));
  gr.addColorStop(1, css(outer, 0));
  pen.fillStyle = gr;
  pen.fillRect(x - r, y - r, 2 * r, 2 * r);
}

/** A filled circle in pixels. */
function disc(c: Ctx, x: number, y: number, r: number, col: Rgba, a: number) {
  if (a <= 0) return;
  const pen = c.p.pen;
  pen.fillStyle = css(col, Math.min(1, a));
  pen.beginPath();
  pen.arc(x, y, Math.max(0.5, r), 0, TAU);
  pen.fill();
}

/** A polygon in pixels: points (dx, dy) turned by `ang` and moved to (x, y). */
function shape(c: Ctx, x: number, y: number, ang: number, pts: [number, number][], col: Rgba, a: number) {
  const pen = c.p.pen;
  const cs = Math.cos(ang);
  const sn = Math.sin(ang);
  pen.fillStyle = css(col, Math.min(1, a));
  pen.beginPath();
  pts.forEach(([dx, dy], q) => {
    const px = x + dx * cs - dy * sn;
    const py = y + dx * sn + dy * cs;
    if (q === 0) pen.moveTo(px, py);
    else pen.lineTo(px, py);
  });
  pen.closePath();
  pen.fill();
}

const box = (x0: number, y0: number, w: number, h: number): [number, number][] => [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]];

/** A building's footprint as a path in pixels, and its box on screen. */
function roof(c: Ctx, b: number): { x0: number; y0: number; x1: number; y1: number } {
  const pen = c.p.pen;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const ring of c.scene.footprints[b]!) {
    ring.forEach(([x, y], q) => {
      const [px, py] = c.p.x(x, y);
      if (q === 0) pen.moveTo(px, py);
      else pen.lineTo(px, py);
      x0 = Math.min(x0, px);
      y0 = Math.min(y0, py);
      x1 = Math.max(x1, px);
      y1 = Math.max(y1, py);
    });
    pen.closePath();
  }
  return { x0, y0, x1, y1 };
}

const hexes = (list: string[]) => list.map(hexRgba);
const BEAMS = hexes(['#ff4fa0', '#4fd2ff', '#a77bff', '#ffb347', '#ff4fa0']);
const PAINTS = hexes(['#ff6b6b', '#ffd166', '#06d6a0', '#4fc3f7', '#b98cff', '#ff8fd1']);
const RED = hexRgba('#e23b3b');
const GREEN = hexRgba('#1fa34a');
const GOLD = hexRgba('#ffd166');
const BROWN = hexRgba('#a9744f');
const WARM = hexRgba('#ffaa3c');
const BULB = hexRgba('#ffd68c');
const BULB_EDGE = hexRgba('#ffa03c');
const EMBER = hexRgba('#ffbe5a');
const lighten = (c: Rgba, k: number): Rgba => [c[0] + (255 - c[0]) * k, c[1] + (255 - c[1]) * k, c[2] + (255 - c[2]) * k, 1];

// ---- The six effects ---------------------------------------------------------------

const lightCones = effect(
  {
    id: 'light-cones', label: 'Concert light', about: 'Coloured beams sweep out from the venue and catch the roofs they cross; the venue strobes on the beat. Before it starts one beam searches; at the start the beams open.',
    knobs: [REACH, knob('beams', 'Beams', 2, 8, 1, 5)],
    uses: ['buildings'],
  },
  (c, i, g) => {
    const { p, t } = c;
    const pl = c.scene.places[i]!;
    const R = c.reach(i);
    const [vx, vy] = p.x(pl.x, pl.y);
    const L = p.l(R) * 1.25;
    const beams: { ang: number; half: number; len: number; col: Rgba }[] = [];
    if (g.phase === 'coming') beams.push({ ang: t * 0.7 + i, half: 0.08, len: 0.4 + 0.5 * spread(g), col: WHITE });
    else {
      const n = Math.round(c.k.beams!);
      const grow = g.phase === 'starting' ? ease(1 - g.fresh) : 1;
      const narrow = g.phase === 'winding' ? 0.4 + 0.6 * spread(g) : 1;
      for (let j = 0; j < n; j++) {
        const speed = 0.35 + (j % 5) * 0.11;
        beams.push({ ang: j * 1.25 + i + Math.sin(t * speed + j) * 1.3 + t * 0.15, half: (0.17 + (j % 2) * 0.07) * narrow, len: grow, col: BEAMS[j % BEAMS.length]! });
      }
    }
    // In the open air the beams are faint; on the roofs they cross they are bright.
    for (const b of beams) cone(c, vx, vy, L * b.len, b.ang, b.half, b.col, 0.42 * g.alpha);
    const roofs = c.near(pl.x, pl.y, R * 1.25);
    if (roofs.length) {
      const pen = p.pen;
      pen.save();
      pen.beginPath();
      for (const n of roofs) roof(c, n.b);
      pen.clip();
      for (const b of beams) cone(c, vx, vy, L * b.len, b.ang, b.half, b.col, 0.9 * g.alpha);
      pen.restore();
    }
    if (g.phase !== 'coming') {
      const beat = Math.pow(1 - frac(t * 2), 3);
      disc(c, vx, vy, (6 + beat * 8) * demoPx(c, R), WHITE, 0.5 * beat * g.alpha);
    }
    startMoment(c, i, g, R);
  },
);

/** Where one paint stroke is: a walk through a swirling field from where it was born, in demo px. */
function strokePath(i: number, j: number, born: number, t: number, step: number, keep: number): [number, number][] {
  let x = (hash(j, Math.floor(born * 7) + i) - 0.5) * DEMO_R;
  let y = (hash(Math.floor(born * 7) + i, j + 3) - 0.5) * DEMO_R;
  const out: [number, number][] = [[x, y]];
  for (let tt = born; tt < t; tt += step) {
    const a = Math.sin(x * 0.018 + tt * 0.6) + Math.cos(y * 0.021 - tt * 0.5) + j * 0.3;
    x += Math.cos(a) * 1.6 * 60 * step;
    y += Math.sin(a) * 1.6 * 60 * step;
    if (Math.hypot(x, y) > DEMO_R) break;
    out.push([x, y]);
    if (out.length > keep) out.shift();
  }
  return out;
}

const paint = effect(
  {
    id: 'paint', label: 'Paint and colour', about: 'Strokes of colour swirl through the streets and pour into the buildings nearby, one after another, then wash away and start again. Before it starts a few strokes wander; at the start colour splashes out.',
    knobs: [REACH, knob('strokes', 'Strokes', 0.2, 2, 0.05, 1, '×'), knob('pour_s', 'Pour every', 3, 30, 0.5, 8, ' s')],
    uses: ['buildings'],
  },
  (c, i, g) => {
    const { p, t } = c;
    const pen = p.pen;
    const pl = c.scene.places[i]!;
    const R = c.reach(i);
    const [vx, vy] = p.x(pl.x, pl.y);
    const s = demoPx(c, R);
    // Buildings fill from the bottom like poured paint, nearest first, then wash away.
    if (g.phase !== 'coming') {
      const cyc = frac(t / c.k.pour_s! + i * 0.37);
      for (const n of c.near(pl.x, pl.y, R)) {
        const order = (n.d / R) * 0.7 + hash(n.b, 3) * 0.15;
        let f = clamp((cyc - order) * 4, 0, 1);
        if (cyc > 0.88) f *= Math.max(0, 1 - (cyc - 0.88) / 0.12);
        f *= g.alpha;
        if (f <= 0.01) continue;
        pen.save();
        pen.beginPath();
        const r = roof(c, n.b);
        pen.clip();
        pen.fillStyle = css(PAINTS[n.b % PAINTS.length]!, 0.75);
        const h = (r.y1 - r.y0) * f;
        pen.fillRect(r.x0, r.y1 - h, r.x1 - r.x0, h);
        pen.restore();
      }
    }
    // Strokes wander through a swirling field, leaving trails that fade.
    const count = Math.round((g.phase === 'coming' ? 8 : 46) * c.k.strokes!);
    const LIFE = 4;
    const STEP = 1 / 20;
    const TRAIL = 24;
    for (let j = 0; j < count; j++) {
      const off = hash(j, i + 5) * LIFE;
      const born = Math.floor((t + off) / LIFE) * LIFE - off;
      const age = t - born;
      const life = Math.min(1, age / 0.4, (LIFE - age) / 0.6);
      const path = strokePath(i, j, born, t, STEP, TRAIL);
      const col = PAINTS[Math.floor(hash(j, i + 11) * PAINTS.length)]!;
      pen.lineWidth = Math.max(0.8, (3 + 2 * Math.sin(t * 2 + j)) * s);
      for (let q = 1; q < path.length; q++) {
        const a = 0.8 * g.alpha * life * Math.pow(q / path.length, 1.5);
        if (a <= 0.01) continue;
        pen.strokeStyle = css(col, a);
        pen.beginPath();
        pen.moveTo(vx + path[q - 1]![0] * s, vy + path[q - 1]![1] * s);
        pen.lineTo(vx + path[q]![0] * s, vy + path[q]![1] * s);
        pen.stroke();
      }
    }
    // The start: blobs of colour thrown out.
    if (g.fresh > 0) {
      for (let j = 0; j < 10; j++) {
        const a = hash(i, j) * TAU;
        const r = R * 0.7 * ease(1 - g.fresh) * (0.5 + 0.5 * hash(j, i));
        p.glow(pl.x + Math.cos(a) * r, pl.y + Math.sin(a) * r, 12, PAINTS[j % PAINTS.length]!, g.fresh);
      }
    }
    startMoment(c, i, g, R);
  },
);

/** An elf in pixels: green body, red hat pointing where it goes, white bobble. */
function elf(c: Ctx, x: number, y: number, dir: number, s: number, a: number) {
  disc(c, x, y, 3.2 * s, GREEN, a);
  shape(c, x, y, dir, [[5.5 * s, 0], [-1 * s, -2.6 * s], [-1 * s, 2.6 * s]], RED, a);
  disc(c, x + Math.cos(dir) * 5.8 * s, y + Math.sin(dir) * 5.8 * s, 1.1 * s, WHITE, a);
}

/** Santa's sleigh in pixels: reindeer ahead, gold reins, the red sled and Santa. */
function sleigh(c: Ctx, x: number, y: number, ang: number, s: number, a: number) {
  const cs = Math.cos(ang);
  const sn = Math.sin(ang);
  const at = (dx: number, dy: number): [number, number] => [x + (dx * cs - dy * sn) * s, y + (dx * sn + dy * cs) * s];
  shape(c, x, y, ang, box(8 * s, -0.4 * s, 30 * s, 0.8 * s), GOLD, a);
  for (let j = 1; j <= 4; j++) disc(c, ...at(8 + j * 7, j % 2 ? -2 : 2), 2.2 * s, BROWN, a);
  shape(c, x, y, ang, box(-10 * s, -5 * s, 16 * s, 10 * s), RED, a);
  disc(c, ...at(-3, 0), 2.6 * s, WHITE, a);
}

const snow = effect(
  {
    id: 'snow', label: 'Snow and Santa', about: 'Snow blows across and settles on the roofs round the venue. Elves in red hats hop along the streets, presents pop up on the snowiest roofs, and Santa’s sleigh sweeps over leaving gold sparkles. It all melts away when the event ends.',
    knobs: [REACH, knob('snow', 'Snowfall', 0.2, 3, 0.05, 1, '×')],
    uses: ['buildings'],
  },
  (c, i, g) => {
    const { p, t } = c;
    const pen = p.pen;
    const pl = c.scene.places[i]!;
    const R = c.reach(i);
    const [vx, vy] = p.x(pl.x, pl.y);
    const s = demoPx(c, R);
    // Roofs turn white as the snow settles, the nearest first, and melt as it winds down.
    const settled = (n: Near) => {
      if (g.phase === 'coming') return 0;
      const age = g.age === Infinity ? 99 : g.age;
      // Some roofs hold more snow than others, as in the demo.
      const v = clamp((age - hash(n.b, 9) * 3 - (n.d / R) * 4) / 6, 0, 1) * (0.45 + 0.55 * hash(n.b, 17));
      return g.phase === 'winding' ? v * spread(g) : v;
    };
    const roofs = c.near(pl.x, pl.y, R).map((n) => ({ n, v: settled(n) }));
    for (const { n, v } of roofs) if (v > 0.01) p.footprint(c.scene.footprints[n.b]!, css(WHITE, Math.min(0.92, v) * g.alpha));
    // Snow blows across with the wind, brighter inside the reach.
    const B = DEMO_R * 2.1;
    const flakes = Math.round(530 * c.k.snow! * (g.phase === 'coming' ? 0.35 : 1));
    const drift = 1.3 * t - 1.5 * Math.cos(0.4 * t);
    for (let j = 0; j < flakes; j++) {
      const v = 0.6 + hash(j, 1) * 1.2;
      const z = hash(j, 2);
      const x = (((hash(j, 3) * 2 * B + v * 60 * drift) % (2 * B)) + 2 * B) % (2 * B) - B;
      const y = (((hash(j, 4) * 2 * B + 0.55 * v * 60 * t) % (2 * B)) + 2 * B) % (2 * B) - B + Math.sin(t * 2 + z * 9) * 6;
      const d = Math.hypot(x, y);
      // A round fall round the venue, fading at its rim (Sanjay, 2026-12-02: nicer round than square).
      if (d >= B) continue;
      const edge = Math.min(1, (B - d) / (0.35 * B));
      const a = (0.25 + 0.75 * g.alpha * (d < DEMO_R ? 1 : 0.35)) * (0.4 + z * 0.6) * edge * Math.min(1, g.alpha * 3);
      disc(c, vx + x * s, vy + y * s, (0.8 + z * 1.6) * s, WHITE, a);
    }
    if (g.phase === 'coming') return startMoment(c, i, g, R);
    // The rest are solid colours, painted over the snow rather than added to it.
    pen.globalCompositeOperation = 'source-over';
    // Presents pop up on the snowiest roofs.
    for (const { n, v } of roofs) {
      if (v < 0.75 || n.b % 3) continue;
      const z = 5 * s * Math.min(1, (v - 0.75) * 4) * g.alpha;
      if (z < 0.8) continue;
      const [x, y] = p.x(n.x, n.y);
      pen.fillStyle = css(n.b % 2 ? RED : GREEN, g.alpha);
      pen.fillRect(x - z, y - z, 2 * z, 2 * z);
      pen.fillStyle = css(GOLD, g.alpha);
      pen.fillRect(x - z, y - 0.9 * s, 2 * z, 1.8 * s);
      pen.fillRect(x - 0.9 * s, y - z, 1.8 * s, 2 * z);
    }
    // Elves walk round the venue on two lanes, hopping.
    for (let j = 0; j < 10; j++) {
      const lane = j % 2;
      const ang = (j / 10 + t * (0.018 + 0.01 * (j % 3))) * TAU * (lane ? 1 : -1);
      const rr = (lane ? 0.62 : 0.88) * DEMO_R;
      const hop = Math.abs(Math.sin(t * 8 + j)) * 1.5;
      const x = vx + Math.cos(ang) * rr * s;
      const y = vy + (Math.sin(ang) * rr * 0.9 - hop) * s;
      elf(c, x, y, ang + (lane ? Math.PI / 2 : -Math.PI / 2), 1.6 * s, g.alpha);
    }
    // Santa's sleigh sweeps across every 9 s (and at the start), leaving gold sparkles.
    const CYCLE = 9;
    const ph = g.fresh > 0 ? 0.6 * (1 - g.fresh) : frac(t / CYCLE + i * 0.29);
    const pos = (u: number): [number, number, number] => {
      const sx = -B + u * 2 * B;
      const sy = 60 - Math.sin(u * Math.PI) * DEMO_R;
      return [vx + sx * s, vy + sy * s, Math.atan2(-Math.cos(u * Math.PI) * DEMO_R * Math.PI, 2 * B)];
    };
    if (ph < 0.6) {
      const u = ph / 0.6;
      pen.globalCompositeOperation = 'lighter';
      for (let q = 1; q <= 50; q++) {
        const uq = u - q / 60 / (CYCLE * 0.6);
        if (uq < 0) break;
        const a = 1 - q * 0.02;
        const [x, y] = pos(uq);
        disc(c, x - 8 * s + (hash(q, Math.floor(t * 30)) - 0.5) * 3 * s, y + (1 - a) * 14 * s, 1.3 * s, GOLD, a * g.alpha);
      }
      pen.globalCompositeOperation = 'source-over';
      const [x, y, ang] = pos(u);
      sleigh(c, x, y, ang, s * 1.2, g.alpha);
    }
    pen.globalCompositeOperation = 'lighter';
    startMoment(c, i, g, R);
  },
);

const crowdWave = effect(
  {
    id: 'crowd-wave', label: 'Crowd wave', about: 'The buildings round the venue light up in rings that roll outward like a stadium wave, with camera flashes popping on the roofs. Before it starts the crowd gathers; afterwards it spreads out again.',
    knobs: [REACH, knob('wave', 'Wave speed', 0.3, 3, 0.05, 1, '×')],
    uses: ['buildings'],
  },
  (c, i, g) => {
    const { p, t } = c;
    const pl = c.scene.places[i]!;
    const R = c.reach(i);
    const s = demoPx(c, R);
    if (g.phase === 'coming') {
      // The crowd gathers in towards the venue.
      const gather = spread(g);
      for (let j = 0; j < 30; j++) {
        const a = hash(j, i + 1) * TAU + Math.sin(t * 0.4 + j) * 0.05;
        const home = R * (0.18 + 0.2 * hash(i, j + 9));
        const r = home + (R - home) * (1 - gather) + Math.sin(t * 3 + j) * 1.2;
        p.dot(pl.x + Math.cos(a) * r, pl.y + Math.sin(a) * r, 1.3, pl.c, g.alpha * 0.9);
      }
      return startMoment(c, i, g, R);
    }
    const near = c.near(pl.x, pl.y, R);
    for (const n of near) {
      const dpx = (n.d / R) * DEMO_R;
      const ph = dpx / 42 - t * 1.6 * c.k.wave!;
      const w = Math.pow(Math.max(0, Math.cos(ph * TAU)), 4) * Math.max(0, 1 - (dpx * 0.8) / DEMO_R);
      const a = 0.85 * w * g.alpha;
      if (a > 0.02) p.footprint(c.scene.footprints[n.b]!, css(pl.c, a));
      if (g.fresh > 0) p.footprint(c.scene.footprints[n.b]!, css(WHITE, 0.5 * g.fresh));
    }
    // Camera flashes pop on the roofs.
    if (near.length) {
      for (let j = 0; j < 12; j++) {
        const period = 0.45 + hash(j, i + 4) * 0.3;
        const k = t / period + hash(j + 2, i);
        const f = frac(k) * period;
        if (f > 0.14) continue;
        const shot = Math.floor(k);
        const n = near[Math.floor(hash(j, shot) * near.length)]!;
        const [x, y] = p.x(n.x + (hash(shot, j + 1) - 0.5) * n.size * 0.8, n.y + (hash(shot + 1, j) - 0.5) * n.size * 0.8);
        bloom(c, x, y, 9 * s, WHITE, WHITE, (1 - f / 0.14) * g.alpha);
      }
    }
    startMoment(c, i, g, R);
  },
);

/** Street segments within a venue's reach (du), or a grid of streets round it where the site has none. */
function strings(c: Ctx, i: number, R: number): [number, number, number, number][] {
  const pl = c.scene.places[i]!;
  return c.memo(`s${i},${Math.round(R)}`, () => {
    const out: [number, number, number, number, number][] = [];
    for (const [a, b] of c.scene.edges) {
      const A = c.scene.nodes[a]!;
      const B = c.scene.nodes[b]!;
      // How near the street passes the venue, anywhere along it.
      const dx = B.x - A.x;
      const dy = B.y - A.y;
      const k = clamp(((pl.x - A.x) * dx + (pl.y - A.y) * dy) / Math.max(1e-9, dx * dx + dy * dy), 0, 1);
      const d = Math.hypot(A.x + dx * k - pl.x, A.y + dy * k - pl.y);
      if (d < R) out.push([A.x, A.y, B.x, B.y, d]);
    }
    out.sort((a, b) => a[4] - b[4]);
    if (out.length) return out.slice(0, 40).map(([ax, ay, bx, by]) => [ax, ay, bx, by] as [number, number, number, number]);
    // As in the demo: four streets one way and two the other.
    const k = R / DEMO_R;
    return [
      ...[-144, -58, 36, 128].map((x) => [pl.x + x * k, pl.y - R, pl.x + x * k, pl.y + R] as [number, number, number, number]),
      ...[-30, 52].map((y) => [pl.x - R, pl.y + y * k, pl.x + R, pl.y + y * k] as [number, number, number, number]),
    ];
  });
}

const festoon = effect(
  {
    id: 'festoon', label: 'Festoon lights', about: 'Warm bulbs string along the streets near the venue and twinkle, with embers drifting up from the square. The bulbs come on one by one before it starts and go out from the far end afterwards.',
    knobs: [REACH, knob('embers', 'Embers', 0, 3, 0.05, 1, '×')],
    uses: ['streets'],
  },
  (c, i, g) => {
    const { p, t } = c;
    const pl = c.scene.places[i]!;
    const R = c.reach(i);
    const [vx, vy] = p.x(pl.x, pl.y);
    const s = demoPx(c, R);
    const front = R * spread(g);
    // A warm pool of light over the square.
    bloom(c, vx, vy, p.l(R), WARM, WARM, 0.22 * g.alpha);
    const gap = (9 * R) / DEMO_R;
    strings(c, i, R).forEach(([ax, ay, bx, by], e) => {
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 1) return;
      const count = Math.max(1, Math.floor(len / gap));
      for (let q = 0; q <= count; q++) {
        const x = ax + ((bx - ax) * q) / count;
        const y = ay + ((by - ay) * q) / count;
        const d = Math.hypot(x - pl.x, y - pl.y);
        if (d > Math.min(R, front)) continue;
        const twinkle = 0.55 + 0.45 * Math.sin(t * 3 + hash(q, e) * 7);
        const a = twinkle * g.alpha * Math.max(0, 1 - (d * 0.6) / R) * (1 + g.fresh);
        const [px, py] = p.x(x, y);
        bloom(c, px, py, 5 * s, BULB, BULB_EDGE, a);
      }
    });
    // Embers drift up from the square.
    if (g.phase !== 'coming') {
      const n = Math.round(60 * c.k.embers!);
      const LIFE = 2.1;
      for (let j = 0; j < n; j++) {
        const k = t / LIFE + hash(j, i + 8);
        const age = frac(k) * LIFE;
        const round = Math.floor(k);
        const v = 0.4 + hash(j, round) * 0.6;
        const y = (hash(round, j + 1) - 0.5) * 30 - v * 60 * age;
        const x = (hash(j + 1, round) - 0.5) * 60 + Math.sin(y * 0.08) * 4;
        disc(c, vx + x * s, vy + y * s, 1.4 * s, EMBER, (1 - age / LIFE) * g.alpha);
      }
    }
    startMoment(c, i, g, R);
  },
);

/** A loop from the venue past nearby sights and back along streets at right angles: other places, else the largest buildings, else a ring. */
function route(c: Ctx, i: number, R: number): { pts: [number, number][]; sights: [number, number][]; cum: number[] } {
  const pl = c.scene.places[i]!;
  return c.memo(`r${i},${Math.round(R)}`, () => {
    const seen = new Set<string>([`${Math.round(pl.x)},${Math.round(pl.y)}`]);
    const others: [number, number, number][] = [];
    for (const q of c.scene.places) {
      const key = `${Math.round(q.x)},${Math.round(q.y)}`;
      const d = Math.hypot(q.x - pl.x, q.y - pl.y);
      if (seen.has(key) || d > R * 2.2) continue;
      seen.add(key);
      others.push([q.x, q.y, d]);
    }
    let sights = others.sort((a, b) => a[2] - b[2]).slice(0, 5).map(([x, y]) => [x, y] as [number, number]);
    if (sights.length < 3) {
      const big = c.near(pl.x, pl.y, R).slice(0, 40).sort((a, b) => b.size - a.size);
      for (const n of big) if (sights.length < 5 && n.d > R * 0.25) sights.push([n.x, n.y]);
    }
    if (sights.length < 3) sights = Array.from({ length: 5 }, (_, j) => [pl.x + Math.cos(j * 1.26 + i) * R * 0.7, pl.y + Math.sin(j * 1.26 + i) * R * 0.7]);
    sights.sort((a, b) => Math.atan2(a[1] - pl.y, a[0] - pl.x) - Math.atan2(b[1] - pl.y, b[0] - pl.x));
    const stops: [number, number][] = [[pl.x, pl.y], ...sights, [pl.x, pl.y]];
    // Turn corners like streets do: along, then across.
    const pts: [number, number][] = [stops[0]!];
    for (let q = 1; q < stops.length; q++) {
      const [ax, ay] = stops[q - 1]!;
      const [bx, by] = stops[q]!;
      if (Math.abs(bx - ax) > 1 && Math.abs(by - ay) > 1) pts.push(q % 2 ? [bx, ay] : [ax, by]);
      pts.push([bx, by]);
    }
    const cum = [0];
    for (let q = 1; q < pts.length; q++) cum.push(cum[q - 1]! + Math.hypot(pts[q]![0] - pts[q - 1]![0], pts[q]![1] - pts[q - 1]![1]));
    return { pts, sights, cum };
  });
}

function along(r: { pts: [number, number][]; cum: number[] }, s: number): [number, number] {
  let q = 1;
  while (q < r.cum.length - 1 && r.cum[q]! < s) q++;
  const a = r.pts[q - 1]!;
  const b = r.pts[q]!;
  const seg = r.cum[q]! - r.cum[q - 1]!;
  const k = seg > 0 ? clamp((s - r.cum[q - 1]!) / seg, 0, 1) : 0;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
}

const tours = effect(
  {
    id: 'tours', label: 'Tour travellers', about: 'Little glowing travellers follow the tour route through the streets, and the sights they pass light up as they go by. The route draws itself in before it starts.',
    knobs: [REACH, knob('groups', 'Groups', 1, 6, 1, 3)],
    uses: ['buildings'],
  },
  (c, i, g) => {
    const { p, t } = c;
    const pen = p.pen;
    const pl = c.scene.places[i]!;
    const R = c.reach(i);
    const s = demoPx(c, R);
    const r = route(c, i, R);
    const L = r.cum.at(-1)!;
    if (L <= 0) return;
    const light = lighten(pl.c, 0.45);
    // The route, dashed and moving.
    const shown = L * spread(g);
    pen.save();
    pen.setLineDash([3 * s, 6 * s]);
    pen.lineDashOffset = -t * 20 * s;
    pen.strokeStyle = css(pl.c, 0.12 + 0.25 * g.alpha);
    pen.lineWidth = Math.max(1, 2 * s);
    pen.beginPath();
    let done = 0;
    for (let q = 0; q < r.pts.length && done <= shown; q++) {
      const [x, y] = q === 0 ? r.pts[0]! : r.cum[q]! <= shown ? r.pts[q]! : along(r, shown);
      const [px, py] = p.x(x, y);
      if (q === 0) pen.moveTo(px, py);
      else pen.lineTo(px, py);
      done = r.cum[q]!;
    }
    pen.stroke();
    pen.restore();
    if (g.phase === 'coming') return startMoment(c, i, g, R);
    const groups = Math.round(c.k.groups!);
    const pace = (55 * R) / DEMO_R;
    const heads = Array.from({ length: groups }, (_, j) => (t * pace + (j * L) / groups) % L);
    // The buildings a group passes light up.
    const reachLit = (40 * R) / DEMO_R;
    const spots = heads.map((h) => along(r, h));
    for (const n of c.near(pl.x, pl.y, R * 2.2)) {
      let lit = 0;
      for (const [x, y] of spots) lit = Math.max(lit, 1 - Math.hypot(n.x - x, n.y - y) / reachLit);
      if (lit > 0.02) p.footprint(c.scene.footprints[n.b]!, css(pl.c, 0.7 * lit * g.alpha));
    }
    // Each group is a glowing head with a tail behind it.
    for (const h of heads) {
      for (let j = 25; j >= 0; j--) {
        const [x, y] = p.x(...along(r, (h - (j * 4 * R) / DEMO_R + L) % L));
        disc(c, x, y, 3.2 * (1 - j / 30) * s, light, (1 - j / 26) * 0.8 * g.alpha);
      }
    }
    for (const [sx, sy] of r.sights) {
      let lit = 0;
      for (const [x, y] of spots) lit = Math.max(lit, 1 - Math.hypot(x - sx, y - sy) / reachLit);
      p.glow(sx, sy, 10 + 14 * lit, pl.c, (0.15 + 0.7 * lit) * g.alpha);
    }
    startMoment(c, i, g, R);
  },
);

const SIX = [lightCones, paint, snow, crowdWave, festoon, tours];

/** Words that suggest an effect for a kind of event, tried in this order (English and Swedish). */
const HINTS: [string, RegExp][] = [
  ['snow', /christmas|xmas|\bjul(?!i)|advent|lucia|santa|tomte|winter|vinter/i],
  ['tours', /tour|guid|visning|vandring|promenad|sightseeing|walk/i],
  ['light-cones', /concert|konsert|music|musik|club|klubb|gig|live|jazz|opera|show|dans|dance|nightlife|nöjesliv/i],
  ['paint', /\bart\b|\barts\b|konst|exhibit|utställ|galler|design|museum|museer|craft|hantverk/i],
  ['crowd-wave', /sport|match|football|fotboll|hockey|arena|stadium|race|lopp|marathon|festival|game/i],
  ['festoon', /food|\bmat\b|market|marknad|restaurang|restaurant|\bbar\b|\bpub\b|party|fest|kväll|night/i],
];

/** The effect a kind of event gets unless the author picks one: by its words, else festoon lights. */
export function eventEffectFor(...texts: unknown[]): string {
  for (const [id, re] of HINTS) if (texts.some((s) => typeof s === 'string' && re.test(s))) return id;
  return 'festoon';
}

/** The ids of the six effects, for pickers. */
export const EVENT_EFFECT_IDS = SIX.map((m) => m.id);

/** The places in `idx` as their own place data, for one effect of a mix. */
function partOf(data: PlaceData, idx: number[]): PlaceData {
  return { ...data, places: idx.map((i) => data.places[i]!), activity: (j, t) => data.activity(idx[j]!, t), flows: [], links: [] };
}

const mix: PlaceMotionDef = {
  id: 'event-mix', group: 'Event effects', label: 'Each kind its own', about: 'Each kind of event gets its own effect: concerts their light cones, exhibitions paint, Christmas markets snow. Pick the effect for each kind below.',
  data: 'events', columns: ['start', 'end', 'group', 'category'], extra: EXTRA,
  knobs: [REACH],
  uses: ['streets', 'buildings'],
  create(env) {
    const rows = env.rows ?? [];
    const by = typeof env.options?.effects_by === 'string' ? env.options.effects_by : 'group';
    const chosen = (env.options?.effects && typeof env.options.effects === 'object' ? env.options.effects : {}) as Record<string, string>;
    const parts = new Map<string, number[]>();
    env.data.places.forEach((pl, i) => {
      const row = rows[i] ?? {};
      const kind = row[by] ?? row.category ?? pl.category;
      const pick = typeof kind === 'string' && EVENT_EFFECT_IDS.includes(chosen[kind] ?? '') ? chosen[kind]! : eventEffectFor(kind, row.category, row.name, row.title);
      parts.set(pick, [...(parts.get(pick) ?? []), i]);
    });
    const motions = [...parts].map(([id, idx]) =>
      SIX.find((m) => m.id === id)!.create({
        ...env,
        data: partOf(env.data, idx),
        rows: idx.map((i) => rows[i] ?? {}),
        fitTo: env.fitTo ?? env.data,
        envelope: env.envelope ? (j, time) => env.envelope!(idx[j]!, time) : (j, time) => ambientGlow(idx[j]!, time),
      }),
    );
    return { draw: (view, time, alpha) => motions.forEach((m) => m.draw(view, time, alpha)) };
  },
};

/** The event effects (#830): the mix first, then the six. */
export const EVENT_EFFECTS: readonly PlaceMotionDef[] = [mix, ...SIX];
