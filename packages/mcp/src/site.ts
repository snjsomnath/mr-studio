// Reading, checking and editing a site package (docs/contracts/site.md).
// The checks mirror mrs-site and the host's control validation so an LLM gets every problem
// at once, in words, before the app sees the file. `mrstudio validate` stays the authority
// and is run as well when the CLI can be found.

import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { delimiter, dirname, isAbsolute, join, relative, resolve } from 'node:path';

import { readLayerDir, type Catalog, type LayerEntry } from './core.ts';
import { checkSiteShape } from './schema.ts';
import type { LayerItem, LayerRef, SiteJson } from './site-types.ts';
import { checkRecipe, checkRecipeData, checkIcon } from './recipe.ts';
import { KIND_LAYERS, readiness, type ReadyCheck } from '../../sdk/src/readiness.ts';
import type { Control, CustomLayer as SdkCustomLayer, LayerCategory } from '../../sdk/src/types.ts';

export const SITE_FORMAT = 3;

export interface Issue {
  level: 'error' | 'warning' | 'note';
  path: string;
  message: string;
}

export type SiteManifest = SiteJson;
/** A layer or an item of the scene: what moves between the two levels. */
export type SceneEntry = LayerRef & Pick<LayerItem, 'stack'>;

/** What `use` starts with for a custom layer saved in the site. */
export const CUSTOM_PREFIX = 'custom:';

/** A site's custom layers as layer entries, so they are offered and checked like any layer. */
export function customLayers(manifest: SiteManifest | null | undefined): LayerEntry[] {
  const custom = manifest?.custom;
  if (!custom || typeof custom !== 'object') return [];
  return Object.entries(custom).map(([id, recipe]) => ({
    id,
    origin: 'custom' as const,
    use: `${CUSTOM_PREFIX}${id}`,
    // The SDK's CustomLayer is site.json's with undefined where site.json allows null.
    manifest: { api: 1, id, name: recipe?.name ?? id, description: recipe?.description ?? '', icon: recipe?.icon ?? undefined, category: (recipe?.category ?? 'analysis') as LayerCategory, controls: (recipe?.controls ?? []) as Control[], custom: recipe as unknown as SdkCustomLayer },
  }));
}

function siteOrNull(dir: string | null): SiteManifest | null {
  if (!dir) return null;
  try {
    return readSite(dir);
  } catch {
    return null;
  }
}

/** The id an entry gets when none is given: the layer's own, then `-2`, `-3`… past ids already used. */
export function freeId(manifest: SiteManifest, use: string): string {
  const base = (use.startsWith(CUSTOM_PREFIX) ? use.slice(CUSTOM_PREFIX.length) : use).replace(/\/+$/, '').split('/').pop() || 'layer';
  const used = new Set(instanceIds(manifest));
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) if (!used.has(`${base}-${n}`)) return `${base}-${n}`;
}

/** Every instance id in the scene, layers and their items. */
export function instanceIds(manifest: SiteManifest): string[] {
  const layers: SceneEntry[] = Array.isArray(manifest.layers) ? manifest.layers : [];
  return layers.flatMap((l) => [l?.id, ...(Array.isArray(l?.items) ? l.items.map((i) => i?.id) : [])]).filter((id): id is string => typeof id === 'string');
}

export function sitePath(dir: string): string {
  return join(dir, 'site.json');
}

/**
 * site.json as this server last read it, by folder (#515). The app saves the same file, so a
 * write first checks that the file is still what the change was worked out from.
 */
const lastRead = new Map<string, string>();

/** Replaces a file in one step: written beside it, then renamed over it, so the app never reads half of it. */
function replaceFile(path: string, text: string): void {
  const temporary = `${path}.${process.pid}-mcp.tmp`;
  try {
    writeFileSync(temporary, text);
    renameSync(temporary, path);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

export function readSite(dir: string): SiteManifest {
  const path = sitePath(dir);
  if (!existsSync(path)) throw new Error(`No site.json in ${dir}`);
  const text = readFileSync(path, 'utf8');
  lastRead.set(resolve(dir), text);
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`site.json is not valid JSON: ${(error as Error).message}`);
  }
}

/**
 * Writes site.json. With `summary`, a note goes next to it first so the app's revision
 * history (#72) says the MCP server made the change and what it was; the app's undo can
 * then take it back like any edit made in the editor.
 */
export function writeSite(dir: string, manifest: SiteManifest, summary?: string): void {
  // The app, or someone in a text editor, saved the table since it was read: writing now would
  // undo their change without a word. Nothing is written, and the change is made again on what is there.
  const read = lastRead.get(resolve(dir));
  if (read !== undefined && existsSync(sitePath(dir)) && readFileSync(sitePath(dir), 'utf8') !== read) {
    lastRead.delete(resolve(dir));
    throw new Error('site.json was changed by MR Studio or someone else while this change was being worked out, so nothing was written. Read the table again and make the change again.');
  }
  if (summary) {
    try {
      mkdirSync(join(dir, '.mrstudio'), { recursive: true });
      const note = { by: 'mcp', summary: summary.slice(0, 120), at: Math.floor(Date.now() / 1000) };
      writeFileSync(join(dir, '.mrstudio', 'next-change.json'), JSON.stringify(note) + '\n');
    } catch {
      // The history then calls it a change made outside MR Studio.
    }
  }
  const text = JSON.stringify(manifest, null, 2) + '\n';
  replaceFile(sitePath(dir), text);
  lastRead.set(resolve(dir), text);
}

/**
 * AutoSave off in the editor (#931): `.mrstudio/autosave.json` holds the table as it was last
 * saved. A change written here still shows on the table at once, but stays Not saved until
 * someone presses Save in the editor, and its Discard takes the change back.
 */
export function autosaveOff(dir: string): boolean {
  return existsSync(join(dir, '.mrstudio', 'autosave.json'));
}

/** Said after a change when AutoSave is off, so the person knows to press Save; else ''. */
export function autosaveNote(dir: string): string {
  return autosaveOff(dir) ? ' AutoSave is off for this table in the editor: the change shows on the table now but stays Not saved until someone presses Save there, and Discard would take it back.' : '';
}

