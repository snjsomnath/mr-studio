// Waves, rays and directions on the table (phase 1.1: sound, waves and propagation, #979-#984).
// Signals, sound and light travel from a source and meet the buildings of the model:
//
// - Blocked rings (#981): a pulse that stops at walls and leaves a shadow behind them, with a
//   faint ring that carries on into the shadow (what gets through).
// - Rays (#980): rays cast from a point that reflect off the facades, up to three bounces, each
//   bounce fainter, with lights travelling along them. Radio multipath, sound reflections, light.
// - Directions (#982): a soft wedge from a point along a bearing, as wide and as long as its
//   columns say: an antenna's beam, a loudspeaker, a camera, a viewpoint.
//
// Everything is drawn from straight above in table metres; the buildings are their footprints,
// so a wall is as high as the sky (the table is 2D, D1).

import { clamp01, css } from './blocks/scale.ts';
import type { Rgba } from './blocks/scale.ts';
import type { Point } from './blocks/geo.ts';
import type { Area } from './blocks/sources.ts';
import type { View } from './blocks/view.ts';
import { buildingsNear, insideBuilding, isovist, rayToSegment, viewScene } from './isovist.ts';
import type { ViewScene } from './isovist.ts';
import type { XY } from './table-space.ts';

/** Building footprints (areas in table metres) as obstacles for waves and rays. */
export function obstacles(areas: readonly Area[]): ViewScene {
  return viewScene(
    areas.flatMap((a) => a.polygons.map((rings) => ({ rings: rings.map((ring) => ring.map(([x, y]) => [x, y] as XY)), type: '' }))),
    [],
  );
}

/** Whether a point lies inside a footprint (a source on a roof, a speaker in a hall). */
export function insideObstacle(scene: ViewScene, point: Point): boolean {
  return insideBuilding(scene, point);
}

/**
 * The scene a source sees: a source inside a footprint stands on its roof (a mast, a speaker on
 * a stage), so that building is left out and the wave starts at its edge.
 */
export function fromRoof(scene: ViewScene, origin: Point): ViewScene {
  if (!insideBuilding(scene, origin)) return scene;
  return viewScene(
    scene.buildings.filter((b) => !insideBuilding(viewScene([b], []), origin)),
    scene.trees,
    scene.cell,
  );
}

// ---- Blocked rings (#981) ----------------------------------------------------------------

/** How far a wave from `origin` travels in each of `count` directions before a wall, up to `reach` metres. */
export function openReach(scene: ViewScene, origin: Point, reach: number, count = 144): Float32Array {
  const view = isovist(fromRoof(scene, origin), origin, { radius_m: reach, fov_deg: 360, rays: count, trees: false });
  const out = new Float32Array(count);
  view.rays.forEach((r, i) => {
    if (i < count) out[i] = r.dist;
  });
  return out;
}

export interface BlockedRingStyle {
  colour: Rgba;
  /** The furthest a ring travels, in metres. */
  radius_m: number;
  /** +1 out, -1 in. */
  direction: number;
  count: number;
  period: number;
  level: number;
  /** Line width in pixels. */
  width: number;
  /** How bright a ring is in the shadow behind a wall, 0 to 1 (what gets through). */
  leak: number;
}

/**
 * Rings from `centre` that are bright where the wave has a clear line from the source and faint
 * (`leak`) in the shadow behind a wall. `reach` is `openReach` for the centre, in metres per
 * direction, angle 0 along +x and turning towards +y (the table's down).
 */
export function drawBlockedRings(view: View, centre: Point, reach: Float32Array, style: BlockedRingStyle, phase = 0): void {
  const level = clamp01(style.level);
  if (level <= 0 || reach.length === 0) return;
  const pen = view.pen;
  const [x, y] = view.toPx(centre);
  const n = reach.length;
  const step = (Math.PI * 2) / n;
  pen.lineWidth = Math.max(0.5, style.width) * view.detail;
  pen.lineCap = 'round';
  for (let i = 0; i < style.count; i++) {
    let t = (((view.time / style.period + i / style.count + phase) % 1) + 1) % 1;
    if (style.direction < 0) t = 1 - t;
    const radius_m = style.radius_m * t;
    const radius = radius_m * view.scale;
    if (radius < 0.5) continue;
    const fade = style.direction > 0 ? 1 - t : t;
    // Runs of directions that are open (or shadowed) are drawn as one arc each.
    let k = 0;
    while (k < n) {
      const open = reach[k]! >= radius_m - 0.5;
      let end = k + 1;
      while (end < n && reach[end]! >= radius_m - 0.5 === open) end++;
      const alpha = level * fade * (open ? 1 : clamp01(style.leak));
      if (alpha > 0.01) {
        pen.strokeStyle = css(style.colour, alpha);
        pen.beginPath();
        pen.arc(x, y, radius, (k - 0.5) * step, (end - 0.5) * step);
        pen.stroke();
      }
      k = end;
    }
  }
}

