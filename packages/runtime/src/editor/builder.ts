// The layer builder (#38) with its styler (#95), colour by data (#94) and the table's
// palette (#93). A custom layer is data, then a look, then motion, then interaction,
// saved as a recipe in site.json (site.md, Custom layers). The builder is the inspector
// of a custom layer: every change is saved at once (`custom.save`), and the table, the
// editor's map and the projector all restyle live, so there is no separate preview.

import { setting } from './settings-list.ts';
import {
  LOOK_DEFAULTS,
  MOTION_DEFAULTS,
  PALETTE_SETS,
  PALETTE_SLOTS,
  SLOT_ROLES,
  compileLook,
  lookFor,
  paletteHex,
  projectionWarning,
  readShapes,
  lookLegend,
  resolvePalette,
  tableFrame,
  TEST_DATA,
  makeTestData,
  loadSiteField,
  rasterPicture,
  rasterProps,
  eventsLayer,
  feedPreset,
  FEED_PRESETS,
  mappingHasTimes,
  guessMapping,
  readRows,
} from '@mrstudio/sdk';
import type {
  CustomLayer,
  FieldFrame,
  GeometryKind,
  LegendItem,
  LayerManifest,
  Paint,
  RecipeBlock,
  ResolvedPalette,
  Shapes,
  SiteFeed,
  SitePalette,
  TestDataDef,
} from '@mrstudio/sdk';

import { el, layerButton } from '../controls.ts';
import { dataUrl, loadData } from '../recipe-player.ts';
import type { Store } from '../store.ts';
import { icon } from './icons.ts';
import { PALETTE_THEME, paletteThemeChoice } from './palette-theme.ts';
import { buildInteractionTab } from './builder-interaction.ts';
import { buildLookTab } from './builder-look.ts';
import { buildMotionTab } from './builder-motion.ts';
import './builder.css';

/** What a builder tab needs from the layer it edits (#542). */
export interface BuilderContext {
  host: BuilderHost;
  manifest: LayerManifest;
  id: string;
  recipe: CustomLayer;
  palette: () => ResolvedPalette;
  save: () => void;
  shapes: (block: RecipeBlock) => Promise<Shapes | null>;
  rasterField: (block: RecipeBlock) => Promise<FieldFrame | null>;
  legendBox: HTMLElement;
  drawLegend: () => void;
  updateLegend: () => Promise<void>;
  show: (tab: Tab) => void;
  body: HTMLElement;
  /** Each raster look's values, low and high, for its cut sliders (#601), kept while the layer is selected. */
  rasterRanges: Map<string, [number, number]>;
}

export interface BuilderHost {
  store: Store;
  /** Sends a request to the host and shows "Saved" or the problem. */
  send(method: string, params: object): Promise<any>;
  /** Opens the Add data dialog. */
  addData(): void;
  /** Adds a layer from the catalogue to the table and selects it. */
  addLayer(use: string): Promise<void>;
  /** Holds back the reload a site change causes, so several files and a layer land as one (#308). */
  hold?(on: boolean): void;
}

// ---- Shared bits -------------------------------------------------------------------

export function button(className: string, label: string, iconName?: string): HTMLButtonElement {
  const node = el('button', className);
  node.type = 'button';
  if (iconName) node.append(icon(iconName, 14));
  node.append(el('span', undefined, label));
  return node;
}

/** A number for the author: whole above 100, one decimal below. */
export function formatValue(n: number): string {
  return Math.abs(n) >= 100 ? String(Math.round(n)) : String(Math.round(n * 10) / 10);
}

/** A round slider step for a span of values: about a hundred steps. */
export function niceStep(span: number): number {
  if (!(span > 0)) return 1;
  const raw = span / 100;
  const power = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw) ?? raw;
}

export function field(label: string, ...inputs: HTMLElement[]): HTMLElement {
  const row = el('div', 'ed-field');
  const wrap = el('div', 'lb-inputs');
  wrap.append(...inputs);
  row.append(el('span', undefined, label), wrap);
  return row;
}

export function segmented<T extends string>(options: readonly (readonly [T, string])[], value: T, onPick: (value: T) => void, label: string): HTMLElement {
  const group = el('div', 'segmented');
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-label', label);
  for (const [option, text] of options) {
    const b = el('button', undefined, text);
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(option === value));
    b.addEventListener('click', () => {
      for (const other of group.children) other.setAttribute('aria-checked', String(other === b));
      onPick(option);
    });
    group.append(b);
  }
  return group;
}

/** A slider with its value, in the unit given. */
export function slider(value: number, min: number, max: number, step: number, unit: string, onInput: (value: number) => void): HTMLElement {
  const wrap = el('div', 'lb-slider');
  const input = el('input');
  Object.assign(input, { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value) });
  const shown = el('output', undefined, `${value}${unit}`);
  input.addEventListener('input', () => {
    shown.textContent = `${input.value}${unit}`;
    onInput(Number(input.value));
  });
  wrap.append(input, shown);
  return wrap;
}

export const SHAPE_SVG: Record<string, string> = {
  circle: '<circle cx="12" cy="12" r="8"/>',
  square: '<rect x="5" y="5" width="14" height="14"/>',
  diamond: '<path d="M12 2l10 10-10 10L2 12z"/>',
  triangle: '<path d="M12 3l10 17H2z"/>',
  ring: '<circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="3.5"/>',
  icon: '<path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7L12 17.2 5.8 20.9l1.6-7L2 9.2l7.1-.6z"/>',
};
export const SHAPE_LABEL: Record<string, string> = { circle: 'Circle', square: 'Square', diamond: 'Diamond', triangle: 'Triangle', ring: 'Ring', icon: 'Pictogram' };

/** A row of small picture buttons, one of them pressed. */
export function swatches(options: { value: string; title: string; svg?: string; img?: string }[], value: string, onPick: (value: string) => void, label: string): HTMLElement {
  const row = el('div', 'lb-swatches');
  row.setAttribute('role', 'radiogroup');
  row.setAttribute('aria-label', label);
  for (const option of options) {
    const b = el('button', 'lb-swatch');
    b.type = 'button';
    b.title = option.title;
    b.setAttribute('aria-label', option.title);
    b.setAttribute('aria-pressed', String(option.value === value));
    if (option.img) {
      // A table's own pictogram (#674), as a picture: an SVG in <img> runs nothing.
      const image = el('img', 'lb-swatch-file');
      Object.assign(image, { src: option.img, alt: '', width: 18, height: 18 });
      b.append(image);
    } else b.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">${option.svg ?? ''}</svg>`;
    b.addEventListener('click', () => {
      for (const other of row.querySelectorAll('button')) other.setAttribute('aria-pressed', String(other === b));
      onPick(option.value);
    });
    row.append(b);
  }
  return row;
}

