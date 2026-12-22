// Paints and scales of a recipe's looks (split from recipe.ts): a colour or size fixed or driven
// by a column, class breaks, and the legend rows that explain them.

import { clamp01 } from '../blocks/scale.ts';
import type { Rgba } from '../blocks/scale.ts';
import { categorySlots, paletteColour, paletteHex, rampColour } from '../draw/palette.ts';
import type { ResolvedPalette } from '../draw/palette.ts';
import { pickScheme, schemeColour, schemeFor, schemeOrder } from '../draw/schemes.ts';

// ---- Style values ------------------------------------------------------------

/** A colour: `@slot`, `#rrggbb`, or driven by a column. */
export type Paint = string | PaintBy;
export interface PaintBy {
  by: string;
  /** `category`: one palette colour per value (C5: six shown, the rest grouped). `number`: a ramp. */
  kind: 'category' | 'number';
  /** For categories: the colour of each value, when the author picked one. */
  colors?: Record<string, string>;
  /** For categories: a scheme of their own (`epc`), `palette` for the table's category colours, or `auto` (the default): a scheme when every value belongs to one (#207). */
  scheme?: string;
  /** For numbers: the ramp's name in the palette. Default `sun`. */
  ramp?: string;
  /**
   * For numbers: a smooth ramp, or classes of equal width, equal count, natural breaks (Jenks),
   * or the author's own edges (`custom`, in `stops`). Default `continuous`.
   */
  classes?: 'continuous' | 'equal' | 'quantile' | 'natural' | 'custom';
  /** How many classes, 2 to 7. Default 5. */
  count?: number;
  /** With `classes: custom`: the edges between classes, low to high, at most ten (#94, #1207). */
  stops?: number[];
  /**
   * The value the ramp's middle colour stands for (#94). With a diverging ramp it is the calm
   * middle, such as 0 or an average, and the two ends spread from it. Default: halfway.
   */
  mid?: number;
}

/** The class edges a numeric paint draws with: the author's own, or worked out from the values. */
export function paintBreaks(paint: Pick<PaintBy, 'classes' | 'count' | 'stops'>, values: readonly number[]): number[] {
  const classes = paint.classes ?? 'continuous';
  if (classes === 'continuous') return [];
  if (classes === 'custom') return [...new Set((paint.stops ?? []).filter(Number.isFinite))].sort((a, b) => a - b).slice(0, 10);
  return classBreaks(values, classes, paint.count ?? 5);
}

/**
 * Where a value sits on the ramp, 0 to 1. With a middle the two halves stretch apart, so the
 * middle colour lands on `mid` however lopsided the data is.
 */
export function rampShare(n: number, lo: number, hi: number, mid?: number): number {
  if (mid === undefined || !Number.isFinite(mid) || mid <= lo || mid >= hi) return hi > lo ? Math.min(1, Math.max(0, (n - lo) / (hi - lo))) : 1;
  return n <= mid ? 0.5 * Math.max(0, (n - lo) / (mid - lo)) : 0.5 + 0.5 * Math.min(1, (n - mid) / (hi - mid));
}

/** A size in table millimetres: fixed, or spread over a range by a numeric column. */
export type Size = number | { by: string; range: [number, number] };

// ---- Scales --------------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Props = Record<string, any>;