// ---- Rays that bounce (#980) -------------------------------------------------------------

export interface RaysProps {
  /** Rays cast all round from each point, or towards each target when `targets` is set. */
  rays: number;
  /** Reflections off facades, 0 to 3. */
  bounces: number;
  /** How far a ray travels in all, in metres, before it is spent. */
  reach_m: number;
  /** Each bounce keeps this share of the brightness (a facade takes the rest). */
  keep: number;
  /** A site dataset of points to aim at: only the paths that pass within `catch_m` of one are kept. */
  targets: string | null;
  catch_m: number;
  /** Lights travelling along the rays, in table millimetres a second (0: none). */
  speed_mm: number;
  /** The width of a ray at the source, in table millimetres. */
  width_mm: number;
  /** `points`: from each point of the look. `pointer`: from where the mouse or a phone puts the source. */
  source: 'points' | 'pointer';
}
export const RAYS_DEFAULTS: RaysProps = { rays: 48, bounces: 2, reach_m: 300, keep: 0.6, targets: null, catch_m: 6, speed_mm: 30, width_mm: 0.5, source: 'points' };

/** One ray's way: the points it passes (source, each bounce, its end) and the brightness of each leg. */
export interface RayPath {
  points: XY[];
  levels: number[];
  /** Metres along the whole path, to where each leg starts. */
  starts: number[];
  length: number;
  /** The point it came from, by index in the look. */
  from: number;
}

/** The nearest wall a ray from (ox, oy) along (dx, dy) meets within `reach`, with the wall's direction. */
function hitWall(scene: ViewScene, ox: number, oy: number, dx: number, dy: number, reach: number): { t: number; ex: number; ey: number } | null {
  const ex1 = ox + dx * reach;
  const ey1 = oy + dy * reach;
  let best: { t: number; ex: number; ey: number } | null = null;
  for (const b of buildingsNear(scene, Math.min(ox, ex1), Math.min(oy, ey1), Math.max(ox, ex1), Math.max(oy, ey1))) {
    for (const ring of scene.buildings[b]!.rings) {
      for (let j = 0; j < ring.length - 1; j++) {
        const [ax, ay] = ring[j]!;
        const [bx, by] = ring[j + 1]!;
        const t = rayToSegment(ox, oy, dx, dy, ax, ay, bx, by);
        // A tiny start distance, so a ray leaving a wall does not hit it again.
        if (t > 0.05 && t < reach && (!best || t < best.t)) best = { t, ex: bx - ax, ey: by - ay };
      }
    }
  }
  return best;
}

/** Distance from point p to the segment a–b. */
function toSegment(p: XY, a: XY, b: XY): number {
  const ex = b[0] - a[0];
  const ey = b[1] - a[1];
  const l2 = ex * ex + ey * ey || 1;
  const u = Math.min(1, Math.max(0, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / l2));
  return Math.hypot(p[0] - a[0] - u * ex, p[1] - a[1] - u * ey);
}

/**
 * Casts rays from `origin` against the footprints, reflecting off each facade (angle in equals
 * angle out) up to `bounces` times, until `reach_m` metres are spent. With `targets`, only the
 * paths that pass within `catch_m` of a target are kept, cut where they reach it.
 */
