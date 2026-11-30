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

/** A soft cone of light from (x, y) in pixels. */
function cone(c: Ctx, x: number, y: number, len: number, ang: number, half: number, col: Rgba, a: number) {
  if (len < 1 || a <= 0) return;
  const pen = c.p.pen;
  const gr = pen.createRadialGradient(x, y, 0, x, y, len);
  gr.addColorStop(0, css(col, a));
  gr.addColorStop(0.55, css(col, a * 0.35));
  gr.addColorStop(1, css(col, 0));
  pen.fillStyle = gr;
  pen.beginPath();
  pen.moveTo(x, y);
  pen.arc(x, y, len, ang - half, ang + half);
  pen.closePath();
  pen.fill();
}

const angleGap = (a: number, b: number) => Math.abs(((((a - b) % TAU) + TAU + Math.PI) % TAU) - Math.PI);

const RED: Rgba = [230, 57, 70, 1];
const GREEN: Rgba = [45, 205, 140, 1];
const GOLD: Rgba = [255, 207, 107, 1];
const EMBER: Rgba = [255, 138, 61, 1];
const BROWN: Rgba = [176, 120, 72, 1];

// ---- The six effects ---------------------------------------------------------------

const lightCones = effect(
  {
    id: 'light-cones', label: 'Concert light', about: 'Light cones sweep out from the venue and catch the roofs around it. Before it starts one beam searches; at the start the cones open.',
    knobs: [REACH, knob('beams', 'Beams', 2, 8, 1, 4)],
    uses: ['buildings'],
  },
  (c, i, g) => {
    const { p, t } = c;
    const pl = c.scene.places[i]!;
    const R = c.reach(i);
    const [vx, vy] = p.x(pl.x, pl.y);
    const beams: { ang: number; half: number; len: number; col: Rgba }[] = [];
    if (g.phase === 'coming') beams.push({ ang: t * 0.7 + i, half: 0.08, len: 0.4 + 0.5 * spread(g), col: WHITE });
    else {
      const n = Math.round(c.k.beams!);
      const grow = g.phase === 'starting' ? ease(1 - g.fresh) : 1;
      const half = g.phase === 'winding' ? 0.07 + 0.1 * spread(g) : 0.17;
      for (let j = 0; j < n; j++) beams.push({ ang: (j * TAU) / n + t * 0.3 * (j % 2 ? 1 : -1) + 0.55 * Math.sin(t * 0.9 + j * 1.7 + i), half, len: grow, col: j % 2 ? WHITE : pl.c });
    }
    const lenPx = p.l(R);
    for (const b of beams) cone(c, vx, vy, lenPx * b.len, b.ang, b.half, b.col, g.alpha * 0.65);
    // Roofs in a beam catch its light.
    if (g.phase !== 'coming') {
      for (const n of c.near(pl.x, pl.y, R)) {
        const [bx, by] = p.x(n.x, n.y);
        const ang = Math.atan2(by - vy, bx - vx);
        let lit = 0;
        let col = pl.c;
        for (const b of beams) {
          const reachOf = R * b.len;
          if (n.d > reachOf) continue;
          const width = b.half + Math.atan2(n.size / 2, Math.max(1, n.d));
          const gap = angleGap(ang, b.ang);
          const v = gap < width ? (1 - gap / width) * (1 - (0.6 * n.d) / reachOf) : 0;
          if (v > lit) [lit, col] = [v, b.col];
        }
        if (lit > 0.02) p.footprint(c.scene.footprints[n.b]!, css(col, 0.6 * lit * g.alpha));
      }
    }
    startMoment(c, i, g, R);
  },
);

