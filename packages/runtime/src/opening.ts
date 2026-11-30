import type { SiteInfo } from '@mrstudio/sdk';

import { buildClock, LIFT_AT, PRELUDE_SHARE } from './opening-time.ts';

export { DEFAULT_LENGTH_MS } from './opening-time.ts';


/**
 * The signature opening (#697): the place builds itself on a dark table. Streets trace in as
 * light lines from the middle of the site outwards, then the buildings fill in, then the trees,
 * and the dark lifts as the layers at rest fade in. It is drawn from the table's own streets,
 * buildings and trees, so every table has one without authoring. 2D, top down. (The sun's sweep
 * after the build, #775, was taken out again in #816.)
 */

type Position = [number, number];

export interface Opening {
  /** The middle of the site, where the build starts and the light wave of the reveal rises from. */
  centre: Position;
  /** Each street as a line, with the part of the build (0 to 1) at which it starts tracing. */
  streets: { line: Position[]; at: number }[];
  buildings: { ring: Position[]; at: number }[];
  trees: { point: Position; at: number }[];
  /** The table's corners, for the light that traces its border in the quiet start (#790): top left, top right, bottom right, bottom left. */
  corners?: Position[];
}

/**
 * The build's phases. Streets, buildings and trees are parts of the build's progress (buildClock),
 * which follows the music; the lift and the wave are parts of its length. The dark lifts over the last part.
 */
export const PHASES = {
  streets: [0, 0.45],
  buildings: [0.3, 0.7],
  trees: [0.55, 0.8],
  lift: [LIFT_AT, 1],
  /** The reveal's flourish (#784): a wave of light running out from the middle as the dark lifts (0.15 s before it to 1.1 s after, at normal). */
  wave: [LIFT_AT - 0.027, LIFT_AT + 0.205],
} as const;

/** Features drawn at most of each kind, so a city stays smooth on the studio projector. */
const MOST = 6000;

type Geometry = { type: string; coordinates: unknown } | null | undefined;

function linesOf(geometry: Geometry): Position[][] {
  if (!geometry) return [];
  const c = geometry.coordinates as never;
  switch (geometry.type) {
    case 'LineString':
      return [c];
    case 'MultiLineString':
    case 'Polygon':
      return c;
    case 'MultiPolygon':
      return (c as Position[][][]).map((polygon) => polygon[0]!).filter(Boolean);
    default:
      return [];
  }
}

function pointsOf(geometry: Geometry): Position[] {
  if (!geometry) return [];
  if (geometry.type === 'Point') return [geometry.coordinates as Position];
  if (geometry.type === 'MultiPoint') return geometry.coordinates as Position[];
  return [];
}

/**
 * Orders the site's features by how far they are from the middle, as a part of the phase they
 * belong to: the nearest starts first. Distances are in degrees scaled by latitude, which is
 * plenty for an order.
 */
export function planOpening(
  centre: Position,
  data: { streets: Geometry[]; buildings: Geometry[]; trees: Geometry[] },
  corners?: Position[],
): Opening {
  const k = Math.cos((centre[1] * Math.PI) / 180);
  const away = (p: Position) => Math.hypot((p[0] - centre[0]) * k, p[1] - centre[1]);
  const nearest = (line: Position[]) => Math.min(...line.map(away));
  const middle = (ring: Position[]) => away([ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length]);
  // A street traces outwards from its point nearest the middle: a long one is two halves.
  const outwards = (line: Position[]): Position[][] => {
    let i = 0;
    line.forEach((p, j) => (away(p) < away(line[i]!) ? (i = j) : 0));
    return [line.slice(0, i + 1).reverse(), line.slice(i)].filter((half) => half.length > 1);
  };
  const streets = data.streets
    .flatMap(linesOf)
    .filter((l) => l.length > 1)
    .slice(0, MOST)
    .flatMap(outwards)
    .map((line) => ({ line, d: nearest(line) }));
  const buildings = data.buildings
    .flatMap((g) => (g?.type === 'Polygon' ? [linesOf(g)[0]!] : g?.type === 'MultiPolygon' ? linesOf(g) : []))
    .filter((ring) => ring && ring.length > 2)
    .slice(0, MOST)
    .map((ring) => ({ ring, d: middle(ring) }));
  const trees = data.trees.flatMap(pointsOf).slice(0, MOST).map((point) => ({ point, d: away(point) }));
  const far = Math.max(1e-9, ...streets.map((s) => s.d), ...buildings.map((b) => b.d), ...trees.map((t) => t.d));
  return {
    centre,
    streets: streets.map(({ line, d }) => ({ line, at: d / far })),
    buildings: buildings.map(({ ring, d }) => ({ ring, at: d / far })),
    trees: trees.map(({ point, d }) => ({ point, at: d / far })),
    ...(corners?.length === 4 ? { corners } : {}),
  };
}

