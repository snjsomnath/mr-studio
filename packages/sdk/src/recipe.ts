// Layers drawn by blocks, from their recipe (site.md, Layers drawn by blocks; #38, #95). A recipe's look
// blocks style one dataset each, by geometry: `points`, `lines` or `fill`. Every style
// property is fixed, or driven by a column (L2); colours are palette slots or `#hex` (C8);
// sizes are millimetres on the physical table (E5), so a look reads the same on every
// table. Motion blocks act on a look block: `pulse`, `draw-in`, `flow`, `particles` along
// lines, `attract` (a crowd pulled into points) and `gravity` (people walking to points
// along the street network, #96). Everything is 2D, from straight above (E1): height and
// value become colour, outline, glow or a soft shadow, never extrusion.

import { clamp01, css, ease } from './blocks/scale.ts';
import type { Rgba } from './blocks/scale.ts';
import { drawDots, drawRings } from './blocks/draw.ts';
import { Swarm, aroundRing, particleAlpha, pathHeads, pickWeighted, pullTowards, seeded } from './blocks/motion.ts';
import { StreetNetwork } from './blocks/network.ts';
import { pointAlong } from './blocks/geo.ts';
import type { MeasuredPath } from './blocks/geo.ts';
import type { Area, Path, Shapes, Spot } from './blocks/sources.ts';
import type { Pen, View } from './blocks/view.ts';
import { RAYS_DEFAULTS, bearingAngle, bearings, drawBlockedRings, drawWedge, openReach } from './propagation.ts';
import type { RaysProps } from './propagation.ts';
import type { ViewScene } from './isovist.ts';
import { ambienceLook, rayLook } from './recipe-waves.ts';
import { AMBIENCE_DEFAULTS, AmbienceStage } from './area-sound.ts';
import type { AmbienceProps } from './area-sound.ts';
import type { Point } from './blocks/geo.ts';
import { paletteColour, paletteHex } from './palette.ts';
import type { ResolvedPalette } from './palette.ts';
import { SERIES_VALUE, TIMELINE_DEFAULTS, arrowMarks, fillArrow, fillIcon, seriesSweep, timeReveal, traceShape } from './marks.ts';
import type { Arrows, PointShape, SeriesSweep, TimeReveal, TimelinePosition, TimelineProps, TimelineStretch } from './marks.ts';
import { placeData } from './places.ts';
import { SOUND_DEFAULTS, SoundStage, soundLabel, soundPath } from './audio.ts';
import type { SoundProps } from './audio.ts';
import type { PlaceExtras, PlaceTables } from './places.ts';
import { ARRIVAL_S, placeMotion, placeUnit } from './place-motions.ts';
import type { PlaceGlow, PlaceStage } from './place-motions.ts';
import { hexRgba } from './place-paint.ts';
import { NETWORK_DEFAULTS, networkData, networkLook, networkPosition } from './networks.ts';
import type { NetworkInputs, NetworkProps } from './networks.ts';
import type { Recipe, LegendItem, RecipeBlock, SiteInfo } from './types.ts';
import type * as SiteModel from './site-types.ts';
import { compileExpression, expression } from './expression.ts';
import type { ExpressionScope } from './expression.ts';
import { Spreader } from './spread.ts';
import type { EventBars, OwnPeriod, WhatsOn } from './event-time.ts';
import { paintScale, sizeScale } from './recipe-scales.ts';
import type { Paint, PaintScale, Size } from './recipe-scales.ts';

export * from './recipe-scales.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Props = Record<string, any>;

type Properties = Record<string, any>;

/** `raster`: a GeoTIFF of values on the table's grid (#601), drawn by raster-look.ts. */
export type GeometryKind = 'points' | 'lines' | 'fill' | 'raster';

/** The props of each look block, with their defaults. */
export interface PointsProps {
  color: Paint;
  radius_mm: Size;
  opacity: number;
  /** A soft glow around each point, 0 to 1. */
  glow: number;
  /** A white centre (C3: focus). */
  core: boolean;
  stroke: string | null;
  stroke_mm: number;
  /** A column whose value is written beside the point. Use for place names only (S1). */
  label: string | null;
  /** The mark: a circle, square, diamond, triangle, ring, or the pictogram named by `icon`. */
  shape: PointShape;
  icon: string;
  /** Points on at the same time at one spot move apart around it, with an arrow back to it (#827). */
  spread: boolean;
  /**
   * Points off the table but within this many metres of its edge show at the edge, with a chevron
   * pointing their way (#834); they carry `away_m`, their distance, for the controller. 0: off.
   */
  edge_m: number;
  /**
   * A soft wedge from each point along a bearing (#982): the column with the bearing in degrees
   * clockwise from north (several, `30,150,270`, give several wedges). Null: none. An antenna's
   * beam, a loudspeaker, a camera, a viewpoint.
   */
  direction: string | null;
  /** How wide the wedge is, in degrees: a number, or a column that holds it. */
  direction_width: number | string;
  /** How far it reaches on the ground, in metres: a number, or a column that holds it. */
  direction_reach_m: number | string;
}
export interface LinesProps {
  color: Paint;
  width_mm: Size;
  opacity: number;
  glow: number;
  /** A dark casing either side, so a bright line reads over busy ground (C7). */
  casing: boolean;
  dash: 'solid' | 'dashed' | 'dotted';
  dash_mm: number;
  gap_mm: number;
  /** Chevrons showing which way a line goes: at its end, or along it every `arrow_gap_mm`. */
  arrows: Arrows;
  arrow_mm: number;
  arrow_gap_mm: number;
}
export interface FillProps {
  color: Paint;
  opacity: number;
  stroke: string | null;
  stroke_mm: number;
  /** A glow along the outline, 0 to 1. */
  edge_glow: number;
  /** A soft shadow cast to the south-east, in mm: lifts an area off the ground without extrusion (D1). */
  shadow_mm: number;
  /** Diagonal hatching instead of a flat fill. */
  hatch: boolean;
}

export const LOOK_DEFAULTS = {
  points: { color: '@accent', radius_mm: 4, opacity: 1, glow: 0.5, core: true, stroke: null, stroke_mm: 0.6, label: null, shape: 'circle', icon: 'star', spread: false, edge_m: 0, direction: null, direction_width: 30, direction_reach_m: 80 } satisfies PointsProps,
  lines: { color: '@accent', width_mm: 2, opacity: 1, glow: 0.3, casing: true, dash: 'solid', dash_mm: 6, gap_mm: 4, arrows: 'none', arrow_mm: 4, arrow_gap_mm: 40 } satisfies LinesProps,
  fill: { color: '@accent', opacity: 0.55, stroke: '@accent', stroke_mm: 0.6, edge_glow: 0, shadow_mm: 0, hatch: false } satisfies FillProps,
  // The raster look's props (#601) are described in raster-look.ts.
  raster: {
    color: { by: 'value', kind: 'number', ramp: 'sun', classes: 'continuous' } as Paint,
    opacity: 0.8,
    hide_below: null as number | null,
    hide_above: null as number | null,
    edge_glow: 0,
    edge_color: '@focus',
    unit: '',
    /** The heading over its legend rows when the layer has more than one scale (#622). */
    legend: '',
  },
};

/** Motion blocks of this slice, by the geometry they act on. */
export interface PulseProps {
  /** Seconds for a ring to travel out (M4: 1.5 to 2.5). */
  period_s: number;
  /** How far the rings travel, in table mm. */
  size_mm: number;
  rings: number;
  /** Rings go out (+1, giving) or in (-1, gathering). */
  direction: 1 | -1;
  /** On points (#981): rings stop at the buildings and leave a shadow behind them, as sound or a radio wave would. */
  blocked: boolean;
  /** With `blocked`: how bright a ring carries on in the shadow, 0 to 1 (what gets through the walls). */
  leak: number;
}
export interface DrawInProps {
  /** Seconds to draw every line in (M4: 0.6 to 1.2 for a reveal; longer reads as a story). */
  duration_s: number;
  /** Lines start one after another instead of together. */
  stagger: boolean;
}
export interface FlowProps {
  /** Table millimetres per second the dashes travel. */
  speed_mm: number;
}
/** Lights travelling along every line, as a pure function of time. */
export interface ParticlesProps {
  /** Lights on each line at once. */
  per_line: number;
  speed_mm: number;
  size_mm: number;
}
/** A crowd of free particles drawn in to each point from around it: attention, pull (M8: free particles are for abstract forces). */
export interface AttractProps {
  /** Particles in flight at once. */
  count: number;
  speed_mm: number;
  /** How far out they start, in table mm. */
  reach_mm: number;
  /** A numeric column that makes some points pull harder, or null for all alike. */
  weight: string | null;
  size_mm: number;
}
/** People walking to each point along the street network (#96, M8: motion follows the place). */
export interface GravityProps {
  /** The site dataset whose lines are the streets. */
  network: string;
  count: number;
  speed_mm: number;
  weight: string | null;
  size_mm: number;
  /** A short fading trail behind each walker. */
  trail: boolean;
}
/**
 * A place motion on a points look. `motion` names one of PLACE_MOTIONS; the other files are
 * site datasets (streets, buildings, targets) or CSV tables (activity, flows, links), each
 * optional. Every other prop is a knob of the motion (speed, glow and its own).
 */
export interface PlaceProps {
  motion: string;
  streets: string | null;
  buildings: string | null;
  targets: string | null;
  activity: string | null;
  flows: string | null;
  links: string | null;
  /** Seconds activity.csv takes to play through. */
  cycle_s: number;
  /** One palette colour each, by category, or one slot for all. */
  colours: string;
  /** Next steps it (#341): first the places appear one by one, then the motion starts. */
  reveal: boolean;
  [knob: string]: unknown;
}
export const PLACE_DEFAULTS: PlaceProps = { motion: 'ripples', streets: 'streets', buildings: 'buildings', targets: null, activity: null, flows: null, links: null, cycle_s: 24, colours: 'each', reveal: false };

