// The place data standard (#160, #1149): every place motion reads one list of points, each with a
// location, one value (the weight) and an optional label, so an author prepares data once and can
// try any motion on it. No other files: a motion never needs a table of activity, flows or links,
// and never makes one up.
//
//   places.geojson   points (or a CSV with lon, lat): weight, optional label (name) and category
//
// Streets and buildings come from the site itself, never authored per motion.

import type { Point } from './blocks/geo.ts';
import type { Rgba } from './blocks/scale.ts';
import { colour } from './blocks/scale.ts';
import { StreetNetwork } from './blocks/network.ts';
import type { Shapes, Spot } from './blocks/sources.ts';
import { categorySlots, paletteColour } from './palette.ts';
import type { ResolvedPalette } from './palette.ts';

type PlaceRow = Record<string, unknown>;

/** One place, ready for a motion. */
export interface Place {
  index: number;
  name: string;
  /** Table metres. */
  point: Point;
  /** 0 to 1, rescaled from the weight column (0.6 for all when there is none). */
  weight: number;
  category: string | null;
  colour: Rgba;
}

/** Everything a place motion reads, prepared once per data change. */
export interface PlaceData {
  places: Place[];
  streets: StreetNetwork | null;
  /** Building footprints in table metres: the outer ring of each polygon, plus the bounding box. */
  buildings: { point: Point; w: number; h: number; outline: Point[][] }[];
  /** The table, in metres. */
  frame: { width: number; height: number };
  /** Problems an author should see (a weight that is not a number). */
  problems: string[];
}

/** Which columns the places use. Each is found by name when not given. */
export interface PlaceColumns {
  name?: string | null;
  weight?: string | null;
  category?: string | null;
  /** How places are coloured: one palette colour each, by category, or one slot (`@warm`) for all. */
  colours?: 'each' | 'category' | string;
}

export interface PlaceExtras {
  streets?: Shapes | null;
  buildings?: Shapes | null;
}

/** The first column of `keys` that matches one of `names` (case-insensitive). */
function findColumn(keys: Iterable<string>, names: readonly string[]): string | null {
  const list = [...keys];
  for (const name of names) {
    const hit = list.find((k) => k.toLowerCase() === name);
    if (hit) return hit;
  }
  return null;
}

const NAME_COLUMNS = ['label', 'name', 'place', 'title', 'id'];
const WEIGHT_COLUMNS = ['weight', 'mass', 'importance', 'size', 'value', 'visitors'];
const CATEGORY_COLUMNS = ['category', 'kind', 'type', 'group', 'class'];

/** Guesses which columns of the places are the label, weight and category (#160: auto-detection). */
export function guessPlaceColumns(rows: readonly PlaceRow[]): { name: string | null; weight: string | null; category: string | null } {
  const keys = new Set<string>();
  for (const row of rows.slice(0, 200)) for (const k of Object.keys(row ?? {})) keys.add(k);
  return { name: findColumn(keys, NAME_COLUMNS), weight: findColumn(keys, WEIGHT_COLUMNS), category: findColumn(keys, CATEGORY_COLUMNS) };
}

const numberOf = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);

