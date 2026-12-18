// Changing a table through the app's command line (#1143), and the pieces the layer tools share.

import { resolve } from 'node:path';

import { z } from 'zod';

import { type Catalog } from '../core.ts';
import { didYouMeanLine } from '../capabilities.ts';
import { type EditRequest, adviceErrors, autosaveNote, olderThan, readSite, SITE_FORMAT, tableEdit, type Issue, type SiteManifest, validateManifest } from '../site.ts';
import { groupsOf, itemIds, layersOf, type Where } from '../model.ts';
import { SERVER_VERSION, type Content, reply, fail, counts } from './result.ts';

const editQueues = new Map<string, Promise<void>>();

async function serializeEdit<T>(dir: string, run: () => Promise<T>): Promise<T> {
  const key = resolve(dir);
  const previous = editQueues.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((done) => {
    release = done;
  });
  editQueues.set(key, current);
  await previous;
  try {
    return await run();
  } finally {
    release();
    if (editQueues.get(key) === current) editQueues.delete(key);
  }
}

/** `to` and `from` of the placing tools: Base, At rest, the controller's list, or a group by id. */
export const WHERE = z.string().describe('"top" (the controller\'s list), "at_rest", "base", or a group id');
/** A place by name, or `{ error }` naming the places there are. */
export const whereOf = (m: SiteManifest, text: string): Where | { error: string } => {
  if (text === 'top' || text === 'at_rest' || text === 'base') return text;
  return groupsOf(m)[text] ? { group: text } : { error: `'${text}' is not top, at_rest, base or a group. Groups: ${Object.keys(groupsOf(m)).join(', ') || 'none'}.` };
};
export const noPlace = (w: Where | { error: string } | undefined): w is { error: string } => typeof w === 'object' && 'error' in w;
export const notFound = (m: SiteManifest, id: string) => `No layer or group '${id}'.${didYouMeanLine(itemIds(m), id)} Library: ${itemIds(m).join(', ') || 'empty'}.`;

/** The library and where each item sits, in a few lines (bottom first: Base, At rest, then the controller's list). */
export function sceneLines(m: SiteManifest): string[] {
  const line = (label: string, refs: { ref: string; place?: { on?: boolean | null } | null }[] | undefined) => (refs?.length ? [`${label}: ${refs.map((r) => `${r.ref}${r.place?.on === false ? ' (off)' : ''}`).join(', ')}`] : []);
  return [
    ...line('base', m.base),
    ...line('at_rest', m.at_rest),
    ...line('top', m.top),
    ...Object.entries(groupsOf(m)).map(([id, g]) => `group ${id} (${g.kind}): ${g.members.map((x) => x.ref).join(', ') || 'empty'}`),
    `library: ${Object.entries(layersOf(m)).map(([id, l]) => `${id} (${l.package ?? 'blocks'})`).join(', ') || 'empty'}`,
  ];
}

/** A place as the editor's requests name one. */
export const placeOf = (where: Where, index?: number) => ({ in: typeof where === 'string' ? where : where.group, ...(index === undefined ? {} : { index }) });


/**
 * Makes `editTable` for one server: the catalog it reads and how it resolves a folder.
 */