export const MOTION_DEFAULTS = {
  pulse: { period_s: 2, size_mm: 14, rings: 2, direction: 1, blocked: false, leak: 0.12 } satisfies PulseProps,
  'draw-in': { duration_s: 1.2, stagger: true } satisfies DrawInProps,
  flow: { speed_mm: 12 } satisfies FlowProps,
  particles: { per_line: 2, speed_mm: 20, size_mm: 2.5 } satisfies ParticlesProps,
  attract: { count: 300, speed_mm: 12, reach_mm: 60, weight: null, size_mm: 1.5 } satisfies AttractProps,
  gravity: { network: 'streets', count: 240, speed_mm: 10, weight: null, size_mm: 2, trail: true } satisfies GravityProps,
  timeline: TIMELINE_DEFAULTS,
  place: PLACE_DEFAULTS,
  sound: SOUND_DEFAULTS,
  network: NETWORK_DEFAULTS,
  rays: RAYS_DEFAULTS,
  ambience: AMBIENCE_DEFAULTS,
  /** Next brings out one category of the look at a time (`revealLook`); it has no props of its own. */
  reveal: {},
};
/** Which motions fit which look (L1: verbs fit the form). */
export const MOTIONS_FOR: Record<GeometryKind, (keyof typeof MOTION_DEFAULTS)[]> = {
  points: ['pulse', 'attract', 'gravity', 'timeline', 'place', 'sound', 'network', 'rays', 'reveal'],
  lines: ['draw-in', 'flow', 'particles', 'timeline', 'reveal'],
  fill: ['pulse', 'timeline', 'ambience', 'reveal'],
  // A raster look with frames plays through them (#979).
  raster: ['timeline'],
};

/** The look a geometry gets by default (D2: a single file can be a layer). */
export function lookFor(shapes: Shapes): GeometryKind {
  const counts: [GeometryKind, number][] = [
    ['fill', shapes.areas.length],
    ['lines', shapes.paths.length],
    ['points', shapes.spots.length],
  ];
  return counts.sort((a, b) => b[1] - a[1])[0]![0];
}

// ---- Table millimetres ------------------------------------------------------------

/**
 * Metres on the ground per millimetre on the physical table. Sizes in a recipe are table
 * millimetres (E5: a line 2 mm, a point 4 mm), so they look the same on a 1 m and a 3 m table.
 */
export function metresPerTableMm(site: Pick<SiteInfo, 'extent' | 'table'>): number {
  const widthCm = site.table?.width_cm && site.table.width_cm > 0 ? site.table.width_cm : 100;
  return site.extent.width_m / (widthCm * 10);
}

/**
 * `mm` millimetres on the physical table, in ground metres: line widths for `addDrawing`, so a line is
 * as wide on a 3.2 m table as on a 1 m one (#850).
 */
export function tableMm(site: Pick<SiteInfo, 'extent' | 'table'>, mm: number): number {
  return mm * metresPerTableMm(site);
}

/**
 * `mm` millimetres on the physical table, in a canvas overlay's pixels (`addCanvas`, `pixelsPerMetre`). Use it
 * for line widths and mark sizes instead of fixed pixels: a projector spreads about the same pixels over any
 * table, so a 1.5 px line is three times thicker on a 3.2 m table than on a 1 m one (#850). Lines under a
 * pixel are fine; the canvas draws them fainter, which reads as thinner.
 */
export function tableMmPx(canvas: { readonly pixelsPerMetre: number }, site: Pick<SiteInfo, 'extent' | 'table'>, mm: number): number {
  return mm * metresPerTableMm(site) * canvas.pixelsPerMetre;
}

// ---- Drawing --------------------------------------------------------------------------

/** One look block made ready to draw: its scales computed over its data and the palette. */
export interface CompiledLook {
  id: string;
  kind: GeometryKind;
  /** Draws the block. `time` is seconds since the layer came on; `alpha` is the layer's fade. */
  draw(view: View, time: number, alpha: number): void;
  legend: LegendItem[];
  /** For points with sounds (#150): each sound, for the controller's cards, and a way to play one. */
  sounds?: {
    list(): SoundCard[];
    cue(point: number): void;
  };
  /** For points with a network motion (#280): its steps and their times, and what is wrong with its data. */
  network?: { steps: number; labels: string[]; problems: string[]; /** Per step, the words of a change announced there (#338), or null. */ notes: (string | null)[] };
  /** With a Through time motion (#95): the year or date on show now, for the controller. */
  timeLabel?(time: number): string;
  /** With start and end times: where the play head is, as a share of the period, for the time strip. */
  timeShare?(time: number): number;
  /** With start and end times (#829): the controller's time strip, items per hour by group. */
  bars?(options?: { where?: { lat: number; lon: number }; sunAltitude?: (ms: number, lat: number, lon: number) => number }): EventBars;
  /** With start and end (#832): what is on at the play head, for phones, the controller and the TV. */
  onNow?(time: number): WhatsOn;
  /** With start and end (#921): everything on in a stretch around now, for a phone's own list. */
  onIn?(period: OwnPeriod, label: string): WhatsOn;
  /** With start and end (#836): the play head as an instant, ms since 1970, so one table time moves the other layers. */
  timeInstant?(time: number): number;
}

/** A colour or size by a series column follows the series (#95): it reads the value on show now. */
function onSeries<T extends Paint | Size | undefined>(value: T, sweep: SeriesSweep | null): T {
  if (!sweep || value === undefined || typeof value !== 'object' || !sweep.columns.includes(value.by)) return value;
  if ('kind' in value && value.kind !== 'number') return value;
  return { ...value, by: SERIES_VALUE } as T;
}

/** The time parts of a look: a reveal by a time column, or values that change through time. */
function timeParts(rows: readonly Props[], timeline: LookMotion['timeline']): { reveal: TimeReveal | null; sweep: SeriesSweep | null } {
  if (!timeline) return { reveal: null, sweep: null };
  const sweep = timeline.series?.length ? seriesSweep(rows, timeline) : null;
  return { sweep, reveal: sweep ? null : timeReveal(rows, timeline) };
}

/** A point's sound as the controller shows it. */
export interface SoundCard {
  /** The point's index in its look block. */
  point: number;
  label: string;
  /** CSS colour of the point and its rings. */
  colour: string;
  /** Where it is, in table metres. */
  at: Point;
  playing: boolean;
}

export interface LookMotion {
  pulse?: Partial<PulseProps>;
  drawIn?: Partial<DrawInProps>;
  flow?: Partial<FlowProps>;
  particles?: Partial<ParticlesProps>;
  attract?: Partial<AttractProps>;
  /** `streets` is the network dataset in table metres, loaded by whoever draws the recipe. */
  gravity?: Partial<GravityProps> & { streets?: Shapes };
  /** `position` holds the sweep where the controller put it (a share of the span), or null to play. */
  timeline?: Partial<TimelineProps> & { position?: TimelinePosition; stretch?: TimelineStretch };
  /** A place motion (#161-163): `extras` and `tables` are its other files, loaded by whoever draws the recipe. */
  place?: Partial<PlaceProps> & { extras?: PlaceExtras; tables?: PlaceTables; frame?: { width: number; height: number }; stage?: () => PlaceStage; tableTime?: () => number | null };
  /** Sound on points (#150). `stage` plays the sounds; whoever draws the recipe owns it and stops it. */
  sound?: Partial<SoundProps> & { stage?: SoundStage };
  /**
   * A network of nodes and flows (#280): the look's points are the nodes. `inputs` are its links,
   * series and streets, loaded by whoever draws the recipe; `position` is the shared play head
   * (a decimal step of the series), else the series plays from the layer's own time.
   */
  network?: Partial<NetworkProps> & { inputs?: NetworkInputs; position?: () => number };
  /**
   * The table's size in metres, for points shown at its edge (#834), and `north`, the unit vector of
   * north in table metres, for directions (#982). Set by whoever draws the recipe.
   */
  table?: { width: number; height: number; north?: Point };
  /**
   * The site's buildings as obstacles (#980, #981), for rings that stop at walls and rays that
   * bounce off them. Loaded by whoever draws the recipe when a motion asks for them.
   */
  obstacles?: ViewScene;
  /**
   * Rays from points (#980). `aim` is the targets dataset's points, in table metres; `at` is where
   * the mouse or a phone put the source, for `source: "pointer"`. Set by whoever draws the recipe.
   */
  rays?: Partial<RaysProps> & { aim?: Point[]; at?: () => Point | null };
  /**
   * Sound by area (#984). `stage` plays the loops, owned and stopped by whoever draws the recipe;
   * `at` is where the mouse or a finger is; `mix` hears the shares, for the controller.
   */
  ambience?: Partial<AmbienceProps> & { stage?: AmbienceStage; at?: () => Point | null; mix?: (parts: { label: string; share: number; colour: string }[]) => void };
}

/** Whether a recipe needs the buildings as obstacles: rings that stop at walls, rays, or direction wedges, which always stop at walls (#980, #981, #982). */
export function needsObstacles(recipe: Pick<Recipe, 'motion'> & Partial<Pick<Recipe, 'look'>>): boolean {
  if ((recipe.look ?? []).some((l) => l.block === 'points' && Boolean(l.props?.direction))) return true;
  return (recipe.motion ?? []).some((m) => m.block === 'rays' || (m.block === 'pulse' && m.props?.blocked === true));
}

function trace(view: View, points: readonly Point[], close: boolean): void {
  for (let i = 0; i < points.length; i++) {
    const [x, y] = view.toPx(points[i]!);
    if (i === 0) view.pen.moveTo(x, y);
    else view.pen.lineTo(x, y);
  }
  if (close) view.pen.closePath();
}

