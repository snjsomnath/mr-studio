// The shared machinery of place motions (#161-#163, #830): their types, how a motion fits the
// table, and the painter that draws in design units (du; one du is 1.25 table mm). The
// motions themselves live in place-motions.ts and event-effects.ts.

import { css } from '../blocks/scale.ts';
import type { Rgba } from '../blocks/scale.ts';
import { seeded } from '../blocks/motion.ts';
import type { Pen, View } from '../blocks/view.ts';
import type { PlaceData, PlaceDataKind } from './places.ts';
import type { ResolvedPalette } from '../draw/palette.ts';

/** One style knob of a motion, shown as a slider in the builder's Motion tab. */
export interface PlaceKnob {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  unit?: string;
}

export type PlaceMotionGroup = 'Place motions' | 'Circular waves' | 'Cultural gravity' | 'Cinematic' | 'Event effects';

export interface PlaceMotionDef {
  id: string;
  group: PlaceMotionGroup;
  label: string;
  about: string;
  /** The data setup the ? panel shows. */
  data: PlaceDataKind;
  columns: string[];
  /** A note for the ? panel. */
  extra?: string;
  /** Site datasets the motion needs besides the places. */
  uses?: ('streets' | 'buildings')[];
  knobs: PlaceKnob[];
  /**
   * How the places appear one by one while the motion steps (#341), `age` seconds after the first,
   * when the motion has its own way (the original Cultural Gravity's halos); else a ring and a glow.
   */
  arrive?(p: Painter, scene: Scene, age: number, k: Record<string, number>, time: number): void;
  create(env: PlaceEnv): { draw(view: View, time: number, alpha: number): void };
}

export interface PlaceEnv {
  data: PlaceData;
  /** Knob values over their defaults, plus the shared `speed`, `glow` and `scale`. */
  props: Record<string, number>;
  /** Metres per design unit (1.25 table mm). */
  u: number;
  palette: ResolvedPalette;
  /**
   * Where Next is, when the motion steps (#341): 0 before the first Next (nothing yet), 1 while
   * the places appear one by one, 2 once the motion runs. `since` is the draw time it got there.
   * Without it the motion simply runs.
   */
  stage?: () => PlaceStage;
  /**
   * When each place's event is on (#830), from the look's Time motion with start and end: how
   * strongly it shows at draw `time`, how fresh its start is, and its phase. Event effects play
   * a prelude while it is coming up, a start moment, and a wind-down; without it each place
   * plays them in turn on its own. Other motions ignore it.
   */
  envelope?: (place: number, time: number) => PlaceGlow;
  /** The places' own rows and the block's text props, for motions that read them (Each kind its own, #830). */
  rows?: readonly Record<string, unknown>[];
  options?: Record<string, unknown>;
  /** Fit to these places instead of `data`'s, so a motion drawn over part of the places keeps the whole's scale. */
  fitTo?: Pick<PlaceData, 'places'>;
}

/** One place's event at a moment (#830): see `eventStrength`. */
export interface PlaceGlow {
  alpha: number;
  fresh: number;
  phase: 'off' | 'coming' | 'starting' | 'on' | 'winding';
  /** Seconds since its start as the viewer sees them: negative before, Infinity while held. */
  age: number;
}

export interface PlaceStage {
  revealed: number;
  since: number;
}


/** Seconds between one place appearing and the next, and how long the motion takes to fade in. */
export const ARRIVAL_S = 0.6;
export const MOTION_IN_S = 1.5;

/** Knobs every place motion has. */
export const SHARED_KNOBS: PlaceKnob[] = [
  { key: 'speed', label: 'Speed', min: 0.2, max: 2.5, step: 0.05, value: 1, unit: '×' },
  { key: 'glow', label: 'Glow', min: 0, max: 2, step: 0.05, value: 1 },
  { key: 'scale', label: 'Scale', min: 0.25, max: 4, step: 0.05, value: 1, unit: '×' },
];

// ---- Fitting a motion to the table (#341) ------------------------------------------
//
// The motions were drawn for the preview district: seven places about 330 du apart. On a real
// table the places can be far closer together (the twelve KultVis places on the 1 m Lindholmen
// table are about 75 du apart), so pull, reach and brightness tuned for the preview flood the
// map, and walkers the size of a preview's look like blobs. A motion is therefore drawn in its
// own units scaled to the places' spacing: everything that is a distance on the map (reach,
// pull, how far a pulse travels) follows the spacing, while marks (dots, line widths, glows)
// shrink only by its square root, and never below about half, so they stay visible.