export function castRays(scene: ViewScene, origin: Point, o: Partial<RaysProps> = {}, targets: readonly Point[] = [], from = 0): RayPath[] {
  const p = { ...RAYS_DEFAULTS, ...o };
  const count = Math.max(1, Math.min(720, Math.round(p.rays)));
  const bounces = Math.max(0, Math.min(3, Math.round(p.bounces)));
  const out: RayPath[] = [];
  scene = fromRoof(scene, origin);
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + 0.0137;
    let dx = Math.cos(angle);
    let dy = Math.sin(angle);
    let [x, y] = origin;
    let left = Math.max(1, p.reach_m);
    let level = 1;
    const points: XY[] = [[x, y]];
    const levels: number[] = [];
    for (let k = 0; k <= bounces && left > 0.5; k++) {
      const hit = hitWall(scene, x, y, dx, dy, left);
      const go = hit ? hit.t : left;
      const nx = x + dx * go;
      const ny = y + dy * go;
      points.push([nx, ny]);
      levels.push(level);
      left -= go;
      x = nx;
      y = ny;
      if (!hit || k === bounces) break;
      // Reflect the direction about the wall.
      const l = Math.hypot(hit.ex, hit.ey) || 1;
      const wx = hit.ex / l;
      const wy = hit.ey / l;
      const along = dx * wx + dy * wy;
      dx = 2 * along * wx - dx;
      dy = 2 * along * wy - dy;
      level *= clamp01(p.keep);
    }
    let path: RayPath | null = finish(points, levels, from);
    if (targets.length && path) path = towards(path, targets, Math.max(0.5, p.catch_m));
    if (path) out.push(path);
  }
  return out;
}

function finish(points: XY[], levels: number[], from: number): RayPath | null {
  if (points.length < 2) return null;
  const starts: number[] = [];
  let length = 0;
  for (let i = 0; i < points.length - 1; i++) {
    starts.push(length);
    length += Math.hypot(points[i + 1]![0] - points[i]![0], points[i + 1]![1] - points[i]![1]);
  }
  return { points, levels, starts, length, from };
}

/** A path cut where it first passes a target, or null when it passes none. */
function towards(path: RayPath, targets: readonly Point[], reach: number): RayPath | null {
  for (let i = 0; i < path.points.length - 1; i++) {
    const a = path.points[i]!;
    const b = path.points[i + 1]!;
    for (const t of targets) {
      if (toSegment([t[0], t[1]], a, b) <= reach) return finish([...path.points.slice(0, i + 1), [t[0], t[1]]], path.levels.slice(0, i + 1), path.from);
    }
  }
  return null;
}

/** A point `d` metres along a ray path. */
function along(path: RayPath, d: number): XY {
  let i = path.starts.length - 1;
  while (i > 0 && path.starts[i]! > d) i--;
  const a = path.points[i]!;
  const b = path.points[i + 1]!;
  const leg = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const u = Math.min(1, Math.max(0, (d - path.starts[i]!) / leg));
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
}

/**
 * Draws ray paths: each leg a thin line, fainter after each bounce, with a glow, and lights that
 * travel out from the source. `width` and `speed` are in pixels and metres a second.
 */
export function drawRays(view: View, paths: readonly RayPath[], colour: (path: RayPath) => Rgba, o: { width: number; alpha: number; speed: number; time: number; reveal?: number }): void {
  const pen = view.pen;
  pen.save();
  pen.globalCompositeOperation = 'lighter';
  pen.lineCap = 'round';
  // Rays draw out from the source as the layer opens: the wave leaves, then stays.
  const shown = o.reveal ?? Infinity;
  for (const path of paths) {
    const c = colour(path);
    for (let i = 0; i < path.levels.length; i++) {
      if (path.starts[i]! > shown) break;
      const a = path.points[i]!;
      const b = path.points[i + 1]!;
      const leg = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const end = Math.min(1, (shown - path.starts[i]!) / leg);
      const [ax, ay] = view.toPx(a);
      const [bx, by] = view.toPx([a[0] + (b[0] - a[0]) * end, a[1] + (b[1] - a[1]) * end]);
      const level = path.levels[i]! * o.alpha;
      pen.strokeStyle = css(c, 0.18 * level);
      pen.lineWidth = Math.max(0.5, o.width * 3) * view.detail;
      pen.beginPath();
      pen.moveTo(ax, ay);
      pen.lineTo(bx, by);
      pen.stroke();
      pen.strokeStyle = css(c, 0.75 * level);
      pen.lineWidth = Math.max(0.4, o.width) * view.detail;
      pen.stroke();
    }
    if (o.speed > 0 && path.length > 1 && shown >= path.length) {
      // Two lights a path, spread so neighbouring rays do not pulse together.
      for (let k = 0; k < 2; k++) {
        const d = (o.time * o.speed + (k / 2) * path.length + path.length * ((path.from * 0.37 + path.points[1]![0] * 0.013) % 1)) % path.length;
        let leg = path.starts.length - 1;
        while (leg > 0 && path.starts[leg]! > d) leg--;
        const [x, y] = view.toPx(along(path, d));
        pen.fillStyle = css(c, (path.levels[leg] ?? 1) * o.alpha);
        pen.beginPath();
        pen.arc(x, y, Math.max(1, o.width * 2.2) * view.detail, 0, Math.PI * 2);
        pen.fill();
      }
    }
  }
  pen.restore();
}

