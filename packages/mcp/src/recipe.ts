// What a layer drawn by blocks may say, taken from the SDK the recipe player draws with
// (packages/sdk/src/recipe/recipe.ts, palette.ts, marks.ts, place-motions.ts) and the controller's
// icon set. The bundle carries the vocabulary of the commit it was built from, so the server
// refuses exactly what the player would ignore or draw wrongly (#321).

import { isIconFile } from '../../sdk/src/draw/icon-files.ts';
import { didYouMean } from './capabilities.ts';
import { ARROWS, ICON_NAMES as MARK_ICONS, POINT_SHAPES } from '../../sdk/src/draw/marks.ts';
import { PALETTE_SETS, PALETTE_SLOTS } from '../../sdk/src/draw/palette.ts';
import { PLACE_MOTION_IDS, placeMotion } from '../../sdk/src/motions/place-motions.ts';
import { SHARED_KNOBS } from '../../sdk/src/motions/place-paint.ts';
import { EVENT_TIME_DEFAULTS } from '../../sdk/src/time/event-time.ts';
import { LOOK_DEFAULTS, MOTION_DEFAULTS, MOTIONS_FOR, applyLookExpressions, compileLook, lookExpressionProblems, lookLegend } from '../../sdk/src/recipe/recipe.ts';
import { EXPRESSION_OPERATORS } from '../../sdk/src/data/expression.ts';
import { DATA_KINDS, LOOK_PRESETS, guessDataKind, lookPreset, presetProps } from '../../sdk/src/recipe/look-presets.ts';
import type { GeometryKind } from '../../sdk/src/recipe/recipe.ts';
import { profileColumns } from '../../sdk/src/recipe/recipe-scales.ts';
import { readShapes, type GeoJsonCollection } from '../../sdk/src/blocks/sources.ts';
import type { TableFrame } from '../../sdk/src/blocks/geo.ts';
import type { LegendItem, RecipeBlock as SdkRecipeBlock } from '../../sdk/src/types.ts';

/** " (did you mean 'color'?)" for a near miss among known names (#858), or nothing. */
const meant = (known: readonly string[], key: string): string => {
  const near = didYouMean(known, key, 1)[0];
  return near ? ` (did you mean '${near}'?)` : '';
};
import type { Layer, Palette } from '../../sdk/src/site-types.ts';
import type { Recipe } from '../../sdk/src/types.ts';
import { resolvePalette } from '../../sdk/src/draw/palette.ts';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ICON_NAMES as BUTTON_ICONS } from '../../runtime/src/editor/icons.ts';

import type { Issue } from './site.ts';

type Look = keyof typeof LOOK_DEFAULTS;

const RAMPS = [...new Set(PALETTE_SETS.flatMap((set) => Object.keys(set.ramps)))];

/**
 * A layer drawn by blocks in the shape the recipe player reads: its draws and inputs become
 * sources named by their data ids, its card gives the name.
 */
/** The file a data library entry reads (`{ source: "file", path }`), if it reads one. */
export function fileOf(entry: unknown): string | undefined {
  if (typeof entry === 'string') return entry;
  const path = (entry as { path?: unknown } | null)?.path;
  return typeof path === 'string' ? path : undefined;
}

export function asRecipe(layer: Layer, id: string): Recipe {
  const ids = [...new Set([...(layer.draws ?? []), ...(layer.inputs ?? [])])];
  const out: Recipe = { name: layer.card?.name ?? id, data: ids.map((d) => ({ id: d, dataset: d })) };
  if (layer.card?.description) out.description = layer.card.description;
  if (layer.card?.icon) out.icon = layer.card.icon;
  for (const stage of ['look', 'motion', 'interaction'] as const) if (layer[stage]?.length) out[stage] = layer[stage] as Recipe['look'];
  if (layer.controls?.length) out.controls = layer.controls as Recipe['controls'];
  if (layer.legend?.length) out.legend = layer.legend as Recipe['legend'];
  if (layer.enter) out.enter = layer.enter;
  if (layer.attract) out.attract = layer.attract;
  return out;
}