/** The numeric values of a column, skipping blanks. */
export function columnNumbers(rows: readonly Props[], column: string): number[] {
  const out: number[] = [];
  for (const row of rows) {
    const value = row?.[column];
    const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

/** The distinct values of a column, most common first. */
export function columnCategories(rows: readonly Props[], column: string): string[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const value = row?.[column];
    if (value === undefined || value === null || value === '') continue;
    counts.set(String(value), (counts.get(String(value)) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k);
}

/** Which columns of a dataset are numbers and which are categories, for the "based on" pickers. */
export function profileColumns(rows: readonly Props[]): { name: string; kind: 'number' | 'category'; distinct: number }[] {
  const names = new Set<string>();
  for (const row of rows.slice(0, 500)) for (const key of Object.keys(row ?? {})) names.add(key);
  const out: { name: string; kind: 'number' | 'category'; distinct: number }[] = [];
  for (const name of names) {
    const filled = rows.filter((r) => r?.[name] !== undefined && r?.[name] !== null && r?.[name] !== '').length;
    if (filled === 0) continue;
    const numbers = columnNumbers(rows, name).length;
    const distinct = columnCategories(rows, name).length;
    if (typeof rows.find((r) => r?.[name] !== undefined)?.[name] === 'object') continue;
    out.push({ name, kind: numbers === filled && distinct > 2 ? 'number' : 'category', distinct });
  }
  return out;
}

/** Class breaks for numbers: the upper bound of each class but the last. */
export function classBreaks(values: readonly number[], classes: 'equal' | 'quantile' | 'natural', count: number): number[] {
  const n = Math.max(2, Math.min(7, Math.round(count)));
  if (values.length === 0) return [];
  const sorted = [...values].sort((a, b) => a - b);
  if (classes === 'natural') return naturalBreaks(sorted, n);
  const lo = sorted[0]!;
  const hi = sorted[sorted.length - 1]!;
  const breaks: number[] = [];
  for (let i = 1; i < n; i++) {
    if (classes === 'equal') breaks.push(lo + ((hi - lo) * i) / n);
    else breaks.push(sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * i) / n))]!);
  }
  return breaks;
}

/** Values at most this many go into natural breaks; more are sampled evenly, so it stays fast. */
const NATURAL_SAMPLE = 1000;

/**
 * Natural breaks (Fisher-Jenks): the class boundaries that keep each class as tight as it can
 * be, so gaps in the data become edges between colours. `sorted` is ascending. Returns
 * `n - 1` breaks, each the lowest value of the class above it.
 */
export function naturalBreaks(sorted: readonly number[], n: number): number[] {
  let data = sorted;
  if (data.length > NATURAL_SAMPLE) {
    const step = (data.length - 1) / (NATURAL_SAMPLE - 1);
    data = Array.from({ length: NATURAL_SAMPLE }, (_, i) => sorted[Math.round(i * step)]!);
  }
  const m = data.length;
  const k = Math.min(n, new Set(data).size);
  if (k < 2) return [];
  // Prefix sums give any run's squared deviation in constant time.
  const sum = new Float64Array(m + 1);
  const sq = new Float64Array(m + 1);
  for (let i = 0; i < m; i++) {
    sum[i + 1] = sum[i]! + data[i]!;
    sq[i + 1] = sq[i]! + data[i]! * data[i]!;
  }
  const cost = (from: number, to: number) => {
    // Values from..to-1.
    const count = to - from;
    const s = sum[to]! - sum[from]!;
    return sq[to]! - sq[from]! - (s * s) / count;
  };
  // best[c][i]: least cost of the first i values in c classes; start[c][i]: where the last class begins.
  let best = new Float64Array(m + 1).fill(Infinity);
  for (let i = 1; i <= m; i++) best[i] = cost(0, i);
  const starts: Int32Array[] = [];
  for (let c = 2; c <= k; c++) {
    const next = new Float64Array(m + 1).fill(Infinity);
    const start = new Int32Array(m + 1);
    for (let i = c; i <= m; i++) {
      for (let j = c - 1; j < i; j++) {
        const total = best[j]! + cost(j, i);
        if (total < next[i]!) {
          next[i] = total;
          start[i] = j;
        }
      }
    }
    starts.push(start);
    best = next;
  }
  const breaks: number[] = [];
  let end = m;
  for (let c = k; c >= 2; c--) {
    const j = starts[c - 2]![end]!;
    breaks.unshift(data[j]!);
    end = j;
  }
  return breaks;
}

const MAX_CATEGORIES = 6;
const OTHERS = 'Others';

/** A paint turned into a colour for each shape's properties, with the legend rows that explain it. */
export interface PaintScale {
  colour(properties: Props): Rgba;
  legend: { label: string; color: string }[];
}

