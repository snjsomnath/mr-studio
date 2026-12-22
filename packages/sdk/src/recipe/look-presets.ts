// Looks by kind of data (Format › Look, the Look gallery): standard looks that apply widely, so a
// layer starts finished and an author picks a look rather than building one field by field. Each
// look is written for what the data is (streets, a signal raster, soil depth, wells), not for one
// table, and uses palette slots and the shared ramps, so it follows the table style. Scales that
// carry meaning (signal in dBm, soil depth, energy classes) use their own ramps and keep them.
//
// A new layer from data starts with the first look for the kind its data is guessed to be
// (`guessDataKind`); the editor and the MCP server pick looks from this one list.

import type { GeometryKind } from './recipe.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type PresetProps = Record<string, any>;

/** A column of the data, as `profileColumns` gives it. */
export interface LookColumn {
  name: string;
  kind: 'number' | 'category';
}

/** The kinds of data a look is written for. `any` fits every dataset of its geometry. */
export const DATA_KINDS = {
  any: { label: 'Any data', family: 'Any data' },
  streets: { label: 'Streets and roads', family: 'City' },
  routes: { label: 'Routes and flows', family: 'City' },
  buildings: { label: 'Buildings', family: 'City' },
  green: { label: 'Trees and green', family: 'City' },
  water: { label: 'Water', family: 'City' },
  places: { label: 'Places', family: 'City' },
  zones: { label: 'Zones and plans', family: 'City' },
  signal: { label: 'Signal strength', family: 'Waves and radio' },
  'signal-change': { label: 'Change in coverage', family: 'Waves and radio' },
  antennas: { label: 'Antennas and sources', family: 'Waves and radio' },
  'soil-depth': { label: 'Soil depth', family: 'Underground' },
  geology: { label: 'Geology units', family: 'Underground' },
  faults: { label: 'Faults and fractures', family: 'Underground' },
  wells: { label: 'Wells and boreholes', family: 'Underground' },
  groundwater: { label: 'Groundwater', family: 'Underground' },
  noise: { label: 'Noise', family: 'Sound and noise' },
  measure: { label: 'Measured values', family: 'Any data' },
} as const;
export type DataKind = keyof typeof DATA_KINDS;

/** One look of the gallery. */
export interface LookPreset {
  id: string;
  name: string;
  /** The geometry it draws. */
  block: GeometryKind;
  /** The kinds of data it is written for; `any` fits all of its geometry. */
  fits: readonly DataKind[];
  /** One line on what it shows, for the gallery's tooltip and the MCP server. */
  about: string;
  props: PresetProps;
  motion?: { block: string; props: PresetProps };
  /** Props worked out from the data's columns: the column to colour or point by. */
  adapt?: (columns: readonly LookColumn[]) => PresetProps;
}

/** The first column whose name matches, of the kind given. */
function columnLike(columns: readonly LookColumn[], kind: LookColumn['kind'] | null, pattern: RegExp): string | null {
  return columns.find((c) => (kind === null || c.kind === kind) && pattern.test(c.name))?.name ?? null;
}

const UNIT_COLUMN = /unit|type|typ|class|klass|kind|art|lith|geolog|jordart|bergart|name|namn|beskr/i;
const BEARING_COLUMN = /azimuth|bearing|direction|riktning|heading|dir\b|az\b/i;

