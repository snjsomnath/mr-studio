// Sorting files dropped together into the setup guide's slots (change 1 of the editor redesign):
// each file's kind is guessed from what it holds (areas, lines, points, a raster) and its columns,
// helped by its name in any of the languages authors' files come in. Pure, so it is tested alone.

/** Where a dropped file goes: a slot of known data, both street slots, the library, or nowhere. */
export type SlotKind =
  | 'buildings'
  | 'terrain'
  | 'trees'
  | 'water'
  | 'context'
  | 'streets'
  | 'walkways'
  | 'streets+walkways'
  | 'trips'
  | 'model'
  | 'media'
  | 'sound'
  | 'own'
  | 'skip';

/** The words for each kind in the row's menu. */
export const SLOT_WORDS: Record<SlotKind, string> = {
  buildings: 'Buildings',
  terrain: 'Ground',
  trees: 'Trees',
  water: 'Water',
  context: 'Buildings around',
  streets: 'Streets',
  walkways: 'Walking paths',
  'streets+walkways': 'Streets and walking paths',
  trips: 'Trips',
  model: '3D model',
  media: 'Picture or video',
  sound: 'Sound',
  own: 'Other data',
  skip: 'Leave it out',
};

/** What a first read of a file found: its shapes, its columns and a few of their values. */
export interface Look {
  points: number;
  lines: number;
  areas: number;
  raster: boolean;
  /** Each column with up to a few hundred of its values. */
  columns: Record<string, unknown[]>;
}

/** A guess, and the words that say why, shown in the row ("heights in hojd"). */
export interface Guess {
  kind: SlotKind;
  why: string;
}

const MEDIA = /\.(png|jpe?g|webp|gif|mp4|webm|mov|m4v)$/i;
const SOUND = /\.(mp3|wav|ogg|m4a)$/i;
const MODEL = /\.(glb|gltf|obj|stl)$/i;

// Words in file names, in English, Swedish, Norwegian, Danish, German, Dutch and French. `\b`
// stands for any edge of a word in a file name, so `dem_2m` and `trad-2024` are read too.
const RAW_HINTS: [SlotKind, RegExp][] = [
  ['context', /(around|context|surround|omgiv|umgeb|kontext)/],
  ['buildings', /(build|bygg|hus\b|house|footprint|gebaeude|gebäude|gebou|batiment|bâtiment|bygning)/],
  ['terrain', /(\bdem\b|\bdtm\b|terrain|elev|hojd|höjd|hoyde|höhe|hoehe|(?<![a-z])ground|\bmark\b|marknivå|relief|topo)/],
  ['trees', /(tree|träd|trad\b|trad[_-]|traed|baum|boom|arbre)/],
  ['water', /(water|vatten|vann\b|wasser|\beau\b|lake|sjö|river|\bhav\b|\bsea\b)/],
  ['walkways', /(walk|foot|path|gång|gang|cykel|bike|cycle|trail|pedestr|fuss|fuß|sti\b|stig)/],
  ['streets', /(street|road|väg|vag\b|vägar|vagar|gata|gator|highway|straße|strasse|weg\b|rue|vej)/],
  ['trips', /^trips?$/],
];
const HINTS: [SlotKind, RegExp][] = RAW_HINTS.map(([kind, words]) => [kind, new RegExp(words.source.replace(/\\b/g, '(?:(?<![a-zåäöæø])(?=[a-zåäöæø])|(?<=[a-zåäöæø])(?![a-zåäöæø]))'))]);

const HEIGHT = /^(height|hojd|höjd|hoyde|höhe|hoehe|h|z|building:height|roof_?height|totalhojd|totalhöjd|takhojd|takhöjd|levels|building:levels|floors|storeys|stories|vaningar|våningar|antal_?vaningar|etasjer|geschosse)$/i;
const TREE_COLUMNS = /^(species|genus|art|tradslag|trädslag|tree_?type|crown|krona|kronediameter|crown_?diameter|stamomfang|stamomkrets|dbh|baumart)$/i;
const WALK_TYPES = new Set(['footway', 'path', 'pedestrian', 'steps', 'cycleway', 'track', 'bridleway', 'living_street']);
const DRIVE_TYPES = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'service', 'motorway_link', 'primary_link', 'secondary_link']);