/** The recipe vocabulary, for the schema resource and for messages. */
export const RECIPE_VOCABULARY = {
  // `columns` and `where` are a look's own worked-out columns and filter, as expressions (#669).
  // `preset` names the look of the gallery it started from; `own_style` stops it following the table style.
  look: Object.fromEntries(Object.entries(LOOK_DEFAULTS).map(([k, v]) => [k, [...Object.keys(v), 'legend', 'columns', 'where', 'preset', 'own_style']])) as Record<Look, string[]>,
  /** The looks by kind of data (Format › Look's gallery): `{ preset: "<id>" }` on a look block starts it from one. */
  looks: LOOK_PRESETS.map((p) => ({ id: p.id, name: p.name, block: p.block, for: p.fits.map((k) => DATA_KINDS[k].label), about: p.about, ...(p.motion ? { motion: p.motion.block } : {}) })),
  /** Safe expressions (#669): each operator with one line on what it does. */
  expression_operators: EXPRESSION_OPERATORS,
  // A timeline over things that start and end also takes the event time settings (#828).
  motion: Object.fromEntries(Object.entries(MOTION_DEFAULTS).map(([k, v]) => [k, k === 'timeline' ? [...Object.keys(v), ...Object.keys(EVENT_TIME_DEFAULTS)] : Object.keys(v)])) as Record<string, string[]>,
  motions_for: MOTIONS_FOR as Record<Look, string[]>,
  place_motions: [...PLACE_MOTION_IDS],
  palette_slots: [...PALETTE_SLOTS],
  /** The table styles (table_settings palette.set), each with its own lines, glow, backdrop and pace. */
  table_styles: PALETTE_SETS.map((set) => ({ id: set.id, name: set.name, about: set.description })),
  ramps: RAMPS,
  classes: ['continuous', 'equal', 'quantile', 'natural'],
  point_shapes: [...POINT_SHAPES],
  point_icons: [...MARK_ICONS],
  dash: ['solid', 'dashed', 'dotted'],
  arrows: [...ARROWS],
  button_icons: [...BUTTON_ICONS],
  enter: ['cut', 'fade'],
};

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Why a colour is not one the player can draw, or null. `nullable` for stroke, which may be off. */
export function checkPaint(value: unknown, nullable = false): string | null {
  if (value === null && nullable) return null;
  if (typeof value === 'string') {
    if (HEX.test(value)) return null;
    if (value.startsWith('@')) return (PALETTE_SLOTS as readonly string[]).includes(value.slice(1)) ? null : `'${value}' is not a palette slot (${PALETTE_SLOTS.map((s) => `@${s}`).join(', ')})`;
    return `'${value}' is not a colour: use a palette slot such as "@accent", "#rrggbb", or { "by": "<column>", "kind": "category" | "number" }`;
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const v = value as Record<string, unknown>;
    if (typeof v.by !== 'string' || !v.by) return "a colour by a column needs 'by': the column's name";
    if (v.kind !== 'category' && v.kind !== 'number') return "a colour by a column needs 'kind': \"category\" or \"number\"";
    if (v.ramp !== undefined && !RAMPS.includes(String(v.ramp))) return `'${v.ramp}' is not a ramp; the ramps are ${RAMPS.join(', ')}`;
    if (v.classes !== undefined && !RECIPE_VOCABULARY.classes.includes(String(v.classes))) return `classes is one of ${RECIPE_VOCABULARY.classes.join(', ')}`;
    if (v.count !== undefined && !(Number.isInteger(v.count) && (v.count as number) >= 2 && (v.count as number) <= 7)) return 'count is a whole number from 2 to 7';
    if (v.colors !== undefined) {
      if (!v.colors || typeof v.colors !== 'object') return 'colors maps each value to a colour';
      for (const [k, c] of Object.entries(v.colors as Record<string, unknown>)) {
        const why = checkPaint(c);
        if (why) return `colors.${k}: ${why}`;
      }
    }
    return null;
  }
  return 'is not a colour';
}

