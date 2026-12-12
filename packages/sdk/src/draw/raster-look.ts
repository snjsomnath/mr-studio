// The raster look of a layer drawn by blocks (#601): a GeoTIFF of values (soil depth, rock surface
// height, noise, a temperature) laid on the table's grid by the host (`/api/data/field`) and
// coloured by value with the palette's ramps and classes, like a numeric column of a vector
// look. Two cut-offs hide the cells below or above a value, and a visitor's slider can move
// them: a soil-depth raster becomes "Dig", where the ground peels away metre by metre and the
// layers below show through. The cut's edge glows: a line traced along the exact cut value
// (#1019), so where the ground is cut reads at a glance and moves with the slider.
//
// The frames are drawn with `ctx.map.addField`, coloured on the GPU, and only rebuilt when a
// prop or the data changes, never per frame (#596). Everything stays 2D, from straight above.

import { LOOK_DEFAULTS, paintScale } from '../recipe/recipe.ts';
import type { Paint, PaintBy } from '../recipe/recipe.ts';
import type { Colormap } from './colormap.ts';
import { paletteColour } from './palette.ts';
import type { ResolvedPalette } from './palette.ts';
import type { FieldFrame, LegendItem } from '../types.ts';
import type { Stroke } from '../layer.ts';

export interface RasterProps {
  /** By value (always `by: "value"`, `kind: "number"`): ramp, classes, middle. A fixed colour paints every cell alike. */
  color: Paint;
  opacity: number;
  /** Hide cells below this value (null: none hidden). A bound slider makes it Dig. */
  hide_below: number | null;
  /** Hide cells above this value (null: none hidden). */
  hide_above: number | null;
  /** A glowing line along the cut, 0 to 1, in `edge_color` (#1019): a contour at the cut value. */
  edge_glow: number;
  edge_color: string;
  /** Words after numbers in the legend: `m`, `dB`. */
  unit: string;
}

export const RASTER_DEFAULTS: RasterProps = LOOK_DEFAULTS.raster;

/** The props of a raster look over its defaults, with control overrides applied. */
export function rasterProps(props: Record<string, unknown> | undefined, overrides: Record<string, unknown> = {}): RasterProps {
  const merged = { ...RASTER_DEFAULTS, ...(props ?? {}), ...overrides } as RasterProps;
  const number = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  return { ...merged, hide_below: number(merged.hide_below), hide_above: number(merged.hide_above), opacity: Number(merged.opacity) || 0, edge_glow: Number(merged.edge_glow) || 0 };
}

/** What a raster look draws: its coloured frame, the glowing cut, and their legend. */
export interface RasterPicture {
  frame: FieldFrame;
  colormap: Colormap;
  /**
   * The glowing cut (#1019): lines along the cut value, in cells (x across, y down, 0 to the
   * field's width and height, a cell's centre at +0.5); empty when nothing is cut or the glow is off.
   * `cutLines` turns them into table metres.
   */
  cut: [number, number][][];
  /** The cut's colour, `#rrggbb`, and how strongly it glows (0 to 1). */
  cutColour: string;
  cutGlow: number;
  legend: LegendItem[];
  /** The values on the table, low and high, for sliders. */
  range: [number, number];
}

/** Levels of colour a frame carries: 0 is "hidden", 1 to 255 the values from low to high. */
const LEVELS = 255;

/** Up to `most` values of the field, spread evenly, for classes and a legend. */
export function rasterSample(field: Pick<FieldFrame, 'data'>, most = 4000): number[] {
  const out: number[] = [];
  const data = field.data;
  const step = Math.max(1, Math.floor(data.length / most));
  for (let i = 0; i < data.length; i += step) {
    const v = data[i]!;
    if (Number.isFinite(v)) out.push(v);
  }
  return out;
}

function hex(n: number): string {
  return Math.round(Math.min(255, Math.max(0, n)))
    .toString(16)
    .padStart(2, '0');
}

/**
 * Colours a field of exact values for the table: each cell a level of the look's ramp (or its
 * class), the cells past a cut-off left empty, and the cells just inside the cut marked for the
 * glow. `field` is a frame of f32 values with NaN where there is no data.
 */
