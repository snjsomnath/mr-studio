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
import { KNOWN, knownOfSite, layerNeeds, missingKnown } from './analyses.ts';
import type { Group, Layer, SiteJson } from '../../sdk/src/site-types.ts';
import { asRecipe, checkRecipe, checkRecipeData, checkIcon } from './recipe.ts';
import { contains, freeId, groupsOf, ID, layersOf, MEMBERS } from './model.ts';
import { KIND_LAYERS, readiness, type ReadyCheck } from '../../sdk/src/readiness.ts';
import { WEB_MAPS } from '../../sdk/src/data/web-maps.ts';
import type { Control, Recipe as SdkRecipe, LayerCategory } from '../../sdk/src/types.ts';

export const SITE_FORMAT = 4;

export interface Issue {
  level: 'error' | 'warning' | 'note';
  path: string;
  message: string;
}

export type SiteManifest = SiteJson;

/** A layer drawn by blocks (no package) as a layer entry, offered and checked like any layer. */
export function blocksEntry(id: string, layer: Layer): LayerEntry {
  const recipe = asRecipe(layer, id);
  return {
    id,
    origin: 'custom' as const,
    use: id,
    manifest: { api: 1, id, name: layer.card?.name ?? id, description: layer.card?.description ?? '', icon: layer.card?.icon ?? undefined, category: 'analysis' as LayerCategory, controls: (layer.controls ?? []) as Control[], recipe: recipe as unknown as SdkRecipe },
  };
}

/** The site's layers drawn by blocks, as layer entries. */
export function blocksLayers(manifest: SiteManifest | null | undefined): LayerEntry[] {
  if (!manifest) return [];
  return Object.entries(layersOf(manifest))
    .filter(([, layer]) => layer && typeof layer === 'object' && !layer.package)
    .map(([id, layer]) => blocksEntry(id, layer));
}

function siteOrNull(dir: string | null): SiteManifest | null {
  if (!dir) return null;
  try {
    return readSite(dir);
  } catch {
    return null;
  }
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
  const text = JSON.stringify(manifest, null, 2) + '\n';
  // The version is named by what changed, not by what the call set out to do (#1116).
  if (summary) leaveNote(dir, changeSummary(read, text, summary));
  replaceFile(sitePath(dir), text);
  lastRead.set(resolve(dir), text);
}

/**
 * Leaves the note the app's history reads for its next version (#72): who changed site.json and
 * what. A note the app has not picked up yet is kept and added to, so two changes that land in
 * one version are both named (#1116).
 */
export function leaveNote(dir: string, summary: string): void {
  try {
    mkdirSync(join(dir, '.mrstudio'), { recursive: true });
    const path = join(dir, '.mrstudio', 'next-change.json');
    const at = Math.floor(Date.now() / 1000);
    let said: string[] = [];
    try {
      const waiting = JSON.parse(readFileSync(path, 'utf8')) as { by?: string; summary?: string; at?: number };
      if (waiting.by === 'mcp' && typeof waiting.summary === 'string' && typeof waiting.at === 'number' && at - waiting.at <= 30) said = waiting.summary.split('; ');
    } catch {
      // No note is waiting.
    }
    for (const part of summary.split('; ')) if (!said.includes(part)) said.push(part);
    writeFileSync(path, JSON.stringify({ by: 'mcp', summary: said.join('; ').slice(0, 120), at }) + '\n');
  } catch {
    // The history then calls it a change made outside MR Studio.
  }
}

/** Takes back a note left for a change that was then not made. */
export function dropNote(dir: string): void {
  try {
    rmSync(join(dir, '.mrstudio', 'next-change.json'), { force: true });
  } catch {
    // Nothing to take back.
  }
}

/**
 * What a write changed, in the history's words, from site.json before and after: every layer
 * and group made, removed or changed is named. `said` (what the call reported) is used when
 * only places or settings moved, or the texts cannot be compared.
 */