// ---- Directions (#982) -------------------------------------------------------------------

/**
 * Bearings in a feature's column, in degrees clockwise from north: one number, or several
 * (`30,150,270`, a three-sector mast). Empty when the column holds none.
 */
export function bearings(value: unknown): number[] {
  if (typeof value === 'number') return Number.isFinite(value) ? [value] : [];
  if (typeof value !== 'string') return [];
  return value
    .split(/[,;\s]+/)
    .map(Number)
    .filter((v) => Number.isFinite(v));
}

/**
 * A soft wedge from `centre` (pixels) along a table angle (radians, 0 along +x, turning towards
 * +y), `half` radians either side and `length` pixels long: bright at the source, fading out, with
 * a brighter line down its middle.
 */
export function drawWedge(
  view: View,
  centre: readonly [number, number],
  angle: number,
  half: number,
  length: number,
  colour: Rgba,
  alpha: number,
  /** How far each direction is open from the centre (`openReach`, metres) and pixels per metre: the wedge stops at walls (#1002). */
  open?: { reach: Float32Array; scale: number },
): void {
  if (alpha <= 0 || length < 1) return;
  const pen = view.pen;
  const [x, y] = centre;
  pen.save();
  if (open && open.reach.length > 2) {
    const n = open.reach.length;
    pen.beginPath();
    for (let i = 0; i < n; i++) {
      const a = (i * Math.PI * 2) / n;
      const d = open.reach[i]! * open.scale;
      if (i === 0) pen.moveTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
      else pen.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
    }
    pen.closePath();
    pen.clip();
  }
  const gradient = pen.createRadialGradient(x, y, 0, x, y, length);
  gradient.addColorStop(0, css(colour, 0.55 * alpha));
  gradient.addColorStop(0.7, css(colour, 0.22 * alpha));
  gradient.addColorStop(1, css(colour, 0));
  pen.fillStyle = gradient;
  pen.beginPath();
  pen.moveTo(x, y);
  pen.arc(x, y, length, angle - half, angle + half);
  pen.closePath();
  pen.fill();
  // The core line fades out in three steps (a pen has no linear gradient).
  pen.lineWidth = Math.max(0.6, length * 0.012) * view.detail;
  pen.lineCap = 'round';
  for (const [from, to, a] of [[0, 0.4, 0.85], [0.4, 0.75, 0.45], [0.75, 1, 0.15]] as const) {
    pen.strokeStyle = css(colour, a * alpha);
    pen.beginPath();
    pen.moveTo(x + Math.cos(angle) * length * from, y + Math.sin(angle) * length * from);
    pen.lineTo(x + Math.cos(angle) * length * to, y + Math.sin(angle) * length * to);
    pen.stroke();
  }
  pen.restore();
}

/**
 * The table angle of a compass bearing (degrees clockwise from north), given `north`, the unit
 * vector of north in table metres (x right, y down).
 */
export function bearingAngle(bearing_deg: number, north: Point): number {
  const b = (bearing_deg * Math.PI) / 180;
  // East is north turned a quarter clockwise: on the table, with y down, that is (-north.y, north.x).
  const east: Point = [-north[1], north[0]];
  const dx = north[0] * Math.cos(b) + east[0] * Math.sin(b);
  const dy = north[1] * Math.cos(b) + east[1] * Math.sin(b);
  return Math.atan2(dy, dx);
}