const paint = effect(
  {
    id: 'paint', label: 'Paint and colour', about: 'Paint swirls out from the venue and fills the buildings around it, nearest first. Before it starts a single stroke circles; at the start colour splashes out.',
    knobs: [REACH, knob('swirls', 'Swirls', 2, 10, 1, 5), knob('fill_s', 'Fills in', 1, 30, 1, 6, ' s')],
    uses: ['buildings'],
  },
  (c, i, g) => {
    const { p, t } = c;
    const pl = c.scene.places[i]!;
    const R = c.reach(i);
    const slots = c.env.palette.slots;
    const hues = [pl.c, hexRgba(slots.cat3), hexRgba(slots.cat4), hexRgba(slots.warm)];
    // Buildings fill nearest first.
    if (g.phase !== 'coming') {
      const front = R * (g.age === Infinity ? 1 : clamp(g.age / c.k.fill_s!, 0, 1)) * 1.05;
      for (const n of c.near(pl.x, pl.y, R)) {
        if (n.d > front) break;
        const level = clamp((front - n.d) / (0.25 * R), 0, 1);
        const col = hues[(n.b + i) % hues.length]!;
        p.footprint(c.scene.footprints[n.b]!, css(col, 0.42 * level * g.alpha));
        p.dot(n.x, n.y, 1.2, col, 0.7 * level * g.alpha);
      }
    }
    // Swirling strokes.
    const arms = g.phase === 'coming' ? 1 : Math.round(c.k.swirls!);
    const reach = g.phase === 'coming' ? 0.35 + 0.3 * spread(g) : g.phase === 'starting' ? ease(1 - g.fresh) : g.phase === 'winding' ? spread(g) : 1;
    for (let j = 0; j < arms; j++) {
      const col = hues[j % hues.length]!;
      let prev: [number, number] | null = null;
      for (let q = 0; q <= 16; q++) {
        const s = q / 16;
        const r = R * 0.85 * s * reach;
        const th = (j * TAU) / arms + s * 2.6 + t * 0.7;
        const at: [number, number] = [pl.x + Math.cos(th) * r, pl.y + Math.sin(th) * r];
        if (prev) p.line(prev[0], prev[1], at[0], at[1], col, g.alpha * 0.75 * (1 - 0.6 * s), 3.2 * (1 - s) + 0.7);
        prev = at;
      }
    }
    // The start: blobs of colour thrown out.
    if (g.fresh > 0) {
      for (let j = 0; j < 10; j++) {
        const a = hash(i, j) * TAU;
        const r = R * 0.7 * ease(1 - g.fresh) * (0.5 + 0.5 * hash(j, i));
        p.glow(pl.x + Math.cos(a) * r, pl.y + Math.sin(a) * r, 12, hues[j % hues.length]!, g.fresh);
      }
    }
    startMoment(c, i, g, R);
  },
);

const snow = effect(
  {
    id: 'snow', label: 'Snow and Santa', about: 'Snow falls round the venue and settles on the roofs; elves scurry, presents appear, and Santa’s sleigh flies over at the start and now and then.',
    knobs: [REACH, knob('snow', 'Snowfall', 0.2, 3, 0.05, 1, '×')],
    uses: ['buildings'],
  },
  (c, i, g) => {
    const { p, t } = c;
    const pl = c.scene.places[i]!;
    const R = c.reach(i);
    const settle = g.phase === 'coming' ? 0 : g.age === Infinity ? 1 : clamp(g.age / 8, 0, 1);
    // Roofs turn white as the snow settles.
    for (const n of c.near(pl.x, pl.y, R)) p.footprint(c.scene.footprints[n.b]!, css(WHITE, 0.3 * settle * g.alpha * (1 - (0.5 * n.d) / R)));
    // Flakes drift down and fade.
    const flakes = Math.round(44 * c.k.snow! * (g.phase === 'coming' ? 0.3 : 1));
    for (let j = 0; j < flakes; j++) {
      const a = hash(j, i) * TAU;
      const r = Math.sqrt(hash(i + 7, j)) * R;
      const life = frac(t * 0.22 + hash(j + 3, i));
      const x = pl.x + Math.cos(a) * r + Math.sin(t * 0.8 + j) * 3;
      const y = pl.y + Math.sin(a) * r + life * 7;
      p.dot(x, y, 0.9 + hash(j, 5) * 0.9, WHITE, Math.sin(life * Math.PI) * g.alpha * 0.85);
    }
    if (g.phase !== 'coming') {
      // Presents beside the nearest buildings.
      const spots = c.near(pl.x, pl.y, R).slice(0, 6);
      spots.forEach((n, j) => {
        const [x, y] = p.x(n.x + (n.size / 2 + 3) * Math.cos(j * 2.4), n.y + (n.size / 2 + 3) * Math.sin(j * 2.4));
        const s = p.m(3.4) * settle;
        if (s < 1) return;
        p.pen.fillStyle = css([RED, GREEN, GOLD][j % 3]!, g.alpha);
        p.pen.fillRect(x - s / 2, y - s / 2, s, s);
        p.pen.fillStyle = css(WHITE, g.alpha * 0.9);
        p.pen.fillRect(x - s / 2, y - s / 10, s, s / 5);
        p.pen.fillRect(x - s / 10, y - s / 2, s / 5, s);
      });
      // Elves scurry round the venue.
      for (let j = 0; j < 6; j++) {
        const a = t * 1.5 * (j % 2 ? 1 : -1) + j * 1.3;
        const r = R * (0.22 + 0.12 * Math.sin(t * 2.3 + j));
        p.dot(pl.x + Math.cos(a) * r, pl.y + Math.sin(a) * r, 1.7, j % 2 ? GREEN : RED, g.alpha);
      }
      // Santa's sleigh: across the reach at the start, then now and then.
      const cyc = frac(t * 0.05 + i * 0.31);
      const s = g.fresh > 0 ? 1 - g.fresh : cyc < 0.3 ? cyc / 0.3 : -1;
      if (s >= 0) {
        const a0 = i * 2.1;
        const pos = (u: number): [number, number] => {
          const along = (u * 2 - 1) * R * 1.15;
          const bulge = Math.sin(u * Math.PI) * R * 0.45;
          return [pl.x + Math.cos(a0) * along - Math.sin(a0) * bulge, pl.y + Math.sin(a0) * along + Math.cos(a0) * bulge];
        };
        for (let q = 1; q <= 12; q++) {
          const u = s - q * 0.018;
          if (u < 0) break;
          const [x, y] = pos(u);
          p.glow(x, y, 7 - q * 0.4, GOLD, (1 - q / 13) * 0.8 * g.alpha);
        }
        const [sx, sy] = pos(s);
        const [nx, ny] = pos(Math.min(1, s + 0.01));
        const dir = Math.atan2(ny - sy, nx - sx);
        p.dot(sx, sy, 2.6, RED, g.alpha);
        for (let q = 1; q <= 4; q++) p.dot(sx + Math.cos(dir) * q * 4.5, sy + Math.sin(dir) * q * 4.5, 1.5, BROWN, g.alpha);
        p.dot(sx + Math.cos(dir) * 19.5, sy + Math.sin(dir) * 19.5, 0.9, RED, g.alpha);
      }
    }
    startMoment(c, i, g, R);
  },
);