/** Why an icon name is not one the controller draws (it would fall back to the layers icon), or null. */
export function checkIcon(value: unknown): string | null {
  if (typeof value !== 'string') return 'an icon is a name, such as "sun"';
  return BUTTON_ICONS.includes(value) ? null : `'${value}' is not in the icon set, so the controller draws its fallback; use one of ${BUTTON_ICONS.join(', ')}`;
}

/** Checks a recipe's blocks and props against the player. Data and `on` references are checked by the caller. */
export function checkRecipe(recipe: Recipe, at: string): Issue[] {
  const issues: Issue[] = [];
  const err = (path: string, message: string) => issues.push({ level: 'error', path, message });
  const warn = (path: string, message: string) => issues.push({ level: 'warning', path, message });

  if (recipe.icon != null) {
    const why = checkIcon(recipe.icon);
    if (why) warn(`${at}.icon`, why);
  }
  if (recipe.enter != null && !RECIPE_VOCABULARY.enter.includes(recipe.enter)) err(`${at}.enter`, "is 'cut' or 'fade'");

  const kinds = new Map<string, Look>();
  (Array.isArray(recipe.look) ? recipe.look : []).forEach((block, n) => {
    const here = `${at}.look[${n}]`;
    if (typeof block?.block !== 'string') return;
    // A raster look draws a GeoTIFF of values (#601), or a folder of them as frames (#979). A WMS or tile map is not drawn by it.
    const sources = Array.isArray(recipe.data) ? recipe.data : [];
    if (block.block === 'raster' && sources.length && sources.every((d) => d?.wms || d?.tiles)) warn(`${here}.block`, 'a raster look draws a GeoTIFF (or a folder of them, played as frames by a timeline motion), not a WMS or tile map; show those with the wms layer instead');
    if (!(block.block in LOOK_DEFAULTS)) return err(`${here}.block`, `'${block.block}' is not a look block; the looks are ${Object.keys(LOOK_DEFAULTS).join(', ')} (the table is 2D, so there is no extrusion)`);
    const kind = block.block as Look;
    if (typeof block.id === 'string') kinds.set(block.id, kind);
    const props = block.props ?? {};
    if (!props || typeof props !== 'object' || Array.isArray(props)) return err(`${here}.props`, 'must be an object');
    const known = RECIPE_VOCABULARY.look[kind];
    for (const [key, value] of Object.entries(props as Record<string, unknown>)) {
      const p = `${here}.props.${key}`;
      if (!known.includes(key)) {
        err(p, `a ${kind} look has no '${key}'${meant(known, key)}; its props are ${known.join(', ')}`);
        continue;
      }
      if (key === 'columns' || key === 'where') {
        for (const problem of lookExpressionProblems({ id: String(block.id), block: block.block, props: { [key]: value } })) err(p, problem);
      } else if (key === 'color') {
        const why = checkPaint(value);
        if (why) err(p, why);
      } else if (key === 'stroke') {
        const why = checkPaint(value, true);
        if (why) err(p, why);
      } else if (key === 'shape' && !(POINT_SHAPES as readonly unknown[]).includes(value)) err(p, `is one of ${POINT_SHAPES.join(', ')}`);
      else if (key === 'icon' && !MARK_ICONS.includes(String(value)) && !isIconFile(value)) err(p, `'${value}' is not a pictogram; they are ${MARK_ICONS.join(', ')}, or an .svg file in the table folder such as data/media/icons/bench.svg`);
      else if (key === 'dash' && !RECIPE_VOCABULARY.dash.includes(String(value))) err(p, `is one of ${RECIPE_VOCABULARY.dash.join(', ')}`);
      else if (key === 'arrows' && !(ARROWS as readonly unknown[]).includes(value)) err(p, `is one of ${ARROWS.join(', ')}`);
      else if (['opacity', 'glow', 'edge_glow'].includes(key) && !(typeof value === 'number' && value >= 0 && value <= 1)) err(p, 'is a number from 0 to 1');
    }
  });

  (Array.isArray(recipe.motion) ? recipe.motion : []).forEach((block, n) => {
    const here = `${at}.motion[${n}]`;
    if (typeof block?.block !== 'string') return;
    const known = RECIPE_VOCABULARY.motion[block.block];
    if (!known) return err(`${here}.block`, `'${block.block}' is not a motion block; the motions are ${Object.keys(MOTION_DEFAULTS).join(', ')}`);
    // A motion moves a look: the player runs it only on the look its `on` names (#1112).
    if (typeof block.on !== 'string') {
      const data = (block as { data?: unknown }).data;
      const drawing = (Array.isArray(recipe.look) ? recipe.look : []).filter((l) => l?.id && (data == null || l.data === data)).map((l) => l!.id);
      const hint = drawing.length ? ` (did you mean on: "${drawing[0]}"${drawing.length > 1 ? `, or ${drawing.slice(1).map((d) => `"${d}"`).join(', ')}` : ''}?)` : '';
      err(`${here}.on`, `a motion moves a look: give on, the id of the look it moves${data != null ? `, not data` : ''}${hint}`);
    }
    const look = typeof block.on === 'string' ? kinds.get(block.on) : undefined;
    if (look && !(MOTIONS_FOR[look] as readonly string[]).includes(block.block)) err(`${here}.block`, `'${block.block}' does not act on a ${look} look; a ${look} look takes ${MOTIONS_FOR[look].join(', ')}`);
    const props = block.props ?? {};
    if (!props || typeof props !== 'object' || Array.isArray(props)) return err(`${here}.props`, 'must be an object');
    if (block.block === 'place') {
      if (props.motion !== undefined && !PLACE_MOTION_IDS.includes(String(props.motion))) return err(`${here}.props.motion`, `'${props.motion}' is not a place motion; they are ${PLACE_MOTION_IDS.join(', ')}`);
      // Its props are the place block's, the knobs every motion has, and the chosen motion's own (#1112).
      const def = placeMotion(String(props.motion ?? 'ripples'));
      const own = [...known, 'effects', 'effects_by', ...SHARED_KNOBS.map((k) => k.key), ...(def?.knobs ?? []).map((k) => k.key)];
      for (const [key, value] of Object.entries(props)) {
        // Warned, not refused: the player ignores a prop it does not know, and older tables may carry one.
        if (!own.includes(key)) warn(`${here}.props.${key}`, `the ${def?.id ?? 'place'} motion has no '${key}'${meant(own, key)}; its props are ${own.join(', ')}`);
        else if (['streets', 'buildings', 'targets', 'activity', 'flows', 'links'].includes(key) && value !== null && typeof value !== 'string') warn(`${here}.props.${key}`, `is the id of a dataset the layer reads (or null), not ${JSON.stringify(value)}`);
        else if (def?.knobs.some((k) => k.key === key) || SHARED_KNOBS.some((k) => k.key === key) || key === 'cycle_s') {
          if (typeof value !== 'number' || !Number.isFinite(value)) warn(`${here}.props.${key}`, 'is a number');
        }
      }
      return;
    }
    for (const key of Object.keys(props)) if (!known.includes(key)) err(`${here}.props.${key}`, `a ${block.block} motion has no '${key}'${meant(known, key)}; its props are ${known.join(', ')}`);
  });

  // Tap to read (#38) is drawn: the host makes each tap-info's features pickable, with their facts
  // on the controller. Only what really does nothing is warned about (#973).
  (Array.isArray(recipe.interaction) ? recipe.interaction : []).forEach((block, n) => {
    const here = `${at}.interaction[${n}]`;
    if (block?.block !== 'tap-info') return warn(`${here}.block`, `'${block?.block}' is saved but does nothing on the table; the one interaction block is tap-info (a sound motion's tap works without one)`);
    const source = (Array.isArray(recipe.data) ? recipe.data : []).find((d) => d?.id === block.data);
    if (source && !source.dataset) warn(`${here}.data`, `tap-info on '${block.data}' does nothing: only a site dataset (data { id, dataset }) can be picked, not a path, WMS or tiles`);
    // The card (#1045): a headline names one column; compare only means something on numbers.
    const props = (block.props ?? {}) as { headline?: unknown; facts?: unknown };
    if (props.headline !== undefined && (typeof props.headline !== 'object' || props.headline === null || typeof (props.headline as { column?: unknown }).column !== 'string'))
      err(`${here}.props.headline`, 'must be { column, label?, unit? }: the one column read big on the card');
    (Array.isArray(props.facts) ? props.facts : []).forEach((fact, f) => {
      if (fact && typeof fact === 'object' && 'compare' in fact && typeof (fact as { compare?: unknown }).compare !== 'boolean') err(`${here}.props.facts[${f}].compare`, 'must be true or false');
    });
  });
  return issues;
}