/** How far apart the preview's places are, in du (see `placeSpacing`). */
export const PREVIEW_SPACING_DU = 326;
const FIT_MIN = 0.12;
const FIT_MAX = 3;

/** How a motion's units land on this table. */
export interface Fit {
  /** Metres per du for distances on the map. */
  u: number;
  /** Metres per du for the size of marks. */
  mark: number;
  /** The scale over the preview: `u` over the table's own du. */
  scale: number;
}

/**
 * A typical distance between places, in the units of `points`: the geometric mean of the median
 * nearest neighbour (how close places sit) and the spread (the side of the share of the places'
 * bounding box each one has). NaN for fewer than two places.
 */
export function placeSpacing(points: readonly (readonly [number, number])[]): number {
  if (points.length < 2) return Number.NaN;
  const nearest = points.map((a, i) => Math.min(...points.map((b, j) => (i === j ? Infinity : Math.hypot(a[0] - b[0], a[1] - b[1]))))).sort((a, b) => a - b);
  const n = nearest.length;
  const median = n % 2 ? nearest[(n - 1) / 2]! : (nearest[n / 2 - 1]! + nearest[n / 2]!) / 2;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const w = Math.max(...xs) - Math.min(...xs);
  const h = Math.max(...ys) - Math.min(...ys);
  // Places in a line have no area: their spread is along the line.
  const spread = w * h > 0 ? Math.sqrt((w * h) / n) : Math.max(w, h) / n;
  return median > 0 ? Math.sqrt(median * Math.max(spread, median)) : spread;
}

/** The fit of the places in `data` on a table of `u` metres per du, times the author's `scale`. */
export function placeFit(data: Pick<PlaceData, 'places'>, u: number, scale = 1): Fit {
  const spacing = placeSpacing(data.places.map((p) => p.point)) / u;
  const auto = Number.isFinite(spacing) && spacing > 0 ? clamp(spacing / PREVIEW_SPACING_DU, FIT_MIN, FIT_MAX) : 1;
  const s = clamp(auto * (Number.isFinite(scale) && scale > 0 ? scale : 1), FIT_MIN / 2, FIT_MAX * 2);
  return { u: u * s, mark: u * clamp(Math.sqrt(s), 0.45, 1.3), scale: s };
}