export const LOOK_PRESETS: readonly LookPreset[] = [
  // ---- Points ----
  { id: 'glowing-points', name: 'Glowing points', block: 'points', fits: ['any', 'places'], about: 'Bright points with a soft glow and a white centre.', props: { color: '@accent', radius_mm: 4, glow: 0.8, core: true, opacity: 1 } },
  { id: 'quiet-dots', name: 'Quiet dots', block: 'points', fits: ['any', 'places'], about: 'Small grey dots for context.', props: { color: '@neutral', radius_mm: 2.5, glow: 0, core: false, opacity: 0.8 } },
  { id: 'pulse-hub', name: 'Pulse from a hub', block: 'points', fits: ['any', 'places', 'antennas'], about: 'Rings going out from each point.', props: { color: '@warm', radius_mm: 5, glow: 0.6, core: true, opacity: 1 }, motion: { block: 'pulse', props: { period_s: 2, size_mm: 16, rings: 2, direction: 1 } } },
  { id: 'crowd-to-places', name: 'Crowd to places', block: 'points', fits: ['places'], about: 'People walk to each place along the streets.', props: { color: '@warm', radius_mm: 4.5, glow: 0.7, core: true, opacity: 1 }, motion: { block: 'gravity', props: { network: 'streets', count: 240, speed_mm: 10, weight: null, size_mm: 2, trail: true } } },
  { id: 'trees', name: 'Tree canopy', block: 'points', fits: ['green'], about: 'Soft green crowns, no glow.', props: { color: '@green', radius_mm: 2.5, glow: 0.2, core: false, opacity: 0.75 } },
  {
    id: 'antennas',
    name: 'Antennas',
    block: 'points',
    fits: ['antennas'],
    about: 'A bright mark for each antenna, with its beam when the data has a bearing.',
    props: { color: '@focus', radius_mm: 3.5, glow: 0.9, core: true, shape: 'triangle', opacity: 1 },
    adapt: (columns) => {
      const bearing = columnLike(columns, null, BEARING_COLUMN);
      return bearing ? { direction: bearing, direction_width: 65, direction_reach_m: 250 } : {};
    },
  },
  { id: 'waves', name: 'Waves', block: 'points', fits: ['antennas'], about: 'Rings travel out from each source and stop at the buildings, leaving a shadow.', props: { color: '@accent', radius_mm: 3, glow: 0.8, core: true, opacity: 1 }, motion: { block: 'pulse', props: { period_s: 2.4, size_mm: 40, rings: 3, direction: 1, blocked: true, leak: 0.12 } } },
  { id: 'rays', name: 'Rays', block: 'points', fits: ['antennas'], about: 'Rays from each source bounce off the buildings.', props: { color: '@warm', radius_mm: 3, glow: 0.8, core: true, opacity: 1 }, motion: { block: 'rays', props: { rays: 48, bounces: 2, reach_m: 300, keep: 0.6, speed_mm: 30, width_mm: 0.5 } } },
  { id: 'wells', name: 'Wells', block: 'points', fits: ['wells'], about: 'Small cool rings, one for each well or borehole.', props: { color: '@cool', radius_mm: 2.5, glow: 0.4, core: false, shape: 'ring', opacity: 1 } },
  // ---- Lines ----
  { id: 'bright-route', name: 'Bright route', block: 'lines', fits: ['any', 'routes'], about: 'One bright line with a dark casing.', props: { color: '@focus', width_mm: 3, glow: 0.5, casing: true, dash: 'solid' } },
  { id: 'flow-lines', name: 'Flow lines', block: 'lines', fits: ['any', 'routes', 'streets'], about: 'Dashes travel along each line.', props: { color: '@accent', width_mm: 2, glow: 0.4, casing: true, dash: 'solid' }, motion: { block: 'flow', props: { speed_mm: 14 } } },
  { id: 'commuter-flows', name: 'Commuter flows', block: 'lines', fits: ['routes'], about: 'Faint lines with lights moving along them.', props: { color: '@cool', width_mm: 1, glow: 0.2, casing: false, dash: 'solid', opacity: 0.45 }, motion: { block: 'particles', props: { per_line: 2, speed_mm: 20, size_mm: 2.5 } } },
  { id: 'drawn-in', name: 'Drawn in', block: 'lines', fits: ['any', 'routes'], about: 'The lines draw themselves in when the layer opens.', props: { color: '@warm', width_mm: 2.5, glow: 0.3, casing: true, dash: 'solid' }, motion: { block: 'draw-in', props: { duration_s: 2.5, stagger: true } } },
  { id: 'dashed-plan', name: 'Dashed plan', block: 'lines', fits: ['any', 'zones'], about: 'Thin dashed lines: something planned, not built.', props: { color: '@cool', width_mm: 1.5, glow: 0, casing: false, dash: 'dashed', dash_mm: 5, gap_mm: 3 } },
  { id: 'street-glow', name: 'Street glow', block: 'lines', fits: ['streets'], about: 'Warm glowing streets, as at night.', props: { color: '@warm', width_mm: 1.5, glow: 0.7, casing: false, dash: 'solid', opacity: 0.85 } },
  { id: 'quiet-streets', name: 'Quiet streets', block: 'lines', fits: ['streets'], about: 'Thin grey streets for context.', props: { color: '@neutral', width_mm: 0.8, glow: 0, casing: false, dash: 'solid', opacity: 0.6 } },
  { id: 'water-lines', name: 'Streams', block: 'lines', fits: ['water'], about: 'Cool lines with a slow flow.', props: { color: '@cool', width_mm: 1.5, glow: 0.4, casing: false, dash: 'solid' }, motion: { block: 'flow', props: { speed_mm: 6 } } },
  { id: 'faults', name: 'Faults', block: 'lines', fits: ['faults'], about: 'Dashed warning lines that glow.', props: { color: '@warning', width_mm: 1.5, glow: 0.6, casing: true, dash: 'dashed', dash_mm: 4, gap_mm: 2.5 } },
  // ---- Areas ----
  { id: 'calm-zones', name: 'Calm zones', block: 'fill', fits: ['any', 'zones'], about: 'Soft cool areas with a thin outline.', props: { color: '@cool', opacity: 0.35, stroke: '@cool', stroke_mm: 0.5, edge_glow: 0, shadow_mm: 0, hatch: false } },
  { id: 'glowing-edges', name: 'Glowing edges', block: 'fill', fits: ['any', 'zones', 'buildings'], about: 'Almost clear areas with glowing outlines.', props: { color: '@accent', opacity: 0.15, stroke: '@accent', stroke_mm: 0.8, edge_glow: 0.8, shadow_mm: 0, hatch: false } },
  { id: 'lifted', name: 'Lifted', block: 'fill', fits: ['any', 'buildings'], about: 'Warm areas with a soft shadow, raised without 3D.', props: { color: '@warm', opacity: 0.55, stroke: null, stroke_mm: 0, edge_glow: 0, shadow_mm: 3, hatch: false } },
  { id: 'hatched', name: 'Hatched', block: 'fill', fits: ['any', 'zones'], about: 'Hatched warning areas: a risk or a limit.', props: { color: '@warning', opacity: 0.5, stroke: '@warning', stroke_mm: 0.5, edge_glow: 0, shadow_mm: 0, hatch: true } },
  { id: 'footprints', name: 'Footprints', block: 'fill', fits: ['buildings'], about: 'Quiet grey footprints for context.', props: { color: '@neutral', opacity: 0.35, stroke: '@neutral', stroke_mm: 0.4, edge_glow: 0, shadow_mm: 0, hatch: false } },
  { id: 'parks', name: 'Parks', block: 'fill', fits: ['green'], about: 'Soft green areas.', props: { color: '@green', opacity: 0.4, stroke: null, stroke_mm: 0, edge_glow: 0, shadow_mm: 0, hatch: false } },
  { id: 'water', name: 'Water', block: 'fill', fits: ['water'], about: 'Cool water with a glowing shore.', props: { color: '@cool', opacity: 0.45, stroke: '@cool', stroke_mm: 0.5, edge_glow: 0.4, shadow_mm: 0, hatch: false } },
  {
    id: 'by-category',
    name: 'Each kind its colour',
    block: 'fill',
    fits: ['any', 'zones', 'buildings', 'geology'],
    about: 'One colour for each value of a column, with a thin outline.',
    props: { opacity: 0.55, stroke: '@neutral', stroke_mm: 0.3, edge_glow: 0, shadow_mm: 0, hatch: false },
    adapt: (columns) => {
      const by = columnLike(columns, 'category', UNIT_COLUMN) ?? columns.find((c) => c.kind === 'category')?.name;
      return by ? { color: { by, kind: 'category' } } : { color: '@accent' };
    },
  },
  {
    id: 'geology',
    name: 'Geology units',
    block: 'fill',
    fits: ['geology'],
    about: 'Each unit in its own colour, softly, with fine outlines between them.',
    props: { opacity: 0.6, stroke: '@focus', stroke_mm: 0.25, edge_glow: 0, shadow_mm: 0, hatch: false },
    adapt: (columns) => {
      const by = columnLike(columns, 'category', UNIT_COLUMN) ?? columns.find((c) => c.kind === 'category')?.name;
      return by ? { color: { by, kind: 'category', scheme: 'palette' } } : { color: '@warm' };
    },
  },
  { id: 'groundwater-areas', name: 'Groundwater', block: 'fill', fits: ['groundwater'], about: 'Hatched cool areas: water under the ground.', props: { color: '@cool', opacity: 0.4, stroke: '@cool', stroke_mm: 0.4, edge_glow: 0.3, shadow_mm: 0, hatch: true } },
  // ---- Rasters ----
  { id: 'smooth-ramp', name: 'Smooth ramp', block: 'raster', fits: ['any', 'measure'], about: 'Values from low to high on a smooth ramp.', props: { color: { by: 'value', kind: 'number', ramp: 'sun', classes: 'continuous' }, opacity: 0.8 } },
  { id: 'bands', name: 'Bands', block: 'raster', fits: ['any', 'measure'], about: 'Values in five bands with natural breaks.', props: { color: { by: 'value', kind: 'number', ramp: 'sun', classes: 'natural', count: 5 }, opacity: 0.8 } },
  { id: 'soil-depth', name: 'Soil depth', block: 'raster', fits: ['soil-depth'], about: 'Shallow to deep on the earth scale, in metres.', props: { color: { by: 'value', kind: 'number', ramp: 'earth', classes: 'continuous' }, opacity: 0.85, unit: 'm' } },
  { id: 'dig-away', name: 'Dig away', block: 'raster', fits: ['any', 'soil-depth'], about: 'A surface visitors cut away, with a glowing edge.', props: { color: { by: 'value', kind: 'number', ramp: 'earth', classes: 'continuous' }, opacity: 0.9, hide_below: 0, edge_glow: 0.8, edge_color: '@focus' } },
  { id: 'signal', name: 'Signal strength', block: 'raster', fits: ['signal'], about: 'Weak to strong on the signal scale, in dBm. Keeps its scale with every style.', props: { color: { by: 'value', kind: 'number', ramp: 'signal', classes: 'continuous' }, opacity: 0.8, unit: 'dBm' } },
  { id: 'signal-bands', name: 'Signal bands', block: 'raster', fits: ['signal'], about: 'Signal strength in five bands, easy to compare.', props: { color: { by: 'value', kind: 'number', ramp: 'signal', classes: 'equal', count: 5 }, opacity: 0.8, unit: 'dBm' } },
  { id: 'coverage', name: 'Coverage edge', block: 'raster', fits: ['signal'], about: 'Only where there is usable signal, with a glowing edge where it ends. Move the cut under Interaction.', props: { color: { by: 'value', kind: 'number', ramp: 'signal', classes: 'continuous' }, opacity: 0.7, unit: 'dBm', hide_below: -100, edge_glow: 0.8, edge_color: '@focus' } },
  { id: 'gain-loss', name: 'Gain and loss', block: 'raster', fits: ['signal-change'], about: 'Better in warm, worse in cool, no change clear in the middle.', props: { color: { by: 'value', kind: 'number', ramp: 'diverging', classes: 'continuous', mid: 0 }, opacity: 0.8, unit: 'dB' } },
  { id: 'road-noise', name: 'Road noise', block: 'raster', fits: ['noise'], about: 'Noise in 5 dB bands on the scale noise maps use, < 35 to ≥ 80 dB. Keeps its scale with every style.', props: { color: { by: 'value', kind: 'number', ramp: 'noise', classes: 'custom', stops: [35, 40, 45, 50, 55, 60, 65, 70, 75, 80] }, opacity: 0.85, unit: 'dB' } },
  { id: 'groundwater', name: 'Groundwater', block: 'raster', fits: ['groundwater'], about: 'The water level on a cool ramp, in metres.', props: { color: { by: 'value', kind: 'number', ramp: 'ice', classes: 'continuous' }, opacity: 0.75, unit: 'm' } },
];