/** One kept version of site.json, as the app's revision history (#72) stores it. */
export interface SiteVersion {
  rev: number;
  at: number;
  by: string;
  summary: string;
  keys: string[];
}

/** The versions of site.json the app keeps on this computer (#395), newest first; empty when it keeps none. */
export function listVersions(dir: string): SiteVersion[] {
  const store = join(dir, '.mrstudio', 'history');
  let files: string[];
  try {
    files = readdirSync(store).filter((f) => /^r\d+\.json$/.test(f));
  } catch {
    return [];
  }
  const versions: SiteVersion[] = [];
  for (const file of files) {
    try {
      const { revision } = JSON.parse(readFileSync(join(store, file), 'utf8')) as { revision: SiteVersion };
      versions.push({ rev: revision.rev, at: revision.at, by: revision.by, summary: revision.summary, keys: revision.keys ?? [] });
    } catch {
      // A file being written: left out.
    }
  }
  return versions.sort((a, b) => b.rev - a.rev);
}

/**
 * Puts back a kept version of site.json (#395). The app records it as a new version on top,
 * named by the note, so nothing is lost and its undo can take the restore back.
 */
export function restoreVersion(dir: string, rev: number): SiteVersion {
  const file = join(dir, '.mrstudio', 'history', `r${String(rev).padStart(8, '0')}.json`);
  let stored: { revision: SiteVersion; text: string };
  try {
    stored = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new Error(`version ${rev} is not kept on this computer`);
  }
  JSON.parse(stored.text);
  mkdirSync(join(dir, '.mrstudio'), { recursive: true });
  const note = { by: 'mcp', summary: `Went back to: ${stored.revision.summary}`.slice(0, 120), at: Math.floor(Date.now() / 1000) };
  writeFileSync(join(dir, '.mrstudio', 'next-change.json'), JSON.stringify(note) + '\n');
  replaceFile(sitePath(dir), stored.text);
  lastRead.set(resolve(dir), stored.text);
  return stored.revision;
}

/** True when `path` stays inside `dir`. */
export function inside(dir: string, path: string): boolean {
  const rel = relative(resolve(dir), resolve(dir, path));
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

/** The layers a site can use: the core's and its own `layers/` packages. */
export function availableLayers(catalog: Catalog, dir: string | null): LayerEntry[] {
  const site = dir ? readLayerDir(join(dir, 'layers'), 'site') : [];
  return [...catalog.layers, ...site, ...customLayers(siteOrNull(dir))];
}

/** The layer a `use` names. A custom layer is read from `manifest` when given, else from the site's file. */
export function findLayer(catalog: Catalog, dir: string | null, use: string, manifest?: SiteManifest): LayerEntry | undefined {
  if (use.startsWith(CUSTOM_PREFIX)) return customLayers(manifest ?? siteOrNull(dir)).find((l) => l.use === use);
  if (use.startsWith('.')) {
    if (!dir) return undefined;
    const path = join(dir, use, 'layer.json');
    if (!inside(dir, use) || !existsSync(path)) return undefined;
    try {
      const manifest = JSON.parse(readFileSync(path, 'utf8'));
      return { id: String(manifest.id), origin: 'site', use, manifest };
    } catch {
      return undefined;
    }
  }
  return catalog.layers.find((l) => l.id === use);
}

// ---- Controls: the same rules as the host (crates/mrs-host/src/layers.rs) ----

export interface ValueCheck {
  ok: boolean;
  value?: unknown;
  message?: string;
}

export function checkControlValue(control: Control, value: unknown): ValueCheck {
  switch (control.type) {
    case 'range': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return { ok: false, message: 'must be a number' };
      const { min, max } = control;
      const step = Number(control.step ?? 0);
      let v = Math.min(max, Math.max(min, value));
      if (step > 0) v = Math.min(max, Math.max(min, min + Math.round((v - min) / step) * step));
      v = Math.round(v * 1e9) / 1e9;
      return v === value ? { ok: true, value: v } : { ok: true, value: v, message: `will be stored as ${v} (range ${min} to ${max}, step ${step || 'any'})` };
    }
    case 'select': {
      const options = (control.options ?? []).map((o) => (o && typeof o === 'object' && 'value' in o ? o.value : o));
      return options.some((o: unknown) => o === value)
        ? { ok: true, value }
        : { ok: false, message: `is not one of the options: ${options.map((o: unknown) => JSON.stringify(o)).join(', ')}` };
    }
    case 'toggle':
      return typeof value === 'boolean' ? { ok: true, value } : { ok: false, message: 'must be true or false' };
    case 'date': {
      const m = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
      const month = m ? Number(m[2]) : 0;
      const day = m ? Number(m[3]) : 0;
      return m && month >= 1 && month <= 12 && day >= 1 && day <= 31 ? { ok: true, value } : { ok: false, message: 'must be a YYYY-MM-DD date' };
    }
    case 'period': {
      // A year, month, day or hour (#678), kept between min and max as the host keeps it.
      const forms: Record<string, RegExp> = { year: /^\d{4}$/, month: /^\d{4}-(0[1-9]|1[0-2])$/, day: /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, hour: /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3])$/ };
      const unit = String((control as { unit?: unknown }).unit);
      const form = forms[unit];
      if (!form) return { ok: false, message: `has no unit: year, month, day or hour` };
      if (typeof value !== 'string' || !form.test(value)) return { ok: false, message: `must be a ${unit} such as ${{ year: '2024', month: '2024-03', day: '2024-03-15', hour: '2024-03-15T14' }[unit]}` };
      const { min, max } = control as { min?: string; max?: string };
      const kept = min !== undefined && value < min ? min : max !== undefined && value > max ? max : value;
      return kept === value ? { ok: true, value } : { ok: true, value: kept, message: `will be stored as ${kept} (from ${min ?? 'any'} to ${max ?? 'any'})` };
    }
    case 'color':
      return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? { ok: true, value } : { ok: false, message: 'must be a #rrggbb colour' };
    case 'text':
      return typeof value === 'string' && [...value].length <= 500 ? { ok: true, value } : { ok: false, message: 'must be text of at most 500 characters' };
    case 'action':
      return { ok: false, message: 'is an action button, it has no value' };
    default:
      // A layer.json from another version can have a kind this one does not know.
      return { ok: false, message: `has unknown control type ${JSON.stringify((control as { type?: unknown }).type)}` };
  }
}