export function changeSummary(before: string | undefined, after: string, said: string): string {
  let was: Record<string, unknown>;
  let now: Record<string, unknown>;
  try {
    was = JSON.parse(before ?? '') as Record<string, unknown>;
    now = JSON.parse(after) as Record<string, unknown>;
  } catch {
    return said;
  }
  const parts: string[] = [];
  const names = (ids: string[]) => ids.map((id) => `'${id}'`).join(', ');
  for (const [key, word] of [['layers', 'layer'], ['groups', 'group']] as const) {
    const a = (was[key] ?? {}) as Record<string, unknown>;
    const b = (now[key] ?? {}) as Record<string, unknown>;
    const made = Object.keys(b).filter((id) => !(id in a));
    const removed = Object.keys(a).filter((id) => !(id in b));
    const changed = Object.keys(b).filter((id) => id in a && JSON.stringify(a[id]) !== JSON.stringify(b[id]));
    if (made.length) parts.push(`Made the ${word}${made.length > 1 ? 's' : ''} ${names(made)}`);
    if (removed.length) parts.push(`Removed the ${word}${removed.length > 1 ? 's' : ''} ${names(removed)}`);
    if (changed.length) parts.push(`Changed the ${word}${changed.length > 1 ? 's' : ''} ${names(changed)}`);
  }
  if (!parts.length) return said;
  // One layer or group, as the call said: its words say more ("Updated 'wind': card").
  if (parts.length === 1 && /^Changed the (layer|group) '[^']+'$/.test(parts[0]!)) return said;
  const placed = ['top', 'base', 'at_rest'].some((key) => JSON.stringify(was[key]) !== JSON.stringify(now[key]));
  const data = JSON.stringify(was.data) !== JSON.stringify(now.data);
  if (data) parts.push('changed the data');
  if (placed && !parts.some((part) => /^(Made|Removed)/.test(part))) parts.push('moved what shows where');
  return parts.join('; ');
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

/** The layers a site can use: the core's, its own `layers/` packages, and its layers drawn by blocks. */
export function availableLayers(catalog: Catalog, dir: string | null): LayerEntry[] {
  const site = dir ? readLayerDir(join(dir, 'layers'), 'site') : [];
  return [...catalog.layers, ...site, ...blocksLayers(siteOrNull(dir))];
}

/**
 * The package a name means: a core layer id or `./layers/<name>`, or the id of a layer of the
 * site drawn by blocks (read from `manifest` when given, else from the site's file).
 */
export function findLayer(catalog: Catalog, dir: string | null, use: string, manifest?: SiteManifest): LayerEntry | undefined {
  if (!use.startsWith('.') && !catalog.layers.some((l) => l.id === use)) {
    const own = layersOf(manifest ?? siteOrNull(dir) ?? ({} as SiteManifest))[use];
    if (own && !own.package) return blocksEntry(use, own);
  }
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

/** What draws the site's layer `id`: its package, or its blocks. */
export function layerFor(catalog: Catalog, dir: string | null, manifest: SiteManifest, id: string): LayerEntry | undefined {
  const layer = layersOf(manifest)[id];
  if (!layer) return undefined;
  return layer.package ? findLayer(catalog, dir, layer.package, manifest) : blocksEntry(id, layer);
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
    case 'text': {
      // A map from the built-in catalogue (#1097): its id, '' or 'custom' for your own service.
      const kinds = (control as { webMaps?: string[] }).webMaps;
      if (kinds && typeof value === 'string' && value && value !== 'custom' && !WEB_MAPS.some((m) => m.id === value && kinds.includes(m.kind))) {
        const ids = WEB_MAPS.filter((m) => kinds.includes(m.kind)).map((m) => m.id);
        return { ok: false, message: `is not a built-in map; use '' (your own service) or one of: ${ids.join(', ')}` };
      }
      return typeof value === 'string' && [...value].length <= 500 ? { ok: true, value } : { ok: false, message: 'must be text of at most 500 characters' };
    }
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

  if (typeof manifest.format === 'number' && manifest.format < SITE_FORMAT) err('format', `this site is in the older site format ${manifest.format}; convert it once with MR Studio 0.88 (\`mrstudio convert <table folder>\`), the last version that converts, then try again`);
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
    for (const key of ['buildings', 'terrain', 'trees', 'water'] as const) {
      if (typeof (s as unknown as Record<string, { path?: unknown } | undefined>)[key]?.path === 'string')
        err(`scene.${key}.path`, `the file is known data in the library now: data.${key} { "source": "file", "path", "known": "${key}" }; convert the table once with MR Studio 0.88 (\`mrstudio convert\`)`);
    }
    if (!knownOfSite(manifest).has('buildings')) note('data', 'no known buildings yet: kernels such as sunlight and wind will see a flat, empty site. Add GeoJSON footprints with heights (add_files, target buildings).');
  }

  const bg = manifest.basemap?.background;
  if (bg !== undefined && !(typeof bg === 'string' && /^#[0-9a-fA-F]{6}$/.test(bg))) err('basemap.background', 'must be a #rrggbb colour');

  const logo = manifest.branding?.logo;
  if (typeof logo === 'string' && dir) {
    if (!inside(dir, logo)) err('branding.logo', 'must be a path inside the site folder');
    else if (!existsSync(join(dir, logo))) err('branding.logo', `${logo} does not exist`);
  }

  // The library: data, then layers and groups, each defined once. Then where they sit:
  // Base, At rest, the controller's list (top) and inside groups (docs/authoring-model.md).
  for (const old of ['custom', 'feeds'] as const) {
    if ((manifest as unknown as Record<string, unknown>)[old] !== undefined) err(old, `'${old}' is from site format 3; convert the table once with MR Studio 0.88 (\`mrstudio convert <table folder>\`)`);
  }
  const data = manifest.data && typeof manifest.data === 'object' && !Array.isArray(manifest.data) ? manifest.data : {};
  const siteData = new Set([...Object.keys(data), ...knownOfSite(manifest), ...(manifest.scene?.mesh ? ['mesh'] : [])]);
  for (const [id, d] of Object.entries(data)) {
    const at = `data.${id}`;
    if (!ID.test(id) && !/^[a-z0-9_-]{1,40}$/.test(id)) err(at, 'a data id is lowercase letters, digits, dashes and underscores');
    if (!d || typeof d !== 'object') {
      err(at, 'must be an object: { "source": "file", "path": "data/…" }');
      continue;
    }
    if (d.source === 'file') {
      if (typeof d.path !== 'string') err(`${at}.path`, 'a file needs its path inside the site folder');
      else if (dir && !/^https?:\/\//.test(d.path)) {
        if (!inside(dir, d.path)) err(`${at}.path`, 'must stay inside the site folder');
        else if (!existsSync(join(dir, d.path))) warn(`${at}.path`, `${d.path} does not exist yet`);
      }
    }
    if (d.source === 'feed' && !d.feed) err(`${at}.feed`, 'a feed needs its source and mapping (add_feed writes them)');
    if (d.source === 'service' && !d.wms && !d.tiles) err(at, 'a map service needs wms { url, layers } or tiles');
    if (d.wms !== undefined && d.wms !== null && !(typeof d.wms.url === 'string' && /^https?:\/\//.test(d.wms.url) && typeof d.wms.layers === 'string')) err(`${at}.wms`, 'needs an http(s) url and the names of its layers');
    if (d.variant != null && !d.known) err(`${at}.variant`, 'a variant is a version of known data; say which kind with "known"');
    if (d.height != null && d.known !== 'buildings' && d.known !== 'trees') err(`${at}.height`, 'is for known buildings and trees: { "column" } or { "storeys" } or { "metres" }');
    if (d.keep != null && d.source !== 'visitors') err(`${at}.keep`, 'is for data visitors make ("visit" or "always")');
  }
  for (const [kind, id] of Object.entries(manifest.known ?? {})) {
    if (!data[id as string]) err(`known.${kind}`, `'${id}' is not in the library`);
    else if (data[id as string]!.known !== kind) err(`known.${kind}`, `'${id}' is not known ${kind}`);
  }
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
  const checkCard = (card: Group['card'], at: string) => {
    if (card === undefined || card === null) return;
    if (card.name != null && (!String(card.name).trim() || String(card.name).length > 80)) err(`${at}.card.name`, 'is 1 to 80 characters');
    if (card.credit != null && String(card.credit).length > 200) err(`${at}.card.credit`, 'is at most 200 characters');
    if (card.icon != null) {
      const why = checkIcon(card.icon);
      if (why) warn(`${at}.card.icon`, why);
    }
  };
  const layers = layersOf(manifest);
  const groups = groupsOf(manifest);
  if (manifest.layers !== undefined && (typeof manifest.layers !== 'object' || Array.isArray(manifest.layers))) err('layers', 'is the library of layers by id: { "sun": { "package": "sunlight" } }');
  const entries = new Map<string, LayerEntry>();
  const services = new Set((Array.isArray(manifest.services) ? manifest.services : []).map((s) => s?.id));
  for (const [id, layer] of Object.entries(layers)) {
    const at = `layers.${id}`;
    if (!ID.test(id)) err(at, 'a layer id is lowercase letters, digits and dashes, up to 40');
    if (groups[id]) err(at, 'a group has this id too; every layer and group needs its own');
    if (!layer || typeof layer !== 'object') {
      err(at, 'must be an object: { "package": "<core layer id>" } or a layer drawn by blocks');
      continue;
    }
    checkCard(layer.card, at);
    const blocks = Boolean(layer.look?.length || layer.motion?.length || layer.interaction?.length);
    if (layer.package && blocks) err(at, 'a layer is drawn by its package or by blocks, never both');
    if (!layer.package) {
      for (const d of [...(layer.draws ?? []), ...(layer.inputs ?? [])]) if (!siteData.has(d)) err(at, `draws '${d}', which is not in the library`);
      const recipe = asRecipe(layer, id);
      const sources = new Set((recipe.data ?? []).map((d: { id: string }) => d.id));
      const look = new Set((layer.look ?? []).map((b) => b?.id));
      for (const stage of ['look', 'motion', 'interaction'] as const) {
        (layer[stage] ?? []).forEach((block, n) => {
          const here = `${at}.${stage}[${n}]`;
          if (typeof block?.id !== 'string' || typeof block?.block !== 'string') return err(here, "needs an 'id' and a 'block' name");
          if (block.data != null && !sources.has(block.data)) err(`${here}.data`, `'${block.data}' is not in the layer's draws or inputs`);
          if (block.on != null && !look.has(block.on)) err(`${here}.on`, `'${block.on}' is not one of its look blocks`);
        });
      }
      for (const issue of checkRecipe(recipe, at)) issues.push(issue);
      if (dir) for (const issue of checkRecipeData(recipe, at, dir, data)) issues.push(issue);
      entries.set(id, blocksEntry(id, layer));
      continue;
    }
    const entry = findLayer(catalog, dir, layer.package, manifest);
    if (!entry) {
      const ids = catalog.layers.map((l) => l.id).join(', ');
      err(`${at}.package`, layer.package.startsWith('.') ? `no layer.json at ${layer.package} inside the site` : `'${layer.package}' is not a core layer in MR Studio ${catalog.version}. Core layers: ${ids}`);
      continue;
    }
    entries.set(id, entry);
    if (layer.settings !== undefined) {
      if (!layer.settings || typeof layer.settings !== 'object' || Array.isArray(layer.settings)) err(`${at}.settings`, 'must be an object');
      else {
        issues.push(...checkParams(entry, layer.settings, `${at}.settings`).issues);
        checkMediaParams(entry, layer.settings, `${at}.settings`);
      }
    }
    const req = entry.manifest.requires ?? {};
    // Only known data the site does not have is worth saying (#321): a note on every layer hid the real ones.
    for (const k of missingKnown(layerNeeds(entry.manifest, catalog.analyses), knownOfSite(manifest))) {
      warn(at, `layer '${entry.id}' needs ${KNOWN[k].words}, which this site does not have yet; it draws little or nothing until they are added: ${KNOWN[k].how}`);
    }
    for (const svc of req.services ?? []) if (!services.has(svc)) warn(at, `layer '${entry.id}' calls service '${svc}', which the site's "services" does not declare`);
    if (entry.origin === 'site' && dir && !existsSync(join(dir, layer.package, 'dist', 'index.js'))) {
      warn(at, `'${layer.package}' is a site layer whose code is not built yet; run \`mrstudio layer build --site <site folder>\` so the app can load it (#277)`);
    }
    for (const hidden of layer.hide_controls ?? []) if (!(entry.manifest.controls ?? []).some((c) => c.id === hidden)) err(`${at}.hide_controls`, `'${hidden}' is not one of its controls`);
  }
  const known = (ref: string) => Boolean(layers[ref] || groups[ref]);
  const TRANSITIONS = ['cut', 'fade', 'dip'];
  for (const [id, group] of Object.entries(groups)) {
    const at = `groups.${id}`;
    if (!ID.test(id)) err(at, 'a group id is lowercase letters, digits and dashes, up to 40');
    if (!group || typeof group !== 'object' || !MEMBERS[group.kind]) {
      err(`${at}.kind`, "is 'set', 'reveal' or 'slideshow'");
      continue;
    }
    checkCard(group.card, at);
    const members = Array.isArray(group.members) ? group.members : [];
    const [least, most] = MEMBERS[group.kind];
    if (members.length < least || members.length > most) err(`${at}.members`, group.kind === 'reveal' ? 'a reveal holds 1 or 2 (the lens or line over the live table, or over a second layer)' : `a ${group.kind} holds at least ${least}`);
    members.forEach((member, n) => {
      const here = `${at}.members[${n}]`;
      if (!member || typeof member.ref !== 'string' || !known(member.ref)) return err(here, `'${member?.ref}' is neither a layer nor a group`);
      if (group.kind === 'set' && groups[member.ref]) err(here, 'a set holds layers only');
      if (group.kind === 'slideshow' && groups[member.ref]?.kind === 'slideshow') err(here, 'a slideshow cannot show another slideshow');
      if (contains(manifest, member.ref, id)) err(here, `'${member.ref}' holds '${id}', so it cannot be inside it`);
      const p = member.place;
      if (!p) return;
      if (p.opacity != null && !(isNum(p.opacity) && p.opacity >= 0 && p.opacity <= 1)) err(`${here}.place.opacity`, 'is 0 to 1');
      if (p.seconds != null && !(isNum(p.seconds) && p.seconds > 0)) err(`${here}.place.seconds`, 'must be a positive number of seconds');
      if (p.transition != null && !TRANSITIONS.includes(p.transition)) err(`${here}.place.transition`, "is 'cut', 'fade' or 'dip'");
      if (p.transition_s != null && !(isNum(p.transition_s) && p.transition_s >= 0 && p.transition_s <= 10)) err(`${here}.place.transition_s`, 'must be 0 to 10 seconds');
      if (p.volume != null && !(isNum(p.volume) && p.volume >= 0 && p.volume <= 1)) err(`${here}.place.volume`, 'is 0 to 1');
      if (p.time?.hour != null && !(isNum(p.time.hour) && p.time.hour >= 0 && p.time.hour < 24)) err(`${here}.place.time.hour`, 'is 0 to 24');
      if (p.time?.date != null && !/^\d{4}-\d{2}-\d{2}$/.test(String(p.time.date))) err(`${here}.place.time.date`, 'is a date like 2026-06-21');
      if (p.time && group.kind !== 'slideshow') err(`${here}.place.time`, 'only a slideshow sets the table time as a member comes in');
      if (p.switchable && group.kind !== 'set') err(`${here}.place.switchable`, 'only a member of a set can be switched from the phones');
    });
    const settings = group.settings ?? {};
    if (group.kind === 'reveal' && settings.top != null && !members.some((m) => m.ref === settings.top)) err(`${at}.settings.top`, `'${String(settings.top)}' is not one of its members`);
    if (group.kind === 'slideshow' && settings.advance != null && !['tap', 'timer'].includes(String(settings.advance))) err(`${at}.settings.advance`, "is 'tap' or 'timer'");
  }
  for (const key of ['base', 'at_rest'] as const) {
    (manifest[key] ?? []).forEach((member, n) => {
      const here = `${key}[${n}]`;
      if (!member || !layers[member.ref]) err(here, groups[member?.ref] ? `'${member.ref}' is a group; ${key === 'base' ? 'Base' : 'At rest'} holds layers` : `'${member?.ref}' is not a layer`);
    });
  }
  const labels = new Set((manifest.labels ?? []).map((l) => l?.name));
  (manifest.labels ?? []).forEach((label, n) => {
    if (!label || typeof label.name !== 'string' || !label.name.trim() || label.name.length > 40) err(`labels[${n}].name`, 'a label is a name of 1 to 40 characters');
  });
  const onTop = new Set<string>();
  (manifest.top ?? []).forEach((item, n) => {
    const here = `top[${n}]`;
    if (!item || !known(item.ref)) return err(here, `'${item?.ref}' is neither a layer nor a group`);
    if (onTop.has(item.ref)) err(here, `'${item.ref}' is in the controller's list twice`);
    onTop.add(item.ref);
    for (const label of item.labels ?? []) if (!labels.has(label)) err(`${here}.labels`, `there is no label '${label}' in "labels"`);
  });
  // Ready to present? (#63): the same checks the editor's Checks button shows. Missing data is said above.
  {
    const ambient = new Set([...(manifest.base ?? []), ...(manifest.at_rest ?? [])].map((m) => m.ref));
    const words = (ref: string) => (layers[ref] ?? groups[ref])?.card;
    const ready = readiness({
      data: [...siteData],
      size: Boolean(manifest.table?.width_cm),
      timezone: manifest.timezone,
      calibrated: null,
      welcome: manifest.branding?.welcome,
      layers: [
        ...[...ambient].map((ref) => ({ id: ref, name: ref, ambient: true, hidden: false, needs: [], noWords: false })),
        ...(manifest.top ?? []).map((item) => {
          const entry = entries.get(item.ref);
          const card = words(item.ref);
          return { id: item.ref, name: card?.name ?? entry?.manifest?.name ?? item.ref, ambient: false, hidden: Boolean(item.hidden), side: item.side ?? (manifest.labels ?? []).find((l) => l.name === item.labels?.[0])?.side ?? undefined, needs: [], noWords: !card?.description && (KIND_LAYERS.has(String(entry?.manifest?.id)) || !entry?.manifest?.description), icon: card?.icon ?? entry?.manifest?.icon };
        }),
      ],
    });
    for (const check of ready) {
      if (check.id.startsWith('data:') && check.id !== 'data:buildings') continue;
      (check.level === 'must' ? warn : note)(`ready.${check.id}`, `${check.text} Fix: ${toolFix(check)}.`);
    }
  }
  if (!Object.keys(layers).length) note('layers', 'the library has no layers yet; add one');
  else if (!(manifest.top ?? []).length) note('top', "the controller's list is empty; visitors have nothing to press");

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
  if (check.id === 'layers:hidden') return 'edit_layer { action: "set", layer: "<id>", hidden: false } on the layers visitors should press';
  if (check.id.startsWith('words:') && check.id.endsWith(':name')) return `edit_layer { action: "set", layer: "${layer}", card: { name: "<its name for visitors>" } }`;
  if (check.id.startsWith('words:')) return `edit_layer { action: "set", layer: "${layer}", card: { description: "<one sentence for visitors>" } }`;
  if (check.id === 'rest:empty') return 'edit_layer { action: "add", layer: "<map life, e.g. trees>", where: "at_rest" }';
  if (check.id.startsWith('icon:')) return `edit_layer { action: "set", layer: "${layer}", card: { icon: "<another icon, e.g. sun, route, tree>" } }`;
  if (check.id === 'table:size') return 'table_settings { set: { table: { width_cm: <the physical table\'s width> } } }';
  if (check.id === 'table:timezone') return 'table_settings { set: { timezone: "Europe/Stockholm" } } (the place\'s IANA zone)';
  if (check.id === 'table:welcome') return 'table_settings { set: { branding: { welcome: "<one line>" } } }';
  if (check.id.startsWith('controller:')) return 'edit_layer { action: "set", layer: "<id>", side: "<left or right>", labels: ["<a label from table_settings labels>"] }';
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

// ---- The app's own rules (#1118) ----

/** What the installed app said of a site.json, or why it could not be asked. */
export type AppCheck = { ran: true; problems: string[]; version: string | null } | { ran: false; why: string };

/**
 * Asks the app's own rules (`mrstudio check --stdin`: the same reading and checks as opening the
 * table, no bake) whether it would open `text` as `dir`'s site.json. The MCP server's own checks
 * are a copy that can drift from the app's; this is the app's word, so a change it would refuse
 * is never written (#1118).
 */
export function appCheck(dir: string, text: string, catalog: Catalog): AppCheck {
  const cli = findCli(catalog);
  if (!cli) return { ran: false, why: "MR Studio's command line was not found on this computer" };
  const read = (out: string): AppCheck | null => {
    try {
      const json = JSON.parse(out.trim().split('\n').pop() ?? '') as { problems?: unknown; version?: unknown };
      if (!Array.isArray(json.problems)) return null;
      return { ran: true, problems: json.problems.map(String), version: typeof json.version === 'string' ? json.version : null };
    } catch {
      return null;
    }
  };
  try {
    const out = execFileSync(cli, ['check', dir, '--stdin', '--json'], { input: text, encoding: 'utf8', timeout: 30_000, windowsHide: true, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, NO_COLOR: '1', RUST_LOG: 'warn', RUST_BACKTRACE: '0' }, stdio: ['pipe', 'pipe', 'pipe'] });
    return read(out) ?? { ran: false, why: 'the command line gave no answer it could read' };
  } catch (error) {
    // A refusal exits with status 1 and still prints its answer.
    const out = String((error as { stdout?: unknown }).stdout ?? '');
    const answer = read(out);
    if (answer) return answer;
    const err = String((error as { stderr?: unknown }).stderr ?? '');
    if (/unrecognized subcommand|unexpected argument/i.test(err)) return { ran: false, why: 'the MR Studio app on this computer is older than this check (update it)' };
    return { ran: false, why: `the command line failed: ${(err || (error as Error).message).trim().split('\n')[0]}` };
  }
}

/** A problem as the app words it (`layer 'x': …`, `data.y.path: …`) as an issue with a path. */
function appIssue(problem: string): Issue {
  const named = problem.match(/^(layer|group|data|known|labels|base|at_rest|top|scene|table|site\.json)[^:]*: /);
  const path = named ? named[0].slice(0, -2).replace(/^layer '([^']+)'$/, 'layers.$1').replace(/^group '([^']+)'$/, 'groups.$1') : 'site.json';
  return { level: 'error', path, message: named ? problem.slice(named[0].length) : problem };
}

/**
 * The problems the app would find in `next` that the table on disk does not already have: those
 * stop a write. Problems already there are the table's, not the change's, so they never block a
 * fix. When the app cannot be asked, one note says the change was checked by the MCP server's own
 * rules only.
 */
export function appRefusal(dir: string, next: SiteManifest, catalog: Catalog): { errors: Issue[]; notes: Issue[] } {
  const verdict = appCheck(dir, JSON.stringify(next, null, 2) + '\n', catalog);
  if (!verdict.ran) return { errors: [], notes: [{ level: 'note', path: 'site.json', message: `Checked with this server's own rules only: ${verdict.why}, so the app could still refuse this change. Run check_table to see.` }] };
  if (!verdict.problems.length) return { errors: [], notes: [] };
  let before: string[] = [];
  if (existsSync(sitePath(dir))) {
    const now = appCheck(dir, readFileSync(sitePath(dir), 'utf8'), catalog);
    if (now.ran) before = now.problems;
  }
  const had = new Set(before);
  return { errors: verdict.problems.filter((p) => !had.has(p)).map(appIssue), notes: [] };
}

/** One of the editor's editing requests (docs/contracts/session.md, Editing). */
export interface EditRequest {
  method: string;
  params: Record<string, unknown>;
}

/** What `mrstudio table edit --json` answers. */
export interface TableEdit {
  ok: boolean;
  written?: boolean;
  changed?: boolean;
  answers?: { method: string; summary: string; id?: string }[];
  summary?: string;
  problems: string[];
  version?: string;
  /** On a dry run: the table as it would be written. */
  site?: SiteManifest;
}

/**
 * Makes editing requests on a table through the app's own command line (#1143): the same code
 * and the same rules as the editor, all of the requests or none. `why` says why it could not be
 * asked at all (no app on this computer, or one too old to have the command).
 */
export function tableEdit(dir: string, requests: EditRequest[], catalog: Catalog, summary?: string, dryRun = false): Promise<TableEdit | { why: string }> {
  const cli = findCli(catalog);
  if (!cli) return Promise.resolve({ why: 'missing' });
  const args = ['table', 'edit', dir, '--json', '--by', 'mcp', ...(dryRun ? ['--dry-run'] : []), ...(summary ? ['--summary', summary.slice(0, 120)] : [])];
  // The core layers of the checkout this server reads, when it reads one; else the app's own.
  if (catalog.root && existsSync(join(catalog.root, 'packages', 'layers'))) args.push('--layers', join(catalog.root, 'packages', 'layers'));
  return new Promise((done) => {
    const child = execFile(cli, args, { timeout: 60_000, windowsHide: true, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, NO_COLOR: '1', RUST_LOG: 'warn', RUST_BACKTRACE: '0' } }, (error, stdout, stderr) => {
      try {
        const json = JSON.parse(stdout.trim().split('\n').pop() ?? '') as TableEdit;
        if (typeof json.ok === 'boolean' && Array.isArray(json.problems)) {
          // What it wrote is what this server last saw, so its next write does not mistake it for someone else's.
          if (json.written && existsSync(sitePath(dir))) lastRead.set(resolve(dir), readFileSync(sitePath(dir), 'utf8'));
          return done(json);
        }
      } catch {
        // No answer to read: say why below.
      }
      if (/unrecognized subcommand|unexpected argument/i.test(stderr)) return done({ why: 'old' });
      done({ why: (stderr || error?.message || 'no answer').trim().split('\n')[0]! });
    });
    child.stdin?.end(JSON.stringify(requests));
  });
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

export function newSiteManifest(spec: NewSite, catalog?: Catalog): SiteManifest {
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
    layers: {},
    branding: { title: spec.title ?? spec.name },
  };
  // Each layer once in the library, placed by its kind: a base map in Base, map life At rest,
  // the rest on the controller.
  for (const { use, active, params } of spec.layers ?? [{ use: 'basemap' }, { use: 'sunlight' }]) {
    const id = freeId(manifest, use);
    manifest.layers![id] = { package: use, ...(params && Object.keys(params).length ? { settings: params } : {}) };
    const category = catalog?.layers.find((l) => l.id === use)?.manifest.category ?? (use === 'basemap' ? 'base' : undefined);
    const where = category === 'base' ? 'base' : category === 'ambient' ? 'at_rest' : 'top';
    (manifest[where] ??= []).push(where === 'top' ? { ref: id } : { ref: id, ...(active === false ? { place: { on: false } } : {}) });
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
  const manifest = newSiteManifest(spec, catalog);
  const issues = validateManifest(manifest, null, catalog).filter((i) => i.level === 'error');
  if (issues.length) return { manifest, issues, files: [] };
  mkdirSync(join(dir, 'data'), { recursive: true });
  mkdirSync(join(dir, 'requests'), { recursive: true });
  const app = appRefusal(dir, manifest, catalog);
  if (app.errors.length) return { manifest, issues: app.errors, files: [] };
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
  return { manifest, issues: [...validateManifest(manifest, dir, catalog), ...app.notes], files };
}