/** The look named `id`, if there is one. */
export function lookPreset(id: string | null | undefined): LookPreset | undefined {
  return LOOK_PRESETS.find((p) => p.id === id);
}

/** The looks for a geometry, those written for `kind` first, then the ones that fit any data. */
export function looksFor(block: GeometryKind, kind: DataKind = 'any'): { fits: LookPreset[]; more: LookPreset[] } {
  const all = LOOK_PRESETS.filter((p) => p.block === block);
  // Looks written only for this kind of data come before the ones that also fit any data.
  const fits = kind === 'any' ? all.filter((p) => p.fits.includes('any')) : all.filter((p) => p.fits.includes(kind)).sort((a, b) => Number(a.fits.includes('any')) - Number(b.fits.includes('any')));
  return { fits, more: all.filter((p) => !fits.includes(p)) };
}

/** The props (and motion) a look gives a look block, worked out for the data's columns. */
export function presetProps(preset: LookPreset, columns: readonly LookColumn[] = []): { props: PresetProps; motion?: { block: string; props: PresetProps } } {
  return {
    props: { ...structuredClone(preset.props), ...(preset.adapt?.(columns) ?? {}), preset: preset.id },
    ...(preset.motion ? { motion: structuredClone(preset.motion) } : {}),
  };
}