/** Checks params against a layer's controls. Returns issues and the cleaned params. */
export function checkParams(layer: LayerEntry, params: Record<string, unknown>, path: string): { issues: Issue[]; cleaned: Record<string, unknown> } {
  const issues: Issue[] = [];
  const cleaned: Record<string, unknown> = {};
  const controls = layer.manifest.controls ?? [];
  const sets = layer.manifest.entities ?? [];
  for (const [key, value] of Object.entries(params)) {
    // Entities' own values (#279): entities[set][entity][control], each checked like a control.
    if (key === 'entities' && sets.length > 0) {
      const clean: Record<string, Record<string, Record<string, unknown>>> = {};
      const bySet = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
      if (!bySet) issues.push({ level: 'error', path: `${path}.entities`, message: 'entities must be an object of sets' });
      for (const [sid, entities] of Object.entries(bySet ?? {})) {
        const set = sets.find((s) => s.id === sid);
        if (!set) {
          issues.push({ level: 'error', path: `${path}.entities.${sid}`, message: `layer '${layer.id}' has no entity set '${sid}'. Its sets are: ${sets.map((s) => s.id).join(', ')}` });
          continue;
        }
        for (const [eid, values] of Object.entries((entities ?? {}) as Record<string, Record<string, unknown>>)) {
          for (const [cid, v] of Object.entries(values ?? {})) {
            const control = (set.controls ?? []).find((c) => c.id === cid);
            const at = `${path}.entities.${sid}.${eid}.${cid}`;
            if (!control) {
              issues.push({ level: 'error', path: at, message: `'${sid}' entities have no control '${cid}'` });
              continue;
            }
            const check = checkControlValue(control, v);
            if (!check.ok) issues.push({ level: 'error', path: at, message: `${cid} ${check.message}` });
            else ((clean[sid] ??= {})[eid] ??= {})[cid] = check.value;
          }
        }
      }
      cleaned.entities = clean;
      continue;
    }
    const control = controls.find((c) => c.id === key);
    if (!control) {
      const ids = controls.filter((c) => c.type !== 'action').map((c) => c.id);
      issues.push({ level: 'error', path: `${path}.${key}`, message: `layer '${layer.id}' has no control '${key}'. Its controls are: ${ids.join(', ') || 'none'}` });
      continue;
    }
    const check = checkControlValue(control, value);
    if (!check.ok) issues.push({ level: 'error', path: `${path}.${key}`, message: `${key} ${check.message}` });
    else {
      cleaned[key] = check.value;
      if (check.message) issues.push({ level: 'warning', path: `${path}.${key}`, message: `${key} ${check.message}` });
    }
  }
  return { issues, cleaned };
}