export const WHITE: Rgba = [255, 255, 255, 1];
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const ease = (x: number) => 1 - Math.pow(1 - clamp(x, 0, 1), 3);
export const easeIO = (x: number) => {
  x = clamp(x, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
export const TAU = Math.PI * 2;

// ---- Drawing in design units -------------------------------------------------------

export type Canvas = HTMLCanvasElement | OffscreenCanvas;
export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** A canvas to draw into off screen, or null where there is none (tests). */
export function makeCanvas(w: number, h: number): Canvas | null {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  if (typeof document !== 'undefined') return Object.assign(document.createElement('canvas'), { width: w, height: h });
  return null;
}

const sprites = new Map<string, Canvas | null>();
function sprite(c: Rgba): Canvas | null {
  const key = `${c[0]},${c[1]},${c[2]}`;
  if (!sprites.has(key)) {
    const s = makeCanvas(64, 64);
    const g = s?.getContext('2d') as Ctx2D | null | undefined;
    if (s && g) {
      const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, css(c, 1));
      gr.addColorStop(0.25, css(c, 0.45));
      gr.addColorStop(1, css(c, 0));
      g.fillStyle = gr;
      g.fillRect(0, 0, 64, 64);
    }
    sprites.set(key, s && g ? s : null);
  }
  return sprites.get(key)!;
}

/** Pixels for one frame, with the preview's helpers: everything in du. */
export class Painter {
  readonly pen: Pen;
  readonly s: number;
  /** Pixels per du of a mark (a dot, a line's width, a glow). */
  readonly ms: number;
  readonly view: View;
  readonly u: number;
  readonly glowLevel: number;
  constructor(view: View, fit: Fit, glowLevel: number) {
    this.view = view;
    this.u = fit.u;
    this.glowLevel = glowLevel;
    this.pen = view.pen;
    this.s = fit.u * view.scale;
    this.ms = fit.mark * view.scale;
  }
  x(xd: number, yd: number): [number, number] {
    return this.view.toPx([xd * this.u, yd * this.u]);
  }
  /** du to pixels, for distances on the map: reach, radius, how far something travels. */
  l(d: number): number {
    return d * this.s;
  }
  /** du to pixels, for the size of a mark: a dot, a line's width, a glow. */
  m(d: number): number {
    return d * this.ms;
  }
  glow(xd: number, yd: number, rd: number, c: Rgba, a: number): void {
    const r = this.m(rd);
    if (r <= 0.5 || a <= 0) return;
    const [x, y] = this.x(xd, yd);
    const level = Math.min(1, a * this.glowLevel);
    const s = sprite(c);
    const pen = this.pen;
    if (s) {
      const keep = pen.globalAlpha;
      pen.globalAlpha = keep * level;
      pen.drawImage(s as CanvasImageSource, x - r, y - r, 2 * r, 2 * r);
      pen.globalAlpha = keep;
      return;
    }
    const gr = pen.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, css(c, level));
    gr.addColorStop(1, css(c, 0));
    pen.fillStyle = gr;
    pen.beginPath();
    pen.arc(x, y, r, 0, TAU);
    pen.fill();
  }
  dot(xd: number, yd: number, rd: number, c: Rgba, a = 1): void {
    const [x, y] = this.x(xd, yd);
    this.pen.fillStyle = css(c, a);
    this.pen.beginPath();
    this.pen.arc(x, y, Math.max(0.6, this.m(rd)), 0, TAU);
    this.pen.fill();
  }
  ring(xd: number, yd: number, rd: number, c: Rgba, a: number, widthD: number): void {
    const [x, y] = this.x(xd, yd);
    this.pen.strokeStyle = css(c, a);
    this.pen.lineWidth = Math.max(0.6, this.m(widthD));
    this.pen.beginPath();
    this.pen.arc(x, y, Math.max(0.1, this.l(rd)), 0, TAU);
    this.pen.stroke();
  }
  line(ax: number, ay: number, bx: number, by: number, c: Rgba, a: number, widthD: number): void {
    const [x0, y0] = this.x(ax, ay);
    const [x1, y1] = this.x(bx, by);
    this.pen.strokeStyle = css(c, a);
    this.pen.lineWidth = Math.max(0.6, this.m(widthD));
    this.pen.beginPath();
    this.pen.moveTo(x0, y0);
    this.pen.lineTo(x1, y1);
    this.pen.stroke();
  }
  /** Fills a footprint (rings in du), each point moved by `move` first. */
  footprint(rings: [number, number][][], fill: string, move?: (x: number, y: number) => [number, number]): void {
    const pen = this.pen;
    pen.beginPath();
    for (const ring of rings) {
      ring.forEach(([x, y], i) => {
        const [px, py] = move ? this.x(...move(x, y)) : this.x(x, y);
        if (i === 0) pen.moveTo(px, py);
        else pen.lineTo(px, py);
      });
      pen.closePath();
    }
    pen.fillStyle = fill;
    pen.fill();
  }
  /** Draws an off-screen raster over the whole table. */
  raster(canvas: Canvas, W: number, H: number): void {
    const [x0, y0] = this.x(0, 0);
    const [x1, y1] = this.x(W, H);
    this.pen.imageSmoothingEnabled = true;
    this.pen.drawImage(canvas as CanvasImageSource, x0, y0, x1 - x0, y1 - y0);
  }
}

/** The places and site in design units, shared by every motion of one setup. */
export interface Scene {
  W: number;
  H: number;
  places: { x: number; y: number; w: number; c: Rgba }[];
  nodes: { x: number; y: number }[];
  edges: [number, number, number][];
  adj: [number, number][][];
  placeNode: number[];
  /** Street distance (du) from each place to every node. */
  pdist: Float64Array[];
  buildings: [number, number, number, number][];
  /** Each building's footprint rings, in du, matching `buildings`. */
  footprints: [number, number][][][];
}