/** How far along a feature starting at `at` of its phase is at time `t` (0 to 1 of the build). */
export function progress(t: number, phase: readonly [number, number], at: number, own = 0.35): number {
  const [from, to] = phase;
  const start = from + (to - from - own * (to - from)) * at;
  return Math.min(1, Math.max(0, (t - start) / (own * (to - from))));
}

/** How dark the table is under the drawing at time `t`: full until the lift, then gone. */
export function darkness(t: number): number {
  const [from, to] = PHASES.lift;
  return 1 - Math.min(1, Math.max(0, (t - from) / (to - from)));
}

/** Whether the opening has anything to build: a table without streets or buildings fades instead. */
export const hasShape = (opening: Opening): boolean => opening.streets.length + opening.buildings.length > 0;

/** Loads the table's streets, buildings and trees. A missing file is just left out. */
export async function loadOpening(site: SiteInfo): Promise<Opening> {
  const load = async (names: string[]): Promise<Geometry[]> => {
    const all = await Promise.all(
      names.map((name) => {
        const path = site.data?.[name];
        if (typeof path !== 'string') return Promise.resolve([]);
        return fetch(`/site/${path}`)
          .then((r) => (r.ok ? (r.json() as Promise<{ features?: { geometry: Geometry }[] }>) : { features: [] }))
          .then((c) => (Array.isArray(c.features) ? c.features : []).map((f) => f.geometry))
          .catch(() => []);
      }),
    );
    return all.flat();
  };
  const [streets, buildings, trees] = await Promise.all([load(['roads', 'walkways']), load(['buildings']), load(['trees'])]);
  const [a, , b] = site.corners;
  const centre: Position = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  return planOpening(centre, { streets, buildings, trees }, site.corners.map(([x, y]) => [x, y] as Position));
}

const STREET = 'rgb(214 228 255)';
const BUILDING = 'rgb(201 211 230)';
const TREE = 'rgb(140 214 150)';

/** A soft round glow, drawn once and stamped where it is needed: cheaper than a blur per frame. */
let glowSprite: HTMLCanvasElement | OffscreenCanvas | null = null;
function glow(): HTMLCanvasElement | OffscreenCanvas | null {
  if (glowSprite) return glowSprite;
  const size = 64;
  const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(size, size) : typeof document === 'object' ? Object.assign(document.createElement('canvas'), { width: size, height: size }) : null;
  const c = canvas?.getContext('2d') as CanvasRenderingContext2D | null | undefined;
  if (!canvas || !c) return null;
  const g = c.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgb(255 255 255 / 1)');
  g.addColorStop(0.18, 'rgb(225 236 255 / 0.85)');
  g.addColorStop(0.5, 'rgb(150 190 255 / 0.25)');
  g.addColorStop(1, 'rgb(120 170 255 / 0)');
  c.fillStyle = g;
  c.fillRect(0, 0, size, size);
  glowSprite = canvas;
  return canvas;
}

/** The point `along` (0 to 1) of the way down a line of pixels `length` long. */
function pointAlong(pts: Position[], length: number, along: number): Position {
  let left = length * along;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1]!;
    const [bx, by] = pts[i]!;
    const step = Math.hypot(bx - ax, by - ay);
    if (left <= step) {
      const f = step ? left / step : 0;
      return [ax + (bx - ax) * f, ay + (by - ay) * f];
    }
    left -= step;
  }
  return pts[pts.length - 1]!;
}