// ---- Whole-site validation ----

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function validateManifest(manifest: SiteManifest, dir: string | null, catalog: Catalog): Issue[] {
  const issues: Issue[] = [];
  const err = (path: string, message: string) => issues.push({ level: 'error', path, message });
  const warn = (path: string, message: string) => issues.push({ level: 'warning', path, message });
  const note = (path: string, message: string) => issues.push({ level: 'note', path, message });

  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    err('', 'site.json must be an object');
    return issues;
  }
  // The shape (every key, every type) comes from the app's own types (#537).
  const shape = catalog.siteJsonSchema ? checkSiteShape(manifest, catalog.siteJsonSchema) : [];

  if (typeof manifest.format === 'number' && manifest.format < SITE_FORMAT) err('format', `this site is in the older site format ${manifest.format}; run \`mrstudio migrate <site folder>\` (or open it once in the MR Studio app) to bring it to format ${SITE_FORMAT}, then try again`);
  else if (manifest.format !== SITE_FORMAT) err('format', `must be ${SITE_FORMAT}; this core reads site format ${SITE_FORMAT}`);
  if (typeof manifest.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(manifest.id)) err('id', 'must be lower-case letters, digits and dashes');
  if (typeof manifest.name !== 'string' || !manifest.name.trim()) err('name', 'is required');

  const o = manifest.origin;
  if (!o || !isNum(o.lon) || !isNum(o.lat) || Math.abs(o.lon) > 180 || Math.abs(o.lat) > 85) err('origin', 'needs lon (-180..180) and lat (-85..85) in WGS84, the centre of the table area');

  const e = manifest.extent;
  if (!e || !isNum(e.width_m) || !isNum(e.height_m) || e.width_m <= 0 || e.height_m <= 0) err('extent', 'needs positive width_m and height_m');
  else {
    if (e.rotation_deg !== undefined && !isNum(e.rotation_deg)) err('extent.rotation_deg', 'must be a number of degrees clockwise from north');
    if (Math.max(e.width_m, e.height_m) > 10000) warn('extent', 'is larger than 10 km; the local metric frame is accurate to a few kilometres');
  }

  if (manifest.timezone !== undefined && manifest.timezone !== null) {
    try {
      new Intl.DateTimeFormat('en', { timeZone: manifest.timezone });
    } catch {
      err('timezone', `'${manifest.timezone}' is not an IANA time zone such as Europe/Stockholm`);
    }
  } else warn('timezone', 'is missing; times will be read as UTC');

  const t = manifest.table;
  if (t !== undefined && t !== null) {
    if (!isNum(t.width_cm) || !isNum(t.height_cm) || t.width_cm <= 0 || t.height_cm <= 0) err('table', 'needs positive width_cm and height_cm');
    if (t.front != null && !['top', 'bottom', 'left', 'right'].includes(t.front)) err('table.front', "is the edge where visitors stand: 'bottom', 'top', 'left' or 'right'");
    else if (e && isNum(e.width_m) && isNum(e.height_m) && e.height_m > 0) {
      const a = e.width_m / e.height_m;
      const b = t.width_cm / t.height_cm;
      // The app refuses a site whose ground and table differ by more than 2% (mrs-site problems()).
      if (Math.abs(a / b - 1) > 0.02) err('table', `aspect ${b.toFixed(3)} does not match the extent's ${a.toFixed(3)}; the app opens a site only when they are within 2%. Change table.width_cm/height_cm or extent.width_m/height_m`);
    }
  }

  const s = manifest.scene;
  if (!s || typeof s !== 'object') err('scene', "is required, at least { \"cell_m\": 1 }");
  else {
    if (!isNum(s.cell_m) || s.cell_m <= 0) err('scene.cell_m', 'must be a positive number of metres');
    else if (e && isNum(e.width_m) && isNum(e.height_m)) {
      const cells = Math.round(e.width_m / s.cell_m) * Math.round(e.height_m / s.cell_m);
      if (cells > 64e6) err('scene.cell_m', `gives ${Math.round(cells / 1e6)} million cells, more than the app can hold; use a larger cell or show less ground`);
      else if (cells > 4_000_000) warn('scene.cell_m', `gives ${cells.toLocaleString('en')} cells; above about 4 million, kernels slow down. Use a larger cell`);
    }
    for (const key of ['buildings', 'terrain', 'trees'] as const) {
      const src = s[key];
      if (!src) continue;
      if (typeof src.path !== 'string') err(`scene.${key}.path`, 'is required');
      else if (dir) {
        if (!inside(dir, src.path)) err(`scene.${key}.path`, 'must stay inside the site folder');
        else if (!existsSync(join(dir, src.path))) err(`scene.${key}.path`, `${src.path} does not exist yet`);
      }
    }
    if (!s.buildings) note('scene.buildings', 'no buildings yet: kernels such as sunlight and wind will see a flat, empty site. Add GeoJSON footprints with a height property.');
  }

  const bg = manifest.basemap?.background;
  if (bg !== undefined && !(typeof bg === 'string' && /^#[0-9a-fA-F]{6}$/.test(bg))) err('basemap.background', 'must be a #rrggbb colour');

  const logo = manifest.branding?.logo;
  if (typeof logo === 'string' && dir) {
    if (!inside(dir, logo)) err('branding.logo', 'must be a path inside the site folder');
    else if (!existsSync(join(dir, logo))) err('branding.logo', `${logo} does not exist`);
  }

  // Layers: the scene, bottom to top. Each may hold items, and a sequence holds steps.
  const layers = manifest.layers;
  if (layers !== undefined && !Array.isArray(layers)) err('layers', 'must be a list');
  const list: LayerRef[] = Array.isArray(layers) ? layers : [];
  const seen = new Map<string, string>();
  const siteData = new Set([...Object.keys(manifest.data ?? {}), ...(['buildings', 'trees', 'terrain', 'mesh'] as const).filter((k) => manifest.scene?.[k])]);
  // Params that name a file or dataset (controls with "media"): the file must be there (#321).
  const checkMediaParams = (layer: LayerEntry, params: Record<string, unknown>, at: string) => {
    for (const control of layer.manifest.controls ?? []) {
      if (control?.type !== 'text' || !control.media) continue;
      const value = params[control.id];
      if (typeof value !== 'string' || !value) continue;
      if (control.mediaBy === 'path') {
        if (/^https?:\/\//.test(value)) continue;
        if (!dir) continue;
        if (!inside(dir, value)) err(`${at}.${control.id}`, `${value} must be a path inside the site folder`);
        else if (!existsSync(join(dir, value))) err(`${at}.${control.id}`, `${value} does not exist in the site; add the file first (data/media/ for pictures and videos, data/sounds/ for sounds)`);
      } else if (!siteData.has(value)) warn(`${at}.${control.id}`, `'${value}' is not one of the site's datasets (${[...siteData].join(', ') || 'none yet'})`);
    }
  };
  const checkInstance = (ref: SceneEntry, at: string, item: boolean): LayerEntry | undefined => {
    if (!ref || typeof ref.use !== 'string') {
      err(at, "needs 'use': a core layer id, ./layers/<name> or custom:<id>");
      return undefined;
    }
    if (typeof ref.id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(ref.id)) err(`${at}.id`, 'every layer and item needs an id: lowercase letters, digits and dashes');
    else if (seen.has(ref.id)) err(`${at}.id`, `'${ref.id}' is also ${seen.get(ref.id)}; every layer and item needs its own id`);
    else seen.set(ref.id, at);
    const layer = findLayer(catalog, dir, ref.use, manifest);
    if (!layer) {
      const ids = catalog.layers.map((l) => l.id).join(', ');
      const why = ref.use.startsWith(CUSTOM_PREFIX)
        ? `there is no custom layer '${ref.use.slice(CUSTOM_PREFIX.length)}' under "custom"`
        : ref.use.startsWith('.')
          ? `no layer.json at ${ref.use} inside the site`
          : `'${ref.use}' is not a core layer in MR Studio ${catalog.version}. Core layers: ${ids}`;
      err(`${at}.use`, why);
      return undefined;
    }
    if (ref.active !== undefined && typeof ref.active !== 'boolean') err(`${at}.active`, 'must be true or false');
    if (item && ref.active === false) note(at, `item '${ref.id}' is set not to come on with its layer`);
    if (ref.params !== undefined) {
      if (!ref.params || typeof ref.params !== 'object' || Array.isArray(ref.params)) err(`${at}.params`, 'must be an object');
      else issues.push(...checkParams(layer, ref.params, `${at}.params`).issues);
    }
    const req = layer.manifest.requires ?? {};
    for (const k of req.kernels ?? []) if (!catalog.kernels.includes(k)) err(at, `layer '${layer.id}' needs kernel '${k}', which this core does not have`);
    // Only data the site does not have is worth saying (#321): a note on every layer hid the real ones.
    for (const d of req.data ?? []) {
      if (!siteData.has(d)) warn(at, `layer '${layer.id}' reads site data '${d}', which this site does not have yet; it draws little or nothing until '${d}' is added (scene.${d} or data.${d})`);
    }
    const services = new Set((Array.isArray(manifest.services) ? manifest.services : []).map((s) => s?.id));
    for (const svc of req.services ?? []) if (!services.has(svc)) warn(at, `layer '${layer.id}' calls service '${svc}', which the site's "services" does not declare`);
    if (layer.origin === 'site' && dir && !existsSync(join(dir, ref.use, 'dist', 'index.js'))) {
      warn(at, `'${ref.use}' is a site layer whose code is not built yet; run \`mrstudio layer build --site <site folder>\` so the app can load it (#277)`);
    }
    if (ref.params && typeof ref.params === 'object') checkMediaParams(layer, ref.params, `${at}.params`);
    if (!item && ref.button?.icon !== undefined) {
      const why = checkIcon(ref.button.icon);
      if (why) warn(`${at}.button.icon`, why);
    }
    return layer;
  };
  const found = list.map((ref, i) => {
    const layer = checkInstance(ref, `layers[${i}]`, false);
    if (ref?.items !== undefined && !Array.isArray(ref.items)) err(`layers[${i}].items`, 'must be a list');
    (Array.isArray(ref?.items) ? ref.items : []).forEach((child, j) => checkInstance(child, `layers[${i}].items[${j}]`, true));
    return layer;
  });
  const TRANSITIONS = ['cut', 'fade', 'dip'];
  const sequences = new Set(list.filter((l) => Array.isArray(l?.steps?.sequence) && l.steps.sequence.length).map((l) => l.id));
  list.forEach((ref, i) => {
    const steps = ref?.steps;
    if (steps === undefined) return;
    const at = `layers[${i}].steps`;
    if (!steps || typeof steps !== 'object' || Array.isArray(steps)) return err(at, 'must be an object');
    if (steps.mode != null && !['manual', 'timed'].includes(steps.mode)) err(`${at}.mode`, "is 'manual' or 'timed'");
    if (steps.reveal != null && !['stop', 'then-next'].includes(steps.reveal)) err(`${at}.reveal`, "is 'stop' or 'then-next'");
    if (steps.transition != null && !TRANSITIONS.includes(steps.transition)) err(`${at}.transition`, "is 'cut', 'fade' or 'dip'");
    if (steps.transition_s !== undefined && !(isNum(steps.transition_s) && steps.transition_s >= 0 && steps.transition_s <= 10)) err(`${at}.transition_s`, 'must be 0 to 10 seconds');
    if (steps.sequence === undefined) return;
    if (!Array.isArray(steps.sequence)) return err(`${at}.sequence`, 'must be a list of steps');
    if (steps.sequence.length && found[i] && found[i]!.manifest.sequence !== true) err(`${at}.sequence`, `only a sequence layer, such as the slideshow, shows other layers; '${ref.use}' is not one`);
    steps.sequence.forEach((step, n) => {
      const here = `${at}.sequence[${n}]`;
      const own = Array.isArray(ref.items) && ref.items.some((item) => item?.id === step?.layer);
      const top = list.find((l) => l?.id === step?.layer);
      if (typeof step?.layer !== 'string') return err(here, "needs 'layer': the id of the layer the step shows");
      if (step.layer === ref.id) return err(here, 'a sequence cannot show itself');
      if (sequences.has(step.layer)) return err(here, `'${step.layer}' is a sequence too; a step shows one layer`);
      if (!own && !top) return err(here, `shows '${step.layer}', which is neither a layer of the scene nor an item of this one`);
      if (step.duration_s !== undefined && !(isNum(step.duration_s) && step.duration_s > 0)) err(`${here}.duration_s`, 'must be a positive number of seconds');
      if (step.transition != null && !TRANSITIONS.includes(step.transition)) err(`${here}.transition`, "is 'cut', 'fade' or 'dip'");
      if (step.transition_s !== undefined && !(isNum(step.transition_s) && step.transition_s >= 0 && step.transition_s <= 10)) err(`${here}.transition_s`, 'must be 0 to 10 seconds');
      if (step.notes !== undefined && typeof step.notes !== 'string') err(`${here}.notes`, "is the presenter's notes for this step, as text");
      const shown = own ? ref.items!.find((item) => item?.id === step.layer) : top;
      const layer = shown && findLayer(catalog, dir, shown.use, manifest);
      if (layer && step.params !== undefined) {
        issues.push(...checkParams(layer, step.params, `${here}.params`).issues);
        if (step.params && typeof step.params === 'object') checkMediaParams(layer, step.params, `${here}.params`);
      }
    });
  });

  // Custom layers: recipes the layer editor saves.
  // A web feed (#820) is a dataset too, read by its name.
  const datasets = new Set([...Object.keys(manifest.data ?? {}), ...Object.keys((manifest as { feeds?: Record<string, unknown> }).feeds ?? {}), ...(['buildings', 'trees', 'terrain'] as const).filter((k) => manifest.scene?.[k])]);
  for (const [id, recipe] of Object.entries(manifest.custom ?? {})) {
    const at = `custom.${id}`;
    if (!/^[a-z0-9-]{1,40}$/.test(id)) err(at, 'a custom layer id is lowercase letters, digits and dashes');
    if (catalog.layers.some((l) => l.id === id)) err(at, `'${id}' is a core layer's id; give the custom layer another`);
    if (!recipe || typeof recipe !== 'object') {
      err(at, 'must be an object with at least a name');
      continue;
    }
    if (typeof recipe.name !== 'string' || !recipe.name.trim() || recipe.name.length > 40) err(`${at}.name`, 'is 1 to 40 characters');
    const sources = new Set<string>();
    (Array.isArray(recipe.data) ? recipe.data : []).forEach((d, n) => {
      const here = `${at}.data[${n}]`;
      if (typeof d?.id !== 'string') return err(here, "needs an 'id'");
      sources.add(d.id);
      const kinds = (['dataset', 'path', 'wms', 'tiles'] as const).filter((k) => d[k] != null);
      if (kinds.length !== 1) err(here, 'give exactly one of dataset, path, wms and tiles');
      if (typeof d.dataset === 'string' && !datasets.has(d.dataset)) err(`${here}.dataset`, `the site has no dataset '${d.dataset}'`);
      if (typeof d.path === 'string' && dir) {
        if (!inside(dir, d.path)) err(`${here}.path`, 'must stay inside the site folder');
        else if (!existsSync(join(dir, d.path))) err(`${here}.path`, `${d.path} does not exist`);
      }
      if (d.wms !== undefined && !(typeof d.wms?.url === 'string' && /^https?:\/\//.test(d.wms.url) && typeof d.wms?.layers === 'string')) err(`${here}.wms`, 'needs an http(s) url and the names of its layers');
    });
    const look = new Set((Array.isArray(recipe.look) ? recipe.look : []).map((b) => b?.id));
    for (const stage of ['look', 'motion', 'interaction'] as const) {
      (Array.isArray(recipe[stage]) ? recipe[stage] : []).forEach((block, n) => {
        const here = `${at}.${stage}[${n}]`;
        if (typeof block?.id !== 'string' || typeof block?.block !== 'string') return err(here, "needs an 'id' and a 'block' name");
        if (block.data != null && !sources.has(block.data)) err(`${here}.data`, `the layer has no data '${block.data}'`);
        if (block.on != null && !look.has(block.on)) err(`${here}.on`, `'${block.on}' is not one of its look blocks`);
      });
    }
    for (const issue of checkRecipe(recipe, at)) issues.push(issue);
    if (dir) for (const issue of checkRecipeData(recipe, at, dir, manifest.data ?? {})) issues.push(issue);
  }
  // Ready to present? (#63): the same checks the editor's Checks button shows. Missing data is said above.
  {
    const refs: LayerRef[] = Array.isArray(layers) ? layers : [];
    const ready = readiness({
      data: [...siteData],
      size: Boolean(manifest.table?.width_cm),
      timezone: manifest.timezone,
      calibrated: null,
      welcome: manifest.branding?.welcome,
      layers: refs.flatMap((ref) => {
        const entry = typeof ref?.use === 'string' ? findLayer(catalog, dir, ref.use, manifest) : undefined;
        const category = entry?.manifest?.category;
        const top = { id: String(ref?.id ?? ref?.use), name: ref?.button?.name ?? entry?.manifest?.name ?? String(ref?.use), ambient: category === 'base' || category === 'ambient', hidden: Boolean(ref?.button?.hidden), side: ref?.button?.side ?? undefined, needs: [], noWords: !ref?.button?.description && (KIND_LAYERS.has(String(entry?.manifest?.id)) || !entry?.manifest?.description), icon: ref?.button?.icon ?? entry?.manifest?.icon };
        return [top, ...(Array.isArray(ref?.items) ? ref.items : []).map((item) => ({ id: String(item?.id ?? item?.use), name: String(item?.use), ambient: true, parent: top.id }))];
      }),
    });
    for (const check of ready) {
      if (check.id.startsWith('data:') && check.id !== 'data:buildings') continue;
      (check.level === 'must' ? warn : note)(`ready.${check.id}`, `${check.text} Fix: ${toolFix(check)}.`);
    }
  }
  if (Array.isArray(layers) && layers.length === 0) note('layers', 'the scene is empty; add a layer');
  if (Array.isArray(layers) && !layers.some((l) => l?.active)) note('layers', 'no layer starts active; the table will show only the base map until someone turns one on');

  // A check above that says more about the same key stands in for the bare shape error.
  issues.unshift(...shape.filter((i) => !issues.some((j) => j.level === 'error' && j.path === i.path)));
  return issues;
}

/** Data the MCP can fetch for the table's area, and how (#858). */
const FETCHABLE: Record<string, string> = { buildings: 'osm', trees: 'osm', walkways: 'osm', roads: 'osm', terrain: 'elevation' };

/**
 * The tool call that fixes a readiness check (#858). The editor shows the same checks as buttons;
 * a model reading them needs the call, not where to click.
 */
export function toolFix(check: ReadyCheck): string {
  const fix = check.fix;
  const layer = fix.kind === 'layer' ? fix.id : check.id.split(':')[1];
  if (check.id === 'data:buildings') return 'add_files { target: "buildings", source: "osm", write: true }, or a file of your own as file';
  if (fix.kind === 'data') {
    const target = ['buildings', 'trees', 'walkways', 'trips', 'terrain'].includes(fix.dataset) ? fix.dataset : `data:${fix.dataset}`;
    const source = FETCHABLE[fix.dataset];
    return source ? `add_files { target: "${target}", source: "${source}", write: true }` : `add_files { target: "${target}", file: "<path>", write: true }`;
  }
  if (check.id === 'layers:none') return 'edit_layer { action: "add", layer: "<layer id from explore>" }';
  if (check.id === 'layers:hidden') return 'edit_layer { action: "set", layer: "<id>", button: { hidden: false } } on the layers visitors should press';
  if (check.id.startsWith('words:') && check.id.endsWith(':name')) return `edit_layer { action: "set", layer: "${layer}", button: { name: "<its name for visitors>" } }`;
  if (check.id.startsWith('words:')) return `edit_layer { action: "set", layer: "${layer}", button: { description: "<one sentence for visitors>" } }`;
  if (check.id === 'rest:empty') return 'edit_layer { action: "add", layer: "<a base or ambient layer, e.g. trees>", active: true } with no button';
  if (check.id === 'table:size') return 'table_settings { set: { table: { width_cm: <the physical table\'s width> } } }';
  if (check.id === 'table:timezone') return 'table_settings { set: { timezone: "Europe/Stockholm" } } (the place\'s IANA zone)';
  if (check.id === 'table:welcome') return 'table_settings { set: { branding: { welcome: "<one line>" } } }';
  if (check.id.startsWith('controller:')) return 'edit_layer { action: "set", layer: "<id>", button: { side: "left" | "right", group: "<group>" } }';
  if (fix.kind === 'calibrate') return 'calibrate on the table in the MR Studio app (not from here)';
  return `${check.action} in the MR Studio editor`;
}

export function validateSiteDir(dir: string, catalog: Catalog): { manifest: SiteManifest | null; issues: Issue[] } {
  try {
    const manifest = readSite(dir);
    return { manifest, issues: validateManifest(manifest, dir, catalog) };
  } catch (error) {
    return { manifest: null, issues: [{ level: 'error', path: 'site.json', message: (error as Error).message }] };
  }
}

// ---- The mrstudio CLI ----

export function findCli(catalog: Catalog): string | null {
  const exe = process.platform === 'win32' ? 'mrstudio.exe' : 'mrstudio';
  const candidates: string[] = [];
  if (process.env.MRSTUDIO_CLI) candidates.push(process.env.MRSTUDIO_CLI);
  for (const p of (process.env.PATH ?? '').split(delimiter)) if (p) candidates.push(join(p, exe));
  if (catalog.root) for (const profile of ['release', 'debug']) candidates.push(join(catalog.root, 'target', profile, exe));
  // The app ships the CLI beside its own program (#320): MR Studio.app/Contents/MacOS, or its install folder on Windows.
  const app = findApp();
  if (app) candidates.push(process.platform === 'darwin' ? join(app.program, 'Contents', 'MacOS', exe) : join(dirname(app.program), exe));
  return candidates.find((c) => existsSync(c)) ?? null;
}

/** Runs the CLI with `--json` and reads its answer; a refusal (exit 1) still carries its JSON. */
/** `T` is the answer's shape as the command documents it; it is read, not checked. */
export function runCliJson<T>(cli: string, args: string[], timeoutMs = 300_000): Promise<{ ok: boolean; json: T | null; output: string }> {
  return new Promise((done) => {
    execFile(cli, [...args, '--json'], { timeout: timeoutMs, windowsHide: true, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, NO_COLOR: '1', RUST_LOG: 'warn', RUST_BACKTRACE: '0' } }, (error, stdout, stderr) => {
      let json: T | null = null;
      try {
        json = JSON.parse(stdout.trim().split('\n').pop() ?? '') as T;
      } catch {
        json = null;
      }
      done({ ok: !error, json, output: `${stdout}${stderr}`.replace(/\x1b\[[0-9;]*m/g, '').trim() || (error ? error.message : '') });
    });
  });
}

export function runCli(cli: string, args: string[], timeoutMs = 120_000): Promise<{ ok: boolean; output: string }> {
  return new Promise((done) => {
    execFile(cli, args, { timeout: timeoutMs, windowsHide: true, env: { ...process.env, NO_COLOR: '1', RUST_LOG: 'warn' } }, (error, stdout, stderr) => {
      const output = `${stdout}${stderr}`.replace(/\x1b\[[0-9;]*m/g, '').trim();
      done({ ok: !error, output: output || (error ? error.message : '') });
    });
  });
}

// ---- Previewing ----

/** The installed MR Studio app: its program and the folder with its built surfaces and layers. */
/**
 * The version of the MR Studio app installed on this computer, when it can be told: the Mac app's
 * Info.plist, else the command line beside the app (`mrstudio --version`). Null when neither is found.
 */
export function installedAppVersion(catalog: Catalog): string | null {
  const app = findApp();
  if (app && process.platform === 'darwin') {
    try {
      const plist = readFileSync(join(app.resources, '..', 'Info.plist'), 'utf8');
      const v = plist.match(/<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/)?.[1];
      if (v) return v.trim();
    } catch {
      /* fall through to the command line */
    }
  }
  const cli = findCli(catalog);
  if (!cli) return null;
  try {
    return execFileSync(cli, ['--version'], { encoding: 'utf8', timeout: 3000 }).match(/(\d+\.\d+\.\d+)/)?.[1] ?? null;
  } catch {
    return null;
  }
}

/** True when version a is older than b (major.minor.patch). */
export function olderThan(a: string, b: string): boolean {
  const x = a.split(/[.-]/).map(Number);
  const y = b.split(/[.-]/).map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0);
  return false;
}

export function findApp(): { program: string; resources: string; open: (site: string) => string } | null {
  const home = process.env.HOME ?? process.env.USERPROFILE ?? '';
  const quote = (p: string) => `"${p}"`;
  if (process.platform === 'darwin') {
    for (const app of ['/Applications/MR Studio.app', join(home, 'Applications', 'MR Studio.app')]) {
      const resources = join(app, 'Contents', 'Resources');
      if (existsSync(join(resources, 'web'))) return { program: app, resources, open: (site) => `open -n -a ${quote(app)} --args ${quote(site)}` };
    }
  }
  if (process.platform === 'win32') {
    const roots = [process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs'), process.env.LOCALAPPDATA, process.env.ProgramFiles].filter(Boolean) as string[];
    for (const root of roots) {
      const dir = join(root, 'MR Studio');
      const exe = join(dir, 'MR Studio.exe');
      if (existsSync(exe) && existsSync(join(dir, 'web'))) return { program: exe, resources: dir, open: (site) => `& ${quote(exe)} ${quote(site)}` };
    }
  }
  return null;
}

/** A free port on this computer, trying the given one first. */
export function freePort(preferred: number): Promise<number> {
  const attempt = (port: number) =>
    new Promise<number | null>((done) => {
      const probe = createServer();
      probe.once('error', () => done(null));
      probe.listen({ port, host: '127.0.0.1' }, () => {
        const got = (probe.address() as { port: number }).port;
        probe.close(() => done(got));
      });
    });
  return (async () => (await attempt(preferred)) ?? (await attempt(preferred + 1)) ?? (await attempt(0)) ?? preferred)();
}

/**
 * How to see a site (#322): with the installed app (the way authors work), or with the
 * mrstudio CLI on a free port (4170 is the app's), serving the app's own surfaces and layers
 * when there is no built core checkout.
 */
export async function previewPlan(dir: string, catalog: Catalog, options: { lan: boolean }) {
  const app = findApp();
  const cli = findCli(catalog);
  const quote = (p: string) => (/\s/.test(p) ? `"${p}"` : p);
  const urls = (port: number) => {
    const base = `http://localhost:${port}`;
    return {
      editor: `${base}/edit`,
      table: `${base}/table`,
      controller: `${base}/tv`,
      guide: `${base}/guide`,
      phone: `${base}/phone`,
      dev: `${base}/dev`,
    };
  };
  const steps: string[] = [];
  let command: string | null = null;
  let port: number | null = null;
  let how: 'app' | 'cli' | 'none' = 'none';
  const builtCore = catalog.root && existsSync(join(catalog.root, 'packages', 'runtime', 'dist')) ? catalog.root : null;
  const web = builtCore ? join(builtCore, 'packages', 'runtime', 'dist') : app ? join(app.resources, 'web') : null;
  const layers = builtCore ? join(builtCore, 'packages', 'layers') : app ? join(app.resources, 'layers') : null;
  if (cli && web && layers) {
    how = 'cli';
    port = await freePort(4199);
    command = `${quote(cli)} dev --site ${quote(dir)} --port ${port} --web ${quote(web)} --layers ${quote(layers)}${options.lan ? ' --lan' : ''}`;
    steps.push('Run the command in a terminal; it keeps running until you press Ctrl+C.', `Open the editor at ${urls(port).editor} to check the work; the table, controller and phones have their own pages below.`);
  }
  if (app) {
    if (how === 'none') how = 'app';
    steps.push(
      `In the MR Studio app: Home, "Open a folder…", choose ${dir}. Or start it from a terminal with: ${app.open(dir)} (quit the app first; it opens the folder straight away).`,
      'The app opens the editor; Present sends it to the table and controller screens.',
    );
  }
  if (how === 'none') {
    steps.push(
      'Install the MR Studio app (the installer is on the GitHub releases page), then open the folder from Home, "Open a folder…".',
      'Developers with a core checkout can instead run `pnpm dev` there, with the site passed as --site.',
    );
  }
  const summary =
    how === 'cli'
      ? `Run the command, then open the editor at ${urls(port!).editor}.`
      : how === 'app'
        ? 'Open the site folder in the installed MR Studio app.'
        : 'MR Studio is not installed on this computer, so the site cannot be previewed yet.';
  return {
    summary,
    how,
    command,
    port,
    urls: port ? urls(port) : null,
    steps,
    app: app?.program ?? null,
    cli,
    notes: [
      'The installed app uses port 4170, so the command uses another; both can run at once.',
      '/tv is the controller, the screen beside the table. /guide is the guide\'s phone with the presenter notes.',
    ],
  };
}

// ---- Creating a site ----

export interface NewSite {
  dir: string;
  id?: string;
  name: string;
  lon: number;
  lat: number;
  width_m: number;
  height_m: number;
  rotation_deg?: number;
  timezone: string;
  table_width_cm?: number;
  cell_m?: number;
  title?: string;
  background?: string;
  layers?: { use: string; active?: boolean; params?: Record<string, unknown> }[];
}

export function slug(text: string): string {
  return text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'site';
}

export function newSiteManifest(spec: NewSite): SiteManifest {
  const tableW = spec.table_width_cm ?? 100;
  const tableH = Math.round((tableW * spec.height_m) / spec.width_m * 100) / 100;
  // One metre cells up to about two million cells, coarser for larger areas.
  const area = spec.width_m * spec.height_m;
  const cell = spec.cell_m ?? (area > 2_000_000 ? Math.ceil(Math.sqrt(area / 2_000_000)) : 1);
  const manifest: SiteManifest = {
    format: SITE_FORMAT,
    id: spec.id ?? slug(spec.name),
    name: spec.name,
    origin: { lon: spec.lon, lat: spec.lat },
    extent: { width_m: spec.width_m, height_m: spec.height_m, rotation_deg: spec.rotation_deg ?? 0 },
    timezone: spec.timezone,
    table: { width_cm: tableW, height_cm: tableH },
    scene: { cell_m: cell },
    basemap: { background: spec.background ?? '#0b0e14', style: null },
    layers: [] as LayerRef[],
    branding: { title: spec.title ?? spec.name },
  };
  // Every entry gets its id, as the host writes them.
  for (const layer of spec.layers ?? [{ use: 'basemap', active: true }, { use: 'sunlight', active: true }]) {
    const { use, ...rest } = layer;
    (manifest.layers ??= []).push({ use, id: freeId(manifest, use), ...rest });
  }
  return manifest;
}

const SITE_GITIGNORE = `# Generated by mrstudio prepare
scene/
# The app's revision history of site.json (undo), kept on this computer only
.mrstudio/
.DS_Store
`;

function siteReadme(m: SiteManifest, version: string): string {
  return `# ${m.name}

An MR Studio site package. It holds only what is this team's own: \`site.json\`, data, and
dashboards. The engine, layers and screens come from the MR Studio app (built against core ${version}).

\`\`\`
site.json      the site: where it is, how big the table is, which layers make up the scene
data/          building footprints, terrain and trees (GeoJSON in WGS84, raw f32 terrain)
requests/      drafts of feature requests for the MR Studio core
\`\`\`

Check it with \`mrstudio validate .\` and preview it with \`mrstudio dev --site .\`, then open http://localhost:4170/dev.

Need something the core does not have yet? Do not fork or copy core code. Describe it in a
module request (the MR Studio MCP server drafts one into \`requests/\`) and open it as an issue on
https://github.com/snjsomnath/mr-studio so it can be built once for every team.
`;
}

export function createSite(spec: NewSite, catalog: Catalog): { manifest: SiteManifest; issues: Issue[]; files: string[] } {
  const dir = resolve(spec.dir);
  if (existsSync(sitePath(dir))) throw new Error(`${dir} already has a site.json; use the editing tools instead`);
  const manifest = newSiteManifest(spec);
  const issues = validateManifest(manifest, null, catalog).filter((i) => i.level === 'error');
  if (issues.length) return { manifest, issues, files: [] };
  mkdirSync(join(dir, 'data'), { recursive: true });
  mkdirSync(join(dir, 'requests'), { recursive: true });
  writeSite(dir, manifest);
  const files = ['site.json', 'data/'];
  if (!existsSync(join(dir, 'README.md'))) {
    writeFileSync(join(dir, 'README.md'), siteReadme(manifest, catalog.version));
    files.push('README.md');
  }
  if (!existsSync(join(dir, '.gitignore'))) {
    writeFileSync(join(dir, '.gitignore'), SITE_GITIGNORE);
    files.push('.gitignore');
  }
  writeFileSync(join(dir, 'requests', '.gitkeep'), '');
  files.push('requests/');
  return { manifest, issues: validateManifest(manifest, dir, catalog), files };
}