/** Props of a look block over its defaults, with control overrides (`look.<id>.<prop>`) applied. */
export function lookProps<K extends GeometryKind>(kind: K, block: RecipeBlock, overrides: Record<string, unknown> = {}): (typeof LOOK_DEFAULTS)[K] {
  return { ...LOOK_DEFAULTS[kind], ...(block.props ?? {}), ...overrides } as (typeof LOOK_DEFAULTS)[K];
}

/**
 * Prepares one look block to draw. `shapes` is its dataset in table metres; `mm` is metres per
 * table millimetre (`metresPerTableMm`).
 */
export function compileLook(block: RecipeBlock, shapes: Shapes, palette: ResolvedPalette, mm: number, motion: LookMotion = {}, overrides: Record<string, unknown> = {}): CompiledLook | null {
  const kind = block.block as GeometryKind;
  if (kind !== 'points' && kind !== 'lines' && kind !== 'fill') return null;
  const px = (view: View, millimetres: number) => millimetres * mm * view.scale;
  if (kind === 'points') {
    const props = lookProps('points', block, overrides);
    // Points just off the table come in to its edge (#834).
    if (props.edge_m > 0 && motion.table) shapes = { ...shapes, spots: edgeSpots(shapes.spots, props.edge_m, motion.table, 10 * mm) };
    const rows = shapes.spots.map((s) => s.properties);
    const { reveal, sweep } = timeParts(rows, motion.timeline);
    const colour = onSeries(props.color, sweep);
    const paint = paintScale(colour, colour !== props.color ? sweep!.flat : rows, palette);
    const size = onSeries(props.radius_mm, sweep);
    const radius = sizeScale(size, size !== props.radius_mm ? sweep!.flat : rows, 4);
    const stroke = props.stroke ? paletteColour(props.stroke, palette) : null;
    const pulse = motion.pulse ? { ...MOTION_DEFAULTS.pulse, ...motion.pulse } : null;
    const attract = motion.attract ? attractCrowd(shapes.spots, paint, { ...MOTION_DEFAULTS.attract, ...motion.attract }, mm) : null;
    const walkers = motion.gravity ? streetCrowd(shapes.spots, paint, { ...MOTION_DEFAULTS.gravity, ...motion.gravity }, motion.gravity.streets, mm) : null;
    const place = motion.place ? placeLook(shapes, motion.place, palette, mm, reveal) : null;
    // A place motion that steps shows its places only as they arrive (#341).
    const arrive = place?.stage ? placeArrivals(shapes.spots, place.stage) : null;
    const sound = motion.sound ? soundLook(shapes, motion.sound, paint, radius, mm) : null;
    const network = motion.network ? networkLook(networkData(shapes.spots, motion.network.inputs ?? {}, motion.network), motion.network, palette, mm, (i) => paint.colour(shapes.spots[i]!.properties)) : null;
    const stepSeconds = Number(motion.network?.step_s) || NETWORK_DEFAULTS.step_s;
    // Points at one spot move apart around it (#827); the first side faces the middle of the data.
    const spread = props.spread ? { spreader: new Spreader(), room: middleOf(shapes.spots) } : null;
    const rays = motion.rays && motion.obstacles ? rayLook(shapes.spots, motion.rays, motion.obstacles, mm, paint) : null;
    // Wedges always stop at walls; rings only with `blocked` (#981, #1002).
    const blocked = (pulse?.blocked || props.direction) && motion.obstacles ? { scene: motion.obstacles, reach: new Map<Spot, Float32Array>(), wedges: new Map<Spot, Float32Array>() } : null;
    const directions = props.direction ? { north: motion.table?.north ?? ([0, -1] as Point) } : null;
    return {
      id: block.id,
      kind,
      legend: [...legendRows(block, paint, 'point', palette, props.color), ...(network?.legend ?? [])],
      ...(sound ? { sounds: { list: sound.list, cue: sound.cue } } : {}),
      ...(network ? { network: { steps: network.data.steps, labels: network.data.labels, problems: network.data.problems, notes: network.data.notes.map((n) => n?.text ?? null) } } : {}),
      ...(sweep || reveal ? { timeLabel: (time: number) => (sweep ?? reveal)!.label(time) } : {}),
      ...(reveal?.bars ? { timeShare: (time: number) => reveal.share(time) } : {}),
      ...(reveal?.bars ? { bars: (o = {}) => reveal.bars!({ colours: Object.fromEntries(paint.legend.map((l) => [l.label, l.color])), ...o }) } : {}),
      ...(reveal?.onNow ? { onNow: (time: number) => reveal.onNow!(time, { colours: Object.fromEntries(paint.legend.map((l) => [l.label, l.color])), order: paint.legend.map((l) => l.label) }) } : {}),
      ...(reveal?.instant ? { timeInstant: (time: number) => reveal.instant!(time) } : {}),
      ...(reveal?.onIn ? { onIn: (period: OwnPeriod, label: string) => reveal.onIn!(period, label, { colours: Object.fromEntries(paint.legend.map((l) => [l.label, l.color])), order: paint.legend.map((l) => l.label) }) } : {}),
      draw(view, time, alpha) {
        sweep?.apply(rows, time);
        // Crowds, networks and place motions go under the points they belong to.
        network?.draw(view, time, alpha, motion.network?.position ? motion.network.position() : networkPosition(network.data.steps, time, stepSeconds));
        place?.draw(view, time, alpha);
        sound?.draw(view, time, alpha);
        attract?.draw(view, time, alpha);
        walkers?.draw(view, time, alpha);
        rays?.draw(view, time, alpha);
        drawPoints(view, shapes.spots, { paint, radius, props, stroke, pulse, px: (m) => px(view, m), time, alpha, timeline: arrive ?? reveal, spread, blocked, directions, mm });
      },
    };
  }
  if (kind === 'lines') {
    const props = lookProps('lines', block, overrides);
    const rows = shapes.paths.map((p) => p.properties);
    const { reveal, sweep } = timeParts(rows, motion.timeline);
    const colour = onSeries(props.color, sweep);
    const paint = paintScale(colour, colour !== props.color ? sweep!.flat : rows, palette);
    const size = onSeries(props.width_mm, sweep);
    const width = sizeScale(size, size !== props.width_mm ? sweep!.flat : rows, 2);
    const drawIn = motion.drawIn ? { ...MOTION_DEFAULTS['draw-in'], ...motion.drawIn } : null;
    const flow = motion.flow ? { ...MOTION_DEFAULTS.flow, ...motion.flow } : null;
    const particles = motion.particles ? { ...MOTION_DEFAULTS.particles, ...motion.particles } : null;
    return {
      id: block.id,
      kind,
      legend: legendRows(block, paint, 'line', palette, props.color),
      ...(sweep || reveal ? { timeLabel: (time: number) => (sweep ?? reveal)!.label(time) } : {}),
      draw(view, time, alpha) {
        sweep?.apply(rows, time);
        drawLines(view, shapes.paths, { paint, width, props, drawIn, flow, px: (m) => px(view, m), time, alpha, timeline: reveal });
        if (particles) {
          const heads = pathHeads(shapes.paths, time, { speed: Math.max(0.1, particles.speed_mm * mm), count: Math.max(1, Math.round(particles.per_line)) });
          drawDots(view, heads.map((h) => ({ point: h.point, colour: paint.colour(shapes.paths[h.path]!.properties), alpha: h.alpha * alpha, size: Math.max(1, px(view, particles.size_mm)) / view.detail })));
        }
      },
    };
  }
  const props = lookProps('fill', block, overrides);
  const rows = shapes.areas.map((a) => a.properties);
  const { reveal, sweep } = timeParts(rows, motion.timeline);
  const colour = onSeries(props.color, sweep);
  const paint = paintScale(colour, colour !== props.color ? sweep!.flat : rows, palette);
  const stroke = props.stroke ? paletteColour(props.stroke, palette) : null;
  const pulse = motion.pulse ? { ...MOTION_DEFAULTS.pulse, ...motion.pulse } : null;
  const ambience = motion.ambience ? ambienceLook(shapes.areas, motion.ambience, paint, motion.table) : null;
  return {
    id: block.id,
    kind,
    legend: legendRows(block, paint, 'fill', palette, props.color),
    ...(sweep || reveal ? { timeLabel: (time: number) => (sweep ?? reveal)!.label(time) } : {}),
    draw(view, time, alpha) {
      sweep?.apply(rows, time);
      drawFills(view, shapes.areas, { paint, props, stroke, pulse, px: (m) => px(view, m), time, alpha, timeline: reveal });
      ambience?.draw(view, time, alpha);
    },
  };
}

function legendRows(block: RecipeBlock, paint: PaintScale, shape: 'point' | 'line' | 'fill', palette: ResolvedPalette, fixed: Paint): LegendItem[] {
  if (paint.legend.length === 0) {
    const label = typeof block.props?.legend === 'string' && block.props.legend ? block.props.legend : null;
    return label ? [{ id: block.id, label, color: paletteHex(typeof fixed === 'string' ? fixed : undefined, palette), shape }] : [];
  }
  return paint.legend.map((row, i) => ({ id: `${block.id}-${i}`, label: row.label, color: row.color, shape }));
}

interface PointsDraw {
  paint: PaintScale;
  radius: (p: Props) => number;
  props: PointsProps;
  stroke: Rgba | null;
  pulse: PulseProps | null;
  px: (mm: number) => number;
  time: number;
  alpha: number;
  timeline: TimeReveal | null;
  spread?: { spreader: Spreader; room: Point } | null;
  /** Rings that stop at walls (#981): the buildings, and each point's open reach once worked out. */
  blocked?: { scene: ViewScene; reach: Map<Spot, Float32Array>; wedges: Map<Spot, Float32Array> } | null;
  /** Wedges along a bearing (#982), with north on the table. */
  directions?: { north: Point } | null;
  /** Metres per table millimetre. */
  mm?: number;
}