/** How strongly the table's border glows at time `t` (0 to 1 of the build), and how far round its light has run (#790). */
export function borderAt(t: number): { traced: number; glow: number } {
  const traced = Math.min(1, Math.max(0, t / PRELUDE_SHARE));
  const eased = 1 - (1 - traced) ** 2;
  // It breathes up with the swell to the reveal, flares as the dark lifts, then hands over to the ambient glow.
  const swell = t <= PRELUDE_SHARE ? 0.55 : 0.55 + 0.35 * Math.min(1, (t - PRELUDE_SHARE) / (LIFT_AT - PRELUDE_SHARE)) ** 1.5;
  const flare = t < LIFT_AT ? 0 : Math.sin(Math.PI * Math.min(1, (t - LIFT_AT) / 0.19)) * 0.9;
  const out = 1 - Math.min(1, Math.max(0, (t - LIFT_AT - 0.095) / (1 - LIFT_AT - 0.095))) ** 0.8;
  return { traced: eased, glow: (swell + flare) * out };
}

/**
 * The light around the table's border (#790). In the quiet start two sparks leave the middle
 * of the front edge and run round both ways, meeting at the back as the harp's first note
 * starts the streets; the border then breathes up with the swell, flares at the reveal and fades
 * as the ambient glow outside the table takes over.
 */
function drawBorder(context: CanvasRenderingContext2D, corners: Position[], t: number, sprite: HTMLCanvasElement | OffscreenCanvas | null): void {
  const { traced, glow: strength } = borderAt(t);
  if (strength <= 0.001 || corners.length !== 4) return;
  const [tl, tr, br, bl] = corners as [Position, Position, Position, Position];
  // From the middle of the front (bottom) edge, round each way to the middle of the back edge.
  const front: Position = [(bl[0] + br[0]) / 2, (bl[1] + br[1]) / 2];
  const back: Position = [(tl[0] + tr[0]) / 2, (tl[1] + tr[1]) / 2];
  const ways: Position[][] = [
    [front, br, tr, back],
    [front, bl, tl, back],
  ];
  // Sized by the table, not in metres: the border reads the same on a small model and a large one.
  const width = Math.max(1.5, Math.hypot(br[0] - tl[0], br[1] - tl[1]) * 0.004);
  const heads: Position[] = [];
  for (const way of ways) {
    let total = 0;
    for (let i = 1; i < way.length; i++) total += Math.hypot(way[i]![0] - way[i - 1]![0], way[i]![1] - way[i - 1]![1]);
    const head = pointAlong(way, total, traced);
    // The traced part: walk the way up to the head.
    const drawn: Position[] = [way[0]!];
    let left = total * traced;
    for (let i = 1; i < way.length && left > 0; i++) {
      const step = Math.hypot(way[i]![0] - way[i - 1]![0], way[i]![1] - way[i - 1]![1]);
      drawn.push(left >= step ? way[i]! : head);
      left -= step;
    }
    // A wide soft band and a fine bright line over it.
    for (const [w, alpha, colour] of [
      [width * 12, 0.12, 'rgb(255 190 120)'],
      [width * 4, 0.3, 'rgb(255 218 170)'],
      [width * 1.3, 0.9, 'rgb(255 246 230)'],
    ] as const) {
      context.globalAlpha = alpha * Math.min(1, strength);
      context.strokeStyle = colour;
      context.lineWidth = w;
      context.beginPath();
      drawn.forEach(([x, y], i) => (i ? context.lineTo(x, y) : context.moveTo(x, y)));
      context.stroke();
    }
    if (traced < 1) heads.push(head);
  }
  if (sprite && heads.length) {
    const s = Math.max(24, width * 22);
    context.globalAlpha = 0.9;
    for (const [x, y] of heads) context.drawImage(sprite, x - s / 2, y - s / 2, s, s);
  }
  context.globalAlpha = 1;
}

/** How far the reveal's wave of light has run, 0 to 1, at time `t`; past 1 it has gone. */
export function wave(t: number): number {
  const [from, to] = PHASES.wave;
  return (t - from) / (to - from);
}