/** What the author wrote on a look that is about the data, not the look: its words and where it is cut. */
const AUTHORED = ['unit', 'legend', 'hide_below', 'hide_above'] as const;

/**
 * A look picked over the one in use (#1210): the new look's props, keeping what the author set
 * that the look does not decide. Its unit, legend heading and cuts stay. A look that fits any data
 * (Smooth ramp, Bands) changes only how values are classed, so the ramp and middle the author
 * chose stay too; a look for one kind of data (Signal, Soil depth) brings its own scale.
 */
export function keepAuthored(preset: LookPreset, before: Readonly<Record<string, unknown>> | undefined, after: Record<string, unknown>): Record<string, unknown> {
  if (!before) return after;
  const kept = { ...after };
  for (const key of AUTHORED) {
    const value = before[key];
    if (value !== undefined && value !== null && value !== '') kept[key] = value;
  }
  const was = before.color, now = kept.color;
  if (preset.fits.includes('any') && was && typeof was === 'object' && now && typeof now === 'object') {
    type Num = { kind?: string; ramp?: string; mid?: number; by?: string; classes?: string; stops?: number[] };
    const old = was as Num;
    const next = now as Num;
    if (old.kind === 'number' && next.kind === 'number' && old.by === next.by) {
      const color: Num = { ...next, ...(old.ramp ? { ramp: old.ramp } : {}), ...(old.mid !== undefined ? { mid: old.mid } : {}) };
      // The author's own class edges stay (#1216): a look in bands keeps drawing them, and a smooth
      // look keeps them aside, so going back to bands brings them back.
      if (old.stops?.length) {
        color.stops = old.stops;
        if (old.classes === 'custom' && next.classes !== 'continuous') color.classes = 'custom';
      }
      kept.color = color;
    }
  }
  return kept;
}