export function toggle(checked: boolean, onChange: (checked: boolean) => void, label: string): HTMLElement {
  const input = el('input');
  Object.assign(input, { type: 'checkbox', className: 'switch', checked });
  input.ariaLabel = label;
  input.addEventListener('change', () => onChange(input.checked));
  return input;
}

const RECENT_KEY = 'mrs-recent-colours';
function recentColours(): string[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]').filter((c: unknown) => typeof c === 'string').slice(0, 8);
  } catch {
    return [];
  }
}
function rememberColour(hex: string): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([hex, ...recentColours().filter((c) => c !== hex)].slice(0, 8)));
  } catch {
    // No storage: no recent colours.
  }
}

/**
 * The one colour picker (#93): the table's palette slots first, then recent colours, then
 * any colour (with the eyedropper where the browser has one), warning when a colour is too
 * dark to project. `value` is `@slot` or `#rrggbb`.
 */
export function colourPicker(value: string | null, palette: () => ResolvedPalette, onPick: (value: string | null) => void, options: { allowNone?: boolean; label?: string } = {}): HTMLElement {
  const wrap = el('div', 'lb-colour');
  const swatch = el('button', 'lb-swatch-button');
  swatch.type = 'button';
  swatch.ariaLabel = options.label ?? 'Colour';
  const chip = el('span', 'lb-chip');
  const name = el('span', 'lb-colour-name');
  swatch.append(chip, name);
  const show = (next: string | null) => {
    value = next;
    chip.classList.toggle('is-none', !next);
    chip.style.background = next ? paletteHex(next, palette()) : '';
    name.textContent = !next ? 'None' : next.startsWith('@') ? next.slice(1).replace(/^cat(\d)$/, 'Category $1').replace(/^./, (c) => c.toUpperCase()) : next;
  };
  show(value);
  const pop = el('div', 'lb-pop');
  pop.hidden = true;
  const close = () => {
    pop.hidden = true;
    document.removeEventListener('pointerdown', outside, true);
  };
  const outside = (event: Event) => {
    if (!wrap.contains(event.target as Node)) close();
  };
  const pick = (next: string | null) => {
    show(next);
    if (next && !next.startsWith('@')) rememberColour(next);
    onPick(next);
    draw();
  };
  const draw = () => {
    const resolved = palette();
    const grid = el('div', 'lb-pop-grid');
    for (const slot of PALETTE_SLOTS) {
      const b = el('button', 'lb-swatch');
      b.type = 'button';
      b.style.background = resolved.slots[slot];
      b.title = SLOT_ROLES[slot];
      b.ariaLabel = SLOT_ROLES[slot];
      b.setAttribute('aria-pressed', String(value === `@${slot}`));
      b.addEventListener('click', () => pick(`@${slot}`));
      grid.append(b);
    }
    const recent = recentColours();
    const recentRow = el('div', 'lb-pop-grid');
    for (const hex of recent) {
      const b = el('button', 'lb-swatch');
      b.type = 'button';
      b.style.background = hex;
      b.title = hex;
      b.addEventListener('click', () => pick(hex));
      recentRow.append(b);
    }
    const custom = el('div', 'lb-pop-custom');
    const native = el('input');
    Object.assign(native, { type: 'color', value: value ? paletteHex(value, resolved) : '#ffffff' });
    native.ariaLabel = 'Any colour';
    const hex = el('input');
    Object.assign(hex, { type: 'text', value: value && !value.startsWith('@') ? value : '', placeholder: '#rrggbb', maxLength: 7 });
    hex.ariaLabel = 'Hex colour';
    native.addEventListener('input', () => {
      hex.value = native.value;
      pick(native.value);
    });
    hex.addEventListener('change', () => /^#[0-9a-f]{6}$/i.test(hex.value.trim()) && pick(hex.value.trim().toLowerCase()));
    custom.append(native, hex);
    const dropper = (window as { EyeDropper?: new () => { open(): Promise<{ sRGBHex: string }> } }).EyeDropper;
    if (dropper) {
      const b = button('lb-small', 'Pick from screen', 'eyedropper');
      b.addEventListener('click', () => void new dropper().open().then((r) => pick(r.sRGBHex)).catch(() => {}));
      custom.append(b);
    }
    const warning = value ? projectionWarning(paletteHex(value, resolved)) : null;
    const nodes: HTMLElement[] = [el('h4', undefined, 'Table palette'), grid];
    if (recent.length) nodes.push(el('h4', undefined, 'Recent'), recentRow);
    nodes.push(el('h4', undefined, 'Any colour'), custom);
    if (options.allowNone) {
      const none = button('lb-small', 'No colour');
      none.addEventListener('click', () => pick(null));
      nodes.push(none);
    }
    if (warning) nodes.push(el('p', 'lb-warning', warning));
    pop.replaceChildren(...nodes);
  };
  swatch.addEventListener('click', () => {
    if (!pop.hidden) return close();
    draw();
    pop.hidden = false;
    document.addEventListener('pointerdown', outside, true);
  });
  wrap.append(swatch, pop);
  return wrap;
}

export const round3 = (n: number): number => Number(n.toPrecision(3));

/** A column name as words: `green_share` reads "Green share". */
export const tidy = (name: string): string => name.replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());

// ---- Data -----------------------------------------------------------------------