/** Builds the places, with the site's streets and buildings, for a motion. */
export function placeData(
  spots: readonly Spot[],
  columns: PlaceColumns,
  extras: PlaceExtras,
  palette: ResolvedPalette,
  frame: { width: number; height: number },
): PlaceData {
  const problems: string[] = [];
  const rows = spots.map((s) => (s.properties ?? {}) as PlaceRow);
  const guess = guessPlaceColumns(rows);
  const nameCol = columns.name === undefined ? guess.name : columns.name;
  const weightCol = columns.weight === undefined ? guess.weight : columns.weight;
  const categoryCol = columns.category === undefined ? guess.category : columns.category;

  // Weights: any range, rescaled to 0..1 (a floor keeps the lightest place visible).
  const raw = rows.map((r) => (weightCol ? numberOf(r[weightCol]) : NaN));
  if (weightCol && raw.some((v, i) => !Number.isFinite(v) && rows[i]![weightCol] !== undefined && rows[i]![weightCol] !== '')) problems.push(`Some '${weightCol}' values are not numbers; those places get a middle weight.`);
  const finite = raw.filter(Number.isFinite);
  const lo = finite.length ? Math.min(...finite) : 0;
  const hi = finite.length ? Math.max(...finite) : 1;
  const weight = (v: number) => (!Number.isFinite(v) ? 0.6 : hi > lo ? 0.2 + 0.8 * ((v - lo) / (hi - lo)) : 0.8);

  const categories: string[] = [];
  const slots = categorySlots(palette);
  const mode = columns.colours ?? (categoryCol ? 'category' : 'each');
  const places: Place[] = spots.map((spot, i) => {
    const label = nameCol && rows[i]![nameCol] != null ? String(rows[i]![nameCol]) : null;
    const category = categoryCol && rows[i]![categoryCol] != null ? String(rows[i]![categoryCol]) : null;
    // Without a category column, places with the same label share a colour (#1149).
    const group = categoryCol ? category : label;
    if (group !== null && !categories.includes(group)) categories.push(group);
    const c =
      mode === 'each'
        ? colour(slots[i % slots.length]!)
        : mode === 'category'
          ? colour(slots[(group === null ? 0 : categories.indexOf(group)) % slots.length]!)
          : paletteColour(mode, palette, 'accent');
    return {
      index: i,
      name: label ?? `Place ${i + 1}`,
      point: spot.point,
      weight: weight(raw[i]!),
      category,
      colour: c,
    };
  });
  const streets = extras.streets?.paths.length ? new StreetNetwork(extras.streets.paths.map((p) => p.points), 2) : null;
  const buildings = (extras.buildings?.areas ?? []).map((area) => {
    let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const polygon of area.polygons) for (const [x, y] of polygon[0] ?? []) [minX, minY, maxX, maxY] = [Math.min(minX, x), Math.min(minY, y), Math.max(maxX, x), Math.max(maxY, y)];
    return { point: area.centre, w: maxX - minX, h: maxY - minY, outline: area.polygons.map((polygon) => [...(polygon[0] ?? [])]).filter((ring) => ring.length > 2) };
  }).filter((b) => Number.isFinite(b.w));
  return { places, streets, buildings, frame, problems };
}

// ---- Help: how to set up data for each motion (the ? panel) ---------------------------

/** The data shapes a motion can read, with an example an author can copy. */
export const PLACE_DATA_HELP = {
  places: { file: 'places.geojson', what: 'Points, one per place, each with a value (weight) and, if you like, a label. Any GeoJSON, or a CSV with lon and lat columns. Nothing else: no extra tables.', example: '{"type":"Feature",\n "geometry":{"type":"Point","coordinates":[11.9746,57.6896]},\n "properties":{"label":"Library","weight":0.85}}' },
  events: { file: 'events (a feed, or any points with a start and an end)', what: 'Points with when each thing starts and ends (#830). Give the layer a Time motion that reads start and end, and each effect plays a prelude while its event is coming up, a start moment and a wind-down. Without times each place plays them in turn.', example: '{"properties":{"title":"Jazz night","start":"2026-12-05T19:00","end":"2026-12-05T22:00","group":"Music"}}' },
} as const;
export type PlaceDataKind = keyof typeof PLACE_DATA_HELP;

/** What each column a motion reads means. */
export const PLACE_COLUMN_HELP: Record<string, string> = {
  weight: 'weight · number. The value: size and strength. Any range, rescaled to 0–1; without it every place counts the same.',
  name: 'label · text. Optional. Names the place on the controller and phones (also found as name or title).',
  category: 'category · text. Optional. Places with the same category share a colour.',
  start: 'start · date and time. When the event starts; read by the layer’s Time motion.',
  end: 'end · date and time. When it ends; without it the Time motion gives it a default length.',
  group: 'group · text. The kind of event (a feed’s groups, #826): Each kind its own picks the effect by it, and the place takes its colour.',
};