export function rasterPicture(field: FieldFrame, props: RasterProps, palette: ResolvedPalette, shared?: { range: [number, number]; sample: number[] }): RasterPicture {
  const values = field.data;
  let lo = Infinity;
  let hi = -Infinity;
  if (shared) [lo, hi] = shared.range;
  else
    for (const v of values) {
      if (!Number.isFinite(v)) continue;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  if (lo > hi) lo = hi = 0;
  const span = hi - lo || 1;
  const sample = (shared?.sample ?? rasterSample(field)).map((value) => ({ value }));
  const paint: Paint = typeof props.color === 'string' ? props.color : ({ ...(props.color as PaintBy), by: 'value', kind: 'number' } as PaintBy);
  const scale = paintScale(paint, sample, palette);

  // One colour per level, from the scale at the level's middle value: classes, ramps and the middle all hold.
  const stops: Colormap['stops'] = [[0, 0, 0, 0, 0]];
  for (let level = 1; level <= LEVELS; level++) {
    const value = lo + ((level - 1) / (LEVELS - 1)) * span;
    const [r, g, b, a = 1] = scale.colour({ value });
    stops.push([level / LEVELS, r, g, b, Math.round(255 * Math.min(1, a))]);
  }
  const below = props.hide_below;
  const above = props.hide_above;
  const data = new Uint8Array(values.length);
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    if (!Number.isFinite(v) || (below !== null && v < below) || (above !== null && v > above)) continue;
    data[i] = 1 + Math.round(((v - lo) / span) * (LEVELS - 1));
  }

  // The glow (#1019): a line traced along the cut value itself, so it sits exactly where the ground stops.
  const cut: [number, number][][] = [];
  if (props.edge_glow > 0) {
    if (below !== null && below > lo && below <= hi) cut.push(...contourLines(field, below));
    if (above !== null && above < hi && above >= lo) cut.push(...contourLines(field, above));
  }
  const [er, eg, eb] = paletteColour(props.edge_color, palette, 'focus');

  const unit = props.unit ? ` ${props.unit}` : '';
  const legend: LegendItem[] = scale.legend.map((row, i) => ({ id: `raster-${i}`, label: `${row.label}${unit}`, color: row.color, shape: 'fill' }));
  if (typeof props.color === 'string') {
    const [r, g, b] = paletteColour(props.color, palette, 'accent');
    legend.push({ id: 'raster-0', label: props.unit || 'Value', color: `#${hex(r)}${hex(g)}${hex(b)}`, shape: 'fill' });
  }
  return { frame: { ...field, min: 0, max: 1, data }, colormap: { stops }, cut, cutColour: `#${hex(er)}${hex(eg)}${hex(eb)}`, cutGlow: Math.min(1, props.edge_glow), legend, range: [lo, hi] };
}

// ---- The glowing cut (#1019) -------------------------------------------------------------

/**
 * Lines where a field of values crosses `level` (marching squares between cell centres), joined
 * end to end and smoothed, in cells: x across, y down, a cell's centre at +0.5. Squares with a
 * cell of no data are left out, so a line stops where the data does.
 */
export function contourLines(field: Pick<FieldFrame, 'width' | 'height' | 'data'>, level: number, smooth = 2): [number, number][][] {
  const { width: w, height: h, data } = field;
  if (w < 2 || h < 2) return [];
  // Each crossing is named by the cell edge it sits on, so two squares meeting there share it.
  const points = new Map<number, [number, number]>();
  const at = (i: number, j: number, horizontal: boolean): number => {
    const key = (j * w + i) * 2 + (horizontal ? 0 : 1);
    if (!points.has(key)) {
      const a = data[j * w + i]!;
      const b = horizontal ? data[j * w + i + 1]! : data[(j + 1) * w + i]!;
      const t = a === b ? 0.5 : Math.min(1, Math.max(0, (level - a) / (b - a)));
      points.set(key, horizontal ? [i + 0.5 + t, j + 0.5] : [i + 0.5, j + 0.5 + t]);
    }
    return key;
  };
  const links = new Map<number, number[]>();
  const link = (p: number, q: number) => {
    (links.get(p) ?? links.set(p, []).get(p)!).push(q);
    (links.get(q) ?? links.set(q, []).get(q)!).push(p);
  };
  for (let j = 0; j < h - 1; j++) {
    for (let i = 0; i < w - 1; i++) {
      const tl = data[j * w + i]!;
      const tr = data[j * w + i + 1]!;
      const br = data[(j + 1) * w + i + 1]!;
      const bl = data[(j + 1) * w + i]!;
      if (!Number.isFinite(tl) || !Number.isFinite(tr) || !Number.isFinite(br) || !Number.isFinite(bl)) continue;
      const kind = (tl >= level ? 8 : 0) | (tr >= level ? 4 : 0) | (br >= level ? 2 : 0) | (bl >= level ? 1 : 0);
      if (kind === 0 || kind === 15) continue;
      const top = () => at(i, j, true);
      const right = () => at(i + 1, j, false);
      const bottom = () => at(i, j + 1, true);
      const left = () => at(i, j, false);
      switch (kind) {
        case 1: case 14: link(left(), bottom()); break;
        case 2: case 13: link(bottom(), right()); break;
        case 3: case 12: link(left(), right()); break;
        case 4: case 11: link(top(), right()); break;
        case 6: case 9: link(top(), bottom()); break;
        case 7: case 8: link(left(), top()); break;
        // Two corners across from each other: the middle of the square says which pair joins.
        case 5: case 10: {
          const middleIn = (tl + tr + br + bl) / 4 >= level;
          if ((kind === 5) === middleIn) { link(left(), top()); link(bottom(), right()); }
          else { link(left(), bottom()); link(top(), right()); }
          break;
        }
      }
    }
  }
  // Walk the links into lines: open ones from their ends first, then the closed rings left over.
  const used = new Set<string>();
  const edge = (p: number, q: number) => (p < q ? `${p}:${q}` : `${q}:${p}`);
  const walk = (start: number): number[] => {
    const line = [start];
    let here = start;
    for (;;) {
      const next = (links.get(here) ?? []).find((q) => !used.has(edge(here, q)));
      if (next === undefined) break;
      used.add(edge(here, next));
      line.push(next);
      here = next;
    }
    return line;
  };
  const lines: number[][] = [];
  for (const [p, qs] of links) if (qs.length === 1 && !used.has(edge(p, qs[0]!))) lines.push(walk(p));
  for (const [p, qs] of links) if (qs.some((q) => !used.has(edge(p, q)))) lines.push(walk(p));
  return lines.filter((line) => line.length > 1).map((line) => chaikin(line.map((key) => points.get(key)!), smooth));
}

