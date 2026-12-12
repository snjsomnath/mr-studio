// The MR Studio MCP server: tools, prompts and resources over one core catalog.

import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { existsSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { z } from 'zod';

import { changelogVersions, loadCatalog, type Catalog, type CoreOptions, type LayerEntry } from './core.ts';
import { buildCapabilities, closestIds, didYouMeanLine, parsePatterns, rank, withSite, type Capability } from './capabilities.ts';
import { assessExperience, buildExperience, type BuildResult, type ExperiencePlan } from './experience.ts';
import { DEV_KINDS, DUPLICATE_AT, KIND_ALIASES, searchIssues, submitDevDraft, writeDevDraft, type DevKind, type DevRequest, type SubmitOutcome } from './devrequests.ts';
import { checkLayerPackage, searchSdk } from './devlayer.ts';
import { KNOWN, knownOfSite, layerNeeds, missingKnown } from './analyses.ts';
import { knownNeeds } from '../../sdk/src/types.ts';
import { describeDataFile, listSiteFiles } from './files.ts';
import { FEATURE_CARDS, layerCards, readSignals, suggest } from './suggest.ts';
import { RECIPE_VOCABULARY, asRecipe, expandLooks, legendFor } from './recipe.ts';
import { brainstormPrompt, buildCodeLayerPrompt, buildControllerAppPrompt, buildFromDataPrompt, compareScenariosPrompt, designExperiencePrompt, planWorkshopPrompt, dashboardPrompt, newProjectPrompt, requestPrompt, serverInstructions } from './prompts.ts';
import { CORE_REPO } from './requests.ts';
import { DATA_FORMATS } from '../../sdk/src/data/data-formats.ts';
import { SLOT_WORDS, lookOf, sortFiles, targetsOf } from '../../sdk/src/data/sort-files.ts';
import { type EditRequest, appRefusal, autosaveNote, autosaveOff, availableLayers, checkParams, createSite, dropNote, findCli, findLayer, installedAppVersion, layerFor, leaveNote, listVersions, olderThan, previewPlan, readSite, restoreVersion, runCli, runCliJson, SITE_FORMAT, tableEdit, type Issue, type SiteManifest, validateManifest, validateSiteDir, writeSite } from './site.ts';
import type { Data, Layer, Service } from '../../sdk/src/site-types.ts';
import { dataUsers, freeId, groupsOf, ID, itemIds, itemName, layersOf, listAt, placesText, spotsOf, whereText, type Where } from './model.ts';
import type { Control, SiteFeed } from '../../sdk/src/types.ts';
import { FEED_ROLES, fieldsOf, guessMapping, itemsToGeojson, mappingHasTimes, mapRows, type FeedMapping } from '../../sdk/src/feeds/feed-map.ts';
import { readRows } from '../../sdk/src/data/readers.ts';
import { placeItems, readVenues, venuesCsv, type Venue } from '../../sdk/src/feeds/venues.ts';
import { categoryCounts } from '../../sdk/src/feeds/feed-groups.ts';
import { FEED_PRESETS, eventsLayer, feedPreset } from '../../sdk/src/feeds/feed-presets.ts';
import { layerOf } from '../../sdk/src/recipe/recipe-layer.ts';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

// The package version (the core release it was built with), stamped in by scripts/build.mjs.
declare const __MRSTUDIO_SERVER_VERSION__: string | undefined;
export const SERVER_VERSION = typeof __MRSTUDIO_SERVER_VERSION__ === 'string' ? __MRSTUDIO_SERVER_VERSION__ : '0.0.0-dev';

export interface ServerOptions extends CoreOptions {
  /** Folder that relative site paths are resolved against. */
  project?: string;
  /** Also list the tools for code layers and services (#863): --developer or MRSTUDIO_DEVELOPER=1. */
  developer?: boolean;
}

type Content = { content: { type: 'text'; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };

/**
 * Why a tool refused, in one shape for every tool (#325): a code a model can branch on, the
 * message in words, whether trying again differently can work, and what to do next.
 */
export interface ToolError {
  code: string;
  message: string;
  recoverable: boolean;
  next: string[];
}

/** Every tool's result carries at least these; the rest of the fields are the tool's own. */
const RESULT = z.looseObject({
  ok: z.boolean().describe('false: refused or failed, see error'),
  summary: z.string().describe('One line on what happened'),
  error: z
    .object({ code: z.string(), message: z.string(), recoverable: z.boolean(), next: z.array(z.string()) })
    .optional(),
});

/** Every tool's `site`: the table folder (#858). */
const SITE = z.string().describe('Table folder (holds site.json)');

const ISSUE = z.object({ level: z.enum(['error', 'warning', 'note']), path: z.string(), message: z.string() });

/**
 * The main tools' own result fields (#858), on top of RESULT, so a client can rely on them. Each is
 * optional because a tool answers differently per action or part; the description says when.
 */
const OUTPUT: Record<string, z.ZodTypeAny> = {
  // get_table: by part. summary: name, data, library, scene, issues; files: files; full: library, scene, issues, manifest.
  get_table: RESULT.extend({
    name: z.string().optional(),
    library: z.array(z.looseObject({ id: z.string(), use: z.string(), name: z.string() })).optional(),
    scene: z.record(z.string(), z.unknown()).optional(),
    issues: z.array(ISSUE).optional(),
    files: z.array(z.looseObject({ path: z.string(), kind: z.string(), used_by: z.array(z.string()) })).optional(),
  }),
  check_table: RESULT.extend({
    valid: z.boolean().optional(),
    issues: z.array(ISSUE).optional(),
    cli: z.looseObject({ ran: z.boolean(), ok: z.boolean().optional() }).optional(),
  }),
  plan_experience: RESULT.extend({
    verdict: z.enum(['buildable', 'buildable_with_setup', 'partly_buildable', 'needs_development']).optional(),
    next: z.array(z.string()).optional(),
  }),
};

function asFields(data: unknown): Record<string, unknown> {
  if (data === undefined) return {};
  if (data && typeof data === 'object' && !Array.isArray(data)) return data as Record<string, unknown>;
  return { result: data };
}

/** Compact JSON: indentation nearly doubles a result's tokens (get_table 34 KB pretty, 18 KB compact) and models read either (#857). */
function text(summary: string, data?: unknown): string {
  return data === undefined ? summary : `${summary}\n\n${typeof data === 'string' ? data : JSON.stringify(data)}`;
}

function reply(summary: string, data?: unknown): Content {
  return { content: [{ type: 'text', text: text(summary, data) }], structuredContent: { ok: true, summary, ...asFields(data) } };
}

function fail(message: string, data?: unknown, how: Partial<Omit<ToolError, 'message'>> = {}): Content {
  const error: ToolError = { code: how.code ?? 'refused', message, recoverable: how.recoverable ?? true, next: how.next ?? [] };
  const next = error.next.length ? `\nNext: ${error.next.join(' ')}` : '';
  return {
    content: [{ type: 'text', text: text(`${message}${next}`, data) }],
    structuredContent: { ok: false, summary: message, error, ...asFields(data) },
    isError: true,
  };
}

/**
 * What each tool does to the world (MCP tool annotations). Every tool is listed; a test checks
 * that none is missing. Writes touch only the site folder unless openWorldHint says otherwise.
 */
type ToolAnnotations = { readOnlyHint: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint: boolean };
const ANNOTATIONS: Record<string, ToolAnnotations> = {
  overview: { readOnlyHint: true, openWorldHint: false },
  read_doc: { readOnlyHint: true, openWorldHint: false },
  whats_new: { readOnlyHint: true, openWorldHint: false },
  list_layers: { readOnlyHint: true, openWorldHint: false },
  describe_layer: { readOnlyHint: true, openWorldHint: false },
  find_capabilities: { readOnlyHint: true, openWorldHint: false },
  describe_capability: { readOnlyHint: true, openWorldHint: false },
  suggest_features: { readOnlyHint: true, openWorldHint: false },
  assess_experience: { readOnlyHint: true, openWorldHint: false },
  find_related_issues: { readOnlyHint: true, openWorldHint: true },
  list_site_files: { readOnlyHint: true, openWorldHint: false },
  import_data: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  add_media: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  export_starter_pack: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  add_sound: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  sdk_reference: { readOnlyHint: true, openWorldHint: false },
  create_layer: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  check_layer: { readOnlyHint: true, openWorldHint: false },
  build_layer: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  preview_layer: { readOnlyHint: true, openWorldHint: false },
  add_service: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  add_feed: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  draft_development_request: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  submit_development_request: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  build_experience: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  create_site: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  get_site: { readOnlyHint: true, openWorldHint: false },
  update_site: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  list_versions: { readOnlyHint: true, openWorldHint: false },
  restore_version: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  add_layer: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  set_layer: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  set_data: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  move_layer: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  remove_layer: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  copy_layer: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  set_group: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  save_blocks_layer: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  validate_site: { readOnlyHint: true, openWorldHint: false },
  preview_site: { readOnlyHint: true, openWorldHint: false },
};

/** The task tools (#863): what an author does, each calling the implementations above. */
export const TASK_ANNOTATIONS: Record<string, ToolAnnotations> = {
  explore: { readOnlyHint: true, openWorldHint: false },
  plan_experience: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  start_table: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  get_table: { readOnlyHint: true, openWorldHint: false },
  edit_layer: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  design_look: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  add_files: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  table_settings: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  check_table: { readOnlyHint: true, openWorldHint: false },
  history: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  request_feature: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
};
/** Older tools still listed as they are: their task needs nothing more. */
const LISTED = new Set(['read_doc']);
/** Code layers, services, feeds and the designers' pack: listed with --developer (#863). */
const DEVELOPER_TOOLS = new Set(['sdk_reference', 'create_layer', 'check_layer', 'build_layer', 'preview_layer', 'add_service', 'add_feed', 'export_starter_pack']);
/** What a client lists by default. */
export const TOOL_NAMES = [...Object.keys(TASK_ANNOTATIONS), ...LISTED];

function counts(issues: Issue[]): string {
  const e = issues.filter((i) => i.level === 'error').length;
  const w = issues.filter((i) => i.level === 'warning').length;
  return e ? `${e} error${e > 1 ? 's' : ''}, ${w} warning${w === 1 ? '' : 's'}` : w ? `valid, ${w} warning${w > 1 ? 's' : ''}` : 'valid';
}

/** What `mrstudio import --json` answers. */
interface ImportReport {
  ok?: boolean;
  error?: string;
  summary?: string;
  issues?: { severity: string; message: string; fix?: string }[];
  preview?: unknown;
  [key: string]: unknown;
}

function layerSummary(l: LayerEntry, catalog: Catalog) {
  const m = l.manifest;
  return {
    use: l.use,
    name: m.name,
    description: m.description,
    origin: l.origin,
    category: m.category,
    analysis: m.analysis,
    needs: layerNeeds(m, catalog.analyses),
    controls: (m.controls ?? []).map((c) => c.id),
    tools: (m.tools ?? []).map((t) => t.id ?? t.type),
    panels: (m.panels ?? []).map((p) => p.id),
  };
}

export function createServer(options: ServerOptions = {}): { server: McpServer; catalog: Catalog } {
  const project = resolve(options.project ?? process.env.MRSTUDIO_PROJECT ?? process.cwd());
  const catalog = loadCatalog({ ...options, searchFrom: [...(options.searchFrom ?? []), project] });
  const at = (p: string) => (isAbsolute(p) ? p : resolve(project, p));

  const server = new McpServer({ name: 'mrstudio', title: 'MR Studio', version: SERVER_VERSION }, { instructions: serverInstructions(catalog) });

  // Every tool gets its annotations from ANNOTATIONS and the shared result schema (#325).
  // The SDK types each tool's callback from its own input schema; this wrapper serves every tool, so it
  // cannot name one. These are the only loose types left in the server (#543).
  /* eslint-disable @typescript-eslint/no-explicit-any */
  // Every implementation is kept in `impl`; the task tools (#863) call them. Only the task tools,
  // read_doc are listed by default, and the developer set with --developer.
  const developer = options.developer ?? process.env.MRSTUDIO_DEVELOPER === '1';
  const impl = new Map<string, { schema: z.ZodTypeAny; run: (args: any, extra: any) => Promise<Content> | Content }>();
  const tool = <S extends z.ZodRawShape>(name: string, config: { title: string; description: string; inputSchema: S; outputSchema?: unknown }, cb: (args: z.infer<z.ZodObject<S>>, extra: any) => any) => {
    const annotations = ANNOTATIONS[name];
    if (!annotations) throw new Error(`Tool '${name}' has no entry in ANNOTATIONS`);
    const run = HINT_AFTER.has(name) ? withHint(cb as any) : cb;
    impl.set(name, { schema: z.object(config.inputSchema), run });
    if (!(LISTED.has(name) || (developer && DEVELOPER_TOOLS.has(name)))) return;
    server.registerTool(name, { ...config, outputSchema: (config.outputSchema ?? RESULT) as any, annotations: { title: config.title, ...annotations } }, run as any);
  };

  // ---- Suggestions (#477) ----
  // After a big step, one quiet "you might also like", never the same one twice in a session.
  const HINT_AFTER = new Set(['create_site', 'import_data', 'add_layer', 'update_site', 'build_experience']);
  const hinted = new Set<string>();
  const signalsFor = (dir: string | null) => {
    if (!dir) return null;
    try {
      const m = readSite(dir);
      return readSignals(m, (use) => {
        const l = findLayer(catalog, dir, use, m)?.manifest;
        return { data: l ? knownNeeds({ needs: layerNeeds(l, catalog.analyses) }) : [], category: l?.category };
      });
    } catch {
      return null;
    }
  };
  const cardsFor = (site?: string) => [...FEATURE_CARDS, ...layerCards(capabilitiesFor(site))];
  function withHint(cb: (args: any, extra: any) => Promise<Content>) {
    return async (args: any, extra: any): Promise<Content> => {
      const out = await cb(args, extra);
      const sc = out.structuredContent as Record<string, unknown> | undefined;
      const site: string | undefined = args?.site ?? args?.dir;
      if (!sc?.ok || !site) return out;
      const signals = signalsFor(at(site));
      if (!signals) return out;
      const pick = suggest(cardsFor(site), String(args?.goal ?? ''), signals, site, 12).suggestions.find((x) => !hinted.has(x.id));
      if (!pick) return out;
      hinted.add(pick.id);
      sc.you_might_also_like = pick;
      (out.content[0] as { text: string }).text += `\nYou might also like: ${pick.name}. ${pick.reason}. Offer it if it fits their idea; do not switch it on unasked (explore (action suggest) gives more).`;
      return out;
    };
  }
  /* eslint-enable @typescript-eslint/no-explicit-any */


  // ---- Knowledge ----

  tool(
    'overview',
    {
      title: 'MR Studio overview',
      description: 'Start here. What MR Studio is, how a project is structured, what this core offers, and the workflow for building a project with these tools.',
      inputSchema: {},
    },
    async () => {
      // A server older than the app beside it misses what the app can do (#852): say so first.
      const app = installedAppVersion(catalog);
      const known = app && SERVER_VERSION !== '0.0.0-dev';
      const stale = known && olderThan(SERVER_VERSION, app)
        ? `This MR Studio server is ${SERVER_VERSION}, older than the MR Studio app on this computer (${app}). Tell the user to update it: for npx, use "@mrstudio/mcp@latest" in the client's settings and restart the client; for the Claude Desktop extension, install mr-studio.mcpb from the latest release. Keep only one of the two.\n\n`
        : '';
      // And the other way (#970): a newer server describes layers, settings and fixes the app
      // doesn't have yet, and can write a table the app can't fully open or show.
      const behind = known && !stale && olderThan(app, SERVER_VERSION)
        ? `The MR Studio app on this computer (${app}) is older than this server (${SERVER_VERSION}). Tell the user to update the app first: in MR Studio, Updates › Check now, or the latest installer from https://github.com/snjsomnath/mr-studio/releases/latest. Until then, what this server describes may not be in the app yet, and tables it writes may not open or show fully there.\n\n`
        : '';
      return reply(stale + behind + serverInstructions(catalog), {
        server: { version: SERVER_VERSION, app: app ?? 'not found', ...(stale ? { update: true } : {}), ...(behind ? { update_app: true } : {}) },
        core: { version: catalog.version, source: catalog.source, root: catalog.root, site_format: SITE_FORMAT },
        project_folder: project,
        layers: catalog.layers.map((l) => `${l.id}: ${l.manifest.description ?? ''}`),
        kernels: catalog.kernels,
        planned_kernels: catalog.plannedKernels,
        blocks: {
          built: catalog.blocks.filter((b) => b.status === 'built').map((b) => b.id),
          planned: catalog.blocks.filter((b) => b.status === 'planned').map((b) => b.id),
        },
        docs: Object.keys(catalog.docs),
        cli: findCli(catalog) ?? 'not found (install the MR Studio app, or set MRSTUDIO_CLI)',
      });
    },
  );

  tool(
    'read_doc',
    {
      title: 'Read an MR Studio doc',
      description: 'Read the reference: "concepts" (the three surfaces, what goes where, read it first), "patterns" or "patterns/<id>" (experience shapes that work at a table), "schema/recipe" (every block, prop, colour, ramp and icon a design_look recipe may use), "schema/site" (the keys site.json takes), "data-formats", a contract such as "contracts/site", "contracts/layer", "contracts/dashboard", "contracts/expressions", a Help guide such as "guide/13-controller-pages", "roadmap" or "changelog". Call with no name to list them.',
      inputSchema: { name: z.string().optional().describe('e.g. "concepts", "schema/recipe", "contracts/site"') },
    },
    async ({ name }) => {
      const reference = ['concepts', 'patterns', 'schema/recipe', 'schema/site', 'data-formats'];
      if (!name) return reply('Reference and docs in this core:', [...reference, ...patterns().map((p) => `patterns/${p.id}`), ...Object.keys(catalog.docs)]);
      const key = name.toLowerCase().replace(/\.md$/, '').replace(/^(docs\/|mrstudio:\/\/)/, '');
      // The resources' content, for clients whose model cannot read resources itself (#855).
      if (key === 'concepts') return { ...reply('Concepts.', { name: key }), content: [{ type: 'text' as const, text: catalog.docs['experience-design'] ?? 'docs/experience-design.md is missing from this core.' }] };
      if (key === 'patterns') return reply('Experience patterns: read one with read_doc "patterns/<id>".', patterns().map((p) => ({ id: p.id, name: p.name, uses: p.capabilities })));
      if (key.startsWith('patterns/')) {
        const p = patterns().find((x) => x.id === key.slice(9));
        return p ? { ...reply(`Pattern '${p.id}'.`, { name: key }), content: [{ type: 'text' as const, text: p.text }] } : fail(`No pattern '${key.slice(9)}'.${didYouMeanLine(patterns().map((x) => x.id), key.slice(9))} Patterns: ${patterns().map((x) => x.id).join(', ')}`, undefined, { code: 'unknown_doc', next: ['Call read_doc "patterns" to list them.'] });
      }
      if (key === 'schema/recipe') return reply('The recipe vocabulary for design_look.', RECIPE_VOCABULARY);
      if (key === 'schema/site') return reply('The keys site.json takes at each level.', catalog.siteSchema ?? {});
      if (key === 'data-formats') return { ...reply('Data formats.', { name: key }), content: [{ type: 'text' as const, text: DATA_FORMATS.map((f) => `## ${f.name} (\`${f.dataset}\`, ${f.files})\n\n${f.example}`).join('\n\n') }] };
      const text = catalog.docs[key] ?? catalog.docs[`contracts/${key}`];
      return text ? { ...reply(`Doc '${name}'.`, { name, text }), content: [{ type: 'text' as const, text }] } : fail(`No doc '${name}'.${didYouMeanLine([...reference, ...Object.keys(catalog.docs)], key)}`, { docs: [...reference, ...Object.keys(catalog.docs)] }, { code: 'unknown_doc', next: ['Read one of the names suggested, or call read_doc with no name to list them all.'] });
    },
  );

  tool(
    'whats_new',
    {
      title: "What's new in MR Studio",
      description: 'What changed in the core, newest first, from CHANGELOG.md: new layers, settings and fixes per version, and the notes merged since the last version. Use it when someone asks for something that may have been built recently, or to tell a team what an update brings.',
      inputSchema: {
        since: z.string().optional().describe('Only versions newer than this one, e.g. "0.3.0"'),
        limit: z.number().int().positive().optional().describe('How many versions (default 5)'),
      },
    },
    async ({ since, limit }) => {
      const newer = (v: string) => {
        if (!since) return true;
        const a = v.split(/[.-]/).map(Number);
        const b = since.replace(/^v/, '').split(/[.-]/).map(Number);
        for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
        return false;
      };
      const versions = changelogVersions(catalog.changelog ?? '').filter((v) => newer(v.version)).slice(0, limit ?? 5);
      const pending = catalog.pending ?? [];
      if (!versions.length && !pending.length) return reply(`Nothing newer${since ? ` than ${since}` : ''} is recorded in this core (${catalog.version}).`);
      return reply(
        `Core ${catalog.version}. ${versions.length} version${versions.length === 1 ? '' : 's'}${pending.length ? `, and ${pending.length} change${pending.length === 1 ? '' : 's'} merged but not yet released` : ''}.`,
        { versions, unreleased: pending },
      );
    },
  );

  tool(
    'list_layers',
    {
      title: 'List layers',
      description: 'Layers that can go into a scene: the core layers of this MR Studio version (plus a site\'s own, if a site is given), each with the known data it needs; the analyses the app runs (sunlight, wind, stormwater, cool paths, isovist) with the known data each needs and, with a site, what that site still lacks (an analysis is offered only once its needs are met); and the planned layers on the roadmap with what each reuses.',
      inputSchema: {
        site: z.string().optional().describe('Site folder, to include its own layers'),
        include_roadmap: z.boolean().optional().describe('Include planned roadmap layers (default true)'),
      },
    },
    async ({ site, include_roadmap }) => {
      const layers = availableLayers(catalog, site ? at(site) : null).map((l) => layerSummary(l, catalog));
      const has = site ? knownOfSite(readSite(at(site))) : null;
      const analyses = catalog.analyses.map((a) => ({ ...a, ...(has ? { missing: missingKnown(a.needs, has).map((k) => ({ known: k, words: KNOWN[k].words, how: KNOWN[k].how })) } : {}) }));
      const roadmap = include_roadmap === false ? undefined : catalog.roadmap.filter((r) => !r.built).map((r) => ({ section: r.section, layer: r.layer, kernel: r.kernel, blocks: r.blocks }));
      return reply(`${layers.length} layer${layers.length === 1 ? '' : 's'} available now${roadmap ? `, ${roadmap.length} planned` : ''}. Use edit_layer (action describe) for controls before setting params.`, { available: layers, analyses, planned: roadmap });
    },
  );

  tool(
    'describe_layer',
    {
      title: 'Describe a layer',
      description: 'The full manifest of a layer: controls (with types, ranges, options and defaults), tools, the known data it needs (needs, and the analysis it draws), TV panels. Use it before choosing params.',
      inputSchema: {
        layer: z.string().describe('Core layer id, or ./layers/<name> for a site layer'),
        site: z.string().optional().describe('Site folder, needed for site layers'),
      },
    },
    async ({ layer, site }) => {
      const found = findLayer(catalog, site ? at(site) : null, layer);
      if (!found) return fail(`No layer '${layer}'.${didYouMeanLine(catalog.layers.map((l) => l.id), layer)} Core layers: ${catalog.layers.map((l) => l.id).join(', ')}.`, undefined, { code: 'unknown_layer', next: ['Pick one of the core layers, or explore and plan_experience for something new.'] });
      return reply(`${found.manifest.name} (${found.origin} layer). Params are the control ids; set them in the site's layer entry.`, found.manifest);
    },
  );


  // ---- Capabilities (#326) ----

  const siteFacts = (dir: string | null) => {
    if (!dir) return null;
    try {
      const m = readSite(dir);
      return {
        data: new Set<string>([...Object.keys(m.data ?? {}), ...(['buildings', 'trees', 'terrain', 'mesh'] as const).filter((k) => m.scene?.[k])]),
        services: new Set<string>((Array.isArray(m.services) ? m.services : []).map((x) => x?.id).filter(Boolean)),
        entries: (m.data ?? {}) as Record<string, unknown>,
      };
    } catch {
      return null;
    }
  };
  const capabilitiesFor = (site?: string) => {
    const dir = site ? at(site) : null;
    const extra = dir ? availableLayers(catalog, dir).filter((l) => l.origin !== 'core') : [];
    const facts = siteFacts(dir);
    return buildCapabilities(catalog, extra).map((c) => withSite(c, facts));
  };
  const brief = (c: Capability) => ({
    id: c.id,
    name: c.name,
    status: c.status,
    ...(c.use ? { use: c.use } : {}),
    purpose: c.purpose ?? c.summary,
    ...(c.questions.length ? { questions: c.questions } : {}),
    surfaces: c.surfaces,
    ...(c.interactions.length ? { interactions: c.interactions } : {}),
    ...(c.requires.length ? { requires: c.requires } : {}),
    ...(c.pairs_with.length ? { pairs_with: c.pairs_with } : {}),
    ...(c.limitations.length ? { limitations: c.limitations } : {}),
    evidence: c.evidence,
  });
  const KINDS = ['layer', 'block', 'kernel', 'site', 'constraint'] as const;
  const STATUSES = ['available', 'needs_setup', 'planned', 'unsupported'] as const;

  tool(
    'find_capabilities',
    {
      title: 'Find what MR Studio can do for a goal',
      description:
        'Search everything MR Studio can do (layers, building blocks, kernels, site features) and what it cannot (planned items, constraints) for a goal, question or idea in plain words, e.g. "help residents see how a new development changes sun and wind". Returns ranked capabilities, each with why it matched, its status from the code (available, needs_setup, planned, unsupported), what it needs (data, keys, services), what the table, controller and phones do, what it pairs with, and the files that prove it. Use it before proposing an experience; a planned or unsupported capability is a development request, never something to configure. With site, requirements say whether that site meets them.',
      inputSchema: {
        goal: z.string().optional().describe('What the people at the table should see, understand or do, in plain words'),
        kind: z.enum(KINDS).optional().describe('Only this kind'),
        surface: z.enum(['table', 'controller', 'phone']).optional().describe('Only capabilities that use this surface'),
        status: z.enum(STATUSES).optional().describe('Only this status'),
        site: z.string().optional().describe('Site folder: check requirements against its data and services'),
        limit: z.number().int().positive().max(50).optional().describe('How many (default 12; all when no goal)'),
      },
    },
    async ({ goal, kind, surface, status, site, limit }) => {
      let caps = capabilitiesFor(site);
      if (kind) caps = caps.filter((c) => c.kind === kind);
      if (surface) caps = caps.filter((c) => Boolean(c.surfaces[surface]));
      if (status) caps = caps.filter((c) => c.status === status);
      if (!goal) {
        const list = caps.slice(0, limit ?? caps.length).map(brief);
        return reply(`${list.length} capabilit${list.length === 1 ? 'y' : 'ies'}${kind ? ` of kind ${kind}` : ''}.`, { matches: list });
      }
      const ranked = rank(caps, goal).slice(0, limit ?? 12);
      if (!ranked.length) {
        return reply('Nothing in MR Studio matches those words. If it is truly missing, it is a development request: request_feature (action search), then request_feature (action draft).', { matches: [] });
      }
      const matches = ranked.map((m) => ({ ...brief(m.capability), matched: m.why }));
      const counts = STATUSES.map((st) => [st, matches.filter((x) => x.status === st).length] as const).filter(([, n]) => n);
      return reply(`${matches.length} matches (${counts.map(([st, n]) => `${n} ${st}`).join(', ')}). Read purpose and questions to judge fit; a match on words is not a match on intent.`, {
        matches,
        patterns: 'mrstudio://patterns lists experience shapes (compare today and the proposal, map it together…) that combine these',
      });
    },
  );

  tool(
    'describe_capability',
    {
      title: 'Describe one capability',
      description: 'Everything known about one capability by id (from explore): purpose, questions it answers, status and why, requirements, surfaces, interactions, what it uses and pairs with, limits, example sites that use it, evidence files and related issues. For a layer, also its controls (the params a site sets).',
      inputSchema: {
        id: z.string().describe('e.g. "layer:sunlight", "block:phone-tools", "kernel:thermal", "site:ribbons", "constraint:table-3d"'),
        site: z.string().optional().describe('Site folder, to check requirements and include its own layers'),
      },
    },
    async ({ id, site }) => {
      const caps = capabilitiesFor(site);
      const key = id.includes(':') ? id : `layer:${id}`;
      const c = caps.find((x) => x.id === key || (x.use !== undefined && x.use === id));
      if (!c) {
        const near = closestIds(caps, id);
        return fail(`No capability '${id}'.${didYouMeanLine(near, id)}`, { similar: near }, { code: 'unknown_capability', next: ['Use one of the similar ids, or explore with a goal.'] });
      }
      const layer = c.kind === 'layer' && c.use ? findLayer(catalog, site ? at(site) : null, c.use) : undefined;
      const controls = layer ? (layer.manifest.controls ?? []).map((control) => {
        // Whichever kind of control it is: the fields some kinds have.
        const x = control as Control & { default?: unknown; options?: { value: string }[]; min?: number; max?: number };
        return { id: x.id, type: x.type, label: x.label, default: x.default, ...(x.phone ? { phone: true } : {}), ...(x.options ? { options: x.options.map((o) => o?.value ?? o) } : {}), ...(x.min !== undefined ? { min: x.min, max: x.max } : {}) };
      }) : undefined;
      const examples = (catalog.examples ?? []).filter((e) => c.examples.includes(e.path));
      return reply(`${c.name} (${c.id}): ${c.status}.`, { ...c, ...(controls ? { controls } : {}), example_sites: examples });
    },
  );

  tool(
    'suggest_features',
    {
      title: 'Suggest features that fit an idea',
      description:
        "Suggest 3 to 5 existing features that would help this idea and this table, including ones people would never search for (life on the map at rest, strips in the projector's margin, a second layer over the first, a guided tour with notes, a starter pack for designers). Give the person's goal in their words and the site: the table's shape, data, layers, languages and tour are read from site.json, and features already on are left out. Each suggestion has a one-line reason tied to the idea or the table, what it needs, and enable: the exact tool call that switches it on (or how, when nothing needs setting). Planned features that would fit come back as coming, with their issue. Offer suggestions to the person in a sentence each; never apply one they have not agreed to.",
      inputSchema: {
        goal: z.string().optional().describe('The idea in the person\'s words, e.g. "an exhibition about the new tram line for residents"'),
        site: z.string().optional().describe('Site folder: read what the table already has'),
        limit: z.number().int().min(1).max(8).optional().describe('How many (default 5)'),
      },
    },
    async ({ goal, site, limit }) => {
      if (!goal?.trim() && !site) return fail('Give a goal, a site, or both.', undefined, { code: 'nothing_to_go_on', next: ['Call again with the person\'s idea in their words, the site folder, or both.'] });
      const signals = site ? signalsFor(at(site)) : null;
      if (site && !signals) return fail(`No site at ${at(site)}.`, undefined, { code: 'no_site', next: ['Check the folder, or call with only a goal.'] });
      const { suggestions, coming } = suggest(cardsFor(site), goal ?? '', signals, site ?? null, limit ?? 5);
      if (!suggestions.length) return reply('Nothing else stands out for this idea and table. explore searches everything.', { suggestions, coming });
      for (const x of suggestions) hinted.add(x.id);
      const lines = suggestions.map((x, i) => `${i + 1}. ${x.name}: ${x.reason}.`);
      return reply(`${suggestions.length} feature${suggestions.length === 1 ? '' : 's'} that could help:\n${lines.join('\n')}${coming.length ? `\nComing: ${coming.map((c) => `${c.name} (#${c.issue})`).join(', ')}.` : ''}\nOffer these; switch one on only when the person says yes, with its enable call.`, { suggestions, coming });
    },
  );

  // ---- Experiences (#327) ----

  const STEP = z.object({
    title: z.string().describe('Short, in the person\'s words; becomes the step title on the controller'),
    want: z.string().optional().describe('What the table shows and people do in this step, in plain words'),
    use: z.string().optional().describe('The layer, if chosen with explore: "sunlight" or "layer:sunlight" for a package, or the id of a layer of the table drawn by blocks'),
    params: z.record(z.string(), z.unknown()).optional().describe('Settings for this step by control id (edit_layer (action describe))'),
    with: z.array(z.string()).optional().describe('Layers shown inside this one while it is open, e.g. ["transit"]'),
    controller: z.string().optional().describe('What the controller says for this step'),
    phone: z.string().optional().describe('What phones do in this step'),
    notes: z.string().optional().describe('The guide\'s words, shown only on the guide\'s phone'),
  });
  const PLAN = {
    title: z.string().describe('The experience\'s name; a guided tour is named after it'),
    goal: z.string().describe('What people should leave understanding, having seen or having said'),
    audience: z.string().optional().describe('Who stands at the table, e.g. "residents at a workshop", "school classes"'),
    steps: z.array(STEP).min(1),
    at_rest: z.array(z.string()).optional().describe('Layers playing when nobody touches the controller, e.g. ["cars", "trees"]'),
    needs: z.array(z.string()).optional().describe('Other things the experience needs that are not a step, e.g. "people vote on each other\'s ideas"'),
    guided: z.boolean().optional().describe('Make a guided sequence of the steps (default: yes for two or more steps)'),
  };
  const assessFor = (plan: ExperiencePlan, site?: string) => {
    const dir = site ? at(site) : null;
    return assessExperience(plan, capabilitiesFor(site), availableLayers(catalog, dir), Boolean(dir));
  };

  tool(
    'assess_experience',
    {
      title: 'Check an experience plan',
      description:
        'Check a whole experience against what MR Studio can do, before building it. A plan is a title, a goal, the audience, and steps: each step is what the table shows and people do (want, or a layer chosen with explore as use), its settings, layers inside it (with), what the controller says, what phones do, and notes for the guide. Add layers at rest and other needs. Returns, per step and need, the layer that serves it and why, alternatives, setup still needed (data, services), param problems, a constraint it runs into, and gaps with the kind of development request they need; and a verdict: buildable, buildable_with_setup, partly_buildable or needs_development. Writes nothing. Read read_doc "concepts" first.',
      inputSchema: { ...PLAN, site: z.string().optional().describe('Site folder: check data and services against it') },
    },
    async ({ site, ...plan }) => {
      const a = assessFor(plan as ExperiencePlan, site);
      // With a table, say what building would use as it is and what it would make (#1114),
      // worked out on a copy: nothing is written.
      let would = '';
      const dir = site ? at(site) : null;
      if (dir && existsSync(join(dir, 'site.json'))) {
        try {
          const dry = buildExperience(structuredClone(readSite(dir)), plan as ExperiencePlan, a, availableLayers(catalog, dir), catalog.analyses);
          Object.assign(a, { would_use: dry.reused, would_make: dry.built });
          would = `\nBuilding would use the table's own ${dry.reused.join(', ') || 'nothing'} and make ${dry.built.join(', ') || 'nothing new'}.`;
        } catch {
          // A table that cannot be read is reported by check_table; the plan still stands.
        }
      }
      return reply(`${a.summary}${would}\nNext: ${a.next.join(' ')}`, a);
    },
  );

  tool(
    'build_experience',
    {
      title: 'Build an experience plan',
      description:
        'Build the parts of an experience plan that exist, in one validated change to the site: a layer for each buildable step (an existing instance is reused), the layers inside them, the layers at rest, and, for two or more steps, a guided sequence (a slideshow named after the plan) with each step\'s settings, title, controller text and notes. Steps that need development or run into a constraint are skipped and listed with their gaps; nothing that does not exist is written. Call plan_experience first and show the person the result.',
      inputSchema: { site: SITE, ...PLAN },
    },
    async ({ site, ...plan }) => {
      const a = assessFor(plan as ExperiencePlan, site);
      let result: BuildResult | undefined;
      const out = editScene(site, (m) => {
        result = buildExperience(m, plan as ExperiencePlan, a, availableLayers(catalog, at(site)), catalog.analyses);
        if (!result.built.length && !m.layers?.length) return 'Nothing in this plan can be built yet; see plan_experience for the gaps.';
        return { message: result.message, issues: result.issues };
      });
      const sc = out.structuredContent as Record<string, unknown> | undefined;
      if (sc && result) {
        Object.assign(sc, { verdict: a.verdict, built: result.built, reused: result.reused, skipped: result.skipped, gaps: a.gaps, setup: a.setup });
        if (sc.ok && a.gaps.length) {
          sc.next = [`Show the person the ${a.gaps.length} gap${a.gaps.length === 1 ? '' : 's'}; with their yes, look for an existing issue with request_feature (action search), then draft a request for each with request_feature (action draft).`];
          (out.content[0] as { text: string }).text += `\nGaps: ${a.gaps.map((g) => `${g.for} (${g.kind})`).join('; ')}`;
        }
      }
      return out;
    },
  );

  // ---- Sites ----

  tool(
    'create_site',
    {
      title: 'Create a site',
      description: 'Create a new MR Studio site package (site.json, data/, requests/, README) in an empty folder. The table area is a width_m by height_m rectangle centred on lon/lat, rotated by rotation_deg.',
      inputSchema: {
        dir: z.string().describe('Folder to create the site in, e.g. "." for the current repository or "sites/harbour"'),
        name: z.string().describe('Display name, e.g. "Harbour district"'),
        id: z.string().optional().describe('Lower-case id; derived from the name if omitted'),
        lon: z.number().describe('Centre longitude, WGS84'),
        lat: z.number().describe('Centre latitude, WGS84'),
        width_m: z.number().positive().describe('Width of the area on the table, metres'),
        height_m: z.number().positive().describe('Height of the area on the table, metres'),
        rotation_deg: z.number().optional().describe("Bearing of the table's top edge, clockwise from north"),
        timezone: z.string().describe('IANA time zone, e.g. Europe/Stockholm'),
        table_width_cm: z.number().positive().optional().describe('Physical table width; height follows the aspect ratio'),
        cell_m: z.number().positive().optional().describe('Simulation cell size in metres (default 1, coarser for big areas)'),
        title: z.string().optional().describe('Title shown on the TV and in the window'),
        layers: z
          .array(z.object({ use: z.string(), active: z.boolean().optional(), params: z.record(z.string(), z.unknown()).optional() }))
          .optional()
          .describe('Initial scene, bottom to top. Default: sunlight, active'),
      },
    },
    async (args) => {
      try {
        const result = createSite({ ...args, dir: at(args.dir) }, catalog);
        if (!result.files.length) return fail('The site was not created.', { issues: result.issues }, { code: 'invalid_site', next: ['Fix the values listed and call start_table again.'] });
        return reply(`Created ${result.manifest.name} in ${at(args.dir)} (${counts(result.issues)}). Next: add data to data/, compose the scene with edit_layer (action add), then check_table.`, {
          files: result.files,
          site: result.manifest,
          issues: result.issues,
        });
      } catch (error) {
        return fail((error as Error).message);
      }
    },
  );

  tool(
    'get_site',
    {
      title: 'Read a site',
      description: "Read a site's site.json: its library of layers (with effective settings and where each sits), its groups, Base, At rest, the controller's list and labels, and its current problems.",
      inputSchema: { site: SITE },
    },
    async ({ site }) => {
      const dir = at(site);
      const { manifest, issues } = validateSiteDir(dir, catalog);
      if (!manifest) return fail(issues[0]!.message, undefined, { code: 'no_site', next: ['Check the folder, or create the site with start_table.'] });
      const library = Object.entries(layersOf(manifest)).map(([id, l]) => {
        const layer = layerFor(catalog, dir, manifest, id);
        const defaults = Object.fromEntries((layer?.manifest.controls ?? []).filter((c) => c.type !== 'action').map((c) => [c.id, c.default]));
        return { id, use: l.package ?? id, name: l.card?.name ?? layer?.manifest.name ?? '(unknown layer)', settings: { ...defaults, ...(l.settings ?? {}) }, overrides: l.settings ?? {}, places: placesText(manifest, id) };
      });
      const scene = { base: manifest.base ?? [], at_rest: manifest.at_rest ?? [], top: manifest.top ?? [], groups: groupsOf(manifest), labels: manifest.labels ?? [] };
      return reply(`${manifest.name}: ${library.length} layer${library.length === 1 ? '' : 's'}, ${Object.keys(scene.groups).length} group${Object.keys(scene.groups).length === 1 ? '' : 's'}, ${counts(issues)}.`, { library, scene, issues, manifest });
    },
  );

  const editable = (catalog.siteSchema?.['']?.fields ?? ['name', 'origin', 'extent', 'timezone', 'table', 'scene', 'basemap', 'branding', 'tv']).filter(
    (k) => !['format', 'id', 'layers', 'groups', 'base', 'at_rest', 'top'].includes(k),
  );

  tool(
    'update_site',
    {
      title: 'Update site settings',
      description:
        `Change site settings other than the scene. Settable in this core: ${editable.join(', ')}. Among them: table (size, tile_cm, front, ribbons, glow: the ambient glow around the model, intro: build (the default), fade or zoom, how the table opens, sound: the table's mix { volume: master 0 to 1, intro: the opening's music, reveal (the default), bloom, sunrise or none, quiet_when_idle: At rest sounds go silent while nobody uses the table, duck: how loud At rest sounds stay while something is open, 0.25 by default }, intro_length: short, normal (the default) or long, how long the opening lasts), scene sources (buildings, terrain, trees, cell_m), basemap (style, black and white, brightness), branding (title, logo, welcome line, languages, translations), palette, display (quality, sounds: the interface sounds' volume 0 to 1) and tv (including about: the table's Credits page, { title, text, credits: [{ role, name, note }] }, the people who made this table; a layer's own credit is its card.credit, set with the layer tools). Objects are merged one level deep; null removes a key. The change is refused if it makes the site invalid. Use the layer tools for the scene. In the editor, an author finds the table settings on the table's own row, the first of the Table list: Place (name, where, size, time zone), Room (front, ribbons, glow), Opening (intro, sound.intro, intro_length) and Sound (sound.volume, duck, quiet_when_idle).`,
      inputSchema: {
        site: SITE,
        set: z.record(z.string(), z.unknown()).describe('e.g. { "branding": { "title": "Harbour 2040" }, "basemap": { "background": "#101418" } }'),
      },
    },
    async ({ site, set }) => {
      const dir = at(site);
      let manifest: SiteManifest;
      try {
        manifest = readSite(dir);
      } catch (error) {
        return fail((error as Error).message);
      }
      const next: SiteManifest = structuredClone(manifest);
      for (const [key, value] of Object.entries(set)) {
        if (['layers', 'groups', 'base', 'at_rest', 'top'].includes(key)) return fail('Use edit_layer (actions add, set, move, remove and group) and design_look to change the layers and where they sit.');
        if (key === 'format' || key === 'id') return fail(`'${key}' cannot be changed here.`);
        if (!editable.includes(key)) {
          return fail(`'${key}' is not a site.json setting in format ${SITE_FORMAT}. Settable: ${editable.join(', ')}.`, undefined, { code: 'unknown_setting', next: ['If the site really needs it, it is a core change: request_feature (action search), then request_feature (action draft) (kind "site-setting").'] });
        }
        // Any top-level setting by name, checked as a whole by validateManifest below.
        const bag = next as unknown as Record<string, unknown>;
        const isPlain = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
        const old = bag[key];
        if (value === null) delete bag[key];
        else if (isPlain(value) && isPlain(old)) {
          const merged: Record<string, unknown> = { ...old };
          for (const [k, v] of Object.entries(value)) {
            if (v === null && key !== 'basemap') delete merged[k];
            else merged[k] = v;
          }
          bag[key] = merged;
        } else bag[key] = value;
      }
      const issues = validateManifest(next, dir, catalog);
      const before = new Set(validateManifest(manifest, dir, catalog).filter((i) => i.level === 'error').map((i) => `${i.path}|${i.message}`));
      const added = issues.filter((i) => i.level === 'error' && !before.has(`${i.path}|${i.message}`));
      if (added.length) return fail('Not saved: the change would make the site invalid.', { issues: added }, { code: 'would_invalidate', next: ['Fix the values listed and call table_settings again; nothing was written.'] });
      const app = appRefusal(dir, next, catalog);
      if (app.errors.length) return fail(`Not saved, nothing was written: MR Studio would refuse this table. ${app.errors.slice(0, 3).map((i) => `${i.path}: ${i.message}`).join('; ')}.`, { saved: false, issues: app.errors }, { code: 'app_would_refuse', next: ['Fix what the app names and call table_settings again; nothing was written.'] });
      writeSite(dir, next, `Changed ${Object.keys(set).join(', ')}`);
      return reply(`Saved (${counts(issues)}).${autosaveNote(dir)}`, { issues: [...issues, ...app.notes], changed: Object.keys(set) });
    },
  );

  tool(
    'list_versions',
    {
      title: 'List saved versions of a table',
      description: 'The versions of site.json the MR Studio app keeps on this computer (its Version history, the last 200 changes), newest first: who made each (editor, controller, mcp, import, outside, history) and what it changed. Empty for a table the app has not opened on this computer.',
      inputSchema: { site: SITE, limit: z.number().int().positive().optional().describe('How many (default 20)') },
    },
    async ({ site, limit }) => {
      const versions = listVersions(at(site)).slice(0, limit ?? 20);
      if (!versions.length) return reply('No versions are kept for this table on this computer. The app keeps them once it has opened the table.', { versions });
      return reply(`${versions.length} version${versions.length === 1 ? '' : 's'}, newest first.`, { versions: versions.map((v) => ({ ...v, when: new Date(v.at * 1000).toISOString() })) });
    },
  );

  tool(
    'restore_version',
    {
      title: 'Go back to a saved version',
      description: 'Puts back a version from history. The app records it as a new version on top ("Went back to: …"), so nothing is lost and Undo in the editor takes it back. Ask the person first: it replaces the current layers and settings.',
      inputSchema: { site: SITE, revision: z.number().int().positive().describe('The rev from list_versions') },
    },
    async ({ site, revision }) => {
      try {
        const back = restoreVersion(at(site), revision);
        return reply(`Went back to version ${revision}: ${back.summary}.${autosaveNote(at(site))}`, { revision, summary: back.summary });
      } catch (error) {
        return fail((error as Error).message, undefined, { code: 'unknown_version', next: ['Call history to see the versions kept.'] });
      }
    },
  );

  /** `to` and `from` of the placing tools: Base, At rest, the controller's list, or a group by id. */
  const WHERE = z.string().describe('"top" (the controller\'s list), "at_rest", "base", or a group id');
  /** A place by name, or `{ error }` naming the places there are. */
  const whereOf = (m: SiteManifest, text: string): Where | { error: string } => {
    if (text === 'top' || text === 'at_rest' || text === 'base') return text;
    return groupsOf(m)[text] ? { group: text } : { error: `'${text}' is not top, at_rest, base or a group. Groups: ${Object.keys(groupsOf(m)).join(', ') || 'none'}.` };
  };
  const noPlace = (w: Where | { error: string } | undefined): w is { error: string } => typeof w === 'object' && 'error' in w;
  const notFound = (m: SiteManifest, id: string) => `No layer or group '${id}'.${didYouMeanLine(itemIds(m), id)} Library: ${itemIds(m).join(', ') || 'empty'}.`;

  /** The library and where each item sits, in a few lines (bottom first: Base, At rest, then the controller's list). */
  function sceneLines(m: SiteManifest): string[] {
    const line = (label: string, refs: { ref: string; place?: { on?: boolean | null } | null }[] | undefined) => (refs?.length ? [`${label}: ${refs.map((r) => `${r.ref}${r.place?.on === false ? ' (off)' : ''}`).join(', ')}`] : []);
    return [
      ...line('base', m.base),
      ...line('at_rest', m.at_rest),
      ...line('top', m.top),
      ...Object.entries(groupsOf(m)).map(([id, g]) => `group ${id} (${g.kind}): ${g.members.map((x) => x.ref).join(', ') || 'empty'}`),
      `library: ${Object.entries(layersOf(m)).map(([id, l]) => `${id} (${l.package ?? 'blocks'})`).join(', ') || 'empty'}`,
    ];
  }

  function editScene(site: string, edit: (manifest: SiteManifest) => string | { message: string; issues?: Issue[] }): Content {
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
    const result = edit(manifest);
    if (typeof result === 'string') return fail(result, undefined, { code: 'not_found', next: ['Call get_table for the library and where each item sits, or explore (action layers) for layers to add.'] });
    // A refusal never repeats the success line it would have had (#321): say what was refused and why.
    const next = ['Fix the issues listed and call the tool again; nothing was written.'];
    // Name the errors themselves, never the success line or notes the change would have had (#858).
    const why = (list: Issue[]) => list.filter((i) => i.level === 'error').slice(0, 3).map((i) => `${i.path}: ${i.message}`).join('; ');
    const bad = result.issues?.filter((i) => i.level === 'error') ?? [];
    if (bad.length) return fail(`Not saved, nothing was written. ${why(bad)}.`, { saved: false, issues: bad }, { code: 'invalid_params', next });
    const issues = validateManifest(manifest, dir, catalog);
    const errors = issues.filter((i) => i.level === 'error' && /^(layers|groups|base|at_rest|top|labels|data)/.test(i.path));
    if (errors.length) return fail(`Not saved, nothing was written: the change would leave the table invalid. ${why(errors)}.`, { saved: false, issues: errors }, { code: 'would_invalidate', next });
    // The app's own rules have the last word: its check is the one that opens the table (#1118).
    const app = appRefusal(dir, manifest, catalog);
    if (app.errors.length) return fail(`Not saved, nothing was written: MR Studio would refuse this table. ${why(app.errors)}.`, { saved: false, issues: app.errors }, { code: 'app_would_refuse', next });
    writeSite(dir, manifest, result.message.replace(/\.$/, ''));
    const checked = app.notes.length ? '' : ' MR Studio would open it.';
    return reply(`${result.message} Site is ${counts(issues)}.${checked}${autosaveNote(dir)}`, { scene: sceneLines(manifest), issues: [...(result.issues ?? []), ...issues.filter((i) => i.level !== 'note'), ...app.notes] });
  }

  /** A place as the editor's requests name one. */
  const placeOf = (where: Where, index?: number) => ({ in: typeof where === 'string' ? where : where.group, ...(index === undefined ? {} : { index }) });

  /**
   * Changes the table's layers and where they sit with the editor's own requests, through the
   * app's command line (#1143): the app's code makes the change and the app's rules check it, so
   * this server holds no copy of either. `plan` reads the table and says which requests to make
   * and how to word the result (a string says what is wrong before anything is asked).
   */
  async function editTable(site: string, plan: (manifest: SiteManifest) => string | TablePlan): Promise<Content> {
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
    const trial = await tableEdit(dir, planned.requests, catalog, planned.summary, true);
    if (!('why' in trial) && trial.ok && trial.site) {
        const had = new Set(validateManifest(manifest, dir, catalog).filter((i) => i.level === 'error').map((i) => `${i.path}: ${i.message}`));
        const errors = validateManifest(trial.site, dir, catalog).filter((i) => i.level === 'error' && /^(layers|groups|base|at_rest|top|labels|data)/.test(i.path) && !had.has(`${i.path}: ${i.message}`));
        if (errors.length) return fail(`Not saved, nothing was written: the change would leave the table invalid. ${errors.slice(0, 3).map((i) => `${i.path}: ${i.message}`).join('; ')}.`, { saved: false, issues: errors }, { code: 'would_invalidate', next: ['Fix the issues listed and call the tool again; nothing was written.'] });
    }
    const done = 'why' in trial || !trial.ok ? trial : await tableEdit(dir, planned.requests, catalog, planned.summary);
    if ('why' in done) {
      if (done.why === 'missing') return fail('Not saved, nothing was written: changing a table needs the MR Studio app on this computer, which was not found.', { saved: false }, { code: 'needs_app', recoverable: false, next: ['Install MR Studio (or set MRSTUDIO_CLI to its mrstudio command line), then try again. Reading a table, exploring and planning work without it.'] });
      if (done.why === 'old') return fail('Not saved, nothing was written: the MR Studio app on this computer is older than this server.', { saved: false }, { code: 'needs_app', recoverable: false, next: ['Update MR Studio, then try again.'] });
      return fail(`Not saved, nothing was written: MR Studio's command line failed (${done.why}).`, { saved: false }, { code: 'needs_app', next: ['Try again; if it keeps failing, check the MR Studio app starts.'] });
    }
    if (!done.ok) {
      const problems = done.problems.map((p) => ({ level: 'error' as const, path: 'site.json', message: p }));
      return fail(`Not saved, nothing was written. ${done.problems.slice(0, 3).join('; ')}.`, { saved: false, issues: problems }, { code: 'app_would_refuse', next: ['Fix what it names and call the tool again; nothing was written.'] });
    }
    const after = readSite(dir);
    after.layers = layersOf(after);
    const ids = (done.answers ?? []).map((a) => a.id);
    const issues = validateManifest(after, dir, catalog);
    const made = planned.id?.(ids);
    return reply(`${planned.message(ids, after)} Site is ${counts(issues)}. MR Studio would open it.${autosaveNote(dir)}`, { ...(made ? { id: made } : {}), scene: sceneLines(after), issues: [...(planned.issues ?? []), ...issues.filter((i) => i.level !== 'note')] });
  }

  /**
   * Merge patches that set `given` over `old` as these tools mean it: null removes a key and a
   * value replaces the old one whole. The app's merge goes into objects key by key, so a key
   * whose new value is an object is taken out `first`; with `all`, every old key is.
   */
  const replacing = (old: Record<string, unknown> | null | undefined, given: Record<string, unknown>, all = false) => {
    const isObject = (v: unknown) => typeof v === 'object' && v !== null && !Array.isArray(v);
    const first = Object.fromEntries(Object.keys(old ?? {}).filter((k) => all ? !(k in given) || isObject(given[k]) : isObject(given[k])).map((k) => [k, null]));
    return { first: Object.keys(first).length ? first : undefined, then: given };
  };

  /** What a tool asks of the app, and how it words the result. */
  interface TablePlan {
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
  const SOUND = z
  .object({
    play: z.union([z.object({ file: z.string() }), z.object({ column: z.string() }), z.object({ builtin: z.string() })]),
    when: z.enum(['showing', 'value', 'motion', 'tap']).optional(),
    volume: z.number().min(0).max(1).optional(),
    reach_m: z.number().positive().optional(),
  })
  .describe("A layer's sound: play { file: 'data/sounds/wind.mp3' } | { column } | { builtin }, when showing (loops while it shows) | value (as loud as its values say) | motion | tap, volume 0 to 1 (default 0.6). null removes it");
const CARD_KEYS = ['name', 'description', 'icon', 'credit', 'source', 'notes', 'legend', 'info'];
  function cardPatch(change: Record<string, unknown>): Record<string, unknown> | string {
    const patch: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(change)) {
      if (!CARD_KEYS.includes(k)) return `A card has no '${k}' (${CARD_KEYS.join(', ')}).`;
      if (k === 'legend' && v !== null && !['auto', 'full', 'compact', 'off'].includes(String(v))) return `card.legend is 'auto', 'full', 'compact' or 'off'.`;
      patch[k] = typeof v === 'string' ? v.trim() : v;
    }
    return patch;
  }
  const CARD = z.record(z.string(), z.unknown()).describe('What people read: { name, description, icon, credit, source, notes, legend, info: [{ title, text }] }. At the top level it is the controller button; in a slideshow, the slide\'s title, caption, source and the guide\'s notes; in a set or reveal, the name on the visitor\'s switch. Fields merge; null removes one.');

  tool(
    'add_layer',
    {
      title: 'Add a layer',
      description:
        "Add a layer to the table's library and place it. use: a core layer id or ./layers/<name> (a layer drawn by blocks is made with design_look). where: top (the controller's list), at_rest or base; the default comes from the layer's kind (a base map in Base, map life At rest, the rest on the controller). parent: a group id to put it in instead (a set, reveal or slideshow). settings are checked against the layer's controls. A layer exists once: to show the same layer in a second place, use move_layer with also: true.",
      inputSchema: {
        site: SITE,
        use: z.string().describe('Core layer id or ./layers/<name>'),
        id: z.string().optional().describe('Its id in the library; default the layer id, then -2, -3…'),
        where: z.enum(['top', 'at_rest', 'base']).optional(),
        parent: z.string().optional().describe('A group to put it in'),
        position: z.number().int().optional().describe('Index in that list; default the end'),
        settings: z.record(z.string(), z.unknown()).optional().describe('Control id to value, overriding defaults'),
        card: CARD.optional(),
        labels: z.array(z.string()).optional().describe("On the controller's list: its labels (from table_settings labels)"),
        on: z.boolean().optional().describe('In Base, At rest or a set: whether it starts on (default true)'),
        after: z.string().optional().describe("An item's id: put it right after that item, on the controller's list with its labels and side, or in the slideshow it is in; after a set's member, after the set. Replaces where, parent, position and labels"),
      },
    },
    async ({ site, use, id, where, parent, position, settings, card, labels, on, after }) =>
      editTable(site, (m) => {
        const layer = findLayer(catalog, at(site), use, m);
        if (!layer || layer.origin === 'custom') return `No layer '${use}'.${didYouMeanLine(catalog.layers.map((l) => l.id), use)} Core layers: ${catalog.layers.map((l) => l.id).join(', ')}. A layer drawn by blocks is made with design_look. For something new, use explore and plan_experience.`;
        const checked = settings ? checkParams(layer, settings, 'settings') : { issues: [], cleaned: undefined };
        const name = id ?? freeId(m, use);
        if (itemIds(m).includes(name)) return `'${name}' is already the id of a layer or group; give another id.`;
        const entry: Record<string, unknown> = { package: use };
        if (checked.cleaned && Object.keys(checked.cleaned).length) entry.settings = checked.cleaned;
        if (card) {
          const patch = cardPatch(card);
          if (typeof patch === 'string') return patch;
          entry.card = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== null));
        }
        const category = layer.manifest.category;
        // After an item (as the editor's New layer does after the row picked): its list, the next
        // position, and on the controller's list its labels and side, so it needs no labelling.
        // A set's member puts it after the set: a set's members are context, added on purpose.
        const set = after !== undefined && !(m.top ?? []).some((t) => t.ref === after) ? Object.entries(m.groups ?? {}).find(([, g]) => g.kind === 'set' && g.members.some((x) => x.ref === after))?.[0] : undefined;
        const beside = set ?? after;
        let like: string | undefined;
        if (beside !== undefined) {
          const i = (m.top ?? []).findIndex((t) => t.ref === beside);
          const inGroup = Object.entries(m.groups ?? {}).find(([, g]) => g.kind === 'slideshow' && g.members.some((x) => x.ref === beside));
          if (i >= 0) {
            where = 'top';
            parent = undefined;
            position = i + 1;
            labels = undefined;
            like = beside;
          } else if (inGroup) {
            parent = inGroup[0];
            position = inGroup[1].members.findIndex((x) => x.ref === beside) + 1;
          } else return `No item '${after}' on the controller's list or in a set or slideshow to put it after.`;
        }
        const spot: Where = parent !== undefined ? { group: parent } : (where ?? (category === 'base' ? 'base' : category === 'ambient' ? 'at_rest' : 'top'));
        const list = listAt(m, spot);
        if (typeof list === 'string') return list;
        const index = position === undefined ? list.length : Math.max(0, Math.min(list.length, position));
        const requests: EditRequest[] = [{ method: 'layer.create', params: { id: name, layer: entry, at: placeOf(spot, index), ...(spot !== 'top' && on === false ? { place: { on: false } } : {}), ...(like ? { like } : {}) } }];
        if (spot === 'top' && labels?.length) requests.push({ method: 'place.set', params: { at: placeOf('top', index), patch: { labels } } });
        return {
          requests,
          issues: checked.issues,
          summary: `Added ${layer.manifest.name}`,
          id: (ids) => ids[0],
          message: (ids, now) => {
            const made = ids[0] ?? name;
            // An analysis's own settings (Sunlight's date) are on the data it works out, never the layer.
            const drawn = catalog.analyses.some((a) => a.kind === use) ? (layersOf(now)[made]?.draws ?? []).find((d) => (now.data as Record<string, Data> | undefined)?.[d]?.analysis?.kind === use) : undefined;
            const draws = drawn ? ` It draws the data '${drawn}', which holds its ${layer.manifest.name} settings (change them with edit_layer action data).` : '';
            return `Added ${layer.manifest.name} as '${made}' in ${whereText(spot)}.${draws}`;
          },
        };
      }),
  );

  tool(
    'set_layer',
    {
      title: 'Change a layer or a group',
      description:
        "Change a layer or group of the library by id. settings merge into its own (null removes one) unless replace_settings; they are checked against its controls. card fields merge (null removes one): name, description, icon, credit, source, notes (the guide's words), legend (auto, full, compact or off), info (How this works boxes [{ title, text }] up to 6, in Markdown). hide_controls: controls the controller and phones leave out. On the controller's list: labels, side (for an item with no label), hidden. In Base, At rest or a set: on (whether it starts on), and in a set opacity. An edit changes the item everywhere it is used.",
      inputSchema: {
        site: SITE,
        id: z.string().describe('Layer or group id, from get_table'),
        settings: z.record(z.string(), z.unknown()).optional(),
        replace_settings: z.boolean().optional(),
        card: CARD.optional(),
        hide_controls: z.array(z.string()).optional(),
        labels: z.array(z.string()).nullable().optional(),
        side: z.enum(['left', 'right']).nullable().optional(),
        hidden: z.boolean().optional(),
        on: z.boolean().optional(),
        opacity: z.number().min(0).max(1).nullable().optional(),
        sound: SOUND.nullable().optional(),
      },
    },
    async ({ site, id, settings, replace_settings, card, hide_controls, labels, side, hidden, on, opacity, sound }) =>
      editTable(site, (m) => {
        const layer = layersOf(m)[id];
        const group = groupsOf(m)[id];
        if (!layer && !group) return notFound(m, id);
        let issues: Issue[] = [];
        // What is taken out first, and what is then merged in (see `replacing`).
        const first: Record<string, unknown> = {};
        const patch: Record<string, unknown> = {};
        if (settings) {
          const given = Object.fromEntries(Object.entries(settings).filter(([, v]) => v !== null));
          const entry = layer ? layerFor(catalog, at(site), m, id) : undefined;
          if (layer && !entry) return `Layer '${id}' draws '${layer.package}', which this core does not have; remove it or fix its package.`;
          let cleaned: Record<string, unknown> = given;
          if (entry && layer?.package) {
            const checked = checkParams(entry, given, `layers.${id}.settings`);
            issues = checked.issues;
            cleaned = checked.cleaned ?? {};
          }
          const removed = Object.fromEntries(Object.entries(settings).filter(([, v]) => v === null));
          const change = replacing((layer ?? group)!.settings, { ...removed, ...cleaned }, replace_settings);
          if (change.first) first.settings = change.first;
          patch.settings = change.then;
        }
        if (card) {
          const change = cardPatch(card);
          if (typeof change === 'string') return change;
          patch.card = change;
        }
        if (hide_controls !== undefined) {
          if (!layer) return 'Only a layer has controls to hide.';
          patch.hide_controls = [...new Set(hide_controls)];
        }
        if (sound !== undefined) {
          if (!layer) return 'Only a layer has a sound; a group plays its members\' sounds.';
          if (sound !== null && layer.sound) first.sound = null;
          patch.sound = sound;
        }
        const requests: EditRequest[] = [];
        const ask = (part: Record<string, unknown>) => {
          if (!Object.keys(part).length) return;
          if (layer) requests.push({ method: 'layer.update', params: { layer: id, patch: part } });
          else requests.push({ method: 'group.update', params: { group: id, ...part } });
        };
        ask(first);
        ask(patch);
        const top = (m.top ?? []).findIndex((t) => t.ref === id);
        if (labels !== undefined || side !== undefined || hidden !== undefined) {
          if (top < 0) return `'${id}' is not on the controller's list; put it there first with edit_layer { action: "move", layer: "${id}", to: "top" }.`;
          const place: Record<string, unknown> = {};
          if (labels !== undefined) place.labels = labels?.length ? labels : null;
          if (side !== undefined) place.side = side;
          if (hidden !== undefined) place.hidden = hidden;
          requests.push({ method: 'place.set', params: { at: placeOf('top', top), patch: place } });
        }
        if (on !== undefined || opacity !== undefined) {
          const spots = spotsOf(m, id).filter((s) => s.where !== 'top');
          if (!spots.length) return `'${id}' is not in Base, At rest or a group, where a place starts on or off.`;
          const place: Record<string, unknown> = {};
          if (on !== undefined) place.on = on ? null : false;
          if (opacity !== undefined) place.opacity = opacity;
          for (const spot of spots) requests.push({ method: 'place.set', params: { at: placeOf(spot.where, spot.i), patch: place } });
        }
        return { requests, issues, summary: `Updated '${id}'`, message: (_ids, now) => `Updated '${id}'${spotsOf(now, id).length > 1 ? ` (used in ${placesText(now, id)})` : ''}.` };
      }),
  );

  tool(
    'set_data',
    {
      title: 'Change a dataset',
      description:
        "Change a dataset of the library by id: its name, credit and licence, and for data an analysis works out (Sunlight, Wind, Stormwater, Cool paths, Isovist) its settings, which every layer drawing it shares (Sunlight's date and hour, Wind's speed). settings merge (null removes one) and are checked against the analysis's controls. Where data comes from is changed by bringing it in again (add_files). expects is the dataset's data contract (#985), as a handover states it: columns by name with type (number, text, time), unit, min, max, values, matches ('antennas.id') and optional; for a GeoTIFF unit, min and max. check_table then warns about every miss; null removes it.",
      inputSchema: {
        site: SITE,
        id: z.string().describe('Data id, from get_table'),
        name: z.string().nullable().optional(),
        credit: z.string().nullable().optional(),
        licence: z.string().nullable().optional(),
        settings: z.record(z.string(), z.unknown()).optional(),
        expects: z
          .object({
            columns: z
              .record(
                z.string(),
                z.object({
                  type: z.enum(['number', 'text', 'time']).optional(),
                  unit: z.string().optional(),
                  min: z.number().optional(),
                  max: z.number().optional(),
                  values: z.array(z.string()).optional(),
                  matches: z.string().optional().describe('<dataset>.<column> every value must be found in'),
                  optional: z.boolean().optional(),
                }),
              )
              .optional(),
            unit: z.string().optional(),
            min: z.number().optional(),
            max: z.number().optional(),
          })
          .nullable()
          .optional()
          .describe('The data contract: what the data is expected to hold'),
      },
    },
    async ({ site, id, name, credit, licence, settings, expects }) =>
      editTable(site, (m) => {
        const data = (m.data ?? {})[id];
        if (!data) return `No data '${id}'.${didYouMeanLine(Object.keys(m.data ?? {}), id)}`;
        const first: Record<string, unknown> = {};
        const patch: Record<string, unknown> = {};
        for (const [k, v] of [['name', name], ['credit', credit], ['licence', licence]] as const) {
          if (v === null || v === '') patch[k] = null;
          else if (v !== undefined) patch[k] = v.trim();
        }
        if (expects !== undefined) {
          if (expects !== null && data.expects) first.expects = null;
          patch.expects = expects;
        }
        let issues: Issue[] = [];
        if (settings) {
          const analysis = data.analysis;
          if (!analysis) return `'${id}' is not worked out by an analysis, so it has no settings.`;
          const def = catalog.analyses.find((a) => a.kind === analysis.kind);
          const own = new Set(def?.settings ?? []);
          const other = Object.keys(settings).find((k) => !own.has(k));
          if (other) return `'${other}' is not a setting of ${def?.name ?? analysis.kind} (${[...own].join(', ')}); a layer's own settings are changed with edit_layer action set.`;
          const given = Object.fromEntries(Object.entries(settings).filter(([, v]) => v !== null));
          const entry = catalog.layers.find((l) => l.id === analysis.kind);
          let cleaned: Record<string, unknown> = given;
          if (entry) {
            const checked = checkParams(entry, given, `data.${id}.analysis.settings`);
            issues = checked.issues;
            cleaned = checked.cleaned ?? {};
          }
          const removed = Object.fromEntries(Object.entries(settings).filter(([, v]) => v === null));
          const change = replacing(analysis.settings, { ...removed, ...cleaned });
          if (change.first) first.analysis = { settings: change.first };
          patch.analysis = { settings: change.then };
        }
        const requests: EditRequest[] = [first, patch].filter((part) => Object.keys(part).length).map((part) => ({ method: 'data.update', params: { data: id, patch: part } }));
        const users = dataUsers(m, id);
        return { requests, issues, summary: `Updated the data '${id}'`, message: () => `Updated the data '${id}'${users.length ? `, drawn by ${users.join(', ')}` : ''}.` };
      }),
  );

  tool(
    'move_layer',
    {
      title: 'Place a layer or group',
      description:
        "Move a layer or group to another place: to top (the controller's list), at_rest, base or a group id, at position (default the end). from says which place it leaves when it sits in more than one. also: true keeps it where it is and shows the same item in the new place too (one layer, reused: an edit changes both). Order means one thing per place: drawing order in a set, slide order in a slideshow, top and bottom in a reveal, button order on the controller.",
      inputSchema: {
        site: SITE,
        id: z.string(),
        to: WHERE,
        from: WHERE.optional(),
        position: z.number().int().optional(),
        also: z.boolean().optional(),
      },
    },
    async ({ site, id, to, from, position, also }) =>
      editTable(site, (m) => {
        if (!itemIds(m).includes(id)) return notFound(m, id);
        const dest = whereOf(m, to);
        if (noPlace(dest)) return dest.error;
        const spots = spotsOf(m, id);
        const source = from === undefined ? undefined : whereOf(m, from);
        if (noPlace(source)) return source.error;
        const said = (words: string) => ({ message: () => `${words} '${id}' in ${whereText(dest)}.` });
        // Shown in a second place too, or placed for the first time.
        if (also || !spots.length) return { requests: [{ method: 'group.move', params: { ref: id, to: placeOf(dest, position), ...(also && spots.length ? { from: placeOf(spots[0]!.where), reuse: true } : {}) } }], ...said(also ? 'Also showed' : 'Moved') };
        const leaving = source === undefined ? spots : spots.filter((s) => whereText(s.where) === whereText(source));
        if (source === undefined && spots.length > 1) return `'${id}' sits in ${placesText(m, id)}; say which with from.`;
        if (!leaving.length) return `'${id}' is not in ${whereText(source!)}.`;
        const was = leaving[0]!;
        // position counts in the list once the item has left it; the request counts before it leaves.
        const index = position !== undefined && whereText(was.where) === whereText(dest) && position > was.i ? position + 1 : position;
        return { requests: [{ method: 'group.move', params: { ref: id, from: placeOf(was.where, was.i), to: placeOf(dest, index) } }], ...said('Moved') };
      }),
  );

  tool(
    'copy_layer',
    {
      title: 'Duplicate a layer or group, or make it separate',
      description:
        "copy: duplicate makes a deep copy under new ids, named \"<name> copy\", just after the original (in from, or its first place); a group's copy holds copies of its members, so editing it never changes the original. separate makes the item in from (top, at_rest, base or a group id) a copy of its own, so it can be changed there alone; its other places keep the original, and a group's copy shares its members. Same as the editor's Duplicate and Make separate.",
      inputSchema: { site: SITE, id: z.string(), copy: z.enum(['duplicate', 'separate']), from: WHERE.optional() },
    },
    async ({ site, id, copy, from }) =>
      editTable(site, (m) => {
        if (!itemIds(m).includes(id)) return notFound(m, id);
        const source = from === undefined ? undefined : whereOf(m, from);
        if (noPlace(source)) return source.error;
        const spots = spotsOf(m, id);
        const spot = source === undefined ? undefined : spots.find((s) => whereText(s.where) === whereText(source));
        if (source !== undefined && !spot) return `'${id}' is not in ${whereText(source)}.`;
        const name = itemName(m, id);
        if (copy === 'duplicate') {
          const key = groupsOf(m)[id] ? 'group' : 'layer';
          return { requests: [{ method: `${key}.duplicate`, params: { [key]: id, ...(spot ? { at: placeOf(spot.where, spot.i) } : {}) } }], message: ([made]) => `Duplicated ${name} as '${made}'.`, id: ([made]) => made };
        }
        if (!spot) return spots.length > 1 ? `'${id}' sits in ${placesText(m, id)}; say which with from.` : `'${id}' is used in one place only; there is nothing to make separate.`;
        if (spots.length < 2) return `'${id}' is used in one place only; there is nothing to make separate.`;
        return { requests: [{ method: 'group.separate', params: { ref: id, at: placeOf(spot.where, spot.i) } }], message: ([made]) => `Made ${name} in ${whereText(spot.where)} separate, as '${made}'.`, id: ([made]) => made };
      }),
  );

  tool(
    'remove_layer',
    {
      title: 'Remove a layer or group',
      description: "Remove a layer or group from the table: from the library and every place it sits. With from (top, at_rest, base or a group id), only take it out of that place; it stays in the library and anywhere else it is used. Removing a group leaves its members in the library.",
      inputSchema: { site: SITE, id: z.string(), from: WHERE.optional() },
    },
    async ({ site, id, from }) =>
      editTable(site, (m) => {
        if (!itemIds(m).includes(id)) return notFound(m, id);
        if (from !== undefined) {
          const where = whereOf(m, from);
          if (noPlace(where)) return where.error;
          const spots = spotsOf(m, id).filter((s) => whereText(s.where) === whereText(where));
          if (!spots.length) return `'${id}' is not in ${whereText(where)}.`;
          // From the end, so the places named stay right.
          const requests = [...spots].sort((a, b) => b.i - a.i).map((s) => ({ method: 'place.remove', params: { ref: id, at: placeOf(s.where, s.i) } }));
          return { requests, message: () => `Took '${id}' out of ${whereText(where)}; it stays in the library.` };
        }
        const places = spotsOf(m, id).length;
        const request = groupsOf(m)[id] ? { method: 'group.remove', params: { group: id, everywhere: true, members: 'keep' } } : { method: 'layer.remove', params: { layer: id, everywhere: true } };
        return { requests: [request], message: () => `Removed '${id}'${places ? ` and its ${places} place${places === 1 ? '' : 's'}` : ''}.` };
      }),
  );

  tool(
    'set_group',
    {
      title: 'Make or change a group',
      description:
        "Make, change or (group null) remove a group: a set (a main layer with others shown under it live, such as trees under the wind; layers only), a reveal (1 or 2 members shown through a lens or across a line: settings shape lens or line, top the member on top) or a slideshow (members shown one at a time with Next; settings advance tap or timer, loop, transition cut, fade or dip, transition_s, then stop or then-next). members are [{ ref, place }] in order; a slideshow place has seconds, transition, transition_s, then and time { date, hour } (the table time it sets as it comes in); a set place on, opacity and switchable (visitors may switch it from their phones); any place volume (0 to 1, how loud its sound plays there). A layer's own steps (a masterplan's phases) play before the slideshow's Next moves on. Each slide's title, caption, source and the guide's notes are its member's card (set_layer). where puts a new group on top (default), at_rest or base (a set only) or nowhere. Removing a group keeps its members in the library.",
      inputSchema: {
        site: SITE,
        id: z.string(),
        group: z
          .object({
            kind: z.enum(['set', 'reveal', 'slideshow']).optional(),
            members: z.array(z.object({ ref: z.string(), place: z.record(z.string(), z.unknown()).optional() })).optional(),
            settings: z.record(z.string(), z.unknown()).optional(),
            card: CARD.optional(),
          })
          .nullable(),
        where: z.enum(['top', 'at_rest', 'base', 'none']).optional(),
      },
    },
    async ({ site, id, group, where }) =>
      editTable(site, (m) => {
        const old = groupsOf(m)[id];
        if (group === null) {
          if (!old) return notFound(m, id);
          return { requests: [{ method: 'group.remove', params: { group: id, everywhere: true, members: 'keep' } }], message: () => `Removed the group '${id}'; its members stay in the library.` };
        }
        if (!old && layersOf(m)[id]) return `'${id}' is a layer; a group needs its own id.`;
        if (!old && !ID.test(id)) return 'A group id is lowercase letters, digits and dashes, up to 40.';
        const kind = group.kind ?? old?.kind;
        if (!kind) return 'Give kind: set, reveal or slideshow.';
        for (const x of group.members ?? []) if (!itemIds(m).includes(x.ref) || x.ref === id) return `Member '${x.ref}' is not a layer or another group in the library.`;
        const card = group.card ? cardPatch(group.card) : undefined;
        if (typeof card === 'string') return card;
        const members = group.members?.map((x) => ({ ref: x.ref, ...(x.place && Object.keys(x.place).length ? { place: x.place } : {}) }));
        const requests: EditRequest[] = [];
        if (!old) {
          const made = { kind, members: (members ?? []).map((x) => x.ref), id, places: 'keep', ...(where === 'none' ? {} : { at: { in: where ?? 'top' } }), ...(group.settings ? { settings: group.settings } : {}), ...(card ? { card: Object.fromEntries(Object.entries(card).filter(([, v]) => v !== null)) } : {}) };
          requests.push({ method: 'group.make', params: made });
          if (members?.some((x) => 'place' in x)) requests.push({ method: 'group.update', params: { group: id, members } });
        } else {
          if (members) requests.push({ method: 'group.update', params: { group: id, members } });
          if (kind !== old.kind) requests.push({ method: 'group.convert', params: { group: id, kind } });
          const settings = group.settings ? replacing(old.settings, group.settings) : undefined;
          if (settings?.first) requests.push({ method: 'group.update', params: { group: id, settings: settings.first } });
          if (settings || card) requests.push({ method: 'group.update', params: { group: id, ...(settings ? { settings: settings.then } : {}), ...(card ? { card } : {}) } });
        }
        const word = old ? 'Changed' : 'Made';
        return {
          requests,
          summary: `${word} the ${kind} '${id}'`,
          message: (_ids, now) => {
            const count = groupsOf(now)[id]?.members.length ?? 0;
            return `${word} the ${kind} '${id}' (${count} member${count === 1 ? '' : 's'}).`;
          },
        };
      }),
  );

  tool(
    'save_blocks_layer',
    {
      title: 'Save a layer drawn by blocks',
      description:
        'Save (or with layer null, remove) a layer drawn by blocks, with no code. A layer has draws (the data ids it draws; they move and are controlled together), inputs (data it only reads, such as lookups behind tap info), look, motion and interaction (each a list of { id, block, data?: <data id>, on?: <look id>, props }), enter (cut or fade), controls (as in layer.json, with bind: "look.<block id>.<prop>", or "filter.<look id>.<column>" to show only matching features), legend, attract and card { name, description, icon }. interaction tap-info (props label, name, facts, headline) makes the features pickable and opens a card on the controller for the picked one: headline { column, label?, unit? } is read big as a badge in the colour the feature has on the table (an energy class), and a fact { column, label?, unit?, compare: true } on a number draws a strip of where it sits among all of them, and a fact { column: <its name>, label, flags: { <yes/no column>: <words> } } reads several yes/no columns as one (ventilation kinds); motion timeline (series: columns in time order, with time_play/time_at controls). Leave legend out and it is worked out from the looks and their data, as the editor does. The table is 2D only. Then place it with move_layer to top. The block names are in docs/blocks.md.',
      inputSchema: {
        site: SITE,
        id: z.string().describe('Layer id: lowercase letters, digits and dashes'),
        layer: z.record(z.string(), z.unknown()).nullable(),
      },
    },
    async ({ site, id, layer }) =>
      editTable(site, (m) => {
        const old = layersOf(m)[id];
        if (old?.package) return `'${id}' is drawn by its package ('${old.package}'), not by blocks; give another id.`;
        if (layer === null) {
          if (!old) return `There is no layer '${id}' drawn by blocks.`;
          const places = spotsOf(m, id).length;
          return { requests: [{ method: 'layer.remove', params: { layer: id, everywhere: true } }], message: () => `Removed the layer '${id}'${places ? ` and its ${places} place${places === 1 ? '' : 's'}` : ''}.` };
        }
        if (!old && groupsOf(m)[id]) return `'${id}' is a group; give the layer another id.`;
        if ('package' in layer) return 'A layer drawn by blocks has no package; add a core layer with edit_layer (action add).';
        // As the caller gave it, with looks named by preset made into blocks as the editor's Look gallery makes them;
        // the app checks the whole table before it is written.
        const expanded = expandLooks({ ...layer } as unknown as Layer, at(site), m.data ?? {});
        if (expanded.unknown.length) return `There is no look '${expanded.unknown[0]}'${didYouMeanLine(RECIPE_VOCABULARY.looks.map((l) => l.id), expanded.unknown[0]!)} (or it draws another geometry). The looks are in read_doc "schema/recipe" under looks; "auto" picks one for the kind of data.`;
        const saved = expanded.layer;
        let legendNote = expanded.used.length ? ` Looks: ${expanded.used.join(', ')}; they follow the table style (table_settings palette).` : '';
        if (saved.legend === undefined) {
          const legend = legendFor(asRecipe(saved, id), at(site), m.data ?? {}, m.palette);
          if (legend?.length) {
            saved.legend = legend;
            legendNote += ` The controller's legend has ${legend.length} row${legend.length === 1 ? '' : 's'} (${legend.map((row) => row.label).slice(0, 6).join(', ')}${legend.length > 6 ? ', …' : ''}), worked out from what the looks draw. The labels are the data's own values: give legend yourself ([{ label, color }]) where a visitor would not understand them.`;
          } else if ((saved.look ?? []).some((block) => block?.block === 'raster')) legendNote += ' The table works out the legend from the looks while it shows the layer.';
          else if (legend && (saved.look ?? []).length) legendNote += ' No legend rows: a look in one colour has none. Give legend yourself ([{ label, color }]) if the controller should name it.';
          else if ((saved.look ?? []).length) legendNote += ` No legend yet: no look's data file could be read (${(saved.draws ?? []).join(', ') || 'no draws'}); check the draws name data the table has, or give legend yourself.`;
        }
        // A legend row given as the replies suggest ({ label, color }) gets the id the app asks of every row.
        if (Array.isArray(saved.legend)) saved.legend = saved.legend.map((row, n) => (row && typeof row === 'object' && !row.id ? { ...row, id: `row-${n + 1}` } : row));
        // A layer saved again is replaced whole, never merged with what it was.
        const change = old ? replacing(old as unknown as Record<string, unknown>, saved as unknown as Record<string, unknown>, true) : undefined;
        const requests: EditRequest[] = !change
          ? [{ method: 'layer.create', params: { id, layer: saved } }]
          : [...(change.first ? [{ method: 'layer.update', params: { layer: id, patch: change.first } }] : []), { method: 'layer.update', params: { layer: id, patch: change.then } }];
        const placed = spotsOf(m, id).length;
        return { requests, summary: `Saved the layer '${id}'`, message: () => `Saved the layer '${id}'.${placed ? ` It shows in ${placesText(m, id)}.` : ` Place it with edit_layer { action: "move", layer: "${id}", to: "top" }.`}${legendNote}` };
      }),
  );

  // ---- Data in (#320): the editor's own import code, through the mrstudio command line ----

  const noCli = () =>
    fail('The mrstudio command line is not on this computer, so data cannot be brought in from here.', undefined, {
      code: 'no_cli',
      next: ['Install or update the MR Studio app (it ships the command line inside it), then in the app use Settings, Command line, Install command line tool so terminals find mrstudio; or set MRSTUDIO_CLI to an mrstudio program.', "Or add the data in the editor's Data step or Data › Add data, then call get_table (part files)."],
    });
  const TARGETS = 'buildings, trees, water, context (buildings around the table, felt only by the wind), streets, walkways, trips, terrain, or data:<name> for any other dataset (data:zones)';

  tool(
    'import_data',
    {
      title: 'Bring data into a site',
      description: `Bring a dataset into the site exactly as the editor's Add data does, with the same checks: from a file (GeoJSON, CSV with lon and lat, a zipped shapefile or a GeoPackage as agencies like SGU and Lantmäteriet hand them out (one layer at a time: the report lists the layers, pass layer to choose), GeoTIFF for terrain or for a raster of values such as data:soil-depth), from OpenStreetMap for the table's area (source osm: buildings, trees, streets, walkways), or free elevation for the ground (source elevation, target terrain). The coordinate system is detected and reprojected, and what lies off the table is reported. Without write it only checks and reports (count, how many are on the table, the columns and their values, issues, blockers), so a file can be looked at before anything changes; with write it saves the file into data/ as a dataset of the library (data.<id>; known data such as buildings goes to the dataset in use for its kind, or with variant to another version of it, such as variant "2035" for buildings-2035). It never makes a layer: add_layer does. Targets: ${TARGETS}. Needs the MR Studio app or the mrstudio command line.`,
      inputSchema: {
        site: SITE,
        target: z.string().describe(TARGETS),
        file: z.string().optional().describe('Path of the file on this computer'),
        source: z.enum(['file', 'osm', 'elevation']).optional().describe("Default file; osm or elevation fetch for the table's area"),
        write: z.boolean().optional().describe('Save it (default false: check and report only)'),
        crop: z.boolean().optional().describe('Leave out what lies well outside the table'),
        swap: z.boolean().optional().describe('The file has latitude first'),
        crs: z.string().optional().describe('For a terrain GeoTIFF that does not say: "EPSG:3006"'),
        layer: z.string().optional().describe('For a zip of shapefiles or a GeoPackage with several layers: the layer name the report lists'),
        variant: z.string().optional().describe('For known data (buildings, trees, terrain, water, streets, walkways) the table has already: bring it in as another version beside the one in use, such as "2035". site.json "known" picks the version in use'),
      },
    },
    async ({ site, target, file, source, write, crop, swap, crs, layer, variant }) => {
      const cli = findCli(catalog);
      if (!cli) return noCli();
      const from = source ?? 'file';
      if (from === 'file' && !file) return fail('Give file, or source "osm" or "elevation".', undefined, { code: 'invalid_params', next: [] });
      const args = ['data', 'add', at(site), '--target', target];
      if (from === 'file') args.push('--file', at(file!));
      else args.push(`--${from}`);
      if (write) args.push('--write');
      if (crop) args.push('--crop');
      if (swap) args.push('--swap');
      if (crs) args.push('--crs', crs);
      if (layer) args.push('--layer', layer);
      if (variant) args.push('--variant', variant);
      // The app's history says the MCP brought the data in, not "changed outside MR Studio" (#1116).
      if (write) leaveNote(at(site), `Brought in ${target.replace(/^data:/, '')}${variant ? ` (${variant})` : ''}${from === 'file' ? '' : ` from ${from === 'osm' ? 'OpenStreetMap' : 'the elevation service'}`}`);
      const run = await runCliJson<ImportReport>(cli, args);
      const report = run.json;
      if (write && !report?.ok) dropNote(at(site));
      if (!report || report.error) return fail(report?.error ?? `The command line failed: ${run.output.slice(-400)}`, undefined, { code: 'import_failed', next: [] });
      const { preview: _preview, ...rest } = report;
      // The file's columns and values, so a chat client with no file reader can plan a look before
      // anything is written (#862: models reached for Read and Bash to see them).
      let content: ReturnType<typeof describeDataFile> = null;
      try {
        content = from === 'file' ? describeDataFile(at(file!)) : null;
      } catch {
        content = null;
      }
      if (content?.columns) Object.assign(rest, { columns: content.columns });
      const blockers = (report.issues ?? []).filter((i) => i.severity === 'blocker');
      if (!report.ok) {
        return fail(`Not brought in: ${report.summary}`, { report: rest }, { code: 'import_refused', next: blockers.map((b) => (b.fix ? `${b.message} Try again with ${b.fix}: true.` : b.message)).concat(['Nothing was written.']) });
      }
      return reply(write ? `Brought in ${target}: ${report.summary}. It is in the library as ${report.path ?? 'a dataset'}; make a layer that draws it to show it.` : `Checked ${target}: ${report.summary}. Nothing written; call again with write true to save it.`, { written: Boolean(write), report: rest });
    },
  );

  const keepFile = (kind: 'media' | 'sound') => async ({ site, file }: { site: string; file: string }) => {
    const cli = findCli(catalog);
    if (!cli) return noCli();
    const run = await runCliJson<{ path?: string; error?: string }>(cli, ['data', kind, at(site), at(file)]);
    if (run.json?.path) {
      const use = kind === 'media' ? `Use it as the file of a media layer or slide step (params.file: "${run.json.path}").` : `Name it in a points dataset column used by a sound motion ("${run.json.path}").`;
      return reply(`Saved ${run.json.path}. ${use}`, { path: run.json.path });
    }
    return fail(run.json?.error ?? `The command line failed: ${run.output.slice(-400)}`, undefined, { code: 'import_refused', next: ['Nothing was written.'] });
  };

  tool(
    'add_media',
    {
      title: 'Add a picture or video to a site',
      description: "Copy a picture (PNG, JPEG, WebP, GIF) or video (MP4, WebM) into the site's data/media/, with the same checks as the editor, and return the path to use in a media layer or slide step. Needs the MR Studio app or the mrstudio command line.",
      inputSchema: { site: SITE, file: z.string().describe('Path of the file on this computer') },
    },
    keepFile('media'),
  );

  tool(
    'add_sound',
    {
      title: 'Add a sound to a site',
      description: "Copy a sound (WAV, MP3, OGG, M4A) into the site's data/sounds/, with the same checks as the editor, and return the path a points dataset names for a sound motion. Needs the MR Studio app or the mrstudio command line.",
      inputSchema: { site: SITE, file: z.string().describe('Path of the file on this computer') },
    },
    keepFile('sound'),
  );

  tool(
    'export_starter_pack',
    {
      title: 'Export a starter pack for outside tools',
      description:
        "Make a starter pack (#450): the table's outline, tile grid, building footprints, street network, projection area and at-a-glance boxes as files to draw on in other programs, in one zip with a README of steps per program and how to bring the result back. QGIS gets GeoJSON (WGS84) and a picture placed by a world file; Illustrator a layered SVG at the table's real size (its \"MR Studio guides\" group is dropped when the drawing comes back as a Masterplan); Photoshop one transparent PNG per feature; PowerPoint a one-slide .pptx the table's shape. The table canvas is exactly the table's frame, so a picture (Picture or video layer, fit stretch), a drawing (Masterplan) or data made on it comes back in place; the projection canvas adds the projector's margins. Use it when a team wants to make a layer's art or data outside MR Studio. Same as the editor's File, Export starter pack. Needs the MR Studio app or the mrstudio command line.",
      inputSchema: {
        site: SITE,
        out: z.string().describe('The zip to write, for example "Lindholmen starter pack.zip"'),
        features: z.array(z.enum(['table', 'tiles', 'buildings', 'streets', 'projection', 'glance'])).optional().describe('Default table, tiles, buildings, streets'),
        apps: z.array(z.enum(['qgis', 'illustrator', 'photoshop', 'powerpoint'])).optional().describe('Default all four'),
        canvas: z.enum(['table', 'projection']).optional().describe('table (default): comes back in place; projection: with the margins'),
        px_per_cm: z.number().min(2).max(100).optional().describe('Picture detail, default 20'),
      },
    },
    async ({ site, out, features, apps, canvas, px_per_cm }) => {
      const cli = findCli(catalog);
      if (!cli) return noCli();
      const args = ['starter-pack', at(site), '--out', at(out), '--json'];
      if (features?.length) args.push('--features', features.join(','));
      if (apps?.length) args.push('--apps', apps.join(','));
      if (canvas) args.push('--canvas', canvas);
      if (px_per_cm) args.push('--px-per-cm', String(px_per_cm));
      const run = await runCliJson<{ ok?: boolean; error?: string; path: string; written: { files: string[]; picture: [number, number]; notes: string[] } }>(cli, args);
      const result = run.json;
      if (!result?.ok) return fail(result?.error ?? `The command line failed: ${run.output.slice(-400)}`, undefined, { code: 'starter_pack_failed', next: ['Check that the site loads (check_table) and that at least one chosen feature exists.'] });
      const w = result.written;
      return reply(`Wrote ${result.path}: ${w.files.length} files for ${(apps ?? ['qgis', 'illustrator', 'photoshop', 'powerpoint']).join(', ')}, pictures ${w.picture[0]} x ${w.picture[1]} px. Open README.md inside first.${w.notes.length ? ` Notes: ${w.notes.join(' ')}` : ''}`, { path: result.path, ...w });
    },
  );

  tool(
    'list_site_files',
    {
      title: 'List the files in a site',
      description:
        'What is in the site\'s data/ folder: datasets (GeoJSON, CSV) with feature counts, geometry types, columns (numbers with their range, text with its values when there are few) and bounds; pictures, video and sounds; 3D models. Each file says which site.json keys use it, so unused files and the right column for a layer drawn by blocks\'s "by" are plain. Use the paths as they are in params, scene, data and recipes.',
      inputSchema: {
        site: SITE,
        kind: z.enum(['geojson', 'csv', 'picture', 'video', 'sound', 'model', 'raster', 'other']).optional().describe('Only this kind'),
      },
    },
    async ({ site, kind }) => {
      const dir = at(site);
      let manifest: SiteManifest;
      try {
        manifest = readSite(dir);
      } catch (error) {
        return fail((error as Error).message, undefined, { code: 'no_site', next: ['Give the site folder, or create one with start_table.'] });
      }
      const files = listSiteFiles(dir, manifest, kind);
      const unused = files.filter((f) => !f.used_by.length).length;
      const counts = Object.entries(files.reduce((a: Record<string, number>, f) => ((a[f.kind] = (a[f.kind] ?? 0) + 1), a), {})).map(([k, n]) => `${n} ${k}`);
      return reply(`${files.length} file${files.length === 1 ? '' : 's'} in data/${counts.length ? ` (${counts.join(', ')})` : ''}${unused ? `; ${unused} not used by site.json` : ''}.`, { files });
    },
  );

  tool(
    'validate_site',
    {
      title: 'Validate a site',
      description: 'Check a site against the site and layer contracts: keys, geometry, data paths, layer ids, params. Also runs `mrstudio validate` (the app\'s own check, which bakes the scene) when the CLI is installed.',
      inputSchema: { site: SITE, run_cli: z.boolean().optional().describe('Run the mrstudio CLI too (default true when found)') },
    },
    async ({ site, run_cli }) => {
      const dir = at(site);
      const { manifest, issues } = validateSiteDir(dir, catalog);
      let cli: { ran: boolean; ok?: boolean; output?: string; note?: string } = { ran: false };
      const exe = findCli(catalog);
      if (run_cli !== false && manifest) {
        if (exe) {
          const result = await runCli(exe, ['validate', dir]);
          cli = { ran: true, ok: result.ok, output: result.output };
          // Rasters that look wrong (#985): the command line's warnings join the issues.
          for (const line of result.output.split(/\r?\n/)) {
            const warned = /^Warning: (.+)$/.exec(line.trim());
            if (warned) issues.push({ level: 'warning', path: 'data', message: warned[1]! });
          }
        } else cli.note = 'mrstudio CLI not found; install the MR Studio app or set MRSTUDIO_CLI to also check the scene bake.';
      }
      // Files in data/ that nothing in site.json names (#1117): an earlier version left beside the
      // one in use is shared and committed with the table. A note, not a fault: a code layer may
      // read a file by its path, and an earlier file is what Undo brings back.
      if (manifest) {
        const spare = listSiteFiles(dir, manifest).filter((f) => !f.used_by.length);
        if (spare.length) {
          const names = spare.slice(0, 8).map((f) => f.path).join(', ');
          issues.push({ level: 'note', path: 'data', message: `${spare.length} file${spare.length === 1 ? '' : 's'} in data/ ${spare.length === 1 ? 'is' : 'are'} not used by site.json (${names}${spare.length > 8 ? ', …' : ''}). They travel with the table when it is shared. Tell the person: they can be deleted from the folder once nobody wants to go back to them.` });
        }
      }
      const errors = issues.filter((i) => i.level === 'error').length;
      const ok = errors === 0 && cli.ok !== false;
      const summary = `${manifest?.name ?? site}: ${counts(issues)}${cli.ran ? `; mrstudio validate ${cli.ok ? 'passed' : 'failed'}` : ''}.`;
      if (!ok) return fail(summary, { valid: false, issues, cli }, { code: 'site_invalid', next: ['Fix each error with the site tools, then validate again.'] });
      return reply(summary, { valid: true, issues, cli });
    },
  );

  tool(
    'preview_site',
    {
      title: 'How to preview a site',
      description:
        'How to see a site running on this computer (Windows or macOS): with the installed MR Studio app (the usual way), or with the mrstudio CLI on a free port so it does not clash with the running app. Returns the command or steps and the URLs of the editor, table, controller, guide\'s phone, phone and dev views. Starts nothing.',
      inputSchema: { site: SITE, lan: z.boolean().optional().describe('Let phones on the local network join') },
    },
    async ({ site, lan }) => {
      const plan = await previewPlan(at(site), catalog, { lan: lan === true });
      return reply(plan.summary, plan);
    },
  );

  // ---- For layer developers (#284): site code layers (#277) and services (#278) ----

  const layerDir = (site: string, id: string) => join(at(site), 'layers', id);
  const sceneUses = (manifest: SiteManifest | null, id: string) => Object.values(manifest ? layersOf(manifest) : {}).some((l) => l?.package === `./layers/${id}`);
  const checkFor = (site: string, id: string) => {
    let manifest: SiteManifest | null = null;
    try {
      manifest = readSite(at(site));
    } catch {
      manifest = null;
    }
    return { site: manifest, ...checkLayerPackage(layerDir(site, id), { manifest, kernels: catalog.kernels, analyses: catalog.analyses }) };
  };

  tool(
    'sdk_reference',
    {
      title: 'Look up the layer SDK',
      description:
        "What @mrstudio/sdk really exports, read from its source: functions, classes, constants, interfaces and types, each with its doc comment and declaration (an interface with its members, such as TableContext with ctx.publish, ctx.pointer, ctx.service). Search in words or by name (\"rings that pulse\", \"service jobs\", \"ctx.sendTool\", \"defineLayer\"). Write layer code only against what this returns; anything missing is a development request (kind sdk-runtime), never a copy of core code. Use explore first: most ideas need no code at all.",
      inputSchema: {
        query: z.string().optional().describe('Words or a name. Leave out for the list of SDK files and what each exports'),
        name: z.string().optional().describe('One export by its exact name, in full'),
        limit: z.number().int().min(1).max(40).optional(),
      },
    },
    async ({ query, name, limit }) => {
      const sdk = catalog.sdk ?? [];
      if (!sdk.length) return fail('This build of the server has no SDK reference.', undefined, { code: 'no_sdk', next: ['Run the server from a core checkout (--core), or update it.'] });
      if (name) {
        const hit = sdk.find((e) => e.name === name) ?? sdk.find((e) => e.name.toLowerCase() === name.toLowerCase());
        if (!hit) return fail(`@mrstudio/sdk exports nothing called ${name}.`, { closest: searchSdk(sdk, name, 5).map((e) => e.name) }, { code: 'not_found', next: ['Search with query instead.'] });
        return reply(`${hit.kind} ${hit.name} (packages/sdk/src/${hit.file})`, { export: hit });
      }
      if (!query) {
        const files: Record<string, string[]> = {};
        for (const e of sdk) (files[e.file] ??= []).push(e.name);
        return reply(`@mrstudio/sdk exports ${sdk.length} names from ${Object.keys(files).length} files. Search with query, or ask for one by name.`, { files, start_with: ['defineLayer', 'LayerModule', 'TableContext', 'PanelContext', 'ContextBase'] });
      }
      const found = searchSdk(sdk, query, limit ?? 12).map(({ score: _score, ...e }) => ({ ...e, signature: e.signature.split('\n').slice(0, 30).join('\n') }));
      return reply(found.length ? `${found.length} exports match "${query}": ${found.slice(0, 6).map((e) => e.name).join(', ')}.` : `Nothing in @mrstudio/sdk matches "${query}". If a layer needs it, that is a development request (kind sdk-runtime).`, { exports: found });
    },
  );

  tool(
    'create_layer',
    {
      title: 'Start a site code layer',
      description:
        "Create a layer with its own code inside a site, for what recipes and existing layers cannot do (check explore and design_look first). Runs `mrstudio layer new`: <site>/layers/<id>/ with layer.json, src/index.ts (table(), a primary action, a stat panel bound to ctx.publish and a custom panel), locales/sv.json, build.mjs and a README. With plain: true, index.js in plain JavaScript instead, which needs no build and no Node anywhere. It runs in the installed app without changing the core. Then edit the files, check_layer, build_layer, edit_layer (action add) with use './layers/<id>', and preview_layer. Needs the mrstudio command line.",
      inputSchema: {
        site: SITE,
        id: z.string().describe('Lowercase letters, digits and dashes: energy-flows'),
        name: z.string().optional().describe('Its name on buttons and in the palette'),
        plain: z.boolean().optional().describe('Plain JavaScript in index.js, loaded as it is: no build step and no Node on any computer (#680). The SDK is globalThis.MRStudio.sdk. Best for a table whose computers have no Node, such as a managed studio PC.'),
      },
    },
    async ({ site, id, name, plain }) => {
      const cli = findCli(catalog);
      if (!cli) return noCli();
      const run = await runCli(cli, ['layer', 'new', id, '--site', at(site), ...(name ? ['--name', name] : []), ...(plain ? ['--plain'] : [])]);
      if (!run.ok) return fail(run.output.split('\n').pop() || 'mrstudio layer new failed.', undefined, { code: 'create_failed', next: [] });
      const dir = layerDir(site, id);
      const files = ['layer.json', 'index.js', 'src/index.ts', 'locales/sv.json', 'build.mjs', 'README.md'].filter((f) => existsSync(join(dir, f)));
      if (plain) {
        return reply(`Made layers/${id} as plain JavaScript. Edit index.js and layer.json, then check_layer; there is nothing to build. Add it to the scene with use "./layers/${id}".`, {
          path: relative(project, dir).replace(/\\/g, '/'),
          files,
          use: `./layers/${id}`,
          next: ['sdk_reference for the API (as globalThis.MRStudio.sdk)', `check_layer { id: "${id}" }`, `edit_layer (action add) { use: "./layers/${id}" }`, `preview_layer { id: "${id}" }`],
        });
      }
      return reply(`Made layers/${id}. Edit src/index.ts and layer.json, then check_layer and build_layer; add it to the scene with use "./layers/${id}".`, {
        path: relative(project, dir).replace(/\\/g, '/'),
        files,
        use: `./layers/${id}`,
        next: ['sdk_reference for the API', `check_layer { id: "${id}" }`, `build_layer { id: "${id}" }`, `edit_layer (action add) { use: "./layers/${id}" }`, `preview_layer { id: "${id}" }`],
      });
    },
  );

  tool(
    'check_layer',
    {
      title: 'Check a site code layer against the rules',
      description:
        "Checks a site layer before it goes on a table: layer.json (api, id, controls, TV panels and a stage made of panels within the density budget or a map stage with at most 4 chip or tile panels, control and map panels naming real controls and tools, team widgets declared, text lengths), every word people see in locales/sv.json, the code (no longitudes and latitudes of a place, no talking to surfaces or the host behind ctx's back, only '@mrstudio/sdk' from the core), what it needs of the site (datasets, services, kernels), and whether dist/index.js is newer than its source. A layer whose stage is a map or panels may be layer.json alone, with no code to build. Writes nothing.",
      inputSchema: { site: SITE, id: z.string() },
    },
    async ({ site, id }) => {
      if (!existsSync(join(layerDir(site, id), 'layer.json'))) return fail(`No layer package layers/${id} in this site.`, undefined, { code: 'not_found', next: ['create_layer makes one.'] });
      const { site: m, issues } = checkFor(site, id);
      const errors = issues.filter((i) => i.level === 'error').length;
      const used = sceneUses(m, id);
      const summary = errors ? `layers/${id} breaks ${errors} rule${errors === 1 ? '' : 's'}; fix ${errors === 1 ? 'it' : 'them'} before building.` : `layers/${id} follows the layer rules${issues.length ? ` (${issues.length} warning${issues.length === 1 ? '' : 's'})` : ''}.${used ? '' : ` The scene does not use it yet: edit_layer (action add) with use "./layers/${id}".`}`;
      return reply(summary, { ok_to_build: errors === 0, used_by_scene: used, issues });
    },
  );

  tool(
    'build_layer',
    {
      title: 'Build a site code layer',
      description:
        "Bundles a site layer's src/ into dist/index.js with `mrstudio layer build` (esbuild; npm install on the first build), which is what the app loads; commit dist/ so the table's computer needs no Node. Returns the build's errors when it fails, and the layer's checks when it builds. Needs the mrstudio command line and Node 20+ on this computer.",
      inputSchema: { site: SITE, id: z.string() },
    },
    async ({ site, id }) => {
      const cli = findCli(catalog);
      if (!cli) return noCli();
      const run = await runCli(cli, ['layer', 'build', id, '--site', at(site)], 600_000);
      if (!run.ok) {
        const errors = run.output.split('\n').filter((l) => /error|ERROR|✘|not found|Node/.test(l)).slice(0, 20);
        return fail(`layers/${id} did not build.`, { errors: errors.length ? errors : run.output.split('\n').slice(-20) }, { code: 'build_failed', next: ['Fix the errors in src/ and build again.', 'Node 20 or newer must be on PATH for building (not for running).'] });
      }
      const { issues } = checkFor(site, id);
      const rest = issues.filter((i) => i.rule !== 'build');
      return reply(`Built layers/${id}/dist/index.js.${rest.some((i) => i.level === 'error') ? ' It still breaks layer rules; see issues.' : ''} preview_layer shows it.`, { output: run.output.split('\n').slice(-8), issues: rest });
    },
  );

  tool(
    'preview_layer',
    {
      title: 'How to see a site layer running',
      description:
        "How to see a site layer on this computer: the dev view (/dev) opens the live table with the Developer workbench beside it (every widget at every size with its cost in reads, live shared values and params with bindings to copy, the controller as the 46-inch screen shows it, an action log, and problems such as refused panels or unpublished bindings); the composer (/compose) and editor show it too. Says first whether the layer is built and in the scene. Starts nothing.",
      inputSchema: { site: SITE, id: z.string(), lan: z.boolean().optional() },
    },
    async ({ site, id, lan }) => {
      if (!existsSync(join(layerDir(site, id), 'layer.json'))) return fail(`No layer package layers/${id} in this site.`, undefined, { code: 'not_found', next: ['create_layer makes one.'] });
      const { site: m, issues } = checkFor(site, id);
      const plan = await previewPlan(at(site), catalog, { lan: lan === true });
      const built = !issues.some((i) => i.rule === 'build' && /missing/.test(i.message));
      const used = sceneUses(m, id);
      const before = [...(built ? [] : [`build_layer { id: "${id}" } (unbuilt layers draw nothing)`]), ...(used ? [] : [`edit_layer (action add) { use: "./layers/${id}", active: true } (only layers in the scene run)`])];
      const dev = plan.urls?.dev;
      return reply(`${before.length ? `First: ${before.join('; ')}. Then: ` : ''}${plan.summary}${dev ? ` Open ${dev} to see the layer with its controls and panels.` : ''}`, { ...plan, built, used_by_scene: used, before });
    },
  );

  tool(
    'add_service',
    {
      title: 'Add an outside compute service to a site',
      description:
        "Declare a model or API a site's code layers reach through the host (site.json \"services\"): a program the host starts with the table and keeps running (run: cwd, command with {port} and {python}, optional venv and requirements, env, health path) or a service elsewhere (url). Layers name it in requires.services and call ctx.service(id).get / post / job; the host caches the last answers, so the table still plays them when the service is down. Replaces a service with the same id. Keys go in the app's Sources and keys, never here. See samples/service-example.",
      inputSchema: {
        site: SITE,
        id: z.string().describe('What layers call it by: ecom'),
        name: z.string().optional(),
        url: z.string().optional().describe('A service that runs elsewhere: https://ecom.example.org'),
        cwd: z.string().optional().describe('Its folder, relative to the site: services/ecom'),
        command: z.array(z.string()).optional().describe('["{python}", "-m", "uvicorn", "app.main:app", "--port", "{port}"]'),
        venv: z.string().optional().describe('.venv, made on the first start'),
        requirements: z.string().optional().describe('requirements.txt, installed into the venv'),
        env: z.record(z.string(), z.string()).optional().describe('Plain settings only, never keys'),
        secrets: z.record(z.string(), z.string()).optional().describe('Keys from Sources and keys, put in the environment as it starts: { "GRB_LICENSEID": "gurobi", "GRB_WLSACCESSID": "gurobi.user" } (a source id for its key, <id>.user for its user name). The person adds the source on this computer as a "Licence or key"'),
        health: z.string().optional().describe('The path that answers 200 when ready; default /'),
        start_s: z.number().positive().optional(),
      },
    },
    async ({ site, id, name, url, cwd, command, venv, requirements, env, secrets, health, start_s }) => {
      if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) return fail(`'${id}' must be lowercase letters, digits and dashes.`, undefined, { code: 'invalid_params', next: [] });
      if (Boolean(url) === Boolean(cwd || command)) return fail('Give either url (a service elsewhere) or cwd and command (a program the host starts), not both or neither.', undefined, { code: 'invalid_params', next: [] });
      if (!url && (!cwd || !command?.length)) return fail('A program the host starts needs both cwd and command.', undefined, { code: 'invalid_params', next: [] });
      if (url && !/^https?:\/\//.test(url)) return fail('url must start with http:// or https://.', undefined, { code: 'invalid_params', next: [] });
      const issues: Issue[] = [];
      // The app refuses a table whose service folder is missing, so nothing is written until it is there.
      if (cwd && !existsSync(join(at(site), cwd))) return fail(`${cwd} does not exist in the table folder yet. Put the service's code there first, then add the service.`, undefined, { code: 'not_found', next: [`Create ${cwd} with the service's code, then call add_service again.`] });
      if (command && !command.some((a) => a.includes('{port}')) && !Object.values(env ?? {}).some((v) => v.includes('{port}'))) issues.push({ level: 'warning', path: `services.${id}.run.command`, message: 'nothing says {port}; the host picks the port and the service must listen on it' });
      return editScene(site, (m) => {
        // Without url, cwd and command were checked above.
        const entry: Service = { id, ...(name ? { name } : {}), ...(url ? { url } : { run: { cwd: cwd!, command: command!, ...(venv ? { venv } : {}), ...(requirements ? { requirements } : {}), ...(env && Object.keys(env).length ? { env } : {}), ...(secrets && Object.keys(secrets).length ? { secrets } : {}), ...(start_s ? { start_s } : {}) } }), ...(health ? { health } : {}) };
        const list: Service[] = Array.isArray(m.services) ? m.services : [];
        const at_ = list.findIndex((s) => s?.id === id);
        if (at_ >= 0) list[at_] = entry;
        else list.push(entry);
        m.services = list;
        return { message: `${at_ >= 0 ? 'Replaced' : 'Added'} service '${id}'${url ? ` at ${url}` : `, started from ${cwd}`}. Layers reach it with requires.services ["${id}"] and ctx.service("${id}").`, issues };
      });
    },
  );

  tool(
    'add_feed',
    {
      title: 'Add a data feed to a site',
      description:
        "A dataset from a web feed (site.json data.<name> with source feed, #820): the host fetches it through a connection in the app's Sources and keys (source: its id; the person adds it there as a Data feed, with any key), page by page, every every_min minutes, and keeps the last good copy so the table works offline. Layers read it by its data id like any dataset (a layer drawn by blocks lists it in draws). The mapping says which field fills each role of an item (" + FEED_ROLES.join(', ') + "), as dotted paths in the rows, plus keep (other fields to carry; pictures never are). Give sample (an open https address of the feed, or a file of one of its answers) to see its fields and a guessed mapping; leave mapping out to save the guess, then call again with corrections. Reads JSON, GeoJSON, CSV, iCal and schema.org Event JSON-LD. Items with no coordinates take their spot from the feed's venue list (#825, data/<name>-venues.csv): the sample lists unknown_places, and venues adds positions for them (never guess one: ask the person or use a position they give). Replaces a feed of the same name, keeping its venue list.",
      inputSchema: {
        site: SITE,
        name: z.string().describe('The dataset name layers use: events'),
        preset: z.enum(FEED_PRESETS.map((p) => p.id) as [string, ...string[]]).optional().describe('A ready-made feed (#833): goteborg-co fills in the source, address, pages, groups and credit for Göteborg & Co events (open, no key; the person adds "Göteborg & Co events" in Sources and keys). The answer carries layer_recipe, its Events layer, for design_look'),
        source: z.string().optional().describe("The Sources connection's id, such as goteborg-co. Required without preset"),
        path: z.string().optional().describe('Where the feed is on that server: /v1/events?lang=en'),
        list: z.string().optional().describe('Where the items are in a JSON answer: events, data.items'),
        pages: z
          .object({ by: z.enum(['page', 'offset', 'next']), param: z.string().optional(), size_param: z.string().optional(), size: z.number().int().positive().optional(), next: z.string().optional(), max: z.number().int().min(1).max(50).optional() })
          .optional()
          .describe('How to ask for more pages: { by: "page", param: "page", size_param: "per_page", size: 100 }'),
        every_min: z.number().min(5).optional().describe('Minutes between fetches, default 60'),
        mapping: z.record(z.string(), z.union([z.string(), z.array(z.string())])).optional().describe('{ "title": "title.rendered", "dates": "information.dates", "lat": "...", "lon": "...", "keep": ["pricing.free"] }'),
        sample: z.string().optional().describe('An open https address of the feed, or a file of one of its answers, to read its fields from'),
        display_name: z.string().optional().describe('Its name for people'),
        venues: z
          .array(z.object({ name: z.string().min(1), aliases: z.array(z.string()).optional(), lon: z.number().min(-180).max(180), lat: z.number().min(-90).max(90) }))
          .optional()
          .describe('Positions for places the items name, added to the venue list: [{ "name": "Ullevi", "lon": 11.9866, "lat": 57.7058 }]'),
        groups: z
          .array(z.object({ name: z.string().min(1), colour: z.string().optional(), match: z.array(z.string()), season: z.string().regex(/^\d{2}-\d{2}\/\d{2}-\d{2}$/).optional() }))
          .optional()
          .describe('The category map (#826), tried in order: [{ "name": "Christmas", "colour": "@cat3", "match": ["Jul"], "season": "11-15/01-06" }, { "name": "Music & stage", "match": ["Konsert", "Jul"] }]. A category may be in several groups: a seasonal one first, a year-round one after. Points get group and group_colour; a points look coloured { by: "group", kind: "category" } uses those colours'),
        other_group: z.string().optional().describe('The group of items no group takes. Default Other'),
        credit: z.string().optional().describe('The credit the source asks for, shown under the layer while it is on (#831): "Source: goteborg.com/Göteborg & Co". Never in About'),
        licence: z.string().optional().describe('The data licence named beside the credit: "CC BY 4.0"'),
        other_colour: z.string().optional().describe('Its colour, default @neutral'),
      },
    },
    async ({ site, name, preset: presetId, source, path, list, pages, every_min, mapping, sample, display_name, venues, groups, other_group, other_colour, credit, licence }) => {
      // A ready-made feed fills in what was not given (#833).
      const preset = feedPreset(presetId);
      if (preset) {
        source ??= preset.source.id;
        path ??= preset.feed.path;
        list ??= preset.feed.list;
        pages ??= preset.feed.pages;
        every_min ??= preset.feed.every_min;
        display_name ??= preset.feed.name;
        groups ??= preset.feed.groups;
        other_group ??= preset.feed.other_group;
        other_colour ??= preset.feed.other_colour;
        credit ??= preset.feed.credit;
        licence ??= preset.feed.licence;
      }
      if (!source) return fail('Say which Sources connection the feed comes through (source), or give a preset.', undefined, { code: 'invalid_params', next: [] });
      if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) return fail(`'${name}' must be lowercase letters, digits and dashes.`, undefined, { code: 'invalid_params', next: [] });
      let fields: string[] | undefined;
      let preview: unknown[] | undefined;
      let lists: { path: string; count: number }[] | undefined;
      let counts: { items: number; on_map: number; timed: number } | undefined;
      let used = mapping as FeedMapping | undefined;
      let unknownPlaces: { place: string; count: number }[] | undefined;
      let categories: { category: string; count: number }[] | undefined;
      // The venue list: the one kept with the feed, plus any given now.
      const venuesFile = `data/${name}-venues.csv`;
      let known: Venue[] = [];
      try {
        known = readVenues(readFileSync(join(at(site), venuesFile), 'utf8'));
      } catch {
        /* none yet */
      }
      if (venues?.length) {
        const added = new Set(venues.map((v) => v.name));
        known = [...known.filter((v) => !added.has(v.name)), ...venues.map((v) => ({ name: v.name, aliases: v.aliases ?? [], lon: v.lon, lat: v.lat }))];
      }
      const unknownRole = Object.keys(mapping ?? {}).find((k) => k !== 'keep' && !(FEED_ROLES as readonly string[]).includes(k));
      if (unknownRole) return fail(`'${unknownRole}' is not a role. Roles: ${FEED_ROLES.join(', ')}, and keep.`, undefined, { code: 'invalid_params', next: [] });
      if (sample) {
        try {
          let text: string;
          let type: string | undefined;
          if (/^https:\/\//.test(sample)) {
            const res = await fetch(sample, { headers: { accept: 'application/json, text/calendar, text/csv, */*' } });
            if (!res.ok) throw new Error(`the sample address answered ${res.status}`);
            text = await res.text();
            type = res.headers.get('content-type') ?? undefined;
          } else text = readFileSync(isAbsolute(sample) ? sample : join(at(site), sample), 'utf8');
          const read = readRows(text, { list, contentType: type, name: sample });
          list ??= read.list || undefined;
          lists = read.lists;
          fields = fieldsOf(read.rows);
          used ??= guessMapping(read.rows);
          const placed = placeItems(mapRows(read.rows, used), known);
          const items = placed.items;
          unknownPlaces = placed.unknown.slice(0, 30).map((u) => ({ place: u.place, ...(u.address && u.address !== u.place ? { address: u.address } : {}), count: u.count }));
          counts = { items: items.length, on_map: itemsToGeojson(items).features.length, timed: items.filter((i) => i.start !== null).length };
          categories = categoryCounts(items).slice(0, 40);
          preview = items.slice(0, 3).map((i) => ({ title: i.title, start: i.start && new Date(i.start).toISOString(), end: i.end && new Date(i.end).toISOString(), dates: i.dates.length, lon: i.lon, lat: i.lat, place: i.place, category: i.category, link: i.link, free: i.free }));
        } catch (error) {
          return fail(`The sample could not be read: ${(error as Error).message}`, undefined, { code: 'sample_unreadable', next: ['Check the address or file, or leave sample out and give mapping by hand.'] });
        }
      }
      if (venues?.length) {
        mkdirSync(join(at(site), 'data'), { recursive: true });
        writeFileSync(join(at(site), venuesFile), venuesCsv(known));
      }
      let said = '';
      const out = editScene(site, (m) => {
        const feed: SiteFeed = { source: source!, ...(preset ? { preset: preset.id } : {}), ...(display_name ? { name: display_name } : {}), ...(path ? { path } : {}), ...(list ? { list } : {}), ...(pages ? { pages } : {}), ...(every_min ? { every_min } : {}), ...(used && Object.keys(used).length ? { mapping: used } : {}), ...(known.length ? { venues: venuesFile } : {}), ...(groups?.length ? { groups } : {}), ...(other_group ? { other_group } : {}), ...(other_colour ? { other_colour } : {}), ...(credit ? { credit } : {}), ...(licence ? { licence } : {}) };
        const had = m.data?.[name]?.source === 'feed';
        if (m.data?.[name] && !had) return `'${name}' is already in the library as ${m.data[name]!.source} data; give the feed another name.`;
        m.data = { ...(m.data ?? {}), [name]: { source: 'feed', feed: feed as NonNullable<Data['feed']> } };
        const words = counts ? ` The sample has ${counts.items} items: ${counts.on_map} with a place on the map, ${counts.timed} with a time.` : '';
        const needs = preset ? ` '${source}' is ready-made, so it works on any computer without adding it in Sources.` : ` The person needs '${source}' in Sources and keys (a Data feed) on the computer that runs the table.`;
        said = `${had ? 'Replaced' : 'Added'} the feed '${name}' through the source '${source}'.${words}${needs} Layers read it as dataset "${name}".`;
        return { message: said };
      });
      if (out.isError) return out;
      // Things at times get the Events layer (#842); any other feed is styled like a file of points.
      const layerRecipe = preset || mappingHasTimes(used) ? layerOf(eventsLayer(name, display_name ?? name, preset?.effects ?? {})) : undefined;
      if (!fields) return layerRecipe ? reply(said, { layer_recipe: layerRecipe, next: [`Save layer_recipe with design_look (as its layer) to show it on the table.`] }) : out;
      const placesNext = unknownPlaces?.length ? [`${unknownPlaces.length} places have no position (unknown_places). Ask the person where they are, or for a map link, then call add_feed again with venues. Never guess a position.`] : [];
      return reply(said, { fields, lists, mapping: used, preview, unknown_places: unknownPlaces, categories, ...(layerRecipe ? { layer_recipe: layerRecipe } : {}), next: [...(layerRecipe ? ['Save layer_recipe with design_look (as its layer) to show it on the table.'] : []), ...(categories?.length && !groups?.length ? ['Fold categories into a few groups with groups (ask the person which, and their colours).'] : []), 'Check the preview; to correct a role, call add_feed again with mapping (roles: ' + FEED_ROLES.join(', ') + ', keep).', ...placesNext] });
    },
  );

  // ---- Development requests (#328) ----

  tool(
    'find_related_issues',
    {
      title: 'Find issues that already ask for this',
      description:
        `Before drafting a development request, look for what already exists: issues on ${CORE_REPO} (open and closed) that may ask for the same thing, ranked by how much of the title they share, and capabilities or planned roadmap items that cover it. An issue with similarity 0.6 or more is a likely duplicate: show it to the person and comment there instead of filing a new one. Reads GitHub's public search; signs in with GITHUB_TOKEN, GH_TOKEN or the gh CLI when available.`,
      inputSchema: {
        title: z.string().describe('What is missing, as an issue title would say it: "Voting on sketch marks from phones"'),
        context: z.string().optional().describe('A sentence or two more, used when the title is short'),
      },
    },
    async ({ title, context }) => {
      const found = await searchIssues(title, context ?? '');
      const caps = rank(capabilitiesFor(), `${title} ${context ?? ''}`).slice(0, 5).map((m) => ({ id: m.capability.id, name: m.capability.name, status: m.capability.status, matched: m.why }));
      const likely = found.issues.filter((i) => i.similarity >= DUPLICATE_AT);
      const summary = found.error
        ? `Could not search GitHub (${found.error.code}); check ${CORE_REPO} issues by hand before filing. ${caps.length} capabilities match.`
        : likely.length
          ? `#${likely[0]!.number} "${likely[0]!.title}" (${likely[0]!.state}) likely already asks for this.`
          : `${found.issues.length} related issue${found.issues.length === 1 ? '' : 's'}, none a likely duplicate.`;
      return reply(summary, { issues: found.issues, likely_duplicates: likely.map((i) => i.number), capabilities: caps, ...(found.error ? { github_error: found.error } : {}) });
    },
  );

  const DRAFT_FIELDS = {
        kind: z.string().describe(`One of ${Object.keys(DEV_KINDS).join(', ')} (the older kinds and assess_experience's gap kinds are accepted)`),
        title: z.string().describe('Specific and short: "Voting on sketch marks from phones"'),
        context: z.string().describe('The site, the people at the table, and what they are trying to do'),
        user_story: z.string().describe('"As a <who>, I want <what>, so that <why>"'),
        proposal: z.string().describe('What should exist, in plain words'),
        experience: z.object({ table: z.string().optional(), controller: z.string().optional(), phone: z.string().optional() }).optional().describe('What each surface does with it'),
        technical: z.string().optional().describe('Blocks it could reuse, kernels, data, risks'),
        acceptance: z.array(z.string()).min(1).describe('Checks that say it is done'),
        dependencies: z.array(z.string()).optional(),
        limitations: z.string().optional().describe('What MR Studio does today and why that falls short'),
        references: z.array(z.string()).optional(),
        related_capabilities: z.array(z.string()).optional().describe('Capability ids it reuses or extends'),
        related_issues: z.array(z.object({ number: z.number().int(), why: z.string() })).optional().describe('Related issues this is not a duplicate of, and how it differs'),
        example: z.unknown().optional().describe('The layer.json or site.json fragment a team would write once it exists'),
        site: z.string().optional().describe('Site folder; the draft is saved in its requests/ folder'),
  };
  tool(
    'draft_development_request',
    {
      title: 'Draft a development request',
      description: `Write an actionable issue for the MR Studio core when an experience needs something it cannot do (a gap from plan_experience, or a planned or missing capability). Searches existing issues first and returns them: if one is a likely duplicate, do not file, comment there. Saves a markdown draft in <site>/requests/ and returns a prefilled issue link; nothing is sent. Kinds: ${Object.entries(DEV_KINDS).map(([k, v]) => `${k} (${v})`).join('; ')}. The issue gets the labels development-request, its kind and needs-triage.`,
      inputSchema: DRAFT_FIELDS,
    },
    async (args) => {
      const kind = (args.kind in DEV_KINDS ? args.kind : KIND_ALIASES[args.kind]) as DevKind | undefined;
      if (!kind) return fail(`'${args.kind}' is not a request kind.`, { kinds: Object.keys(DEV_KINDS) }, { code: 'invalid_params', next: [`Use one of ${Object.keys(DEV_KINDS).join(', ')}.`] });
      const dir = args.site ? at(args.site) : null;
      let siteName: string | undefined;
      if (dir) {
        try {
          siteName = readSite(dir).name;
        } catch {
          siteName = undefined;
        }
      }
      const found = await searchIssues(args.title, args.context);
      const draft = writeDevDraft({ ...args, kind, site: siteName ?? args.site } as DevRequest, catalog.version, dir);
      const likely = found.issues.filter((i) => i.similarity >= DUPLICATE_AT && !(args.related_issues ?? []).some((r) => r.number === i.number));
      const warn = likely.length ? ` Careful: #${likely[0]!.number} "${likely[0]!.title}" may already ask for this; show it to the person before filing.` : found.error ? ` GitHub could not be searched (${found.error.code}); check for duplicates by hand.` : '';
      return reply(
        `Drafted "${draft.title}" (${kind}).${draft.path ? ` Saved to ${draft.path}.` : ''}${warn} Show the person the draft; send it with request_feature (action submit) only after they say yes (one yes may cover several drafts).`,
        { path: draft.path, issue_link: draft.url, labels: draft.labels, body: draft.body, related_issues: found.issues, likely_duplicates: likely.map((i) => i.number), ...(found.error ? { github_error: found.error } : {}) },
      );
    },
  );

  tool(
    'submit_development_request',
    {
      title: 'Send development requests',
      description: `Open drafted development requests as GitHub issues on ${CORE_REPO}. Only after the person has read the drafts and said yes; one yes may cover the batch. Each draft is checked against existing issues again first and refused as possible_duplicate unless its number is in not_duplicate_of. Signs in with GITHUB_TOKEN, GH_TOKEN or the gh CLI; without one, or when GitHub refuses, nothing is sent and the prefilled link is returned. An issue number and link are reported only when GitHub returned them.`,
      inputSchema: {
        paths: z.array(z.string()).min(1).describe('Draft paths in <site>/requests/'),
        not_duplicate_of: z.array(z.number().int()).optional().describe('Issue numbers the person agreed these are not duplicates of'),
      },
    },
    async ({ paths, not_duplicate_of }) => {
      const results: SubmitOutcome[] = [];
      for (const p of paths) results.push(await submitDevDraft(at(p), not_duplicate_of ?? []));
      const sent = results.filter((r): r is Extract<SubmitOutcome, { submitted: true }> => r.submitted);
      const held = results.filter((r): r is Extract<SubmitOutcome, { submitted: false }> => !r.submitted);
      const summary = `${sent.length ? `Sent ${sent.map((r) => `#${r.number}`).join(', ')}.` : 'Nothing was sent.'}${held.length ? ` Not sent: ${held.map((r) => `${r.path.split(/[\\/]/).pop()} (${r.error.code})`).join(', ')}.` : ''}`;
      if (!sent.length) {
        const first = held[0]!;
        return fail(summary, { submitted: [], results }, { code: first.error.code, recoverable: first.error.recoverable, next: first.error.next });
      }
      return reply(summary, { submitted: sent.map(({ number, url, title }) => ({ number, url, title })), results });
    },
  );

  // ---- Ideas and requests ----




  // ---- Prompts ----

  // ---- Task tools (#863) ----
  // They pass arguments and results between tools of many shapes, so they are loosely typed like
  // the wrapper above; each implementation still checks its own arguments with its own schema.
  /* eslint-disable @typescript-eslint/no-explicit-any */
  // Each is a few lines over the implementations, which keep every check they had: arguments
  // are checked against the implementation's own schema before it runs.
  const task = <S extends z.ZodRawShape>(name: string, config: { title: string; description: string; inputSchema: S }, cb: (args: z.infer<z.ZodObject<S>>, extra: any) => Promise<Content>) => {
    const annotations = TASK_ANNOTATIONS[name];
    if (!annotations) throw new Error(`Task tool '${name}' has no entry in TASK_ANNOTATIONS`);
    server.registerTool(name, { ...config, outputSchema: (OUTPUT[name] ?? RESULT) as any, annotations: { title: config.title, ...annotations } }, cb as any);
  };
  const inner = async (name: string, args: Record<string, unknown>, extra: any): Promise<Content> => {
    const t = impl.get(name)!;
    const parsed = t.schema.safeParse(Object.fromEntries(Object.entries(args).filter(([, v]) => v !== undefined)));
    if (!parsed.success) {
      const what = parsed.error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ');
      return fail(`Not done: ${what}.`, undefined, { code: 'invalid_params', next: ['Fix the values listed and call again; nothing was written.'] });
    }
    return t.run(parsed.data, extra);
  };
  const sc = (out: Content) => (out.structuredContent ?? {}) as Record<string, any>;
  const firstText = (out: Content) => out.content[0]?.text ?? '';

  task(
    'explore',
    {
      title: 'Explore what MR Studio can do',
      description:
        'Start here. With a goal in plain words ("residents see how a new block shades the courtyards"), ranked capabilities: layers, blocks, kernels, site features and constraints, each with its status from the code (available, needs_setup, planned, unsupported), what it needs and what each surface does. A planned or unsupported one is a request, never something to configure. action: find (default with a goal), overview (default without: what MR Studio is and this core), describe (one capability or layer by id, e.g. "sunlight" or "site:ribbons", with a layer\'s controls), suggest (features that fit an idea and a table, each with the call that switches it on; offer, never apply unasked), layers (every layer, with the planned ones), whats_new (the changelog, newest first).',
      inputSchema: {
        action: z.enum(['find', 'overview', 'describe', 'suggest', 'layers', 'whats_new']).optional(),
        goal: z.string().optional().describe('The idea or question, in the person\'s words'),
        id: z.string().optional().describe('For describe: "sunlight", "layer:sunlight", "block:phone-tools", "constraint:table-3d"'),
        site: z.string().optional().describe('Table folder: check requirements against its data, and include its own layers'),
        kind: z.enum(KINDS).optional().describe('For find: only this kind'),
        since: z.string().optional().describe('For explore (action whats_new): only versions newer than this'),
      },
    },
    async ({ action, goal, id, site, kind, since }, extra) => {
      const a = action ?? (id ? 'describe' : goal ? 'find' : 'overview');
      if (a === 'overview') return inner('overview', {}, extra);
      if (a === 'whats_new') return inner('whats_new', { since }, extra);
      if (a === 'layers') return inner('list_layers', { site }, extra);
      if (a === 'suggest') return inner('suggest_features', { goal, site }, extra);
      if (a === 'describe') return id ? inner('describe_capability', { id, site }, extra) : fail('Give id: a capability or layer id from explore.', undefined, { code: 'invalid_params', next: [] });
      return inner('find_capabilities', { goal, site, kind }, extra);
    },
  );

  task(
    'plan_experience',
    {
      title: 'Plan an experience, then build it',
      description:
        'Check a whole experience against what MR Studio can do, then (build: true) write the buildable part into the table in one validated change. A plan is a title, a goal, the audience and steps: each step is what the table shows and people do (want, or use: a layer from explore), its params, layers shown inside it (with), what the controller says, what phones do, and notes for the guide; plus layers at rest and other needs. Each step comes back buildable, needs_setup (bring in what setup names first), needs_development (a request, never written) or unsupported; suggested_params are settings its words point to. Two or more steps become a guided tour. Show the person the result before building.',
      inputSchema: { build: z.boolean().optional().describe('Write the buildable steps into the table (default false: check only)'), site: z.string().optional().describe('Table folder; needed to build'), ...PLAN },
    },
    async ({ build, site, ...plan }, extra) => {
      if (!build) return inner('assess_experience', { site, ...plan }, extra);
      if (!site) return fail('Give site: the table to build into.', undefined, { code: 'invalid_params', next: [] });
      return inner('build_experience', { site, ...plan }, extra);
    },
  );

  task(
    'start_table',
    {
      title: 'Start a new table',
      description:
        'Make a new table: a folder with site.json for a place centred on lat/lon, in a time zone. Give table_width_cm, table_height_cm and scale (or width_m, height_m). fetch brings OpenStreetMap buildings, trees, walking paths or streets and free elevation for the area in the same call (each reported on its own; one that fails leaves the table as it is). Without buildings, sun, wind and rain studies show nothing: fetch them or bring a file in with add_files.',
      inputSchema: {
        dir: z.string().describe('Folder to make the table in, e.g. "haga"'),
        name: z.string().describe('Name, e.g. "Haga courtyards"'),
        lat: z.number().describe('Centre latitude, WGS84'),
        lon: z.number().describe('Centre longitude, WGS84'),
        table_width_cm: z.number().positive().optional(),
        table_height_cm: z.number().positive().optional(),
        scale: z.number().positive().optional(),
        width_m: z.number().positive().optional(),
        height_m: z.number().positive().optional(),
        rotation_deg: z.number().optional().describe("Bearing of the table's top edge, clockwise from north"),
        timezone: z.string().describe('IANA time zone, e.g. Europe/Stockholm'),
        layers: z.array(z.object({ use: z.string(), active: z.boolean().optional(), params: z.record(z.string(), z.unknown()).optional() })).optional().describe('First layers, bottom to top. Default: a sun study'),
        fetch: z.array(z.enum(['buildings', 'trees', 'streets', 'walkways', 'terrain'])).optional().describe('Bring these in for the area: OpenStreetMap, or free elevation for terrain'),
      },
    },
    async ({ fetch, table_height_cm, scale, ...given }, extra) => {
      // The table first, then the scale; the ground follows (change 1 of the editor redesign).
      const table = { width: given.table_width_cm ?? 100, height: table_height_cm ?? 60 };
      const ground = given.width_m && given.height_m && !scale
        ? { width_m: given.width_m, height_m: given.height_m, table_width_cm: given.table_width_cm ?? 100 }
        : { width_m: Math.round((table.width * (scale ?? 1250)) / 100), height_m: Math.round((table.height * (scale ?? 1250)) / 100), table_width_cm: table.width };
      const args = { ...given, ...ground };
      const made = await inner('create_site', args, extra);
      if (made.isError || !fetch?.length) return made;
      const fetched: { what: string; ok: boolean; summary: string }[] = [];
      for (const what of fetch) {
        const out = await inner('import_data', { site: args.dir, target: what, source: what === 'terrain' ? 'elevation' : 'osm', write: true, crop: true }, extra);
        fetched.push({ what, ok: !out.isError, summary: sc(out).summary ?? firstText(out) });
      }
      const failed = fetched.filter((f) => !f.ok);
      const line = fetched.map((f) => `${f.what}: ${f.ok ? 'brought in' : 'not brought in'}`).join('; ');
      Object.assign(sc(made), { fetched, ...(failed.length ? { next: [`Bring ${failed.map((f) => f.what).join(', ')} in from a file with add_files, or ask the person for one.`] } : {}) });
      made.content[0]!.text = `${firstText(made)}\nFetched: ${line}.`;
      return made;
    },
  );

  task(
    'get_table',
    {
      title: 'Read a table',
      description:
        "Read a table. part: summary (default: name, place, data, the library of layers with what each overrides and where it sits, the groups, Base, At rest, the controller's list and labels, and problems; autosave: false when AutoSave is off in the editor, so changes wait for its Save), settings (everything in site.json but the layers and where they sit), files (what is in data/: each dataset's features, geometry and columns with their values, pictures and sounds, and what uses each), layer:<id> (one layer or group with its effective settings, its blocks when blocks draw it, and where it sits), full (all of it, long).",
      inputSchema: { site: SITE, part: z.string().optional().describe('summary, settings, files, layer:<id> or full') },
    },
    async ({ site, part }, extra) => {
      const p = part ?? 'summary';
      if (p === 'files') return inner('list_site_files', { site }, extra);
      const out = await inner('get_site', { site }, extra);
      if (out.isError || p === 'full') return out;
      const { library, scene, issues, manifest } = sc(out) as { library: any[]; scene: Record<string, unknown>; issues: Issue[]; manifest: SiteManifest };
      if (p === 'settings') {
        const { layers: _l, groups: _g, base: _b, at_rest: _a, top: _t, ...settings } = manifest as any;
        return reply(`${manifest.name}: settings (the layers are in part summary).`, settings);
      }
      if (p.startsWith('layer:')) {
        const id = p.slice(6);
        const hit = library.find((l: any) => l.id === id);
        const group = groupsOf(manifest)[id];
        if (group) return reply(`${group.card?.name ?? id} (a ${group.kind}).`, { id, ...group, places: placesText(manifest, id) });
        if (!hit) return fail(`No layer or group '${id}'.${didYouMeanLine(itemIds(manifest), id)} Ids: ${itemIds(manifest).join(', ')}.`, undefined, { code: 'not_found', next: ['Use one of the ids listed.'] });
        const own = layersOf(manifest)[id]!;
        return reply(`${hit.name} (${hit.id}).`, { ...hit, ...(own.package ? {} : { blocks: own }), ...(own.card ? { card: own.card } : {}) });
      }
      const brief = library.map((l: any) => ({
        id: l.id,
        use: l.use,
        name: l.name,
        ...(Object.keys(l.overrides ?? {}).length ? { settings: l.overrides } : {}),
        places: l.places,
      }));
      const data = Object.keys(manifest.scene ?? {}).filter((k) => k !== 'cell_m').concat(Object.keys(manifest.data ?? {}).map((k) => `data:${k}`));
      return reply(firstText(out), {
        name: manifest.name,
        origin: manifest.origin,
        extent: manifest.extent,
        languages: manifest.branding?.languages,
        data,
        library: brief,
        scene,
        issues: issues.filter((i) => i.level !== 'note'),
        // AutoSave off in the editor (#931): changes stay Not saved until someone presses Save there.
        ...(autosaveOff(at(site)) ? { autosave: false } : {}),
      });
    },
  );

  task(
    'edit_layer',
    {
      title: 'Add, change, place or remove a layer or group',
      description:
        "Edit the table's layers and where they sit (docs/authoring-model.md). A layer or group exists once in the library and is placed by id: in Base (always under), At rest (map life), on the controller's list (top) and inside groups. action add: layer is what to add (\"sunlight\", \"./layers/<name>\"), with id, where (top, at_rest, base; default from its kind), parent (a group), position, after (an id: just after it, with its labels), settings (checked against its controls), card, labels, on. set: layer is an id (layers: more ids, same change); settings merge (null removes one; replace_settings), card { name, description, icon, credit, source, notes, legend, info: [{ title, text }] }, hide_controls, sound (its Sound: play a file, column or builtin, when showing or value, volume), and on the controller's list labels, side, hidden; in Base, At rest or a set on and opacity. An edit changes it everywhere it is used. move: to (top, at_rest, base or a group id), from, position, also (true: show the same item in a second place). remove: from the library and every place, or with from only that place. group: make or change a group (layer is its id) with group { kind: set | reveal | slideshow, members [{ ref, place }], settings, card }, or group null to remove it; a slide's title, caption, source and notes are its member's card. duplicate: a deep copy named \"<name> copy\" just after it (in from, or its first place). separate: the item in from becomes a copy of its own, so it can change there alone. describe: a layer's controls, ranges, options and defaults; read it before setting settings. data: layer is a data id; settings change what an analysis works out, shared by every layer drawing it (Sunlight's date and hour, Wind's speed; set on a layer they move there too), and card { name, credit, licence } its words.",
      inputSchema: {
        site: z.string().optional().describe('Table folder; needed for every action but describe'),
        action: z.enum(['add', 'set', 'move', 'remove', 'group', 'duplicate', 'separate', 'describe', 'data']),
        layer: z.string(),
        id: z.string().optional().describe('For add: its id in the library'),
        settings: z.record(z.string(), z.unknown()).optional(),
        replace_settings: z.boolean().optional(),
        card: z.record(z.string(), z.unknown()).optional(),
        hide_controls: z.array(z.string()).optional(),
        where: z.enum(['top', 'at_rest', 'base']).optional(),
        parent: z.string().optional(),
        to: z.string().optional(),
        from: z.string().optional(),
        position: z.number().int().optional(),
        also: z.boolean().optional(),
        labels: z.array(z.string()).nullable().optional(),
        side: z.enum(['left', 'right']).nullable().optional(),
        hidden: z.boolean().optional(),
        on: z.boolean().optional(),
        opacity: z.number().min(0).max(1).nullable().optional(),
        group: z.record(z.string(), z.unknown()).nullable().optional(),
        sound: SOUND.nullable().optional(),
        after: z.string().optional(),
        layers: z.array(z.string()).optional(),
      },
    },
    async ({ site, action, layer, id, settings, replace_settings, card, hide_controls, where, parent, to, from, position, also, labels, side, hidden, on, opacity, group, sound, after, layers }, extra) => {
      if (action === 'describe') return inner('describe_layer', { layer, site }, extra);
      if (!site) return fail('Give site: the table folder.', undefined, { code: 'invalid_params', next: [] });
      if (action === 'add') return inner('add_layer', { site, use: layer, id, where, parent, position, settings, card, labels: labels ?? undefined, on, after }, extra);
      if (action === 'set' && layers?.length) {
        // Several layers, one change (as the editor's Format pane with several picked).
        let last: Content | null = null;
        for (const each of [layer, ...layers.filter((l) => l !== layer)]) {
          last = await inner('set_layer', { site, id: each, settings, replace_settings, card, hide_controls, labels, side, hidden, on, opacity, sound }, extra);
          if (!(last.structuredContent as { ok?: boolean } | undefined)?.ok) return last;
        }
        return last!;
      }
      if (action === 'set') return inner('set_layer', { site, id: layer, settings, replace_settings, card, hide_controls, labels, side, hidden, on, opacity, sound }, extra);
      if (action === 'data') return inner('set_data', { site, id: layer, settings, name: card?.name as string | null | undefined, credit: card?.credit as string | null | undefined, licence: card?.licence as string | null | undefined }, extra);
      if (action === 'move') return to === undefined ? fail('Give to: top, at_rest, base or a group id.', undefined, { code: 'invalid_params', next: [] }) : inner('move_layer', { site, id: layer, to, from, position, also }, extra);
      if (action === 'group') return group === undefined ? fail('Give group: { kind, members, settings, card }, or null to remove it.', undefined, { code: 'invalid_params', next: [] }) : inner('set_group', { site, id: layer, group, where }, extra);
      if (action === 'duplicate' || action === 'separate') return inner('copy_layer', { site, id: layer, copy: action, from }, extra);
      return inner('remove_layer', { site, id: layer, from }, extra);
    },
  );

  task(
    'design_look',
    {
      title: 'Make a layer from data',
      description:
        'Make a layer drawn by blocks from the table\'s data with no code, check it and (place, default true) put it on the controller. A layer: draws (data ids from the library, e.g. ["buildings"]), look [{ id, block: points | lines | fill | raster, data: <data id>, props }], optional motion, interaction, controls and card { name, description, icon }. A colour is "@accent", "#rrggbb", { by: <column>, kind: "category" } or { by: <column>, kind: "number", ramp, classes: continuous | equal | quantile, count }; a size { by: <column>, range: [2, 8] } (table mm; points radius_mm, lines width_mm). Example: { card: { name: "Building use" }, draws: ["buildings"], look: [{ id: "f", block: "fill", data: "buildings", props: { color: { by: "kind", kind: "category" } } }] }. Look preset: <id> or "auto". Take columns from get_table part files. The legend is worked out for you. layer null removes it. Full vocabulary: read_doc "schema/recipe".',
      inputSchema: {
        site: SITE,
        id: z.string().describe('Lowercase letters, digits and dashes'),
        layer: z.record(z.string(), z.unknown()).nullable(),
        place: z.boolean().optional().describe("Put it on the controller's list when it sits nowhere yet (default true)"),
      },
    },
    async ({ site, id, layer, place: placeIt }, extra) => {
      const saved = await inner('save_blocks_layer', { site, id, layer }, extra);
      if (saved.isError || layer === null || placeIt === false) return saved;
      let placed = true;
      try {
        placed = spotsOf(readSite(at(site)), id).length > 0;
      } catch {
        placed = true;
      }
      if (placed) return saved;
      const moved = await inner('move_layer', { site, id, to: 'top' }, extra);
      if (moved.isError) return moved;
      Object.assign(sc(saved), { placed: true, scene: sc(moved).scene });
      saved.content[0]!.text = `${firstText(saved).replace(/ Place it with edit_layer \{[^}]*\}\./, '')}\nPut on the controller as ${id}.`;
      return saved;
    },
  );

  /**
   * add_files with several files (change 1 of the editor redesign): each read once as data of its
   * own and sorted by what it holds, the same guess as the setup guide's one drop. With write,
   * each is brought in as sorted, one target per slot it fills.
   */
  const addSorted = async (site: string, files: string[], write: boolean, extra: unknown): Promise<Content> => {
    const cli = findCli(catalog);
    if (!cli) return noCli();
    const name = (f: string) => f.split(/[\\/]/).pop() ?? f;
    const looks = await Promise.all(
      files.map(async (f) => {
        if (!/\.(geojson|json|csv|zip|gpkg|tiff?)$/i.test(f)) return null;
        const run = await runCliJson<ImportReport>(cli, ['data', 'add', at(site), '--target', targetsOf('own', name(f))[0]!, '--file', at(f)]);
        return run.json && !run.json.error ? lookOf(run.json as Parameters<typeof lookOf>[0], name(f)) : null;
      }),
    );
    const guesses = sortFiles(files.map((f, i) => ({ name: name(f), look: looks[i] ?? null })));
    const sorted = files.map((f, i) => ({ file: f, kind: guesses[i]!.kind, why: guesses[i]!.why }));
    if (!write) {
      const lines = sorted.map((r) => `${name(r.file)}: ${SLOT_WORDS[r.kind]} (${r.why})`);
      return reply(`Sorted ${files.length} files. Nothing written; call again with write true to bring them in. A guess that is wrong: bring that file in on its own with file and target.\n${lines.join('\n')}`, { written: false, files: sorted });
    }
    const results: { file: string; kind: string; ok: boolean; text: string }[] = [];
    for (const r of sorted) {
      if (r.kind === 'skip') continue;
      if (r.kind === 'model') {
        results.push({ file: r.file, kind: r.kind, ok: false, text: 'A 3D model is placed in the MR Studio editor (Data, 3D model), which sizes it and fits it to the buildings.' });
        continue;
      }
      const outs = r.kind === 'media' || r.kind === 'sound'
        ? [await inner(r.kind === 'media' ? 'add_media' : 'add_sound', { site, file: r.file }, extra)]
        : await Promise.all(targetsOf(r.kind, name(r.file)).map((target) => inner('import_data', { site, file: r.file, target, write: true, crop: target !== 'context' }, extra)));
      const failed = outs.find((o) => o.isError);
      results.push({ file: r.file, kind: r.kind, ok: !failed, text: firstText(failed ?? outs[0]!) });
    }
    const bad = results.filter((r) => !r.ok);
    const text = `Brought in ${results.length - bad.length} of ${results.length} files.${bad.length ? `\n${bad.map((b) => `${name(b.file)}: ${b.text}`).join('\n')}` : ''}`;
    return reply(text, { written: true, files: results });
  };

  task(
    'add_files',
    {
      title: 'Bring files into a table',
      description: `Bring a file into a table, with the editor's own checks. files: several, sorted by kind. kind data (default): GeoJSON, CSV with lon and lat, zipped shapefiles, a GeoPackage, or a GeoTIFF, as target ${TARGETS}. Or source osm (buildings, trees, streets, walkways) or elevation (terrain) for the table's area. Without write it only checks: the count, how many land on the table, the columns and their values, and problems (kilometres away, lat and lon swapped, no heights), so a file can be looked at before anything changes. With write it saves into data/ as a dataset of the table's library; it never makes a layer (edit_layer does). variant brings known data in as another version (Buildings 2035) beside the one in use. Tell the person about a blocker instead of forcing it. kind picture or video goes into data/media/, sound into data/sounds/.`,
      inputSchema: {
        site: SITE,
        kind: z.enum(['data', 'picture', 'video', 'sound']).optional(),
        file: z.string().optional().describe('Path of the file on this computer'),
        files: z.array(z.string()).optional(),
        target: z.string().optional().describe('For data: buildings, trees, walkways, trips, terrain or data:<name>'),
        source: z.enum(['file', 'osm', 'elevation']).optional(),
        write: z.boolean().optional(),
        crop: z.boolean().optional().describe('Leave out what lies well outside the table'),
        swap: z.boolean().optional().describe('The file has latitude first'),
        crs: z.string().optional().describe('For a GeoTIFF that does not say: "EPSG:3006"'),
        layer: z.string().optional().describe('For a zip or GeoPackage with several layers: which one'),
        variant: z.string().optional().describe('Known data only: bring it in as another version, such as "2035"'),
      },
    },
    async ({ site, kind, file, files, ...rest }, extra) => {
      if (files?.length) return addSorted(site, files, Boolean(rest.write), extra);
      if (kind === 'picture' || kind === 'video') return inner('add_media', { site, file }, extra);
      if (kind === 'sound') return inner('add_sound', { site, file }, extra);
      if (!rest.target) return fail('Give target: buildings, trees, walkways, trips, terrain or data:<name>.', undefined, { code: 'invalid_params', next: [] });
      return inner('import_data', { site, file, ...rest }, extra);
    },
  );

  task(
    'table_settings',
    {
      title: 'Change table settings',
      description: impl.get('update_site') ? `Change the table's settings other than the scene, in sections: ${editable.join(', ')}. branding: title, logo, welcome (the controller's line), languages (["sv", "en"]: the first is where visitors start), translations ({ "sv": { "<English words>": "<Swedish>" } } for the table's own words, button names included). table: size, front, ribbons (strips in the projector's margin), glow, intro, sound (the mix: volume, intro music, quiet_when_idle, duck), intro_length. basemap: style, black and white, brightness. palette, display, tv (with about.credits). Objects merge one level deep; null removes a key. Refused, with nothing written, if it would make the table invalid. Full list: read_doc "contracts/site".` : '',
      inputSchema: { site: SITE, set: z.record(z.string(), z.unknown()).describe('e.g. { "branding": { "languages": ["sv", "en"] } }') },
    },
    async (args, extra) => inner('update_site', args, extra),
  );

  task(
    'check_table',
    {
      title: 'Check a table',
      description: 'Check a table against the site and layer contracts (keys, data paths, layer ids, params, recipes) and run the app\'s own check (`mrstudio validate`, which bakes the scene) when it is installed. Do this after every change and fix each error. preview: true also says how to see it running on this computer, with the URLs of the table, controller and phone views.',
      inputSchema: { site: SITE, preview: z.boolean().optional() },
    },
    async ({ site, preview }, extra) => {
      const checked = await inner('validate_site', { site }, extra);
      if (!preview) return checked;
      const how = await inner('preview_site', { site }, extra);
      Object.assign(sc(checked), { preview: sc(how) });
      checked.content[0]!.text = `${firstText(checked)}\n${firstText(how)}`;
      return checked;
    },
  );

  task(
    'history',
    {
      title: 'Saved versions of a table',
      description: 'action list (default): the versions of site.json the MR Studio app keeps on this computer, newest first, with who made each and what it changed. action restore: put back version revision. It is recorded as a new version, so nothing is lost, but it replaces the current layers and settings: ask the person first.',
      inputSchema: { site: SITE, action: z.enum(['list', 'restore']).optional(), revision: z.number().int().positive().optional(), limit: z.number().int().positive().optional() },
    },
    async ({ site, action, revision, limit }, extra) => {
      if (action !== 'restore') return inner('list_versions', { site, limit }, extra);
      return revision === undefined ? fail('Give revision: a rev from action list.', undefined, { code: 'invalid_params', next: [] }) : inner('restore_version', { site, revision }, extra);
    },
  );

  task(
    'request_feature',
    {
      title: 'Ask the core team for something',
      description: `When MR Studio cannot do something yet (a needs_development step, voting, 3D, a new simulation): say so to the person, offer the nearest thing that exists, and never build a stand-in. action search: issues on ${CORE_REPO} that may already ask for it (a similarity of 0.6 or more is a likely duplicate: comment there instead). action draft: write the request into <site>/requests/ with request { kind, title, context, user_story, proposal, acceptance, … } (it searches too); nothing is sent. action submit: open the drafts as public GitHub issues, only after the person has read them and said yes. Kinds: ${Object.keys(DEV_KINDS).join(', ')}.`,
      inputSchema: {
        action: z.enum(['search', 'draft', 'submit']),
        title: z.string().optional().describe('For search: what is missing, as an issue title'),
        context: z.string().optional(),
        site: z.string().optional().describe('For draft: the table; the draft goes in its requests/'),
        request: z.object(DRAFT_FIELDS).partial().optional().describe('For draft'),
        paths: z.array(z.string()).optional().describe('For submit: the draft paths'),
        not_duplicate_of: z.array(z.number().int()).optional().describe('For submit: issues the person agreed these do not duplicate'),
      },
    },
    async ({ action, title, context, site, request, paths, not_duplicate_of }, extra) => {
      if (action === 'search') return inner('find_related_issues', { title: title ?? request?.title, context: context ?? request?.context }, extra);
      if (action === 'draft') return inner('draft_development_request', { ...(request ?? {}), title: request?.title ?? title, context: request?.context ?? context, site: site ?? request?.site }, extra);
      return inner('submit_development_request', { paths, not_duplicate_of }, extra);
    },
  );

  /* eslint-enable @typescript-eslint/no-explicit-any */

  server.registerPrompt(
    'design_experience',
    {
      title: 'Design an experience',
      description: 'From a goal in plain words to an experience across the table, controller and phones: capabilities, a plan, its assessment, then build what exists and request what does not.',
      argsSchema: { goal: z.string().optional(), place: z.string().optional(), audience: z.string().optional() },
    },
    ({ goal, place, audience }) => ({ messages: [{ role: 'user', content: { type: 'text', text: designExperiencePrompt(goal, place, audience) } }] }),
  );

  server.registerPrompt(
    'plan_workshop',
    {
      title: 'Plan a workshop',
      description: 'A timed workshop at the table: the place today, questions answered step by step, a moment where people contribute from their phones, and a close.',
      argsSchema: { topic: z.string().optional(), minutes: z.string().optional(), participants: z.string().optional() },
    },
    ({ topic, minutes, participants }) => ({ messages: [{ role: 'user', content: { type: 'text', text: planWorkshopPrompt(topic, minutes, participants) } }] }),
  );

  server.registerPrompt(
    'compare_scenarios',
    {
      title: 'Compare scenarios',
      description: 'Show today and a proposal on a table that shows one layer at a time: reveal line, magnifier, phased plan or a repeated question.',
      argsSchema: { today: z.string().optional(), proposal: z.string().optional() },
    },
    ({ today, proposal }) => ({ messages: [{ role: 'user', content: { type: 'text', text: compareScenariosPrompt(today, proposal) } }] }),
  );

  server.registerPrompt(
    'build_from_data',
    {
      title: 'Build from data',
      description: 'Turn a dataset into a layer drawn by blocks and a step of an experience, without code.',
      argsSchema: { data: z.string().optional() },
    },
    ({ data }) => ({ messages: [{ role: 'user', content: { type: 'text', text: buildFromDataPrompt(data) } }] }),
  );

  server.registerPrompt(
    'build_code_layer',
    {
      title: 'Build a layer with its own code',
      description: 'A site code layer like ECOM: check no-code options first, plan the surfaces, add a service for a model, then scaffold, check, build and preview.',
      argsSchema: { idea: z.string().optional() },
    },
    ({ idea }) => ({ messages: [{ role: 'user', content: { type: 'text', text: buildCodeLayerPrompt(idea) } }] }),
  );

  server.registerPrompt(
    'build_controller_app',
    {
      title: 'Build a controller map app',
      description: "Something people do on the controller's screen that changes the table: existing tools and stages first, code last.",
      argsSchema: { idea: z.string().optional() },
    },
    ({ idea }) => ({ messages: [{ role: 'user', content: { type: 'text', text: buildControllerAppPrompt(idea) } }] }),
  );

  server.registerPrompt(
    'new_project',
    {
      title: 'New MR Studio project',
      description: 'Guided assembly of a new project: story, place, scene of layers, data, branding and welcome, TV, validation.',
      argsSchema: { place: z.string().optional(), purpose: z.string().optional() },
    },
    ({ place, purpose }) => ({ messages: [{ role: 'user', content: { type: 'text', text: newProjectPrompt(place, purpose) } }] }),
  );

  server.registerPrompt(
    'brainstorm_layer',
    {
      title: 'Brainstorm a layer',
      description: 'Turn a layer idea into a composition of existing layers, kernels and building blocks; configure it or draft a core request.',
      argsSchema: { idea: z.string().optional() },
    },
    ({ idea }) => ({ messages: [{ role: 'user', content: { type: 'text', text: brainstormPrompt(idea) } }] }),
  );

  server.registerPrompt(
    'design_dashboard',
    {
      title: 'Design the TV dashboard',
      description: 'Decide what the TV shows, within the dashboard rules, using existing widgets.',
      argsSchema: { site: z.string().optional() },
    },
    ({ site }) => ({ messages: [{ role: 'user', content: { type: 'text', text: dashboardPrompt(site, catalog) } }] }),
  );

  server.registerPrompt(
    'request_module',
    {
      title: 'Request a core module',
      description: 'Write a well-formed request to the MR Studio core for a layer, block, kernel or contract change.',
      argsSchema: { need: z.string().optional() },
    },
    ({ need }) => ({ messages: [{ role: 'user', content: { type: 'text', text: requestPrompt(need) } }] }),
  );

  // ---- Resources ----

  const patterns = () => parsePatterns(catalog.docs['experience-design'] ?? '');

  server.registerResource(
    'concepts',
    'mrstudio://concepts',
    { title: 'Designing an MR Studio experience', description: 'Read first: the three surfaces (table, controller, phones), what goes where, the words, the constraints, and the experience patterns', mimeType: 'text/markdown' },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text: catalog.docs['experience-design'] ?? 'docs/experience-design.md is missing from this core.' }] }),
  );

  server.registerResource(
    'patterns',
    new ResourceTemplate('mrstudio://patterns/{id}', {
      list: async () => ({ resources: patterns().map((p) => ({ uri: `mrstudio://patterns/${p.id}`, name: p.name, mimeType: 'text/markdown', description: `Uses ${p.capabilities.join(', ')}` })) }),
    }),
    { title: 'Experience patterns', description: 'Shapes of experience that work at a table, each with the table, controller and phone roles and the capabilities it uses', mimeType: 'text/markdown' },
    async (uri, { id }) => {
      const p = patterns().find((x) => x.id === String(id));
      return { contents: [{ uri: uri.href, mimeType: 'text/markdown', text: p ? p.text : `No pattern ${id}. Patterns: ${patterns().map((x) => x.id).join(', ')}` }] };
    },
  );

  server.registerResource(
    'data-formats',
    'mrstudio://data-formats',
    { title: 'Data formats', description: 'What a good file looks like for each kind of data a table takes (buildings, ground, trees, streets, walking paths, trips): the words the editor shows on each "?"', mimeType: 'text/markdown' },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: 'text/markdown', text: DATA_FORMATS.map((f) => `## ${f.name} (\`${f.dataset}\`, ${f.files})\n\n${f.example}`).join('\n\n') }],
    }),
  );

  server.registerResource(
    'capabilities',
    'mrstudio://capabilities',
    { title: 'Capability catalogue', description: 'Every capability with its status from the code: id, name, kind, status, one line', mimeType: 'application/json' },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(capabilitiesFor().map((c) => ({ id: c.id, kind: c.kind, name: c.name, status: c.status, summary: c.purpose ?? c.summary }))) }],
    }),
  );

  server.registerResource(
    'capability',
    new ResourceTemplate('mrstudio://capabilities/{id}', {
      list: async () => ({ resources: capabilitiesFor().map((c) => ({ uri: `mrstudio://capabilities/${c.id}`, name: c.name, mimeType: 'application/json' })) }),
    }),
    { title: 'One capability', description: 'A capability record in full', mimeType: 'application/json' },
    async (uri, { id }) => ({ contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(capabilitiesFor().find((c) => c.id === decodeURIComponent(String(id))) ?? null) }] }),
  );

  server.registerResource(
    'schema',
    new ResourceTemplate('mrstudio://schema/{name}', {
      list: async () => ({
        resources: [
          { uri: 'mrstudio://schema/site', name: 'site.json keys', mimeType: 'application/json' },
          { uri: 'mrstudio://schema/recipe', name: 'Recipe vocabulary for layers drawn by blocks', mimeType: 'application/json' },
        ],
      }),
    }),
    { title: 'Schemas', description: 'The keys site.json accepts at each level (from manifest.rs), and the blocks, props, colours, ramps and icons a layer drawn by blocks may use (from the SDK)', mimeType: 'application/json' },
    async (uri, { name }) => {
      const body = String(name) === 'site' ? (catalog.siteSchema ?? null) : String(name) === 'recipe' ? RECIPE_VOCABULARY : null;
      return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(body) }] };
    },
  );

  server.registerResource(
    'examples',
    new ResourceTemplate('mrstudio://examples/{id}', {
      list: async () => ({ resources: (catalog.examples ?? []).map((e) => ({ uri: `mrstudio://examples/${e.id}`, name: e.name, mimeType: 'application/json', description: e.about.slice(0, 160) })) }),
    }),
    { title: 'Example sites', description: 'Real sites and samples in the core repository: their layers, groups and layers drawn by blocks', mimeType: 'application/json' },
    async (uri, { id }) => ({ contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify((catalog.examples ?? []).find((e) => e.id === String(id)) ?? null) }] }),
  );


  server.registerResource(
    'docs',
    new ResourceTemplate('mrstudio://docs/{+name}', {
      list: async () => ({
        resources: Object.keys(catalog.docs).map((name) => ({ uri: `mrstudio://docs/${name}`, name, mimeType: 'text/markdown' })),
      }),
    }),
    { title: 'MR Studio docs', description: 'Architecture, roadmap and contracts of this core', mimeType: 'text/markdown' },
    async (uri, { name }) => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text: catalog.docs[String(name)] ?? `No doc ${name}` }] }),
  );

  server.registerResource(
    'layers',
    new ResourceTemplate('mrstudio://layers/{id}', {
      list: async () => ({ resources: catalog.layers.map((l) => ({ uri: `mrstudio://layers/${l.id}`, name: String(l.manifest.name ?? l.id), mimeType: 'application/json' })) }),
    }),
    { title: 'Core layer manifests', mimeType: 'application/json' },
    async (uri, { id }) => ({
      contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(catalog.layers.find((l) => l.id === id)?.manifest ?? null) }],
    }),
  );

  return { server, catalog };
}