/** The middle of some points, in table metres. */
function middleOf(spots: readonly Spot[]): Point {
  if (!spots.length) return [0, 0];
  let x = 0;
  let y = 0;
  for (const s of spots) {
    x += s.point[0];
    y += s.point[1];
  }
  return [x / spots.length, y / spots.length];
}

/** Where each point is drawn: its own spot, or moved off a shared one (#827), with what each is seen as. */
function pointPlaces(view: View, spots: readonly Spot[], o: PointsDraw): { at: [number, number]; from: [number, number] | null; seen: { alpha: number; fresh: number } | null; r: number }[] {
  const places = spots.map((spot) => {
    const seen = o.timeline ? o.timeline.at(spot.properties, o.time) : null;
    return { at: view.toPx(spot.point), from: null as [number, number] | null, seen, r: Math.max(0.5, o.px(o.radius(spot.properties))) };
  });
  if (!o.spread) return places;
  // Only points on now count: one that is over doesn't push the next one aside.
  const on = places.map((p, i) => i).filter((i) => !places[i]!.seen || places[i]!.seen!.alpha > 0.05);
  if (on.length > 3000) return places;
  const room = view.toPx(o.spread.room);
  const offsets = o.spread.spreader.frame(
    on.map((i) => ({ key: String(spots[i]!.properties?.id ?? i), x: places[i]!.at[0], y: places[i]!.at[1], r: places[i]!.r })),
    room,
    o.time,
  );
  on.forEach((i, k) => {
    const off = offsets[k]!;
    const p = places[i]!;
    p.from = off.from;
    p.at = [p.at[0] + off.dx, p.at[1] + off.dy];
  });
  return places;
}

/** A thin arrow from a shared spot to a point moved off it, and a small dot on the spot (#827). */
function drawSpoke(pen: Pen, from: [number, number], to: [number, number], r: number, colour: Rgba, alpha: number, detail: number): void {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const length = Math.hypot(dx, dy);
  if (length < r * 1.2) return;
  const ux = dx / length;
  const uy = dy / length;
  const end: [number, number] = [to[0] - ux * r * 1.15, to[1] - uy * r * 1.15];
  const head = Math.max(3 * detail, r * 0.45);
  pen.save();
  pen.strokeStyle = css(colour, alpha * 0.85);
  pen.fillStyle = css(colour, alpha * 0.85);
  pen.lineWidth = Math.max(0.5, r * 0.14);
  pen.lineCap = 'round';
  pen.beginPath();
  pen.moveTo(from[0] + ux * r * 0.3, from[1] + uy * r * 0.3);
  pen.lineTo(end[0] - ux * head * 0.6, end[1] - uy * head * 0.6);
  pen.stroke();
  pen.beginPath();
  pen.moveTo(end[0], end[1]);
  pen.lineTo(end[0] - ux * head - uy * head * 0.55, end[1] - uy * head + ux * head * 0.55);
  pen.lineTo(end[0] - ux * head + uy * head * 0.55, end[1] - uy * head - ux * head * 0.55);
  pen.closePath();
  pen.fill();
  pen.fillStyle = css([248, 250, 252, 1], alpha);
  pen.beginPath();
  pen.arc(from[0], from[1], Math.max(1.5 * detail, r * 0.28), 0, Math.PI * 2);
  pen.fill();
  pen.restore();
}

/** Where each point brought to the table's edge points to (#834): the unit direction out to its real place. */
const edgeWays = new WeakMap<Spot, [number, number]>();

/**
 * The points on the table, plus those off it but within `reach` metres of its edge, brought in to
 * `inset` metres inside the edge, with `away_m` (how far they are) in their properties. The rest
 * are left out.
 */
export function edgeSpots(spots: readonly Spot[], reach: number, table: { width: number; height: number }, inset: number): Spot[] {
  const out: Spot[] = [];
  const pad = Math.min(inset, table.width / 4, table.height / 4);
  for (const spot of spots) {
    const [x, y] = spot.point;
    const cx = Math.min(table.width, Math.max(0, x));
    const cy = Math.min(table.height, Math.max(0, y));
    const d = Math.hypot(x - cx, y - cy);
    if (d === 0) {
      out.push(spot);
      continue;
    }
    if (d > reach) continue;
    const moved: Spot = { ...spot, point: [Math.min(table.width - pad, Math.max(pad, cx)), Math.min(table.height - pad, Math.max(pad, cy))], properties: { ...(spot.properties ?? {}), away_m: Math.round(d) } };
    edgeWays.set(moved, [(x - cx) / d, (y - cy) / d]);
    out.push(moved);
  }
  return out;
}

function drawPoints(view: View, spots: readonly Spot[], o: PointsDraw): void {
  const pen = view.pen;
  const base = o.alpha * clamp01(o.props.opacity);
  const shape = o.props.shape ?? 'circle';
  const places = pointPlaces(view, spots, o);
  // The arrows go under every point, so a point is never crossed by its neighbour's arrow.
  if (o.spread)
    for (let i = 0; i < spots.length; i++) {
      const p = places[i]!;
      if (!p.from || (p.seen && p.seen.alpha <= 0)) continue;
      drawSpoke(pen, p.from, p.at, p.r, o.paint.colour(spots[i]!.properties), base * (p.seen ? p.seen.alpha : 1), view.detail);
    }
  for (let i = 0; i < spots.length; i++) {
    const spot = spots[i]!;
    const { seen, r, at } = places[i]!;
    if (seen && seen.alpha <= 0) continue;
    const alpha = base * (seen ? seen.alpha : 1);
    const colour = o.paint.colour(spot.properties);
    const [x, y] = at;
    if (seen && seen.fresh > 0) {
      // Just arrived: one ring opens out and fades (C3: the new thing is the brightest for a moment).
      pen.strokeStyle = css(colour, alpha * seen.fresh);
      pen.lineWidth = Math.max(0.5, r * 0.3);
      pen.beginPath();
      pen.arc(x, y, r * (1 + 3 * (1 - seen.fresh)), 0, Math.PI * 2);
      pen.stroke();
    }
    if (o.directions) {
      // Wedges along the point's bearings (#982), under the point.
      const value = (column: number | string, fallback: number) => {
        const v = typeof column === 'number' ? column : Number((spot.properties as Props | undefined)?.[column]);
        return Number.isFinite(v) && v > 0 ? v : fallback;
      };
      const half = (Math.min(359, value(o.props.direction_width, 30)) * Math.PI) / 360;
      const length = value(o.props.direction_reach_m, 80) * view.scale;
      // Wedges stop at walls, as a beam through a building reads as a mistake (#1002).
      let open: Float32Array | undefined;
      if (o.blocked) {
        open = o.blocked.wedges.get(spot);
        if (!open) o.blocked.wedges.set(spot, (open = openReach(o.blocked.scene, spot.point, (length / view.scale) * 1.05, 360)));
      }
      const clip = open ? { reach: open, scale: view.scale } : undefined;
      for (const b of bearings((spot.properties as Props | undefined)?.[o.props.direction!])) drawWedge(view, at, bearingAngle(b, o.directions.north), half, length, colour, alpha, clip);
    }
    if (o.pulse?.blocked && o.blocked) {
      // Rings that stop at walls (#981): bright where the wave has a clear line, faint in the shadow.
      const radius_m = o.pulse.size_mm * (o.mm ?? 1) + r / view.scale;
      let reach = o.blocked.reach.get(spot);
      if (!reach) {
        reach = openReach(o.blocked.scene, spot.point, radius_m * 1.05);
        o.blocked.reach.set(spot, reach);
      }
      drawBlockedRings({ ...view, time: o.time }, spot.point, reach, {
        colour,
        radius_m,
        direction: o.pulse.direction,
        count: Math.max(1, Math.round(o.pulse.rings)),
        period: Math.max(0.6, o.pulse.period_s),
        level: alpha * 0.9,
        width: Math.max(1, r * 0.25) / view.detail,
        leak: Number(o.pulse.leak ?? 0.12),
      }, (i * 0.618) % 1);
    } else if (o.pulse) {
      // Neighbours do not pulse together (M2: one calm motion, not a strobe).
      drawRings({ ...view, time: o.time }, spot.point, {
        colour,
        radius_m: (o.px(o.pulse.size_mm) + r) / view.scale,
        direction: o.pulse.direction,
        count: Math.max(1, Math.round(o.pulse.rings)),
        period: Math.max(0.6, o.pulse.period_s),
        level: alpha * 0.9,
        width: Math.max(1, r * 0.25) / view.detail,
      }, (i * 0.618) % 1);
    }
    const way = edgeWays.get(spot);
    if (way) {
      // A chevron beside a point brought to the edge, pointing to where it really is (#834).
      const [px, py] = view.toPx([spot.point[0] + way[0], spot.point[1] + way[1]]);
      const len = Math.hypot(px - x, py - y) || 1;
      const [ux, uy] = [(px - x) / len, (py - y) / len];
      const tip: [number, number] = [x + ux * r * 2.6, y + uy * r * 2.6];
      const head = r * 0.9;
      pen.fillStyle = css(colour, alpha * 0.9);
      pen.beginPath();
      pen.moveTo(tip[0], tip[1]);
      pen.lineTo(tip[0] - ux * head - uy * head * 0.6, tip[1] - uy * head + ux * head * 0.6);
      pen.lineTo(tip[0] - ux * head + uy * head * 0.6, tip[1] - uy * head - ux * head * 0.6);
      pen.closePath();
      pen.fill();
    }
    if (o.props.glow > 0) {
      const g = r * (1.5 + 3 * o.props.glow);
      const gradient = pen.createRadialGradient(x, y, r * 0.5, x, y, g);
      gradient.addColorStop(0, css(colour, alpha * 0.55 * o.props.glow + 0.1 * alpha));
      gradient.addColorStop(1, css(colour, 0));
      pen.fillStyle = gradient;
      pen.beginPath();
      pen.arc(x, y, g, 0, Math.PI * 2);
      pen.fill();
    }
    pen.fillStyle = css(colour, alpha);
    if (shape === 'icon') {
      // A pictogram sits on a dark disc so it reads over any ground (C7).
      pen.fillStyle = css([11, 14, 20, 0.8], alpha);
      pen.beginPath();
      pen.arc(x, y, r * 1.25, 0, Math.PI * 2);
      pen.fill();
      if (o.stroke && o.props.stroke_mm > 0) {
        pen.strokeStyle = css(o.stroke, alpha);
        pen.lineWidth = Math.max(0.5, o.px(o.props.stroke_mm));
        pen.stroke();
      }
      pen.fillStyle = css(colour, alpha);
      fillIcon(pen, o.props.icon, x, y, r * 0.95, spot.properties);
    } else if (shape === 'ring') {
      pen.strokeStyle = css(colour, alpha);
      pen.lineWidth = Math.max(0.5, r * 0.35);
      pen.beginPath();
      pen.arc(x, y, r * 0.85, 0, Math.PI * 2);
      pen.stroke();
    } else {
      traceShape(pen, shape, x, y, r);
      pen.fill();
      if (o.stroke && o.props.stroke_mm > 0) {
        pen.strokeStyle = css(o.stroke, alpha);
        pen.lineWidth = Math.max(0.5, o.px(o.props.stroke_mm));
        pen.stroke();
      }
    }
    if (o.props.core && shape !== 'icon' && shape !== 'ring') {
      pen.fillStyle = css([255, 255, 255, 0.92], alpha);
      pen.beginPath();
      pen.arc(x, y, r * 0.4, 0, Math.PI * 2);
      pen.fill();
    }
    const label = o.props.label ? spot.properties?.[o.props.label] : null;
    if (label !== null && label !== undefined && label !== '') {
      pen.save();
      pen.font = `600 ${Math.max(9, o.px(5))}px system-ui, sans-serif`;
      pen.textAlign = 'center';
      pen.textBaseline = 'bottom';
      pen.shadowColor = 'rgba(0,0,0,0.8)';
      pen.shadowBlur = 6 * view.detail;
      pen.fillStyle = css([248, 250, 252, 1], alpha);
      pen.fillText(String(label).slice(0, 28), x, y - r - o.px(2));
      pen.restore();
    }
  }
}