/** Draws the build at time `t` (0 to 1) on `context`, `project` turning a position into pixels. */
export function drawOpening(
  context: CanvasRenderingContext2D,
  size: { width: number; height: number },
  opening: Opening,
  project: (p: Position) => Position,
  t: number,
  pixelsPerMetre: number,
): void {
  context.clearRect(0, 0, size.width, size.height);
  const lift = darkness(t);
  context.fillStyle = `rgb(4 6 12 / ${lift})`;
  context.fillRect(0, 0, size.width, size.height);
  const shown = Math.min(1, lift * 1.4);
  // The build follows the music (#790): nothing in the quiet start, then gathering speed with the harp.
  const b = buildClock(t);
  context.globalAlpha = shown;
  // Streets trace in: a line's drawn length grows with its progress, a spark of light at its tip.
  context.strokeStyle = STREET;
  context.lineWidth = Math.max(1, pixelsPerMetre * 1.5);
  context.lineCap = 'round';
  context.lineJoin = 'round';
  const tips: Position[] = [];
  for (const street of opening.streets) {
    const p = progress(b, PHASES.streets, street.at);
    if (p <= 0) continue;
    const pts = street.line.map(project);
    let length = 0;
    for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
    context.setLineDash(p >= 1 ? [] : [length * p, length + 1]);
    context.beginPath();
    pts.forEach(([x, y], i) => (i ? context.lineTo(x, y) : context.moveTo(x, y)));
    context.stroke();
    if (p < 1) tips.push(pointAlong(pts, length, p));
  }
  context.setLineDash([]);
  // Buildings fill in, each with a brief bright edge as it lands.
  context.fillStyle = BUILDING;
  context.strokeStyle = 'rgb(240 246 255)';
  context.lineWidth = Math.max(1, pixelsPerMetre * 0.8);
  for (const building of opening.buildings) {
    const p = progress(b, PHASES.buildings, building.at);
    if (p <= 0) continue;
    context.beginPath();
    building.ring.map(project).forEach(([x, y], i) => (i ? context.lineTo(x, y) : context.moveTo(x, y)));
    context.closePath();
    context.globalAlpha = shown * 0.6 * p;
    context.fill();
    if (p < 1) {
      context.globalAlpha = shown * 0.9 * (1 - p) * Math.min(1, p * 4);
      context.stroke();
    }
  }
  // Trees pop in as dots, a little large at first, then settling.
  context.fillStyle = TREE;
  const r = Math.max(1.5, pixelsPerMetre * 2.5);
  for (const tree of opening.trees) {
    const p = progress(b, PHASES.trees, tree.at);
    if (p <= 0) continue;
    context.globalAlpha = shown * p;
    const [x, y] = project(tree.point);
    const pop = p < 1 ? 1 + 0.5 * Math.sin(p * Math.PI) : 1;
    context.beginPath();
    context.arc(x, y, r * (0.6 + 0.4 * p) * pop, 0, Math.PI * 2);
    context.fill();
  }
  // The light: the table's border, sparks at the tips of the tracing streets, and the wave of the reveal.
  const sprite = glow();
  context.globalCompositeOperation = 'lighter';
  if (opening.corners) drawBorder(context, opening.corners.map(project), t, sprite);
  if (sprite && tips.length) {
    const s = Math.max(10, pixelsPerMetre * 14);
    context.globalAlpha = shown * 0.8;
    for (const [x, y] of tips) context.drawImage(sprite, x - s / 2, y - s / 2, s, s);
  }
  const w = wave(t);
  if (w > 0 && w < 1) {
    const [cx, cy] = project(opening.centre);
    const far = Math.hypot(Math.max(cx, size.width - cx), Math.max(cy, size.height - cy));
    // Eased out: quick from the middle, slowing as it reaches the edges, fading as it goes.
    const run = 1 - (1 - w) ** 2.2;
    const radius = far * 1.05 * run;
    const band = Math.max(40, far * 0.22);
    const inner = Math.max(0, radius - band);
    const ring = context.createRadialGradient(cx, cy, inner, cx, cy, radius + band * 0.25);
    const strength = 0.55 * Math.sin(Math.PI * Math.min(1, w * 1.15));
    ring.addColorStop(0, 'rgb(255 236 200 / 0)');
    ring.addColorStop(0.7, `rgb(255 236 200 / ${0.5 * strength})`);
    ring.addColorStop(0.8, `rgb(255 248 235 / ${strength})`);
    ring.addColorStop(1, 'rgb(255 236 200 / 0)');
    context.globalAlpha = 1;
    context.fillStyle = ring;
    context.fillRect(0, 0, size.width, size.height);
  }
  context.globalCompositeOperation = 'source-over';
  context.globalAlpha = 1;
}