/** Rounds a line's corners (Chaikin), keeping its ends, so a line traced on a coarse grid reads smooth. */
function chaikin(line: [number, number][], passes: number): [number, number][] {
  let out = line;
  const closed = out.length > 3 && out[0]![0] === out[out.length - 1]![0] && out[0]![1] === out[out.length - 1]![1];
  for (let n = 0; n < passes && out.length > 2; n++) {
    const next: [number, number][] = closed ? [] : [out[0]!];
    for (let k = 0; k < out.length - 1; k++) {
      const [ax, ay] = out[k]!;
      const [bx, by] = out[k + 1]!;
      next.push([0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by], [0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by]);
    }
    if (closed) next.push(next[0]!);
    else next.push(out[out.length - 1]!);
    out = next;
  }
  return out;
}

/**
 * A raster look's glowing cut as strokes for `ctx.map.addStrokes`, in table metres (#1019): a wide
 * soft halo (10 mm), a narrower brighter one (4.5 mm) and a crisp core (1.6 mm), each `mm` wide on the physical table, so the
 * line glows the same on any table. `cells` are the field's width and height, `size` the table's
 * in metres, `metresPerMm` from `tableMm(site, 1)`.
 */
export function cutStrokes(picture: Pick<RasterPicture, 'cut' | 'cutColour' | 'cutGlow'>, cells: [number, number], size: [number, number], metresPerMm: number): Stroke[] {
  if (picture.cut.length === 0 || picture.cutGlow <= 0) return [];
  const sx = size[0] / cells[0];
  const sy = size[1] / cells[1];
  const lines = picture.cut.map((line) => line.map(([x, y]) => [x * sx, y * sy] as [number, number]));
  const g = picture.cutGlow;
  const passes: [mm: number, alpha: number][] = [
    [10, 0.22 * g],
    [4.5, 0.45 * g],
    [1.6, Math.min(1, 0.4 + 0.6 * g)],
  ];
  return passes.flatMap(([mm, alpha]) => lines.map((points) => ({ points, colour: picture.cutColour, width: mm * metresPerMm, alpha })));
}

// ---- Frames (#979) ------------------------------------------------------------------------
// A raster look over a stack of frames (times, scenarios, heights) plays through them with the
// Through time motion. Every frame is coloured on one scale, worked out over all of them, so a
// colour means the same value in every frame and the legend holds still.

/** The range and a sample of values over every frame, for one scale (#979). */
export function framesScale(frames: readonly Pick<FieldFrame, 'data'>[], most = 4000): { range: [number, number]; sample: number[] } {
  let lo = Infinity;
  let hi = -Infinity;
  const sample: number[] = [];
  const each = Math.max(1, Math.floor(most / Math.max(1, frames.length)));
  for (const frame of frames) {
    for (const v of frame.data) {
      if (!Number.isFinite(v)) continue;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    sample.push(...rasterSample(frame, each));
  }
  if (lo > hi) lo = hi = 0;
  return { range: [lo, hi], sample };
}

/**
 * Where a stack of `count` frames is at `time` seconds: frame `index`, and `blend` (0 to 1) of the
 * way to the next. It sweeps through them in `duration_s`, holds the last for `hold_s`, then
 * starts again. `position` (0 to 1, from the controller's When or a slide) holds it instead.
 */
export function framesAt(count: number, time: number, o: { duration_s?: number; hold_s?: number; blend?: boolean }, position: number | null = null): { index: number; blend: number } {
  if (count <= 1) return { index: 0, blend: 0 };
  let share: number;
  if (position !== null && Number.isFinite(position)) share = Math.min(1, Math.max(0, position));
  else {
    const sweep = Math.max(0.5, Number(o.duration_s) || 12);
    const hold = Math.max(0, Number(o.hold_s ?? 3));
    const t = time % (sweep + hold);
    share = Math.min(1, t / sweep);
  }
  const at = share * (count - 1);
  const index = Math.min(count - 1, Math.floor(at));
  const blend = index >= count - 1 || o.blend === false ? 0 : at - index;
  return { index, blend };
}