interface LinesDraw {
  paint: PaintScale;
  width: (p: Props) => number;
  props: LinesProps;
  drawIn: DrawInProps | null;
  flow: FlowProps | null;
  px: (mm: number) => number;
  time: number;
  alpha: number;
  timeline: TimeReveal | null;
}

/** The share of each line drawn so far, for a draw-in reveal. */
export function drawnShare(index: number, count: number, time: number, drawIn: DrawInProps | null): number {
  if (!drawIn) return 1;
  const duration = Math.max(0.1, drawIn.duration_s);
  if (!drawIn.stagger || count <= 1) return ease(time / duration);
  // Each line takes 40% of the time; their starts spread over the rest.
  const each = duration * 0.4;
  const start = ((duration - each) * index) / Math.max(1, count - 1);
  return ease((time - start) / each);
}

function partial(view: View, path: Path, share: number): void {
  if (share >= 1) return trace(view, path.points, false);
  const limit = path.length * share;
  for (let i = 0; i < path.points.length; i++) {
    if (path.stations[i]! <= limit) {
      const [x, y] = view.toPx(path.points[i]!);
      if (i === 0) view.pen.moveTo(x, y);
      else view.pen.lineTo(x, y);
    } else {
      const a = path.points[i - 1]!;
      const b = path.points[i]!;
      const span = path.stations[i]! - path.stations[i - 1]!;
      const t = span > 0 ? (limit - path.stations[i - 1]!) / span : 0;
      const [x, y] = view.toPx([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      view.pen.lineTo(x, y);
      return;
    }
  }
}

function drawLines(view: View, paths: readonly Path[], o: LinesDraw): void {
  const pen = view.pen;
  const base = o.alpha * clamp01(o.props.opacity);
  const seen = paths.map((path) => (o.timeline ? o.timeline.at(path.properties, o.time) : { alpha: 1, fresh: 0 }));
  pen.lineCap = o.props.dash === 'dotted' ? 'round' : 'round';
  pen.lineJoin = 'round';
  const dash = o.props.dash === 'solid' ? null : o.props.dash === 'dotted' ? [0.01, Math.max(1, o.px(o.props.gap_mm))] : [Math.max(1, o.px(o.props.dash_mm)), Math.max(1, o.px(o.props.gap_mm))];
  // Flowing dashes: dashes of their own on a plain line, unless the line is dashed already.
  const flowDash = o.flow ? dash ?? [Math.max(1, o.px(4)), Math.max(1, o.px(6))] : null;
  const offset = o.flow ? -o.px(o.flow.speed_mm) * o.time : 0;
  // Three passes so every casing sits under every line, and every glow under every core.
  const passes: ('casing' | 'glow' | 'line')[] = [];
  if (o.props.casing) passes.push('casing');
  if (o.props.glow > 0) passes.push('glow');
  passes.push('line');
  for (const pass of passes) {
    for (let i = 0; i < paths.length; i++) {
      const path = paths[i]!;
      if (path.points.length < 2) continue;
      const share = drawnShare(i, paths.length, o.time, o.drawIn);
      if (share <= 0 || seen[i]!.alpha <= 0) continue;
      const alpha = base * seen[i]!.alpha;
      const colour = o.paint.colour(path.properties);
      const width = Math.max(0.75, o.px(o.width(path.properties)));
      pen.beginPath();
      partial(view, path, share);
      if (pass === 'casing') {
        pen.setLineDash([]);
        pen.strokeStyle = css([11, 14, 20, 0.85], alpha);
        pen.lineWidth = width + 2 * Math.max(0.5, o.px(1.5));
      } else if (pass === 'glow') {
        pen.setLineDash([]);
        pen.strokeStyle = css(colour, alpha * (0.22 * o.props.glow + 0.04));
        pen.lineWidth = width * (2 + 4 * o.props.glow);
      } else {
        const lineDash = flowDash && o.flow ? flowDash : dash;
        pen.setLineDash(lineDash ?? []);
        pen.lineDashOffset = lineDash ? offset : 0;
        pen.strokeStyle = css(colour, alpha);
        pen.lineWidth = width;
        // A flowing line keeps a faint full trace under its moving dashes.
        if (o.flow && !dash) {
          pen.save();
          pen.setLineDash([]);
          pen.strokeStyle = css(colour, alpha * 0.3);
          pen.stroke();
          pen.restore();
        }
      }
      pen.stroke();
      // The tip of a line still drawing in is the brightest thing for that moment (C3).
      if (pass === 'line' && share < 1 && o.drawIn) {
        const tip = pointAt(path, share);
        const [x, y] = view.toPx(tip);
        pen.setLineDash([]);
        pen.fillStyle = css([255, 255, 255, 0.95], alpha);
        pen.beginPath();
        pen.arc(x, y, width * 0.9, 0, Math.PI * 2);
        pen.fill();
      }
    }
  }
  pen.setLineDash([]);
  pen.lineDashOffset = 0;
  const arrows = o.props.arrows ?? 'none';
  if (arrows !== 'none') {
    for (let i = 0; i < paths.length; i++) {
      const path = paths[i]!;
      if (path.points.length < 2 || seen[i]!.alpha <= 0) continue;
      const share = drawnShare(i, paths.length, o.time, o.drawIn);
      if (share < 1) continue;
      const colour = o.paint.colour(path.properties);
      const width = Math.max(0.75, o.px(o.width(path.properties)));
      const size = Math.max(width * 2, o.px(o.props.arrow_mm));
      // Positions in screen pixels, so the chevrons point the way the line runs on the table.
      const marks = arrowMarks(path.points.map((p) => view.toPx(p)), arrows, Math.max(size * 3, o.px(o.props.arrow_gap_mm)));
      const alpha = base * seen[i]!.alpha;
      for (const mark of marks) {
        pen.fillStyle = css([11, 14, 20, 0.85], alpha);
        fillArrow(pen, mark.at[0], mark.at[1], mark.angle, size * 1.35);
        pen.fillStyle = css(colour, alpha);
        fillArrow(pen, mark.at[0], mark.at[1], mark.angle, size);
      }
    }
  }
}

function pointAt(path: Path, share: number): Point {
  const limit = path.length * share;
  for (let i = 1; i < path.points.length; i++) {
    if (path.stations[i]! >= limit) {
      const a = path.points[i - 1]!;
      const b = path.points[i]!;
      const span = path.stations[i]! - path.stations[i - 1]!;
      const t = span > 0 ? (limit - path.stations[i - 1]!) / span : 0;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
  }
  return path.points[path.points.length - 1]!;
}

interface FillsDraw {
  paint: PaintScale;
  props: FillProps;
  stroke: Rgba | null;
  pulse: PulseProps | null;
  px: (mm: number) => number;
  time: number;
  alpha: number;
  timeline: TimeReveal | null;
}

function drawFills(view: View, areas: readonly Area[], o: FillsDraw): void {
  const pen = view.pen;
  const seen = areas.map((area) => (o.timeline ? o.timeline.at(area.properties, o.time) : { alpha: 1, fresh: 0 }));
  let alpha = o.alpha;
  const outline = (area: Area) => {
    pen.beginPath();
    for (const polygon of area.polygons) for (const ring of polygon) trace(view, ring, true);
  };
  // Shadows first, so no area's shadow falls on its neighbour's fill.
  if (o.props.shadow_mm > 0) {
    const d = o.px(o.props.shadow_mm);
    pen.save();
    pen.shadowColor = css([0, 0, 0, 0.85], alpha);
    pen.shadowBlur = d * 1.6;
    pen.shadowOffsetX = d * 0.7;
    pen.shadowOffsetY = d * 0.7;
    for (let i = 0; i < areas.length; i++) {
      if (seen[i]!.alpha <= 0) continue;
      pen.fillStyle = css([0, 0, 0, 0.6], o.alpha * seen[i]!.alpha);
      outline(areas[i]!);
      pen.fill('evenodd');
    }
    pen.restore();
  }
  for (let i = 0; i < areas.length; i++) {
    const area = areas[i]!;
    if (seen[i]!.alpha <= 0) continue;
    alpha = o.alpha * seen[i]!.alpha;
    const colour = o.paint.colour(area.properties);
    outline(area);
    if (o.props.hatch) {
      pen.save();
      pen.clip('evenodd');
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const polygon of area.polygons) for (const p of polygon[0] ?? []) {
        const [x, y] = view.toPx(p);
        minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
      }
      const gap = Math.max(3, o.px(2.5));
      pen.strokeStyle = css(colour, alpha * clamp01(o.props.opacity + 0.3));
      pen.lineWidth = Math.max(0.5, o.px(0.5));
      pen.beginPath();
      for (let k = minX - (maxY - minY); k < maxX; k += gap) {
        pen.moveTo(k, maxY);
        pen.lineTo(k + (maxY - minY), minY);
      }
      pen.stroke();
      pen.restore();
      outline(area);
    } else if (o.props.opacity > 0) {
      pen.fillStyle = css(colour, alpha * clamp01(o.props.opacity));
      pen.fill('evenodd');
    }
    const edge = o.stroke ?? colour;
    if (o.props.edge_glow > 0) {
      pen.save();
      pen.shadowColor = css(edge, alpha);
      pen.shadowBlur = o.px(2 + 6 * o.props.edge_glow);
      pen.strokeStyle = css(edge, alpha * 0.8);
      pen.lineWidth = Math.max(0.5, o.px(Math.max(0.6, o.props.stroke_mm)));
      pen.stroke();
      pen.restore();
    }
    if (o.stroke && o.props.stroke_mm > 0) {
      pen.strokeStyle = css(o.stroke, alpha);
      pen.lineWidth = Math.max(0.5, o.px(o.props.stroke_mm));
      pen.stroke();
    }
    if (o.pulse) {
      // An outline that swells out and fades, one area after another (M4, M5: slow, never a blink).
      const period = Math.max(0.6, o.pulse.period_s);
      const t = (((o.time / period + (i * 0.618) % 1) % 1) + 1) % 1;
      const phase = o.pulse.direction > 0 ? t : 1 - t;
      pen.save();
      pen.strokeStyle = css(edge, alpha * (1 - phase) * 0.9);
      pen.lineWidth = Math.max(0.5, o.px(0.6 + o.pulse.size_mm * 0.35 * phase));
      pen.shadowColor = css(edge, alpha * (1 - phase));
      pen.shadowBlur = o.px(o.pulse.size_mm * 0.5 * phase);
      pen.stroke();
      pen.restore();
    }
  }
}

// ---- Crowds ----------------------------------------------------------------------------

interface Crowd {
  draw(view: View, time: number, alpha: number): void;
}

/** Each point's pull, from a numeric column or alike. */
function weights(spots: readonly Spot[], column: string | null): { spot: Spot; weight: number; index: number }[] {
  return spots.map((spot, index) => {
    const value = column ? Number(spot.properties?.[column]) : 1;
    return { spot, index, weight: Number.isFinite(value) && value > 0 ? value : column ? 0.1 : 1 };
  });
}

/** A step from the time each frame passes in, so stateful crowds need no clock of their own. */
function stepper(): (time: number) => number {
  let last: number | null = null;
  return (time) => {
    const dt = last === null ? 0 : Math.min(0.1, Math.max(0, time - last));
    last = time;
    return dt;
  };
}

/** Free particles that appear around each point and are pulled into it, weighted by a column. */
function attractCrowd(spots: readonly Spot[], paint: PaintScale, o: AttractProps, mm: number): Crowd | null {
  const places = weights(spots, o.weight);
  if (places.length === 0) return null;
  const reach = Math.max(1, o.reach_mm * mm);
  const speed = Math.max(0.1, o.speed_mm * mm);
  const random = seeded(7);
  const swarm = new Swarm({
    max: Math.max(1, Math.round(o.count)),
    spawnRate: Math.max(1, o.count / 3),
    random,
    spawn: (r) => {
      const place = pickWeighted(places, r)!;
      const [x, y] = aroundRing(place.spot.point, reach, r, 0.35);
      return { x, y, lifetime: (reach / speed) * 3, tag: place };
    },
    steer: pullTowards((p) => (p.tag as { spot: Spot }).spot.point, { speed, radius_m: reach * 0.5, wander: 0.5, arrive_m: Math.max(0.5, reach * 0.06) }),
  });
  const step = stepper();
  return {
    draw(view, time, alpha) {
      swarm.step(step(time));
      drawDots(
        view,
        swarm.particles.map((p) => ({ point: [p.x, p.y] as Point, colour: paint.colour((p.tag as { spot: Spot }).spot.properties), alpha: particleAlpha(p) * alpha * 0.85, size: Math.max(0.8, o.size_mm * mm * view.scale) / view.detail })),
        { core: false },
      );
    },
  };
}

interface Walker {
  route: MeasuredPath;
  travelled: number;
  speed: number;
  place: Spot;
}

/**
 * People walking to each point along the street network: each walker starts at a random
 * street corner and follows the shortest route to a point picked by weight (Cultural
 * Gravity, kept on the streets). Without streets it draws nothing.
 */
function streetCrowd(spots: readonly Spot[], paint: PaintScale, o: GravityProps, streets: Shapes | undefined, mm: number): Crowd | null {
  if (!streets || streets.paths.length === 0 || spots.length === 0) return null;
  const network = new StreetNetwork(streets.paths.map((p) => p.points), Math.max(0.5, 0.6 * mm));
  const places = weights(spots, o.weight)
    .map((place) => {
      const tree = network.treeTo(place.spot.point);
      return { ...place, tree, starts: network.reachable(tree) };
    })
    .filter((place) => place.starts.length > 0);
  if (places.length === 0) return null;
  const random = seeded(11);
  const speed = Math.max(0.1, o.speed_mm * mm);
  const walkers: Walker[] = [];
  const max = Math.max(1, Math.round(o.count));
  const spawn = (spread: boolean) => {
    const place = pickWeighted(places, random)!;
    const start = place.starts[Math.floor(random() * place.starts.length)]!;
    const route = network.follow(place.tree, start, place.spot.point);
    if (!route || route.length <= 0) return;
    // A crowd already under way when the layer opens, rather than everyone setting off at once.
    walkers.push({ route, travelled: spread ? random() * route.length * 0.9 : 0, speed: speed * (0.75 + random() * 0.5), place: place.spot });
  };
  for (let i = 0; i < max; i++) spawn(true);
  const step = stepper();
  const gap = 2.2 * mm;
  return {
    draw(view, time, alpha) {
      const dt = step(time);
      let kept = 0;
      for (const walker of walkers) {
        walker.travelled += walker.speed * dt;
        if (walker.travelled < walker.route.length) walkers[kept++] = walker;
      }
      walkers.length = kept;
      while (walkers.length < max) spawn(false);
      const size = Math.max(0.8, o.size_mm * mm * view.scale) / view.detail;
      const dots: { point: Point; colour: Rgba; alpha: number; size: number }[] = [];
      for (const walker of walkers) {
        const colour = paint.colour(walker.place.properties);
        const share = walker.travelled / walker.route.length;
        // Fade in as they leave, out as they arrive.
        const fade = Math.min(1, walker.travelled / (gap * 4)) * Math.min(1, (walker.route.length - walker.travelled) / (gap * 2));
        dots.push({ point: pointAlong(walker.route, share).point, colour, alpha: alpha * fade, size });
        if (o.trail) {
          for (let k = 1; k <= 3; k++) {
            const back = walker.travelled - k * gap;
            if (back <= 0) break;
            dots.push({ point: pointAlong(walker.route, back / walker.route.length).point, colour, alpha: alpha * fade * (0.45 - k * 0.12), size: size * (1 - k * 0.18) });
          }
        }
      }
      drawDots(view, dots);
    },
  };
}

// ---- Place motions (#160-163) --------------------------------------------------------

/** The files a place motion block reads, by role, for whoever loads them. */
export function placeFiles(props: Partial<PlaceProps>): { datasets: Partial<Record<'streets' | 'buildings' | 'targets', string>>; tables: Partial<Record<'activity' | 'flows' | 'links', string>> } {
  const o = { ...PLACE_DEFAULTS, ...props };
  const uses = placeMotion(o.motion)?.uses ?? [];
  const datasets: Partial<Record<'streets' | 'buildings' | 'targets', string>> = {};
  if (o.streets && uses.includes('streets')) datasets.streets = o.streets;
  if (o.buildings && uses.includes('buildings')) datasets.buildings = o.buildings;
  if (o.targets) datasets.targets = o.targets;
  const tables: Partial<Record<'activity' | 'flows' | 'links', string>> = {};
  for (const k of ['activity', 'flows', 'links'] as const) if (o[k]) tables[k] = o[k]!;
  return { datasets, tables };
}

function placeLook(shapes: Shapes, motion: NonNullable<LookMotion['place']>, palette: ResolvedPalette, mm: number, reveal: TimeReveal | null = null) {
  const o = { ...PLACE_DEFAULTS, ...motion };
  const def = placeMotion(o.motion);
  if (!def || shapes.spots.length === 0) return null;
  // The table in metres; without it, the places' own extent.
  const frame = motion.frame ?? { width: Math.max(1, ...shapes.spots.map((s) => s.point[0])), height: Math.max(1, ...shapes.spots.map((s) => s.point[1])) };
  const data = placeData(shapes.spots, { colours: o.colours }, motion.tables ?? {}, motion.extras ?? {}, palette, frame, Number(o.cycle_s) || 24, motion.tableTime);
  const knobs: Record<string, number> = {};
  for (const [k, v] of Object.entries(o)) if (typeof v === 'number') knobs[k] = v;
  const stage = o.reveal && motion.stage ? motion.stage : undefined;
  const rows = shapes.spots.map((s) => (s.properties ?? {}) as Props);
  // Places that carry their group's colour (a feed's groups, #826) keep it, unless one slot colours them all.
  if (!String(o.colours).startsWith('@')) {
    rows.forEach((r, i) => {
      if (typeof r.group_colour === 'string' && /^#[0-9a-f]{6}$/i.test(r.group_colour)) data.places[i]!.colour = hexRgba(r.group_colour);
    });
  }
  // A Time motion with start and end drives the event effects (#830).
  const envelope = reveal?.range ? (i: number, time: number): PlaceGlow => {
    const seen = reveal.at(rows[i], time);
    return { alpha: seen.alpha, fresh: seen.fresh, phase: seen.phase ?? (seen.alpha > 0 ? 'on' : 'off'), age: seen.age ?? Infinity };
  } : undefined;
  const options = Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v !== 'number'));
  return { ...def.create({ data, props: knobs, u: placeUnit(mm), palette, stage, envelope, rows, options }), stage };
}

/** The look's points, each shown from the moment its place arrives while a place motion steps (#341). */
function placeArrivals(spots: readonly Spot[], stage: () => PlaceStage): TimeReveal {
  const order = new Map(spots.map((s, i) => [s.properties, i]));
  return {
    at(props, time) {
      const { revealed, since } = stage();
      if (revealed >= 2) return { alpha: 1, fresh: 0 };
      if (revealed < 1) return { alpha: 0, fresh: 0 };
      const age = time - since - (order.get(props as Props) ?? 0) * ARRIVAL_S;
      return age < 0 ? { alpha: 0, fresh: 0 } : { alpha: Math.min(1, age / 0.4), fresh: Math.max(0, 1 - age / 1.2) };
    },
    share: () => 0,
    label: () => '',
  };
}

// ---- Sound on points (#150) ---------------------------------------------------------

/** Seconds of sound the waveform round a playing point shows, and how many points draw it (#555). */
const WAVE_SPAN_S = 1.2;
const WAVE_POINTS = 96;

/**
 * Rings that follow each point's sound: every call (a rise in loudness) sends one out, louder
 * calls are wider and brighter, and brighter (higher) sounds travel faster. A point that is
 * not playing stays as its look draws it, a calm dot (M2).
 */
function soundLook(shapes: Shapes, motion: NonNullable<LookMotion['sound']>, paint: PaintScale, radius: (properties: Props) => number, mm: number) {
  const o = { ...SOUND_DEFAULTS, ...motion } as SoundProps;
  const paths = shapes.spots.map((s) => soundPath(s.properties, o));
  if (!paths.some(Boolean)) return null;
  const stage = motion.stage ?? new SoundStage({ audible: false });
  stage.prepare(paths.filter((p): p is string => p !== null));
  const rings = shapes.spots.map(() => [] as { born: number; strength: number; life: number }[]);
  const glow = shapes.spots.map(() => 0);
  const waves: (Float32Array | undefined)[] = shapes.spots.map(() => undefined);
  let last: number | null = null;
  let playing = new Set<number>();
  const labels = shapes.spots.map((s, i) => soundLabel(s.properties, paths[i] ?? null));
  return {
    list(): SoundCard[] {
      const cards: SoundCard[] = [];
      shapes.spots.forEach((spot, i) => {
        if (paths[i]) cards.push({ point: i, label: labels[i]!, colour: css(paint.colour(spot.properties)), at: spot.point, playing: playing.has(i) });
      });
      return cards;
    },
    cue(point: number) {
      if (paths[point]) stage.cue(point);
    },
    draw(view: View, time: number, alpha: number) {
      let dt = last === null ? 0 : time - last;
      last = time;
      if (dt < 0 || dt > 0.5) dt = 0.016;
      const now = stage.update(paths, o, time, dt);
      playing = new Set(now.flatMap((state, i) => (state.playing ? [i] : [])));
      const pen = view.pen;
      pen.save();
      pen.globalCompositeOperation = 'lighter';
      for (let i = 0; i < shapes.spots.length; i++) {
        const spot = shapes.spots[i]!;
        const state = now[i]!;
        const list = rings[i]!;
        if (state.call) list.push({ born: time, strength: 0.6 + 0.4 * state.loudness, life: 2.2 - 1.2 * state.brightness });
        glow[i] = glow[i]! + ((state.playing ? state.loudness : 0) - glow[i]!) * Math.min(1, dt * 12);
        while (list.length && time - list[0]!.born > list[0]!.life) list.shift();
        if (list.length === 0 && glow[i]! < 0.01) continue;
        const colour = paint.colour(spot.properties);
        const [x, y] = view.toPx(spot.point);
        const r = Math.max(1, radius(spot.properties) * mm * view.scale);
        if (glow[i]! > 0.01) {
          const g = pen.createRadialGradient(x, y, 0, x, y, r * (2 + 3 * glow[i]!));
          g.addColorStop(0, css(colour, alpha * 0.8 * glow[i]!));
          g.addColorStop(1, css(colour, 0));
          pen.fillStyle = g;
          pen.beginPath();
          pen.arc(x, y, r * (2 + 3 * glow[i]!), 0, Math.PI * 2);
          pen.fill();
        }
        if (o.waveform && glow[i]! > 0.01) {
          // The sound itself, wrapped round the point (#555): loud moments swell out, and the
          // shape scrolls as the song goes on. It turns slowly so a held note still lives.
          const wave = stage.waveform(i, time, WAVE_SPAN_S, WAVE_POINTS, waves[i]);
          if (wave) {
            waves[i] = wave;
            const base = r * 3;
            const swing = Math.max(2, o.wave_mm * mm * view.scale);
            const turn = time * 0.35;
            pen.beginPath();
            for (let j = 0; j <= WAVE_POINTS; j++) {
              const k = j % WAVE_POINTS;
              const angle = turn - Math.PI / 2 + (k / WAVE_POINTS) * Math.PI * 2;
              const at = base + swing * wave[k]!;
              const px = x + Math.cos(angle) * at;
              const py = y + Math.sin(angle) * at;
              if (j === 0) pen.moveTo(px, py);
              else pen.lineTo(px, py);
            }
            pen.closePath();
            const level = Math.min(1, 0.35 + glow[i]! * 1.6);
            pen.fillStyle = css(colour, alpha * 0.12 * level);
            pen.fill();
            const line = Math.max(1.2, 0.6 * mm * view.scale);
            for (const [w, a] of [[line * 4, 0.25], [line, 0.95]] as const) {
              pen.strokeStyle = css(colour, alpha * a * level);
              pen.lineWidth = w;
              pen.lineJoin = 'round';
              pen.stroke();
            }
          }
        }
        for (const ring of list) {
          const f = (time - ring.born) / ring.life;
          const fade = alpha * ring.strength * Math.pow(1 - f, 1.3);
          const width = Math.max(1, o.width_mm * mm * view.scale * ring.strength * (1 - 0.5 * f));
          const at = r + o.reach_mm * mm * view.scale * ease(f);
          // A soft halo under a crisp line, so a call reads from across the room (C7).
          for (const [w, a] of [[width * 3.5, 0.22], [width, 1]] as const) {
            pen.strokeStyle = css(colour, fade * a);
            pen.lineWidth = w;
            pen.beginPath();
            pen.arc(x, y, at, 0, Math.PI * 2);
            pen.stroke();
          }
        }
      }
      pen.restore();
    },
  };
}

// ---- Whole recipes ---------------------------------------------------------------------

/** The motion blocks acting on a look block, as compileLook takes them. */
export function motionFor(recipe: Pick<Recipe, 'motion'>, look: string, overrides: Record<string, Record<string, unknown>> = {}): LookMotion {
  const motion: LookMotion = {};
  for (const block of recipe.motion ?? []) {
    if (block.on !== look) continue;
    const props = { ...(block.props ?? {}), ...(overrides[block.id] ?? {}) };
    if (block.block === 'pulse') motion.pulse = props as Partial<PulseProps>;
    if (block.block === 'draw-in') motion.drawIn = props as Partial<DrawInProps>;
    if (block.block === 'flow') motion.flow = props as Partial<FlowProps>;
    if (block.block === 'particles') motion.particles = props as Partial<ParticlesProps>;
    if (block.block === 'attract') motion.attract = props as Partial<AttractProps>;
    if (block.block === 'gravity') motion.gravity = props as Partial<GravityProps>;
    if (block.block === 'timeline') motion.timeline = props as Partial<TimelineProps>;
    if (block.block === 'place') motion.place = props as Partial<PlaceProps>;
    if (block.block === 'sound') motion.sound = props as Partial<SoundProps>;
    if (block.block === 'network') motion.network = props as Partial<NetworkProps>;
    if (block.block === 'rays') motion.rays = props as Partial<RaysProps>;
    if (block.block === 'ambience') motion.ambience = props as Partial<AmbienceProps>;
  }
  return motion;
}

/**
 * Control values as overrides of block props: a control whose `bind` is
 * `look.<block>.<prop>` or `motion.<block>.<prop>` sets that prop.
 */
export function boundOverrides(recipe: Pick<Recipe, 'controls'>, params: Record<string, unknown>): { look: Record<string, Record<string, unknown>>; motion: Record<string, Record<string, unknown>> } {
  const out = { look: {} as Record<string, Record<string, unknown>>, motion: {} as Record<string, Record<string, unknown>> };
  for (const control of recipe.controls ?? []) {
    const [stage, block, prop] = (control.bind ?? '').split('.');
    if ((stage !== 'look' && stage !== 'motion') || !block || !prop || !(control.id in params)) continue;
    (out[stage][block] ??= {})[prop] = params[control.id];
  }
  return out;
}

/** One "show only" rule on a look (#38): features whose column is this value, or at least this number. */
export interface ShapeFilter {
  column: string;
  is?: string;
  atLeast?: number;
}

/**
 * The "show only" rules the controller's controls set, by look: a control bound to
 * `filter.<look>.<column>`. A choice keeps the features with that value (an empty choice keeps
 * all); a slider keeps those at or above its value.
 */
export function boundFilters(recipe: Pick<Recipe, 'controls'>, params: Record<string, unknown>): Record<string, ShapeFilter[]> {
  const out: Record<string, ShapeFilter[]> = {};
  for (const control of recipe.controls ?? []) {
    const [stage, block, ...rest] = (control.bind ?? '').split('.');
    const column = rest.join('.');
    if (stage !== 'filter' || !block || !column) continue;
    const value = control.id in params ? params[control.id] : (control as { default?: unknown }).default;
    if (control.type === 'range') {
      const at = Number(value);
      if (Number.isFinite(at) && at > control.min) (out[block] ??= []).push({ column, atLeast: at });
    } else if (value !== undefined && value !== null && value !== '') (out[block] ??= []).push({ column, is: String(value) });
  }
  return out;
}

/** How strongly a category still to come shows during a category reveal. */
export const REVEAL_WAITING = 0.18;

/**
 * A category reveal (the `reveal` motion block, on a look painted by a category column): Next
 * brings out one category more each time, in the legend's order (energy classes A to G), while
 * the ones still to come stay faint. Before the first Next, and after the last, every category
 * shows in full. The look comes back with each category's colour pinned (so no colour moves as
 * categories come out), and the categories, which are the layer's own steps' titles.
 */
export function revealLook(look: RecipeBlock, rows: readonly Record<string, unknown>[], palette: ResolvedPalette, revealed: number): { look: RecipeBlock; titles: string[] } {
  const paint = look.props?.color as Paint | undefined;
  if (!paint || typeof paint !== 'object' || paint.kind !== 'category') return { look, titles: [] };
  const legend = paintScale(paint, rows, palette).legend.filter((row) => row.label !== 'Others');
  const titles = legend.map((row) => row.label);
  if (revealed <= 0 || revealed >= titles.length) return { look, titles };
  const faint = Math.round(REVEAL_WAITING * 255).toString(16).padStart(2, '0');
  const colors = Object.fromEntries(legend.map((row, i) => [row.label, i < revealed ? row.color : `${row.color}${faint}`]));
  return { look: { ...look, props: { ...look.props, color: { ...paint, colors } } }, titles };
}

/** The shapes that pass every rule. The same object when there are no rules, so nothing is copied. */
export function filterShapes<S extends Shapes>(shapes: S, filters: readonly ShapeFilter[] | undefined): S {
  if (!filters?.length) return shapes;
  const keep = (properties: Record<string, unknown> | undefined) =>
    filters.every((f) => {
      const value = properties?.[f.column];
      if (f.atLeast !== undefined) return Number(value) >= f.atLeast;
      return value !== undefined && value !== null && String(value) === f.is;
    });
  return {
    ...shapes,
    areas: shapes.areas.filter((a) => keep(a.properties)),
    paths: shapes.paths.filter((p) => keep(p.properties)),
    spots: shapes.spots.filter((s) => keep(s.properties)),
  };
}

/**
 * A look's own worked-out columns and "where" rule (#669), in its props:
 * `"columns": { "kwh_per_m2": ["/", ["get", "kwh"], ["get", "area"]] }` adds a column to every
 * feature, which the look can then paint, size, label and filter by like any other, and
 * `"where": [">", ["get", "year"], ["bind", "params.year"]]` keeps only the features it holds for.
 * Columns are worked out in order, so a later one may use an earlier one. The same object comes
 * back when the look has neither.
 */
export function applyLookExpressions<S extends Shapes>(shapes: S, props: Record<string, unknown> | undefined, vars: ExpressionScope['vars'] = {}): S {
  const columns = props?.columns && typeof props.columns === 'object' && !Array.isArray(props.columns) ? Object.entries(props.columns as Record<string, unknown>).map(([name, expr]) => [name, expression(expr)] as const) : [];
  const where = props?.where !== undefined ? expression(props.where) : null;
  if (!columns.length && !where) return shapes;
  const work = <T extends { properties: Properties }>(list: T[]): T[] => {
    const out: T[] = [];
    for (const shape of list) {
      let item: Properties = shape.properties ?? {};
      if (columns.length) {
        item = { ...item };
        for (const [name, compiled] of columns) item[name] = compiled.evaluate({ item, vars });
      }
      if (where) {
        const keep = where.evaluate({ item, vars });
        if (keep === null || keep === false || keep === 0 || keep === '') continue;
      }
      out.push(columns.length ? { ...shape, properties: item } : shape);
    }
    return out;
  };
  return { ...shapes, areas: work(shapes.areas), paths: work(shapes.paths), spots: work(shapes.spots) };
}

/** What is wrong with a look's `columns` and `where` (#669), for the editor, the checks and the MCP. */
export function lookExpressionProblems(block: RecipeBlock): string[] {
  const out: string[] = [];
  const props = block.props ?? {};
  if (props.columns !== undefined) {
    if (typeof props.columns !== 'object' || props.columns === null || Array.isArray(props.columns)) out.push(`look '${block.id}': columns is { "name": expression }`);
    else
      for (const [name, expr] of Object.entries(props.columns as Record<string, unknown>)) {
        if (!/^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(name)) out.push(`look '${block.id}': column '${name}' needs a plain name (letters, digits, _)`);
        for (const problem of compileExpression(expr).problems) out.push(`look '${block.id}' column '${name}': ${problem}`);
      }
  }
  if (props.where !== undefined) for (const problem of compileExpression(props.where).problems) out.push(`look '${block.id}' where: ${problem}`);
  return out;
}

/** The legend a recipe's looks give, for the controller (S2: every colour on the table has its swatch). */
export function recipeLegend(looks: readonly CompiledLook[]): LegendItem[] {
  return looks.flatMap((look) => look.legend);
}

/**
 * Each look's legend rows as one legend (#622). When more than one look has a scale (several
 * rows), each scale gets a heading, so a soil-depth ramp and a rock-height ramp read as two
 * legends: the look's `legend` prop, else its id in words. Single swatches come first, so
 * none sits under a scale's heading.
 */
export function lookLegend(parts: readonly { block: RecipeBlock; rows: readonly LegendItem[] }[]): LegendItem[] {
  const shown = parts.filter((part) => part.rows.length > 0);
  const scales = shown.filter((part) => part.rows.length > 1).length;
  const rows = shown.flatMap(({ block, rows }) => {
    const group = scales > 1 && rows.length > 1 ? legendHeading(block) : '';
    return rows.map((row) => (group && !row.group ? { ...row, group } : { ...row }));
  });
  return scales > 1 ? [...rows.filter((row) => !row.group), ...rows.filter((row) => row.group)] : rows;
}

function legendHeading(block: RecipeBlock): string {
  const own = block.props?.legend;
  if (typeof own === 'string' && own.trim()) return own.trim();
  const words = block.id.replace(/[-_]+/g, ' ').trim();
  return words ? words[0]!.toUpperCase() + words.slice(1) : '';
}

/**
 * The blocks of a layer drawn by blocks, from a recipe (the builder's working copy, or a
 * ready-made layer such as Events): its sources become the data ids it draws, and its blocks name
 * those ids. The card is left out: its words live in the Card tab. Every block list is present,
 * empty when it has none, so a patch with it replaces the layer's lists whole.
 */
export function blocksOf(recipe: Recipe): Required<Pick<SiteModel.Layer, 'draws' | 'look' | 'motion' | 'interaction' | 'controls' | 'legend'>> & Pick<SiteModel.Layer, 'enter' | 'attract'> {
  const ids = new Map((recipe.data ?? []).map((d) => [d.id, d.dataset ?? d.id]));
  const rename = (blocks: RecipeBlock[] | undefined) => (blocks ?? []).map((b) => ({ ...b, ...(b.data ? { data: ids.get(b.data) ?? b.data } : {}) }));
  return {
    draws: [...new Set(ids.values())],
    look: rename(recipe.look),
    motion: rename(recipe.motion),
    interaction: rename(recipe.interaction),
    controls: recipe.controls ?? [],
    legend: recipe.legend ?? [],
    ...(recipe.enter ? { enter: recipe.enter } : {}),
    ...(recipe.attract ? { attract: recipe.attract } : {}),
  };
}

/** A new layer drawn by blocks, from a recipe: its blocks and its card (name, words, icon). */
export function layerOf(recipe: Recipe): SiteModel.Layer {
  const card: SiteModel.Card = { name: recipe.name };
  if (recipe.description) card.description = recipe.description;
  if (recipe.icon) card.icon = recipe.icon;
  const layer: SiteModel.Layer = { card };
  for (const [key, value] of Object.entries(blocksOf(recipe))) if (!Array.isArray(value) || value.length) (layer as Record<string, unknown>)[key] = value;
  return layer;
}