export function paintScale(paint: Paint | undefined, rows: readonly Props[], palette: ResolvedPalette): PaintScale {
  if (paint === undefined || typeof paint === 'string') {
    const fixed = paletteColour(paint, palette, 'accent');
    return { colour: () => fixed, legend: [] };
  }
  if (paint.kind === 'category') {
    const found = columnCategories(rows, paint.by);
    // A scheme of the category's own (energy classes) beats the palette, and sets the order (#207).
    const scheme = pickScheme(paint.scheme, found);
    const values = scheme ? schemeOrder(scheme, found) : found;
    const shown = values.length > MAX_CATEGORIES + 1 ? values.slice(0, MAX_CATEGORIES) : values;
    const slots = categorySlots(palette);
    // A colour carried beside the value (`group` with `group_colour`, a feed's category map, #826).
    const carried = new Map<string, string>();
    for (const row of rows) {
      const c = row?.[`${paint.by}_colour`];
      if (typeof c === 'string' && c && !carried.has(String(row[paint.by]))) carried.set(String(row[paint.by]), c);
    }
    const chosen = (value: string, i: number) => paint.colors?.[value] ?? carried.get(value) ?? (scheme ? schemeColour(scheme, value) : null) ?? slots[i % slots.length]!;
    const map = new Map<string, Rgba>();
    shown.forEach((value, i) => map.set(value, paletteColour(chosen(value, i), palette)));
    const others = paletteColour(paint.colors?.[OTHERS] ?? '@neutral', palette);
    const legend = shown.map((value, i) => ({ label: value, color: paletteHex(chosen(value, i), palette) }));
    if (shown.length < values.length) legend.push({ label: OTHERS, color: paletteHex(paint.colors?.[OTHERS] ?? '@neutral', palette) });
    return { colour: (p) => map.get(String(p?.[paint.by])) ?? others, legend };
  }
  const ramp = palette.ramps[paint.ramp ?? 'sun'] ?? palette.ramps.sun!;
  const values = columnNumbers(rows, paint.by);
  const lo = values.length ? Math.min(...values) : 0;
  const hi = values.length ? Math.max(...values) : 1;
  const missing = paletteColour('@neutral', palette);
  const number = (p: Props) => {
    const v = p?.[paint.by];
    const n = typeof v === 'number' ? v : Number(v);
    return v === null || v === undefined || v === '' || !Number.isFinite(n) ? null : n;
  };
  // Years read as years: 1930, not 1,930 (#592).
  const years = values.length > 0 && values.every((v) => Number.isInteger(v) && v >= 1000 && v <= 2200);
  const format = (n: number) => (years ? String(Math.round(n)) : Math.abs(n) >= 100 ? Math.round(n).toLocaleString('en') : String(Math.round(n * 10) / 10));
  const classes = paint.classes ?? 'continuous';
  const mid = paint.mid !== undefined && paint.mid > lo && paint.mid < hi ? paint.mid : undefined;
  if (classes === 'continuous') {
    const stops = [lo, mid ?? lo + (hi - lo) / 2, hi];
    return {
      colour: (p) => {
        const n = number(p);
        return n === null ? missing : rampColour(ramp, rampShare(n, lo, hi, mid));
      },
      legend: stops.map((v) => ({ label: format(v), color: hexOf(rampColour(ramp, rampShare(v, lo, hi, mid))) })),
    };
  }
  // The author's own edges may lie outside the data: those classes are kept, so the legend is the same across files.
  const breaks = paintBreaks(paint, values);
  const count = breaks.length + 1;
  const bounds = [Math.min(lo, breaks[0] ?? lo), ...breaks, Math.max(hi, breaks.at(-1) ?? hi)];
  // Each class takes the ramp's colour at its middle when there is a middle value; else they spread evenly.
  const colours = Array.from({ length: count }, (_, i) =>
    rampColour(ramp, mid !== undefined ? rampShare((bounds[i]! + bounds[i + 1]!) / 2, lo, hi, mid) : count === 1 ? 1 : i / (count - 1)),
  );
  // The author's own edges leave the end classes open (#1208): "< 45" and "≥ 70", not the data's
  // own lowest and highest values, which read as limits nobody chose.
  const open = classes === 'custom' && breaks.length > 0;
  const classLabel = (i: number): string => {
    if (open && i === 0) return `< ${format(breaks[0]!)}`;
    if (open && i === count - 1) return `≥ ${format(breaks.at(-1)!)}`;
    // A class of one value (natural breaks can isolate an outlier) is labelled by that value alone.
    return format(bounds[i]!) === format(bounds[i + 1]!) ? format(bounds[i]!) : `${format(bounds[i]!)} – ${format(bounds[i + 1]!)}`;
  };
  return {
    colour: (p) => {
      const n = number(p);
      if (n === null) return missing;
      let i = 0;
      while (i < breaks.length && n > breaks[i]!) i++;
      return colours[i]!;
    },
    legend: colours.map((c, i) => ({ label: classLabel(i), color: hexOf(c) })),
  };
}