const crowdWave = effect(
  {
    id: 'crowd-wave', label: 'Crowd wave', about: 'A wave rolls over the buildings round the venue and cameras flash. Before it starts the crowd gathers; afterwards it spreads out again.',
    knobs: [REACH, knob('wave_s', 'Wave every', 1, 6, 0.1, 2.6, ' s')],
    uses: ['buildings'],
  },
  (c, i, g) => {
    const { p, t } = c;
    const pl = c.scene.places[i]!;
    const R = c.reach(i);
    // The crowd: in towards the venue while it is coming up, out again as it winds down.
    const gather = g.phase === 'coming' ? spread(g) : g.phase === 'winding' ? spread(g) : 1;
    for (let j = 0; j < 30; j++) {
      const a = hash(j, i + 1) * TAU + Math.sin(t * 0.4 + j) * 0.05;
      const home = R * (0.18 + 0.2 * hash(i, j + 9));
      const r = home + (R - home) * (1 - gather) + Math.sin(t * 3 + j) * 1.2;
      p.dot(pl.x + Math.cos(a) * r, pl.y + Math.sin(a) * r, 1.3, pl.c, g.alpha * 0.9);
    }
    if (g.phase !== 'coming') {
      const wr = frac(t / c.k.wave_s!) * R;
      for (const n of c.near(pl.x, pl.y, R)) {
        const band = Math.exp(-(((n.d - wr) / (0.2 * R)) ** 2));
        const a = 0.55 * band * g.alpha + 0.5 * g.fresh;
        if (a > 0.02) p.footprint(c.scene.footprints[n.b]!, css(g.fresh > band ? WHITE : pl.c, a));
      }
      // Camera flashes.
      for (let j = 0; j < 14; j++) {
        const f = (t * 0.9 + hash(j, i + 4) * 1.7) % 1.7;
        if (f > 0.09) continue;
        const a = hash(j + 2, i) * TAU;
        const r = Math.sqrt(hash(i, j + 2)) * R * 0.9;
        const x = pl.x + Math.cos(a) * r;
        const y = pl.y + Math.sin(a) * r;
        p.glow(x, y, 9, WHITE, (1 - f / 0.09) * g.alpha);
        p.dot(x, y, 0.9, WHITE, g.alpha);
      }
    }
    startMoment(c, i, g, R);
  },
);

/** Street segments within a venue's reach (du), or spokes round it where the site has no streets. */
function strings(c: Ctx, i: number, R: number): [number, number, number, number][] {
  const pl = c.scene.places[i]!;
  return c.memo(`s${i},${Math.round(R)}`, () => {
    const out: [number, number, number, number, number][] = [];
    for (const [a, b] of c.scene.edges) {
      const A = c.scene.nodes[a]!;
      const B = c.scene.nodes[b]!;
      const d = Math.min(Math.hypot(A.x - pl.x, A.y - pl.y), Math.hypot(B.x - pl.x, B.y - pl.y));
      if (d < R) out.push([A.x, A.y, B.x, B.y, d]);
    }
    out.sort((a, b) => a[4] - b[4]);
    if (out.length) return out.slice(0, 30).map(([ax, ay, bx, by]) => [ax, ay, bx, by] as [number, number, number, number]);
    return Array.from({ length: 6 }, (_, j) => {
      const a = (j * TAU) / 6 + 0.3;
      return [pl.x + Math.cos(a) * R * 0.15, pl.y + Math.sin(a) * R * 0.15, pl.x + Math.cos(a) * R * 0.9, pl.y + Math.sin(a) * R * 0.9] as [number, number, number, number];
    });
  });
}