/** The kind a name points to, if any: "byggnader.gpkg" to buildings. */
export function nameHint(name: string): SlotKind | null {
  const stem = name.replace(/\.[^.]+$/, '').toLowerCase();
  for (const [kind, words] of HINTS) if (words.test(stem)) return kind;
  return null;
}

/** The column that gives a building's height, if any. */
export function heightColumn(columns: Record<string, unknown[]>): string | null {
  return Object.keys(columns).find((c) => HEIGHT.test(c) && columns[c]!.some((v) => Number(v) > 0)) ?? null;
}

/** "streets", "walkways" or both, from an OpenStreetMap-style `highway` column; null without one. */
function roadKinds(columns: Record<string, unknown[]>): SlotKind | null {
  const values = columns['highway'] ?? columns['fclass'] ?? columns['type'];
  if (!values?.length) return null;
  const words = values.map((v) => String(v).toLowerCase());
  const walk = words.some((w) => WALK_TYPES.has(w));
  const drive = words.some((w) => DRIVE_TYPES.has(w));
  return walk && drive ? 'streets+walkways' : walk ? 'walkways' : drive ? 'streets' : null;
}

/**
 * The guess for one file. Pictures, video, sounds and 3D models go by their name. Data goes by
 * what it holds, with the name to settle it: areas with heights are buildings, lines with an
 * OpenStreetMap road type are streets, walking paths or both, points with a species column are
 * trees. A raster is the ground only when its name says so: a soil-depth or noise raster is data
 * of its own. Anything unsure is Other data, kept by its own name, never known data by default.
 */
export function guessKind(name: string, look: Look | null): Guess {
  const lower = name.toLowerCase();
  if (MEDIA.test(lower)) return { kind: 'media', why: 'into the library' };
  if (SOUND.test(lower)) return { kind: 'sound', why: 'into the library' };
  if (MODEL.test(lower)) return { kind: 'model', why: 'placed in the 3D model row' };
  if (lower.endsWith('.svg')) return { kind: 'own', why: 'a plan drawing' };
  const hint = nameHint(name);
  if (hint === 'trips') return { kind: 'trips', why: 'journeys through the day' };
  if (!look) return hint ? { kind: hint, why: 'by its name' } : { kind: 'own', why: 'kept by its own name' };
  if (look.raster) return hint === 'terrain' ? { kind: 'terrain', why: 'heights, by its name' } : { kind: 'own', why: 'a raster of values' };
  const most = Math.max(look.points, look.lines, look.areas);
  if (most === 0) return { kind: 'own', why: hint ? 'nothing on a map in it' : 'a table of values' };
  if (most === look.areas) {
    const height = heightColumn(look.columns);
    if (hint === 'water' || hint === 'context') return { kind: hint, why: 'areas, by its name' };
    if (height) return { kind: 'buildings', why: `heights in ${height}` };
    if (hint === 'buildings') return { kind: 'buildings', why: 'areas, by its name; no heights found' };
    return { kind: 'own', why: `${look.areas} areas` };
  }
  if (most === look.lines) {
    const roads = roadKinds(look.columns);
    if (roads) return { kind: roads, why: 'lines, by their road type' };
    if (hint === 'streets' || hint === 'walkways') return { kind: hint, why: 'lines, by its name' };
    return { kind: 'own', why: `${look.lines} lines` };
  }
  const species = Object.keys(look.columns).find((c) => TREE_COLUMNS.test(c));
  if (species) return { kind: 'trees', why: `points with ${species}` };
  if (hint === 'trees') return { kind: 'trees', why: 'points, by its name' };
  return { kind: 'own', why: `${look.points} points` };
}