/** What can be read about a dataset to guess what it is. */
export interface DataClues {
  /** The dataset's name, its file name or its title, in any language. */
  name?: string;
  block: GeometryKind;
  columns?: readonly LookColumn[];
  /** A raster's unit, when it says. */
  unit?: string;
  /** A raster's values, low and high. */
  range?: [number, number];
}

// Words in English, Swedish and German; a name matches when a word starts with one of these.
const KIND_WORDS: [DataKind, readonly GeometryKind[], RegExp][] = [
  ['noise', ['raster', 'fill', 'lines'], /noise|buller|lärm|laeq|lden|lnight|db\(?a\)?|decibel|ljudnivå/i],
  ['signal-change', ['raster'], /(change|diff|delta|gain|loss|förändr|skillnad|änderung).*(signal|rsrp|rssi|sinr|coverage|täckning|dbm?|radio|5g|lte)|(signal|rsrp|rssi|sinr|coverage|täckning|radio|5g|lte).*(change|diff|delta|gain|loss|förändr|skillnad|änderung)/i],
  ['signal', ['raster', 'fill'], /signal|rsrp|rssi|sinr|rsrq|dbm|coverage|täckning|fältstyrka|feldstärke|field.?strength|radio|5g|lte|wifi|wi-fi|mimo/i],
  ['antennas', ['points'], /antenn|mast|base.?station|basstation|cell.?site|sändare|transmitter|tower|router|access.?point|speaker|högtalare|source|källa/i],
  ['groundwater', ['raster', 'fill', 'points'], /groundwater|grundvatten|grundwasser|water.?table|gwl/i],
  ['soil-depth', ['raster'], /soil.?depth|jorddjup|bodentiefe|overburden|depth.?to.?rock|djup|depth/i],
  ['geology', ['fill'], /geolog|jordart|bergart|soil.?type|lithology|rock.?type|bedrock|berggrund|quaternary|kvartär/i],
  ['faults', ['lines'], /fault|förkastning|sprick|fracture|deformation|störning|verwerfung/i],
  ['wells', ['points'], /well|brunn|borehole|borr|brunnen|bohrung/i],
  ['streets', ['lines'], /street|road|väg|gata|gator|strasse|straße|highway|motorway|traffic|trafik/i],
  ['routes', ['lines'], /route|rutt|path|stig|trip|resa|flow|flöde|line|linje|cycle|cykel|walk|gång|bus|tram|spår|rail/i],
  ['buildings', ['fill', 'points'], /build|byggnad|hus\b|house|footprint|gebäude|fastighet|epc|energi/i],
  ['green', ['points', 'fill'], /tree|träd|baum|park|green|grön|vegetation|forest|skog|wald|canopy/i],
  ['water', ['fill', 'lines'], /water|vatten|wasser|lake|sjö|river|älv|stream|bäck|sea|hav|canal|kanal|pond|damm/i],
  ['zones', ['fill'], /zone|zon|plan|detaljplan|area|område|district|stadsdel|parcel|risk|flood|översvämn/i],
  ['places', ['points'], /place|plats|poi|stop|hållplats|station|venue|event|school|skola|shop|butik|café|restaurant/i],
];

/**
 * The kind of data a dataset most likely is, from its name, columns and unit. A guess: the
 * gallery always offers every look of the geometry, and `any` when nothing fits.
 */
export function guessDataKind(clues: DataClues): DataKind {
  const unit = (clues.unit ?? '').trim().toLowerCase();
  if (clues.block === 'raster' && unit === 'dbm') return 'signal';
  if (clues.block === 'raster' && unit === 'db' && clues.range && clues.range[0] < 0 && clues.range[1] > 0) return 'signal-change';
  // The name says most; the column names only when the name says nothing.
  const words = (parts: string[]) => parts.join(' ').replace(/[_\-.]+/g, ' ');
  for (const text of [words([clues.name ?? '', unit]), words((clues.columns ?? []).map((c) => c.name))]) {
    for (const [kind, blocks, pattern] of KIND_WORDS) if (blocks.includes(clues.block) && pattern.test(text)) return kind;
  }
  return clues.block === 'raster' ? 'measure' : 'any';
}

/** The look a new layer starts with: the first written for its kind of data, else the first for its geometry. */
export function startingLook(clues: DataClues): LookPreset {
  const kind = guessDataKind(clues);
  return looksFor(clues.block, kind).fits[0] ?? looksFor(clues.block).fits[0]!;
}