function hexOf(c: Rgba): string {
  return `#${[c[0], c[1], c[2]].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

/** A size scale over the rows, in table mm. */
export function sizeScale(size: Size | undefined, rows: readonly Props[], fallback: number): (properties: Props) => number {
  if (size === undefined || typeof size === 'number') {
    const fixed = typeof size === 'number' && Number.isFinite(size) ? size : fallback;
    return () => fixed;
  }
  const values = columnNumbers(rows, size.by);
  const lo = values.length ? Math.min(...values) : 0;
  const hi = values.length ? Math.max(...values) : 1;
  const [a, b] = size.range;
  return (p) => {
    const n = Number(p?.[size.by]);
    if (!Number.isFinite(n)) return a;
    // Area, not radius, grows with the value, so big values do not swamp the table.
    const t = hi > lo ? Math.sqrt(clamp01((n - lo) / (hi - lo))) : 1;
    return a + (b - a) * t;
  };
}


// ---- The column to colour by first ---------------------------------------------

const PLACE_COLUMN = /^(lat|lon|lng|long|latitude|longitude|x|y|easting|northing|geom|geometry|shape_(area|length|leng))$/i;

/**
 * Whether a column names each row rather than saying something about it: a different value on
 * (nearly) every row, text or whole numbers counting up. Judged by the values, not the column's
 * name, so it holds in any language: `objektidentitet`, `fid`, `uuid` and `Gebäude-ID` alike.
 */
export function namesRows(rows: readonly Props[], name: string): boolean {
  const values = rows.slice(0, 500).map((r) => r?.[name]).filter((v) => v !== undefined && v !== null && v !== '');
  if (values.length < 4) return false;
  const distinct = new Set(values.map(String)).size;
  if (distinct < values.length * 0.95) return false;
  const numbers = values.map(Number);
  if (!numbers.every(Number.isFinite)) return true;
  // Whole numbers, each one different: a running number. Measured values repeat or have decimals.
  return numbers.every(Number.isInteger);
}

/**
 * The columns in the order By data offers them: the one that tells the most first. A column
 * whose values all belong to a known scheme (energy classes A to G) leads; then kinds of a few
 * values (2 to 12), then numbers, then kinds of many values. Columns that name each row, and
 * coordinates, come last, so they are never the first offered.
 */
export function rankColumns<T extends { name: string; kind: 'number' | 'category' }>(columns: readonly T[], rows: readonly Props[]): T[] {
  const score = (c: T): number => {
    if (PLACE_COLUMN.test(c.name) || namesRows(rows, c.name)) return -1;
    const distinct = columnCategories(rows, c.name).length;
    if (c.kind === 'category') {
      if (distinct >= 2 && schemeFor(rows.slice(0, 500).map((r) => r?.[c.name]))) return 5;
      if (distinct >= 2 && distinct <= 12) return 4;
      if (distinct === 1) return 0;
      return 2;
    }
    return 3;
  };
  return columns
    .map((c, i) => ({ c, i, s: score(c) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.c);
}