/** GeoJSON (or a CSV of points) from a site file, or null when it cannot be read. */
function readGeo(file: string): GeoJsonCollection | null {
  try {
    const text = readFileSync(file, 'utf8');
    if (/\.csv$/i.test(file)) {
      const [head, ...rows] = text.trim().split(/\r?\n/);
      const keys = (head ?? '').split(',').map((k) => k.trim().replace(/^"|"$/g, ''));
      const lon = keys.findIndex((k) => ['lon', 'lng', 'long', 'longitude', 'x'].includes(k.toLowerCase()));
      const lat = keys.findIndex((k) => ['lat', 'latitude', 'y'].includes(k.toLowerCase()));
      if (lon < 0 || lat < 0) return null;
      return {
        type: 'FeatureCollection',
        features: rows.map((r) => r.split(',')).map((cells) => ({ type: 'Feature' as const, geometry: { type: 'Point', coordinates: [Number(cells[lon]), Number(cells[lat])] }, properties: Object.fromEntries(keys.map((k, i) => [k, cells[i]])) })),
      };
    }
    const parsed = JSON.parse(text) as GeoJsonCollection | null;
    return parsed?.type === 'FeatureCollection' && Array.isArray(parsed.features) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * The legend the controller shows for a recipe, worked out as the editor's layer builder does:
 * each look compiled against its data, so every colour on the table has its swatch. Null when
 * no look could be read (data missing, a WMS map, or no looks), or when a look is a raster:
 * the table works that legend out from the raster itself (#622).
 */
export function legendFor(recipe: Recipe, dir: string, siteData: Record<string, unknown> = {}, palette?: Palette | null): { id: string; label: string; color?: string; shape?: string }[] | null {
  const data = Array.isArray(recipe.data) ? recipe.data : [];
  // Legend rows need only the values, not where they are: positions stay in lon/lat.
  const frame = { toTable: (c: [number, number]) => c } as TableFrame;
  // site.json's blocks are the SDK's, with null where the SDK leaves a field out.
  const blocks = (Array.isArray(recipe.look) ? recipe.look : []) as unknown as SdkRecipeBlock[];
  if (blocks.some((block) => block?.block === 'raster')) return null;
  const parts: { block: SdkRecipeBlock; rows: LegendItem[] }[] = [];
  const params = Object.fromEntries((Array.isArray(recipe.controls) ? recipe.controls : []).filter((c) => c && typeof c.id === 'string').map((c) => [c.id, (c as { default?: unknown }).default]));
  for (const block of blocks) {
    if (!block || !(block.block in LOOK_DEFAULTS)) continue;
    const entry = data.find((d) => d?.id === block.data);
    const path = entry?.dataset ? fileOf(siteData[entry.dataset]) : entry?.path;
    if (typeof path !== 'string' || !existsSync(join(dir, path))) continue;
    const geo = readGeo(join(dir, path));
    if (!geo) continue;
    try {
      // Only the features the look draws count (#1113): its own columns and "where", with each
      // control at its starting value, as the table has it when the layer opens.
      const shapes = applyLookExpressions(readShapes(geo, frame), block.props ?? undefined, { params });
      const look = compileLook(block, shapes, resolvePalette(palette ? { set: palette.set ?? undefined, slots: palette.slots } : null), 1);
      if (look) parts.push({ block, rows: look.legend });
    } catch {
      // A look the player cannot compile gives no swatch; checkRecipe reports why.
    }
  }
  if (!parts.length) return null;
  return lookLegend(parts).slice(0, 12);
}

/** A column a block names: the prop's path and the name. */
function namedColumns(block: { block?: string; props?: Record<string, unknown> | null }): { prop: string; column: string }[] {
  const out: { prop: string; column: string }[] = [];
  const props = block.props ?? {};
  const add = (prop: string, value: unknown) => {
    if (typeof value === 'string' && value) out.push({ prop, column: value });
  };
  for (const [key, value] of Object.entries(props)) {
    // A colour or a size by a column: { by: "<column>" }.
    if (value && typeof value === 'object' && !Array.isArray(value) && 'by' in value) {
      const by = (value as { by?: unknown }).by;
      if (by !== 'value') add(`${key}.by`, by);
    }
  }
  if (block.block === 'points') {
    add('label', props.label);
    add('direction', props.direction);
    add('direction_width', props.direction_width);
    add('direction_reach_m', props.direction_reach_m);
  }
  if (block.block === 'timeline') {
    add('column', props.column);
    add('end_column', props.end_column);
    if (Array.isArray(props.series)) props.series.forEach((c, i) => add(`series[${i}]`, c));
  }
  if (block.block === 'ambience' || block.block === 'sound') add('column', props.column);
  if (block.block === 'gravity' || block.block === 'attract') add('weight', props.weight);
  return out;
}

/**
 * Columns a recipe names that its data does not have (#985): a colour by `land_use` on a file with
 * `landuse` draws everything in one colour and says nothing. Warned with the near names, and the
 * sounds an ambience or sound motion names that are not in data/sounds/.
 */
export function checkRecipeData(recipe: Recipe, at: string, dir: string, siteData: Record<string, unknown> = {}): Issue[] {
  const issues: Issue[] = [];
  const data = Array.isArray(recipe.data) ? recipe.data : [];
  const looks = Array.isArray(recipe.look) ? recipe.look : [];
  const columnsOf = new Map<string, string[] | null>();
  const columns = (lookId: string): string[] | null => {
    if (columnsOf.has(lookId)) return columnsOf.get(lookId)!;
    const look = looks.find((l) => l?.id === lookId);
    const entry = data.find((d) => d?.id === look?.data);
    const path = entry?.dataset ? fileOf(siteData[entry.dataset]) : entry?.path;
    let found: string[] | null = null;
    if (look?.block !== 'raster' && typeof path === 'string' && /\.(geo)?json$|\.csv$/i.test(path) && existsSync(join(dir, path))) {
      const geo = readGeo(join(dir, path));
      if (geo) found = [...new Set(geo.features.flatMap((f) => Object.keys(f.properties ?? {})))];
    }
    columnsOf.set(lookId, found);
    return found;
  };
  const check = (here: string, lookId: string, block: { block?: string; props?: Record<string, unknown> | null }) => {
    const have = columns(lookId);
    if (!have || !have.length) return;
    for (const { prop, column } of namedColumns(block)) {
      if (have.includes(column)) continue;
      const near = didYouMean(have, column, 2);
      issues.push({ level: 'warning', path: `${here}.props.${prop}`, message: `the data has no column '${column}'${near.length ? ` (did you mean ${near.map((n) => `'${n}'`).join(' or ')}?)` : ''}; its columns are ${have.slice(0, 20).join(', ')}${have.length > 20 ? '…' : ''}` });
    }
  };
  looks.forEach((block, n) => {
    if (typeof block?.id === 'string') check(`${at}.look[${n}]`, block.id, block as { block?: string; props?: Record<string, unknown> | null });
  });
  (Array.isArray(recipe.motion) ? recipe.motion : []).forEach((block, n) => {
    if (typeof block?.on === 'string') check(`${at}.motion[${n}]`, block.on, block as { block?: string; props?: Record<string, unknown> | null });
    // Sounds by name live in data/sounds/ (#984).
    const sounds = block?.block === 'ambience' ? (block.props as { sounds?: Record<string, unknown> } | undefined)?.sounds : undefined;
    if (sounds && typeof sounds === 'object') {
      for (const [value, file] of Object.entries(sounds)) {
        if (typeof file !== 'string' || !file) continue;
        const rel = file.includes('/') ? file : `data/sounds/${file}`;
        if (!existsSync(join(dir, rel))) issues.push({ level: 'warning', path: `${at}.motion[${n}].props.sounds.${value}`, message: `${rel} does not exist; add it with add_files (kind sound)` });
      }
    }
  });
  return issues;
}



/**
 * Looks named by `preset` (the editor's Look gallery, look-presets.ts) made into blocks, as the
 * editor makes them: the look's props under the caller's own, its motion when the look has none,
 * and the column it colours or points by taken from the data. `preset: "auto"` picks the first
 * look for the kind of data the dataset seems to be. Unknown names are left for checkRecipe.
 */
export function expandLooks(layer: Layer, dir: string, siteData: Record<string, unknown> = {}): { layer: Layer; used: string[]; unknown: string[] } {
  const used: string[] = [];
  const unknown: string[] = [];
  const look = (layer.look ?? []).map((raw) => {
    const block = raw as unknown as { id?: string; block?: string; data?: string; preset?: string; props?: Record<string, unknown> };
    if (typeof block?.preset !== 'string') return raw;
    const { preset: name, ...rest } = block;
    const rows = rowsOf(dir, siteData, block.data);
    const columns = rows ? profileColumns(rows).map((c) => ({ name: c.name, kind: c.kind })) : [];
    let preset = lookPreset(name);
    if (name === 'auto') {
      const geometry = (block.block ?? 'points') as GeometryKind;
      const kind = guessDataKind({ name: `${block.data ?? ''} ${fileOf(siteData[block.data ?? '']) ?? ''}`, block: geometry, columns });
      preset = LOOK_PRESETS.find((p) => p.block === geometry && p.fits.includes(kind)) ?? LOOK_PRESETS.find((p) => p.block === geometry);
    }
    if (!preset || (block.block && block.block !== preset.block)) {
      unknown.push(name);
      return raw;
    }
    used.push(preset.id);
    const made = presetProps(preset, columns);
    const id = block.id ?? 'look';
    if (made.motion && !(layer.motion ?? []).some((m) => (m as { on?: string }).on === id)) {
      layer = { ...layer, motion: [...(layer.motion ?? []), { id: `${id}-${made.motion.block}`, block: made.motion.block, on: id, props: made.motion.props } as never] };
    }
    return { ...rest, id, block: preset.block, props: { ...made.props, ...(block.props ?? {}) } } as never;
  });
  return { layer: { ...layer, look }, used, unknown };
}

/** The rows of the vector data a look draws, when the file can be read. */
function rowsOf(dir: string, siteData: Record<string, unknown>, data: string | undefined): Record<string, unknown>[] | null {
  const path = data ? fileOf(siteData[data]) : undefined;
  if (!path || !/\.((geo)?json|csv)$/i.test(path) || !existsSync(join(dir, path))) return null;
  const geo = readGeo(join(dir, path));
  return geo ? geo.features.map((f) => (f.properties ?? {}) as Record<string, unknown>) : null;
}