/** The datasets of the site a custom layer can draw: vector files, by name. */
export function vectorDatasets(store: Store): { name: string; path: string }[] {
  return Object.entries(store.state.site.data ?? {})
    .filter(([, path]) => /\.(geo)?json$|\.csv$/i.test(path))
    .map(([name, path]) => ({ name, path }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The table's rasters of values (#601): GeoTIFF datasets other than the scene's ground and water. */
export function rasterDatasets(store: Store): { name: string; path: string }[] {
  return Object.entries(store.state.site.data ?? {})
    .filter(([name, path]) => /\.tiff?$/i.test(path) && name !== 'terrain' && name !== 'water')
    .map(([name, path]) => ({ name, path }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** A raster dataset on the table's grid, read once per page from the host. */
const fieldCache = new Map<string, Promise<FieldFrame | null>>();
export function rasterOf(store: Store, name: string): Promise<FieldFrame | null> {
  const key = `${name}|${store.state.site.data?.[name] ?? ''}`;
  let found = fieldCache.get(key);
  if (!found) {
    found = loadSiteField(store.state.site, name).catch(() => null);
    fieldCache.set(key, found);
  }
  return found;
}

const shapeCache = new Map<string, Promise<Shapes>>();
function shapesOf(store: Store, url: string): Promise<Shapes> {
  let shapes = shapeCache.get(url);
  if (!shapes) {
    shapes = loadData(url).then((collection) => readShapes(collection, tableFrame(store.state.site)));
    shapes.catch(() => shapeCache.delete(url));
    shapeCache.set(url, shapes);
  }
  return shapes;
}

/** A dataset's shapes in table metres, read once per page; null when it has none or cannot be read. */
export function datasetShapes(store: Store, name: string): Promise<Shapes | null> {
  const path = vectorDatasets(store).find((d) => d.name === name)?.path;
  if (!path) return Promise.resolve(null);
  return shapesOf(store, `/site/${path}`).then(
    (shapes) => (shapes.areas.length + shapes.paths.length + shapes.spots.length > 0 ? shapes : null),
    () => null,
  );
}

export function describeShapes(shapes: Shapes): string {
  const parts: string[] = [];
  if (shapes.spots.length) parts.push(`${shapes.spots.length} point${shapes.spots.length === 1 ? '' : 's'}`);
  if (shapes.paths.length) parts.push(`${shapes.paths.length} line${shapes.paths.length === 1 ? '' : 's'}`);
  if (shapes.areas.length) parts.push(`${shapes.areas.length} area${shapes.areas.length === 1 ? '' : 's'}`);
  return parts.join(', ') || 'Nothing on this table';
}

export const KIND_ICON: Record<GeometryKind, string> = { points: 'point', lines: 'line', fill: 'polygon', raster: 'grid' };
export const KIND_LABEL: Record<GeometryKind, string> = { points: 'Points', lines: 'Lines', fill: 'Areas', raster: 'Raster' };

/** Presets per geometry (L3): starting points, not the end. */
export const PRESETS: Record<GeometryKind, { name: string; props: Record<string, unknown>; motion?: { block: string; props: Record<string, unknown> } }[]> = {
  points: [
    { name: 'Glowing points', props: { color: '@accent', radius_mm: 4, glow: 0.8, core: true, opacity: 1 } },
    { name: 'Pulse from a hub', props: { color: '@warm', radius_mm: 5, glow: 0.6, core: true, opacity: 1 }, motion: { block: 'pulse', props: { period_s: 2, size_mm: 16, rings: 2, direction: 1 } } },
    { name: 'Crowd to places', props: { color: '@warm', radius_mm: 4.5, glow: 0.7, core: true, opacity: 1 }, motion: { block: 'gravity', props: { ...MOTION_DEFAULTS.gravity } } },
    { name: 'Quiet dots', props: { color: '@neutral', radius_mm: 2.5, glow: 0, core: false, opacity: 0.8 } },
  ],
  lines: [
    { name: 'Bright route', props: { color: '@focus', width_mm: 3, glow: 0.5, casing: true, dash: 'solid' } },
    { name: 'Flow lines', props: { color: '@accent', width_mm: 2, glow: 0.4, casing: true, dash: 'solid' }, motion: { block: 'flow', props: { speed_mm: 14 } } },
    { name: 'Commuter flows', props: { color: '@cool', width_mm: 1, glow: 0.2, casing: false, dash: 'solid', opacity: 0.45 }, motion: { block: 'particles', props: { ...MOTION_DEFAULTS.particles } } },
    { name: 'Drawn in', props: { color: '@warm', width_mm: 2.5, glow: 0.3, casing: true, dash: 'solid' }, motion: { block: 'draw-in', props: { duration_s: 2.5, stagger: true } } },
    { name: 'Dashed plan', props: { color: '@cool', width_mm: 1.5, glow: 0, casing: false, dash: 'dashed', dash_mm: 5, gap_mm: 3 } },
  ],
  fill: [
    { name: 'Calm zones', props: { color: '@cool', opacity: 0.35, stroke: '@cool', stroke_mm: 0.5, edge_glow: 0, shadow_mm: 0, hatch: false } },
    { name: 'Glowing edges', props: { color: '@accent', opacity: 0.15, stroke: '@accent', stroke_mm: 0.8, edge_glow: 0.8, shadow_mm: 0, hatch: false } },
    { name: 'Lifted', props: { color: '@warm', opacity: 0.55, stroke: null, stroke_mm: 0, edge_glow: 0, shadow_mm: 3, hatch: false } },
    { name: 'Hatched', props: { color: '@warning', opacity: 0.5, stroke: '@warning', stroke_mm: 0.5, edge_glow: 0, shadow_mm: 0, hatch: true } },
  ],
  // Rasters of values (#601): a smooth ramp, bands, or a surface visitors cut away.
  raster: [
    { name: 'Smooth ramp', props: { color: { by: 'value', kind: 'number', ramp: 'sun', classes: 'continuous' }, opacity: 0.8 } },
    { name: 'Bands', props: { color: { by: 'value', kind: 'number', ramp: 'sun', classes: 'natural', count: 5 }, opacity: 0.8 } },
    { name: 'Dig away', props: { color: { by: 'value', kind: 'number', ramp: 'sun', classes: 'continuous' }, opacity: 0.9, hide_below: 0, edge_glow: 0.8, edge_color: '@focus' } },
  ],
};

/** An id for a new custom layer from its name, free in the catalogue. */
export function freeId(store: Store, name: string): string {
  const base = (name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'custom').slice(0, 32);
  const taken = (id: string) => store.manifests.some((m) => m.id === id) || id in store.state.layers;
  for (let n = 1; ; n++) {
    const id = n === 1 ? base : `${base}-${n}`;
    if (!taken(id)) return id;
  }
}

/** The recipe a dataset starts with: its main geometry gets that geometry's first preset (D2). */
export function startingRecipe(name: string, dataset: string, kind: GeometryKind): CustomLayer {
  const preset = PRESETS[kind][0]!;
  return {
    name,
    icon: kind === 'lines' ? 'route' : kind === 'points' ? 'point' : kind === 'raster' ? 'grid' : 'polygon',
    category: 'analysis',
    enter: 'fade',
    data: [{ id: 'data', dataset }],
    look: [{ id: 'look', block: kind, data: 'data', props: { ...LOOK_DEFAULTS[kind], ...preset.props } }],
  };
}

/**
 * A layer for a dataset just brought in, coloured as the author chose in the import (#94):
 * the starting recipe for its geometry with that paint, saved and put on the table.
 */
export async function layerFromImport(host: BuilderHost, layer: { dataset: string; kind: GeometryKind; paint: Paint }): Promise<void> {
  const title = layer.dataset.replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
  const id = freeId(host.store, title);
  const recipe = startingRecipe(title, layer.dataset, layer.kind);
  recipe.look![0]!.props = { ...recipe.look![0]!.props, color: layer.paint };
  if (await host.send('custom.save', { id, recipe })) await host.addLayer(`custom:${id}`);
}

/**
 * A custom layer of one of the table's datasets, started with the look that fits its geometry,
 * saved, put on the table and opened in the builder. `kind` is read from the data when not given.
 */
export async function customFromDataset(host: BuilderHost, name: string, kind?: GeometryKind): Promise<void> {
  if (!kind && rasterDatasets(host.store).some((d) => d.name === name)) kind = 'raster';
  if (!kind) {
    const path = vectorDatasets(host.store).find((d) => d.name === name)?.path;
    kind = path ? await shapesOf(host.store, `/site/${path}`).then(lookFor, () => 'points' as const) : 'points';
  }
  const title = name.replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
  const id = freeId(host.store, title);
  const saved = await host.send('custom.save', { id, recipe: startingRecipe(title, name, kind) });
  if (saved) await host.addLayer(`custom:${id}`);
}

/**
 * Whether a feed is one of things that happen at times (#842): a ready-made events feed, or one
 * whose mapping (saved, else guessed from its kept copy) has a start, dates or a repeat rule.
 */
async function feedHasTimes(name: string, feed: SiteFeed): Promise<boolean> {
  if (feedPreset(feed.preset)) return true;
  if (feed.mapping) return mappingHasTimes(feed.mapping);
  try {
    const response = await fetch(`/api/feeds/${encodeURIComponent(name)}`, { cache: 'no-store' });
    if (!response.ok) return false;
    const read = readRows(await response.text(), { list: feed.list, contentType: response.headers.get('content-type') ?? undefined });
    return mappingHasTimes(guessMapping(read.rows));
  } catch {
    return false;
  }
}

/**
 * A layer of a feed (#833, #842). A feed of things at times gets the ready-made Events layer, with
 * the effect each group of a preset gets (Göteborg & Co); any other feed starts like a file of
 * points, styled on the right as usual.
 */
export async function customFromFeed(host: BuilderHost, name: string, feed: SiteFeed): Promise<void> {
  if (!(await feedHasTimes(name, feed))) return customFromDataset(host, name, 'points');
  const preset = feedPreset(feed.preset);
  const title = feed.name ?? name.replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
  const id = freeId(host.store, title);
  const saved = await host.send('custom.save', { id, recipe: eventsLayer(name, title, preset?.effects ?? {}) });
  if (saved) await host.addLayer(`custom:${id}`);
}

/**
 * A ready-made feed's layer in one step (#840): the table's feed from that preset if it has one,
 * else the feed is added (as Add data, From a web address would) and fetched, then its Events
 * layer is made. No visit to Sources: a ready-made source works without adding it (#838).
 */
export async function customFromPreset(host: BuilderHost, presetId: string): Promise<void> {
  const preset = feedPreset(presetId);
  if (!preset) return;
  const feeds = host.store.state.site.feeds ?? {};
  const had = Object.entries(feeds).find(([, f]) => f.preset === preset.id);
  if (had) return customFromFeed(host, had[0], had[1]);
  let name = preset.dataset;
  for (let n = 2; name in feeds || (host.store.state.site.data ?? {})[name] !== undefined; n++) name = `${preset.dataset}-${n}`;
  const feed: SiteFeed = { ...structuredClone(preset.feed), source: preset.source.id };
  if ((await host.send('feed.set', { name, feed })) === null) return;
  host.store.state.site.feeds = { ...(host.store.state.site.feeds ?? {}), [name]: feed };
  const refresh = () => fetch(`/api/feeds/${encodeURIComponent(name)}/refresh`, { method: 'POST' });
  try {
    await refresh();
    // Its fields matched once from the first answer and saved, as Add data does (#921): the
    // host then keeps only the fields the table reads.
    const response = await fetch(`/api/feeds/${encodeURIComponent(name)}`, { cache: 'no-store' });
    if (response.ok) {
      const read = readRows(await response.text(), { list: feed.list, contentType: response.headers.get('content-type') ?? undefined });
      if (read.rows.length && (await host.send('feed.set', { name, feed: { ...feed, mapping: guessMapping(read.rows) } })) !== null) {
        feed.mapping = guessMapping(read.rows);
        host.store.state.site.feeds = { ...(host.store.state.site.feeds ?? {}), [name]: feed };
        await refresh();
      }
    }
  } catch {
    /* the host fetches it on its own within a minute, and the table matches its fields itself */
  }
  await customFromFeed(host, name, feed);
}

/**
 * New custom layer: pick what it shows from the table's data, and it is made, put on
 * the table and opened in the builder. The New layer gallery (#59) opens the same dialog
 * from its Custom card.
 */
export function newCustomLayer(host: BuilderHost, shell: HTMLElement): void {
  const dialog = el('dialog', 'im-dialog lb-new');
  dialog.ariaLabel = 'New custom layer';
  const head = el('header', 'im-dialog-head');
  const close = el('button', 'ed-icon-button', '×');
  close.type = 'button';
  close.ariaLabel = 'Close';
  close.addEventListener('click', () => dialog.close());
  head.append(el('h2', undefined, 'New custom layer'), close);
  const list = el('div', 'lb-data-list');
  const datasets = vectorDatasets(host.store);
  for (const { name, path } of datasets) {
    const card = el('button', 'lb-data-card');
    card.type = 'button';
    const badge = el('span', 'lb-data-icon');
    badge.append(icon('layers', 20));
    const text = el('span', 'lb-data-text');
    const detail = el('span', 'lb-data-detail', 'Reading…');
    text.append(el('strong', undefined, name), detail);
    card.append(badge, text);
    card.disabled = true;
    let kind: GeometryKind = 'points';
    void shapesOf(host.store, `/site/${path}`).then(
      (shapes) => {
        kind = lookFor(shapes);
        badge.replaceChildren(icon(KIND_ICON[kind], 20));
        detail.textContent = describeShapes(shapes);
        card.disabled = shapes.areas.length + shapes.paths.length + shapes.spots.length === 0;
      },
      () => (detail.textContent = 'Could not be read'),
    );
    card.addEventListener('click', async () => {
      dialog.close();
      await customFromDataset(host, name, kind);
    });
    list.append(card);
  }
  // Rasters of values (#601): coloured by value, and a slider can cut them away.
  for (const { name } of rasterDatasets(host.store)) {
    const card = el('button', 'lb-data-card');
    card.type = 'button';
    const badge = el('span', 'lb-data-icon');
    badge.append(icon('grid', 20));
    const text = el('span', 'lb-data-text');
    const detail = el('span', 'lb-data-detail', 'A raster of values');
    text.append(el('strong', undefined, name), detail);
    card.append(badge, text);
    void rasterOf(host.store, name).then((field) => {
      if (field) detail.textContent = `A raster of values, ${formatValue(field.min)} to ${formatValue(field.max)}`;
    });
    card.addEventListener('click', async () => {
      dialog.close();
      await customFromDataset(host, name, 'raster');
    });
    list.append(card);
  }
  // Data feeds (#820, #833, #842): the table's feeds, then ready-made ones it has not added yet (#840),
  // which add their feed and layer in one click.
  const feedList = el('div', 'lb-data-list');
  const feedCard = (title: string, detail: string, make: () => Promise<void>) => {
    const card = el('button', 'lb-data-card');
    card.type = 'button';
    const badge = el('span', 'lb-data-icon');
    badge.append(icon('globe', 20));
    const text = el('span', 'lb-data-text');
    text.append(el('strong', undefined, title), el('span', 'lb-data-detail', detail));
    card.append(badge, text);
    card.addEventListener('click', async () => {
      dialog.close();
      await make();
    });
    feedList.append(card);
  };
  const tableFeeds = Object.entries(host.store.state.site.feeds ?? {});
  for (const [name, feed] of tableFeeds) {
    const timed = feedPreset(feed.preset) !== undefined || mappingHasTimes(feed.mapping) || !feed.mapping;
    feedCard(feed.name ?? name, timed ? 'Data feed: dots by group that show while each is on, with an effect per group' : 'Data feed: its points, styled like a file of points', () => customFromFeed(host, name, feed));
  }
  for (const preset of FEED_PRESETS.filter((p) => !tableFeeds.some(([, f]) => f.preset === p.id))) {
    feedCard(preset.name, `Ready-made: adds the feed and a layer of what is on, with an effect per kind. ${preset.purpose}`, () => customFromPreset(host, preset.id));
  }
  const more = button('action', 'Bring in a file…', 'plus');
  more.addEventListener('click', () => {
    dialog.close();
    host.addData();
  });
  // Test data (#308): random points, places, lines or areas on this table, to try looks and motions on.
  const tests = el('div', 'lb-data-list lb-test-list');
  const status = el('p', 'lb-hint');
  const cards: HTMLButtonElement[] = [];
  for (const def of TEST_DATA) {
    const card = el('button', 'lb-data-card');
    card.type = 'button';
    const badge = el('span', 'lb-data-icon is-test');
    badge.append(icon(KIND_ICON[def.geometry], 20));
    const text = el('span', 'lb-data-text');
    text.append(el('strong', undefined, def.label), el('span', 'lb-data-detail', def.about));
    card.append(badge, text);
    card.addEventListener('click', async () => {
      for (const c of cards) c.disabled = true;
      status.textContent = `Making ${def.label.toLowerCase()}…`;
      const made = await addTestData(host, def).catch((error: Error) => error.message);
      if (made === true) return dialog.close();
      status.textContent = made;
      for (const c of cards) c.disabled = false;
    });
    cards.push(card);
    tests.append(card);
  }
  dialog.append(
    head,
    el('p', 'wz-lead', 'Choose what the layer shows. It starts with a look that fits the data, and you style it on the right while the map shows it live.'),
    datasets.length || rasterDatasets(host.store).length ? list : el('p', 'ed-empty', 'This table has no points, lines or areas of its own yet.'),
    more,
    ...(feedList.childElementCount ? [el('h3', 'lb-new-sub', 'From a data feed'), feedList] : []),
    el('h3', 'lb-new-sub', 'Or try it with test data'),
    el('p', 'lb-hint lb-new-hint', 'Made up on the spot, spread over this table, with columns to colour, size and animate by. Each becomes a dataset of the table, so you can remove it later.'),
    tests,
    status,
  );
  dialog.addEventListener('close', () => dialog.remove());
  shell.append(dialog);
  dialog.showModal();
}

/** A dataset name not yet used on this table: `test-points`, then `test-points-2`… */
function freeDataset(store: Store, base: string, suffixes: readonly string[]): string {
  const data = store.state.site.data ?? {};
  for (let n = 1; ; n++) {
    const name = n === 1 ? base : `${base}-${n}`;
    if (suffixes.every((s) => !(`${name}${s}` in data))) return name;
  }
}

/** The look each kind of test data starts with: coloured by one of its columns, places already moving. */
function testRecipe(def: TestDataDef, dataset: string): CustomLayer {
  const recipe = startingRecipe(def.label, dataset, def.geometry);
  const look = recipe.look![0]!;
  const props = look.props!;
  if (def.kind === 'points') Object.assign(props, { color: { by: 'kind', kind: 'category' }, radius_mm: { by: 'value', range: [2, 6] } });
  if (def.kind === 'lines') Object.assign(props, { color: { by: 'kind', kind: 'category' } });
  if (def.kind === 'areas') Object.assign(props, { color: { by: 'population', kind: 'number' }, opacity: 0.55 });
  if (def.kind === 'places') {
    Object.assign(props, { color: { by: 'category', kind: 'category' }, radius_mm: { by: 'weight', range: [3, 6] } });
    recipe.motion = [{
      id: `${look.id}-place`,
      block: 'place',
      on: look.id,
      props: { motion: 'orbiters', activity: `${dataset}-activity`, flows: `${dataset}-flows`, links: `${dataset}-links`, colours: 'category' },
    }];
  }
  // Phase 1.1 (#983): a field with its cut-off slider, sources with their wedges and rings stopped by buildings, people walking.
  if (def.kind === 'field') {
    Object.assign(props, { color: { by: 'value', kind: 'number', ramp: 'sun', classes: 'continuous' }, opacity: 0.8, hide_below: 45, edge_glow: 0.7, unit: 'dB' });
    recipe.controls = [{ id: 'quiet', type: 'range', label: 'Hide below', min: 30, max: 90, step: 1, default: 45, unit: 'dB', bind: `look.${look.id}.hide_below`, tier: 'primary' }];
  }
  if (def.kind === 'sources') {
    Object.assign(props, { color: { by: 'kind', kind: 'category' }, radius_mm: 3.5, glow: 0.7, direction: 'bearing', direction_width: 'width_deg', direction_reach_m: 'reach_m' });
    recipe.motion = [{ id: `${look.id}-pulse`, block: 'pulse', on: look.id, props: { period_s: 2.2, size_mm: 30, rings: 3, direction: 1, blocked: true, leak: 0.12 } }];
  }
  if (def.kind === 'walkers') {
    Object.assign(props, { color: { by: 'person', kind: 'category' }, radius_mm: 2.5, glow: 0.8 });
    recipe.motion = [{ id: `${look.id}-timeline`, block: 'timeline', on: look.id, props: { column: 't', duration_s: 40, hold_s: 2, keep: false, window: 0.03 } }];
  }
  if (def.kind === 'network') {
    Object.assign(props, { color: { by: 'kind', kind: 'category' }, radius_mm: 5, glow: 0.4 });
    recipe.motion = [{
      id: `${look.id}-network`,
      block: 'network',
      on: look.id,
      props: { links: `${dataset}-links`, series: `${dataset}-series`, streets: 'streets' },
    }];
  }
  return recipe;
}

/**
 * Makes test data on this table (#308): its files go through the normal import, as datasets
 * of their own, then a custom layer showing them is saved and put on the table, all as one
 * change. True when done, else the problem in a sentence.
 */
export async function addTestData(host: BuilderHost, def: TestDataDef): Promise<true | string> {
  const files = makeTestData(def.kind, host.store.state.site);
  const dataset = freeDataset(host.store, def.dataset, files.map((f) => f.suffix));
  host.hold?.(true);
  try {
    for (const file of files) {
      const response = await fetch(`/api/data/import?target=${encodeURIComponent(`data:${dataset}${file.suffix}`)}`, {
        method: 'POST',
        headers: { 'X-Filename': encodeURIComponent(file.filename.replace(def.dataset, dataset)) },
        // A raster (#983) goes as its bytes.
        body: typeof file.text === 'string' ? file.text : new Blob([file.text as Uint8Array<ArrayBuffer>]),
      });
      if (response.status !== 200) {
        const report = await response.json().catch(() => null) as { summary?: string } | null;
        return `The table did not take ${file.filename}: ${report?.summary ?? response.status}.`;
      }
    }
    const id = freeId(host.store, def.label);
    if (!(await host.send('custom.save', { id, recipe: testRecipe(def, dataset) }))) return 'The layer could not be saved.';
    await host.addLayer(`custom:${id}`);
    return true;
  } finally {
    host.hold?.(false);
  }
}

/** Where a saved custom layer is used on this table: its buttons, and the slides that show it. */
export function customUses(store: Store, id: string): { id: string; name: string; slide?: string }[] {
  const uses = [];
  for (const instance of store.state.scene) {
    const state = store.state.layers[instance];
    const manifest = state && store.manifest(state.layer);
    if (!state || !manifest?.custom || state.layer !== id) continue;
    const parent = state.parent ? store.state.layers[state.parent] : undefined;
    const parentManifest = parent && store.manifest(parent.layer);
    uses.push({
      id: instance,
      name: layerButton(instance, manifest, state).name,
      slide: parent && parentManifest && state.parent ? layerButton(state.parent, parentManifest, parent).name : undefined,
    });
  }
  return uses;
}

/**
 * Delete custom layers (#154): every saved one, with where it is used. Deleting asks first, takes
 * it off the table and out of any slideshow, then deletes the saved recipe. Undo brings it back.
 */
export function deleteCustomDialog(host: BuilderHost, shell: HTMLElement, only?: string): void {
  const dialog = el('dialog', 'im-dialog lb-new lb-delete');
  dialog.ariaLabel = 'Delete custom layers';
  const head = el('header', 'im-dialog-head');
  const close = el('button', 'ed-icon-button', '×');
  close.type = 'button';
  close.ariaLabel = 'Close';
  close.addEventListener('click', () => dialog.close());
  head.append(el('h2', undefined, only ? 'Delete this custom layer' : 'Delete custom layers'), close);
  const list = el('div', 'lb-data-list');
  // Deleted here: the catalogue on this surface catches up a moment later.
  const gone = new Set<string>();
  const draw = () => {
    const saved = host.store.manifests.filter((m) => m.custom && !gone.has(m.id) && (!only || m.id === only));
    list.replaceChildren();
    if (saved.length === 0) list.append(el('p', 'ed-empty', 'This table has no custom layers.'));
    for (const manifest of saved) {
      const id = manifest.id.replace(/^custom:/, '');
      const uses = customUses(host.store, id);
      const card = el('div', 'lb-data-card lb-delete-card');
      const badge = el('span', 'lb-data-icon');
      badge.append(icon(manifest.icon ?? 'layers', 20));
      const text = el('span', 'lb-data-text');
      const where = uses.map((u) => (u.slide ? `a slide in ${u.slide}` : `the ${u.name} button`));
      text.append(
        el('strong', undefined, manifest.custom?.name ?? manifest.name),
        el('span', 'lb-data-detail', where.length ? `Used by ${where.join(', ')}` : 'Not on the table'),
      );
      const remove = button('action', 'Delete…', 'trash');
      remove.addEventListener('click', async () => {
        const also = where.length ? ` It also comes off the table: ${where.join(', ')}.` : '';
        if (!window.confirm(`Delete the custom layer "${manifest.custom?.name ?? manifest.name}"?${also} Undo brings it back.`)) return;
        remove.disabled = true;
        // Children first: a slide goes before the button it is part of would.
        for (const use of uses) await host.send('scene.remove', { layer: use.id });
        if (await host.send('custom.remove', { id })) gone.add(manifest.id);
        draw();
      });
      card.append(badge, text, remove);
      list.append(card);
    }
  };
  draw();
  dialog.append(head, el('p', 'wz-lead', 'A custom layer is saved with the table even when no button uses it. Delete the ones you no longer need.'), list);
  dialog.addEventListener('close', () => dialog.remove());
  shell.append(dialog);
  dialog.showModal();
}

// ---- The builder ------------------------------------------------------------------

export type Tab = 'data' | 'look' | 'motion' | 'interaction' | 'button';
/** The tab last open per custom layer, so a re-render keeps the author where they were; a new layer opens on Look. */
const lastTabs = new Map<string, Tab>();

/**
 * The builder for one custom layer, shown in the inspector: tabs for its data, look,
 * motion and interaction, and its button on the controller (`buttonSection`).
 */
export function builderSection(host: BuilderHost, manifest: LayerManifest, buttonSection: HTMLElement): HTMLElement {
  const id = manifest.id;
  const recipe: CustomLayer = structuredClone(manifest.custom ?? { name: manifest.name });
  recipe.look ??= [];
  recipe.motion ??= [];
  recipe.data ??= [];
  const palette = () => resolvePalette(host.store.state.site.palette);

  // Saves at most every 120 ms while a slider is dragged; the table restyles as each lands.
  let timer: ReturnType<typeof setTimeout> | null = null;
  let saving = false;
  let again = false;
  const save = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(flush, 120);
  };
  const flush = async () => {
    timer = null;
    if (saving) {
      again = true;
      return;
    }
    saving = true;
    await updateLegend();
    await host.send('custom.save', { id, recipe });
    saving = false;
    if (again) {
      again = false;
      void flush();
    }
  };

  const shapes = async (block: RecipeBlock): Promise<Shapes | null> => {
    const data = recipe.data!.find((d) => d.id === block.data);
    const url = data && dataUrl(data, host.store.state.site);
    return url ? shapesOf(host.store, url).catch(() => null) : null;
  };

  /** The raster a raster look draws (#601), on the table's grid. */
  const rasterField = async (block: RecipeBlock): Promise<FieldFrame | null> => {
    const data = recipe.data!.find((d) => d.id === block.data);
    return data?.dataset ? rasterOf(host.store, data.dataset) : null;
  };

  // The legend follows the looks (S2): every colour on the table has its swatch on the controller.
  const legendBox = el('div', 'lb-legend');
  const updateLegend = async () => {
    const parts: { block: RecipeBlock; rows: LegendItem[] }[] = [];
    for (const block of recipe.look!) {
      if (block.block === 'raster') {
        const field = await rasterField(block);
        if (field) parts.push({ block, rows: rasterPicture(field, rasterProps(block.props), palette()).legend.map((row) => ({ ...row, id: `${block.id}-${row.id}` })) });
        continue;
      }
      const s = await shapes(block);
      const look = s && compileLook(block, s, palette(), 1);
      if (look) parts.push({ block, rows: look.legend });
    }
    recipe.legend = lookLegend(parts).slice(0, 12);
    if (recipe.legend.length === 0) delete recipe.legend;
    drawLegend();
  };
  const drawLegend = () => {
    let group: string | undefined;
    const rows = (recipe.legend ?? []).flatMap((item) => {
      const heading = item.group && item.group !== group ? el('div', 'lb-legend-group', item.group) : null;
      group = item.group;
      const row = el('div', 'lb-legend-row');
      const sw = el('span', `lb-legend-swatch is-${item.shape ?? 'fill'}`);
      sw.style.setProperty('--c', item.color ?? '#999');
      row.append(sw, el('span', undefined, item.label));
      return heading ? [heading, row] : [row];
    });
    legendBox.replaceChildren(...(rows.length ? rows : [el('p', 'ed-empty', 'A single colour has no legend rows. Colour by a column to get one, or give the look a legend name.')]));
  };

  const section = el('section', 'ed-section lb');
  const tabs = el('div', 'lb-tabs');
  tabs.setAttribute('role', 'tablist');
  const body = el('div', 'lb-body');
  const TABS: [Tab, string, string][] = [
    ['data', 'Data', 'layers'],
    ['look', 'Look', 'brush'],
    ['motion', 'Motion', 'sparkle'],
    ['interaction', 'Interaction', 'pointer'],
    ['button', 'Button', 'tv'],
  ];
  const show = (tab: Tab) => {
    lastTabs.set(id, tab);
    for (const b of tabs.children) b.setAttribute('aria-selected', String((b as HTMLElement).dataset.tab === tab));
    body.replaceChildren(...(tab === 'data' ? dataTab() : tab === 'look' ? lookTab() : tab === 'motion' ? motionTab() : tab === 'interaction' ? interactionTab() : [buttonSection]));
  };
  for (const [tab, label, iconName] of TABS) {
    const b = button('lb-tab', label, iconName);
    b.dataset.tab = tab;
    b.setAttribute('role', 'tab');
    b.addEventListener('click', () => show(tab));
    tabs.append(b);
  }

  // -- Data
  const dataTab = (): HTMLElement[] => {
    const nodes: HTMLElement[] = [el('p', 'lb-lead', 'What this layer shows. Each dataset gets its own look.')];
    const datasets = vectorDatasets(host.store);
    const rasters = rasterDatasets(host.store);
    for (const data of recipe.data!) {
      const select = el('select');
      // A look draws one kind of data: a raster's entry offers the rasters, any other the vector datasets.
      const isRaster = rasters.some((r) => r.name === data.dataset);
      for (const { name } of isRaster ? rasters : datasets) select.append(Object.assign(el('option'), { value: name, textContent: name, selected: name === data.dataset }));
      if (data.path) select.append(Object.assign(el('option'), { value: '', textContent: data.path, selected: true }));
      const detail = el('span', 'lb-detail');
      const describe = () => {
        if (rasters.some((r) => r.name === data.dataset)) {
          void rasterOf(host.store, data.dataset!).then((f) => (detail.textContent = f ? `A raster of values, ${formatValue(f.min)} to ${formatValue(f.max)}` : 'Could not be read'));
          return;
        }
        const url = dataUrl(data, host.store.state.site);
        if (url) void shapesOf(host.store, url).then((s) => (detail.textContent = describeShapes(s)), () => (detail.textContent = 'Could not be read'));
      };
      describe();
      select.addEventListener('change', () => {
        if (!select.value) return;
        data.dataset = select.value;
        delete data.path;
        describe();
        save();
      });
      nodes.push(field('Dataset', select, detail));
    }
    const add = button('action', 'Show another dataset', 'plus');
    add.disabled = datasets.length === 0;
    add.addEventListener('click', async () => {
      const used = new Set(recipe.data!.map((d) => d.dataset));
      const next = datasets.find((d) => !used.has(d.name)) ?? datasets[0]!;
      let n = recipe.data!.length + 1;
      while (recipe.data!.some((d) => d.id === `data-${n}`)) n++;
      const dataId = `data-${n}`;
      recipe.data!.push({ id: dataId, dataset: next.name });
      const kind = lookFor(await shapesOf(host.store, `/site/${next.path}`).catch(() => ({ areas: [], paths: [], spots: [] }) as Shapes));
      recipe.look!.push({ id: `look-${n}`, block: kind, data: dataId, props: { ...LOOK_DEFAULTS[kind], ...PRESETS[kind][0]!.props } });
      save();
      show('data');
    });
    const bring = button('action', 'Bring in a file…');
    bring.addEventListener('click', () => host.addData());
    const enter = segmented([['fade', 'Fade in'], ['cut', 'Appear']] as const, recipe.enter === 'cut' ? 'cut' : 'fade', (value) => {
      recipe.enter = value;
      save();
    }, 'How it comes on');
    nodes.push(el('div', 'lb-actions'));
    nodes[nodes.length - 1]!.append(add, bring);
    nodes.push(el('h4', undefined, 'Coming onto the table'), field('Enter', enter));
    return nodes;
  };

  // The tabs live in builder-look.ts, builder-motion.ts and builder-interaction.ts (#542).
  const rasterRanges = new Map<string, [number, number]>();
  const context = (): BuilderContext => ({ host, manifest, id, recipe, palette, save, shapes, rasterField, legendBox, drawLegend, updateLegend, show, body, rasterRanges });
  const lookTab = () => buildLookTab(context());
  const motionTab = () => buildMotionTab(context());
  const interactionTab = () => buildInteractionTab(context());

  section.append(tabs, body);
  show(lastTabs.get(id) ?? 'look');
  return section;
}

// ---- The palette ----------------------------------------------------------------------

/** The table's palette (#93): pick a set, then change any slot. Every layer that uses slots recolours at once. */
export function paletteDialog(host: BuilderHost, shell: HTMLElement): void {
  const dialog = setting('table.palette', 'dialog:palette', el('dialog', 'im-dialog lb-palette'));
  dialog.ariaLabel = 'Palette';
  const head = el('header', 'im-dialog-head');
  const close = el('button', 'ed-icon-button', '×');
  close.type = 'button';
  close.ariaLabel = 'Close';
  close.addEventListener('click', () => dialog.close());
  head.append(el('h2', undefined, 'Table palette'), close);
  let palette: SitePalette = structuredClone(host.store.state.site.palette ?? {}) ?? {};
  let timer: ReturnType<typeof setTimeout> | null = null;
  const save = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      const empty = !palette.set && Object.keys(palette.slots ?? {}).length === 0;
      void host.send('palette.set', { palette: empty ? null : palette }).then(() => {
        // A controller in the table palette's theme follows it (#93).
        if (host.store.state.site.tv?.theme_name === PALETTE_THEME) void host.send('site.tv', paletteThemeChoice(empty ? null : palette));
      });
    }, 120);
  };
  const content = el('div', 'lb-palette-body');
  const draw = () => {
    const resolved = resolvePalette(palette);
    const sets = el('div', 'lb-sets');
    for (const set of PALETTE_SETS) {
      const card = el('button', 'lb-set');
      card.type = 'button';
      card.setAttribute('aria-pressed', String(resolved.set.id === set.id));
      const strip = el('span', 'lb-set-strip');
      for (const slot of ['accent', 'warm', 'cool', 'green', 'cat3', 'cat6'] as const) {
        const s = el('span');
        s.style.background = set.slots[slot];
        strip.append(s);
      }
      card.append(strip, el('strong', undefined, set.name), el('span', undefined, set.description));
      card.addEventListener('click', () => {
        palette = { set: set.id };
        save();
        draw();
      });
      sets.append(card);
    }
    const slots = el('div', 'lb-slots');
    for (const slot of PALETTE_SLOTS) {
      const row = el('div', 'lb-slot');
      const changed = Boolean(palette.slots?.[slot]);
      const picker = el('input');
      Object.assign(picker, { type: 'color', value: resolved.slots[slot] });
      picker.ariaLabel = SLOT_ROLES[slot];
      const warn = el('span', 'lb-slot-warning');
      const setWarning = (hex: string) => {
        const w = projectionWarning(hex);
        warn.textContent = w ? '!' : '';
        warn.title = w ?? '';
      };
      setWarning(resolved.slots[slot]);
      picker.addEventListener('input', () => {
        palette.slots = { ...(palette.slots ?? {}), [slot]: picker.value };
        setWarning(picker.value);
        reset.hidden = false;
        save();
      });
      const reset = button('lb-small', 'Reset');
      reset.hidden = !changed;
      reset.addEventListener('click', () => {
        const next = { ...(palette.slots ?? {}) };
        delete next[slot];
        palette.slots = next;
        save();
        draw();
      });
      row.append(picker, el('span', 'lb-slot-name', SLOT_ROLES[slot]), warn, reset);
      slots.append(row);
    }
    const ramps = el('div', 'lb-ramp-list');
    for (const [name, colours] of Object.entries(resolved.ramps)) {
      const r = el('div', 'lb-ramp is-wide');
      r.style.background = `linear-gradient(to right, ${colours.join(', ')})`;
      r.title = name;
      ramps.append(r, el('span', 'lb-ramp-name', name));
    }
    // The controller in the same colours (#93): its theme follows the palette from now on.
    const follow = el('label', 'lb-fact lb-follow');
    const following = host.store.state.site.tv?.theme_name === PALETTE_THEME;
    follow.append(
      toggle(following, (on) => {
        const empty = !palette.set && Object.keys(palette.slots ?? {}).length === 0;
        void host.send('site.tv', on ? paletteThemeChoice(empty ? null : palette) : { tv: { theme: null, theme_name: null } });
      }, 'The controller in these colours too'),
      el('span', undefined, 'The controller in these colours too'),
    );
    content.replaceChildren(el('h4', undefined, 'Start from'), sets, el('h4', undefined, 'Colours'), slots, el('h4', undefined, 'Ramps'), ramps, el('h4', undefined, 'Controller'), follow);
  };
  draw();
  dialog.append(head, el('p', 'wz-lead', 'Layers use these colours by name, so changing one here recolours every custom layer and its legend at once. Colours marked ! are too dark to read on the projected table.'), content);
  dialog.addEventListener('close', () => dialog.remove());
  shell.append(dialog);
  dialog.showModal();
}