export function makeEditTable(catalog: Catalog, at: (p: string) => string) {
  /**
   * Changes the table's layers and where they sit with the editor's own requests, through the
   * app's command line (#1143): the app's code makes the change and the app's rules check it, so
   * this server holds no copy of either. `plan` reads the table and says which requests to make
   * and how to word the result (a string says what is wrong before anything is asked).
   */
  async function editTableNow(site: string, plan: (manifest: SiteManifest) => string | TablePlan): Promise<Content> {
    const dir = at(site);
    let manifest: SiteManifest;
    try {
      manifest = readSite(dir);
    } catch (error) {
      return fail((error as Error).message);
    }
    if (typeof manifest.format === 'number' && manifest.format < SITE_FORMAT) {
      return fail(`This site is in the older site format ${manifest.format}.`, undefined, { code: 'old_site_format', next: [`Convert it once with MR Studio 0.88, the last version that converts (\`mrstudio convert <table folder>\`), then try again.`] });
    }
    manifest.layers = layersOf(manifest);
    const planned = plan(manifest);
    if (typeof planned === 'string') return fail(planned, undefined, { code: 'not_found', next: ['Call get_table for the library and where each item sits, or explore (action layers) for layers to add.'] });
    // What the tool itself found wrong with what was asked (a setting no control has): nothing is asked of the app.
    const bad = planned.issues?.filter((i) => i.level === 'error') ?? [];
    if (bad.length) return fail(`Not saved, nothing was written. ${bad.slice(0, 3).map((i) => `${i.path}: ${i.message}`).join('; ')}.`, { saved: false, issues: bad }, { code: 'invalid_params', next: ['Fix the issues listed and call the tool again; nothing was written.'] });
    // Asked twice: once without writing, so that what this server knows beyond the app's rules (a
    // file a setting names that is not there) can still refuse the change, then for real.
    // A change to the table's own settings is held to every check; one to the layers, to theirs.
    const wide = planned.requests.some((r) => r.method === 'table.set');
    const trial = await tableEdit(dir, planned.requests, catalog, planned.summary, true);
    if (!('why' in trial) && trial.ok && trial.site) {
        const had = new Set(adviceErrors(manifest, dir, catalog).map((i) => `${i.path}: ${i.message}`));
        const errors = adviceErrors(trial.site, dir, catalog).filter((i) => (wide || /^(layers|groups|base|at_rest|top|labels|data)/.test(i.path)) && !had.has(`${i.path}: ${i.message}`));
        if (errors.length) return fail(`Not saved, nothing was written: the change would leave the table invalid. ${errors.slice(0, 3).map((i) => `${i.path}: ${i.message}`).join('; ')}.`, { saved: false, issues: errors }, { code: 'would_invalidate', next: ['Fix the issues listed and call the tool again; nothing was written.'] });
    }
    const done = 'why' in trial || !trial.ok ? trial : await tableEdit(dir, planned.requests, catalog, planned.summary);
    if ('why' in done) {
      if (done.why === 'missing') return fail('Not saved, nothing was written: changing a table needs the MR Studio app on this computer, which was not found.', { saved: false }, { code: 'needs_app', recoverable: false, next: ['Install MR Studio (or set MRSTUDIO_CLI to its mrstudio command line), then try again. Reading a table, exploring and planning work without it.'] });
      if (done.why === 'old') return fail('Not saved, nothing was written: the MR Studio app on this computer is older than this server.', { saved: false }, { code: 'needs_app', recoverable: false, next: ['Update MR Studio, then try again.'] });
      return fail(`Not saved, nothing was written: MR Studio's command line failed (${done.why}).`, { saved: false }, { code: 'needs_app', next: ['Try again; if it keeps failing, check the MR Studio app starts.'] });
    }
    if (!done.ok) {
      // A request the app's command line does not know yet: the app is older than this server.
      const unknown = done.problems.some((p) => /unknown method|unknown field|unknown variant/.test(p));
      if (unknown && done.version && SERVER_VERSION !== '0.0.0-dev' && olderThan(done.version, SERVER_VERSION)) {
        return fail(`Not saved, nothing was written: the MR Studio app on this computer (${done.version}) is older than this server (${SERVER_VERSION}) and does not know this change yet.`, { saved: false, app: done.version, server: SERVER_VERSION }, { code: 'needs_app', recoverable: false, next: ['Update MR Studio (in the app, Updates › Check now, or the latest installer), then try again.'] });
      }
      const problems = done.problems.map((p) => ({ level: 'error' as const, path: 'site.json', message: p }));
      return fail(`Not saved, nothing was written: MR Studio would refuse it. ${done.problems.slice(0, 3).join('; ')}.`, { saved: false, issues: problems }, { code: 'app_would_refuse', next: ['Fix what it names and call the tool again; nothing was written.'] });
    }
    const after = readSite(dir);
    after.layers = layersOf(after);
    const ids = (done.answers ?? []).map((a) => a.id);
    const issues = validateManifest(after, dir, catalog);
    const made = planned.id?.(ids);
    return reply(`${planned.message(ids, after)} Site is ${counts(issues)}. MR Studio would open it.${autosaveNote(dir)}`, { ...(made ? { id: made } : {}), scene: sceneLines(after), issues: [...(planned.issues ?? []), ...issues.filter((i) => i.level !== 'note')] });
  }
  return (site: string, plan: (manifest: SiteManifest) => string | TablePlan) =>
    serializeEdit(at(site), () => editTableNow(site, plan));
}

/**
 * Merge patches that set `given` over `old` as these tools mean it: null removes a key and a
 * value replaces the old one whole. The app's merge goes into objects key by key, so a key
 * whose new value is an object is taken out `first`; with `all`, every old key is.
 */
export const replacing = (old: Record<string, unknown> | null | undefined, given: Record<string, unknown>, all = false) => {
  const isObject = (v: unknown) => typeof v === 'object' && v !== null && !Array.isArray(v);
  const first = Object.fromEntries(Object.keys(old ?? {}).filter((k) => all ? !(k in given) || isObject(given[k]) : isObject(given[k])).map((k) => [k, null]));
  return { first: Object.keys(first).length ? first : undefined, then: given };
};

/** What a tool asks of the app, and how it words the result. */
export interface TablePlan {
  requests: EditRequest[];
  /** The reply's first words, from the ids the requests made and the table as it now is. */
  message: (ids: (string | undefined)[], after: SiteManifest) => string;
  id?: (ids: (string | undefined)[]) => string | undefined;
  /** Notes and warnings of the tool's own (a setting it left out); an error stops it before the app is asked. */
  issues?: Issue[];
  /** The change in a few words, for the app's Version history. */
  summary?: string;
}

/** A card change as the app merges one: fields trimmed, null removes one. A string says what is wrong. */
export const SOUND = z
.object({
  play: z.union([z.object({ file: z.string() }), z.object({ column: z.string() }), z.object({ builtin: z.string() })]),
  when: z.enum(['showing', 'value', 'motion', 'tap']).optional(),
  volume: z.number().min(0).max(1).optional(),
  reach_m: z.number().positive().optional(),
})
.describe("A layer's sound: play { file: 'data/sounds/wind.mp3' } | { column } | { builtin }, when showing (loops while it shows) | value (as loud as its values say) | motion | tap, volume 0 to 1 (default 0.6). null removes it");
export const CARD_KEYS = ['name', 'description', 'icon', 'credit', 'source', 'notes', 'legend', 'info'];
export function cardPatch(change: Record<string, unknown>): Record<string, unknown> | string {
  const patch: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(change)) {
    if (!CARD_KEYS.includes(k)) return `A card has no '${k}' (${CARD_KEYS.join(', ')}).`;
    if (k === 'legend' && v !== null && !['auto', 'full', 'compact', 'off'].includes(String(v))) return `card.legend is 'auto', 'full', 'compact' or 'off'.`;
    patch[k] = typeof v === 'string' ? v.trim() : v;
  }
  return patch;
}
export const CARD = z.record(z.string(), z.unknown()).describe('What people read: { name, description, icon, credit, source, notes, legend, info: [{ title, text }] }. At the top level it is the controller button; in a slideshow, the slide\'s title, caption, source and the guide\'s notes; in a set or reveal, the name on the visitor\'s switch. Fields merge; null removes one.');