const festoon = effect(
  {
    id: 'festoon', label: 'Festoon lights', about: 'Strings of lights hang along the streets round the venue and embers drift up. The bulbs come on one by one before it starts and go out from the far end afterwards.',
    knobs: [REACH, knob('embers', 'Embers', 0, 3, 0.05, 1, '×')],
    uses: ['streets'],
  },
  (c, i, g) => {
    const { p, t } = c;
    const pl = c.scene.places[i]!;
    const R = c.reach(i);
    const front = R * spread(g);
    const colours = [GOLD, pl.c, [255, 236, 200, 1] as Rgba];
    strings(c, i, R).forEach(([ax, ay, bx, by], e) => {
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 1) return;
      const nx = -(by - ay) / len;
      const ny = (bx - ax) / len;
      const count = Math.max(2, Math.floor(len / 9));
      const sag = Math.min(4, len * 0.08);
      for (let q = 0; q <= count; q++) {
        const s = q / count;
        const bend = Math.sin(Math.PI * s) * sag;
        const x = ax + (bx - ax) * s + nx * bend;
        const y = ay + (by - ay) * s + ny * bend;
        if (Math.hypot(x - pl.x, y - pl.y) > front) continue;
        const twinkle = 0.65 + 0.35 * Math.sin(t * 3 + q * 1.7 + e * 0.9);
        const col = colours[(q + e) % colours.length]!;
        p.glow(x, y, 6 * (1 + g.fresh), col, 0.5 * twinkle * g.alpha);
        p.dot(x, y, 1.2, col, twinkle * g.alpha);
      }
    });
    // Embers drift up and away.
    if (g.phase !== 'coming') {
      const n = Math.round(16 * c.k.embers!);
      for (let j = 0; j < n; j++) {
        const life = frac(t * 0.4 + hash(j, i + 8));
        const a = hash(i + 8, j) * TAU + Math.sin(t + j) * 0.2;
        const r0 = Math.sqrt(hash(j, 21)) * R * 0.45;
        const r = r0 + life * R * 0.35;
        p.glow(pl.x + Math.cos(a) * r, pl.y + Math.sin(a) * r, 4, EMBER, (1 - life) * 0.8 * g.alpha);
      }
    }
    startMoment(c, i, g, R);
  },
);

/** A loop from the venue past nearby sights and back: other places, else the largest buildings, else a ring. */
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
    const pts: [number, number][] = [[pl.x, pl.y], ...sights, [pl.x, pl.y]];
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
    id: 'tours', label: 'Tour travellers', about: 'Groups of travellers walk a loop from the venue past the sights nearby, and each sight lights up as they pass. The route draws itself in before it starts.',
    knobs: [REACH, knob('groups', 'Groups', 1, 6, 1, 3)],
    uses: ['buildings'],
  },
  (c, i, g) => {
    const { p, t } = c;
    const pl = c.scene.places[i]!;
    const R = c.reach(i);
    const r = route(c, i, R);
    const L = r.cum.at(-1)!;
    if (L <= 0) return;
    // The route, as a dotted line.
    const shown = L * spread(g);
    for (let s = 0; s < shown; s += 7) {
      const [x, y] = along(r, s);
      p.dot(x, y, 0.9, pl.c, 0.4 * g.alpha);
    }
    const walkers: [number, number][] = [];
    if (g.phase !== 'coming') {
      const groups = Math.round(c.k.groups!);
      for (let j = 0; j < groups; j++) {
        const head = (t * 22 + (j * L) / groups) % L;
        for (let q = 0; q < 4; q++) {
          const [x, y] = along(r, (head - q * 3 + L) % L);
          walkers.push([x, y]);
          if (q === 0) p.glow(x, y, 8, pl.c, 0.5 * g.alpha);
          p.dot(x, y, 1.4, WHITE, g.alpha);
        }
      }
    }
    // Sights light up as travellers pass.
    for (const [sx, sy] of r.sights) {
      let lit = 0;
      for (const [x, y] of walkers) lit = Math.max(lit, 1 - Math.hypot(x - sx, y - sy) / 16);
      p.glow(sx, sy, 14 + 16 * lit, pl.c, (0.2 + 0.8 * lit) * g.alpha);
      if (lit > 0.3) p.ring(sx, sy, 5 + 9 * lit, WHITE, lit * g.alpha * 0.8, 1.5);
      p.dot(sx, sy, 1.6, WHITE, (0.4 + 0.6 * lit) * g.alpha);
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