/**
 * The guesses for files dropped together. Each slot of known data takes one file, whatever order
 * the files came in: the one that says the most for it (heights for buildings), then the one
 * named plainly for it ("buildings.geojson" over "building-footprints-epc.geojson"), then the
 * shorter name. Another file guessed for a taken slot goes in as data of its own (#1074).
 */
export function sortFiles(files: { name: string; look: Look | null }[]): Guess[] {
  const guesses = files.map(({ name, look }) => guessKind(name, look));
  const slotsOf = (g: Guess): SlotKind[] => (g.kind === 'streets+walkways' ? ['streets', 'walkways'] : [g.kind]);
  const rank = (i: number): number[] => {
    const g = guesses[i]!;
    const stem = datasetName(files[i]!.name);
    const plain = PLAIN.test(stem) ? 1 : 0;
    return [/^(heights|points with|lines, by their road)/.test(g.why) ? 1 : 0, plain, -stem.length, -i];
  };
  const better = (a: number[], b: number[]) => {
    for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k]! > b[k]!;
    return false;
  };
  const winner = new Map<SlotKind, number>();
  guesses.forEach((g, i) => {
    const slots = slotsOf(g);
    if (!slots.every((s) => KNOWN.has(s))) return;
    for (const s of slots) {
      const held = winner.get(s);
      if (held === undefined || better(rank(i), rank(held))) winner.set(s, i);
    }
  });
  return guesses.map((g, i) => {
    const slots = slotsOf(g);
    if (!slots.every((s) => KNOWN.has(s)) || slots.every((s) => winner.get(s) === i)) return g;
    return { kind: 'own', why: `another ${SLOT_WORDS[g.kind].toLowerCase()} file, kept by its own name` };
  });
}

/** A file named for nothing but its kind: "buildings", "byggnader", "trees", "terrain"… */
const PLAIN = /^(buildings?|byggnader|hus|footprints?|trees?|trad|traden|terrain|dem|ground|mark|water|vatten|streets?|roads?|gator|vagar|walkways?|paths?|gangvagar|trips)$/;

/** The kinds that fill a slot of known data. */
export const KNOWN = new Set<SlotKind>(['buildings', 'terrain', 'trees', 'water', 'context', 'streets', 'walkways', 'trips']);

/** What the host is asked to bring a file in as, one target per slot it fills. */
export function targetsOf(kind: SlotKind, name: string): string[] {
  if (kind === 'streets+walkways') return ['streets', 'walkways'];
  if (kind === 'own') return [`data:${datasetName(name)}`];
  if (KNOWN.has(kind)) return [kind];
  return [];
}

/** A dataset's name from its file: lower case, dashes for anything else, å, ä and ö kept as a and o. */
export function datasetName(file: string): string {
  return (
    file
      .replace(/\.[^.]+$/, '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'data'
  );
}

/** What a host report's preview and layers say about a file. */
export function lookOf(report: {
  preview?: { features?: { geometry?: { type?: string } | null; properties?: Record<string, unknown> | null }[] };
  layers?: { chosen: boolean; shape: string }[];
}, name: string): Look {
  const look: Look = { points: 0, lines: 0, areas: 0, raster: /\.tiff?$/i.test(name), columns: {} };
  const chosen = report.layers?.find((l) => l.chosen);
  if (chosen?.shape === 'raster') look.raster = true;
  for (const feature of report.preview?.features ?? []) {
    const type = feature.geometry?.type ?? '';
    if (type.endsWith('Point')) look.points++;
    else if (type.endsWith('LineString')) look.lines++;
    else if (type.endsWith('Polygon')) look.areas++;
    for (const [key, value] of Object.entries(feature.properties ?? {})) {
      if (value === null || value === '') continue;
      const list = (look.columns[key] ??= []);
      if (list.length < 300) list.push(value);
    }
  }
  return look;
}