const scenes = new WeakMap<PlaceData, Map<number, Scene>>();
export function sceneOf(data: PlaceData, u: number): Scene {
  let byU = scenes.get(data);
  if (!byU) scenes.set(data, (byU = new Map()));
  const hit = byU.get(u);
  if (hit) return hit;
  const places = data.places.map((p) => ({ x: p.point[0] / u, y: p.point[1] / u, w: p.weight, c: p.colour }));
  const net = data.streets;
  const nodes = net ? net.nodes.map(([x, y]) => ({ x: x / u, y: y / u })) : [];
  const edges: [number, number, number][] = net ? net.links().map(([a, b, l]) => [a, b, l / u]) : [];
  const adj: [number, number][][] = nodes.map(() => []);
  for (const [a, b, l] of edges) {
    adj[a]!.push([b, l]);
    adj[b]!.push([a, l]);
  }
  const placeNode = net ? data.places.map((p) => net.nearest(p.point)) : [];
  const pdist = net ? data.places.map((p) => Float64Array.from(net.treeTo(p.point).cost, (c) => c / u)) : [];
  const scene: Scene = {
    W: data.frame.width / u,
    H: data.frame.height / u,
    places,
    nodes,
    edges,
    adj,
    placeNode,
    pdist,
    buildings: data.buildings.map((b) => [b.point[0] / u, b.point[1] / u, b.w / u, b.h / u]),
    footprints: data.buildings.map((b) => b.outline.map((ring) => ring.map(([x, y]) => [x / u, y / u] as [number, number]))),
  };
  byU.set(u, scene);
  return scene;
}

/** Common setup: the scene, the props with defaults, and a painter per frame. */
export function setup(def: Pick<PlaceMotionDef, 'knobs' | 'arrive'>, env: PlaceEnv) {
  const k: Record<string, number> = {};
  for (const knob of [...SHARED_KNOBS, ...def.knobs]) k[knob.key] = Number.isFinite(env.props[knob.key]) ? env.props[knob.key]! : knob.value;
  const fit = placeFit(env.fitTo ?? env.data, env.u, k.scale);
  const scene = sceneOf(env.data, fit.u);
  const arrive = (p: Painter, age: number, time: number) => (def.arrive ? def.arrive(p, scene, age, k, time * k.speed!) : arrivals(p, scene, age));
  const frame = (view: View, time: number, alpha: number, body: (p: Painter, t: number) => void) => {
    if (scene.places.length === 0) return;
    const p = new Painter(view, fit, k.glow!);
    const pen = view.pen;
    const stage = env.stage?.();
    pen.save();
    pen.globalAlpha = alpha;
    // Light adds up, as on the preview's dark ground.
    pen.globalCompositeOperation = 'lighter';
    pen.lineCap = 'round';
    pen.lineJoin = 'round';
    if (stage && stage.revealed < 2) {
      // Stepping (#341): nothing before the first Next, then the places one by one.
      if (stage.revealed === 1) arrive(p, time - stage.since, time);
    } else {
      if (stage) {
        // The places stay lit while the motion comes in over them.
        const comeIn = ease((time - stage.since) / MOTION_IN_S);
        if (comeIn < 1) {
          pen.globalAlpha = alpha * (1 - comeIn);
          arrive(p, Infinity, time);
        }
        pen.globalAlpha = alpha * comeIn;
      }
      body(p, time * k.speed!);
    }
    pen.restore();
  };
  return { scene, k, frame, rnd: seeded(11), fit };
}

/** Places appearing one after another, `age` seconds after the first: a ring opens out and a glow stays. */
export function arrivals(p: Painter, scene: Scene, age: number): void {
  scene.places.forEach((pl, i) => {
    const a = age - i * ARRIVAL_S;
    if (a < 0) return;
    const ring = clamp(a / 1.2, 0, 1);
    if (ring < 1) p.ring(pl.x, pl.y, ease(ring) * (60 + 60 * pl.w), pl.c, (1 - ring) * 0.9, 4);
    const settle = ease(a / 0.5);
    p.glow(pl.x, pl.y, 30 + 30 * pl.w, pl.c, 0.8 * settle);
    p.dot(pl.x, pl.y, 4 + 2 * pl.w, WHITE, settle);
  });
}

/** A place's pull: its weight alone (#1149: no activity tables, nothing made up). */
export function massOf(_env: PlaceEnv, scene: Scene) {
  return (i: number, _t: number) => scene.places[i]!.w;
}

export function hexRgba(hex: string): Rgba {
  const h = /^#?([0-9a-f]{6})$/i.exec(hex)?.[1] ?? 'ffffff';
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1];
}
