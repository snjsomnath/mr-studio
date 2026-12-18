// The parts every tool family shares (#1145): one catalog, one server, the tool wrappers.

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { z } from 'zod';

import { loadCatalog, type CoreOptions } from '../core.ts';
import { buildCapabilities, parsePatterns, withSite } from '../capabilities.ts';
import { layerNeeds } from '../analyses.ts';
import { knownNeeds } from '../../../sdk/src/types.ts';
import { FEATURE_CARDS, layerCards, readSignals, suggest } from '../suggest.ts';
import { serverInstructions } from '../prompts.ts';
import { availableLayers, findLayer, readSite } from '../site.ts';
import { SERVER_VERSION, type Content, RESULT, OUTPUT, fail } from './result.ts';
import { makeEditTable } from './table-edit.ts';

export interface ServerOptions extends CoreOptions {
  /** Folder that relative site paths are resolved against. */
  project?: string;
  /** Refuse paths outside the project folder (used by the authenticated HTTP endpoint). */
  restrictProjectPaths?: boolean;
  /** Also list the tools for code layers and services (#863): --developer or MRSTUDIO_DEVELOPER=1. */
  developer?: boolean;
}

/**
 * What each tool does to the world (MCP tool annotations). Every tool is listed; a test checks
 * that none is missing. Writes touch only the site folder unless openWorldHint says otherwise.
 */
export type ToolAnnotations = { readOnlyHint: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint: boolean };
export const ANNOTATIONS: Record<string, ToolAnnotations> = {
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
export const LISTED = new Set(['read_doc']);
/** Code layers, services, feeds and the designers' pack: listed with --developer (#863). */
export const DEVELOPER_TOOLS = new Set(['sdk_reference', 'create_layer', 'check_layer', 'build_layer', 'preview_layer', 'add_service', 'add_feed', 'export_starter_pack']);
/** What a client lists by default. */
export const TOOL_NAMES = [...Object.keys(TASK_ANNOTATIONS), ...LISTED];

/** What the tool families share: the catalog, the server, and the wrappers every tool is registered with. */
export type Kit = ReturnType<typeof createKit>;

/** One server's shared parts. Each tool family (the other files in this folder) registers its tools with these. */
export function createKit(options: ServerOptions = {}) {
  const project = resolve(options.project ?? process.env.MRSTUDIO_PROJECT ?? process.cwd());
  const catalog = loadCatalog({ ...options, searchFrom: [...(options.searchFrom ?? []), project] });
  const inside = (root: string, path: string) => {
    const fromRoot = relative(root, path);
    return fromRoot === '' || (fromRoot !== '..' && !fromRoot.startsWith(`..${sep}`) && !isAbsolute(fromRoot));
  };
  const canonical = (path: string): string => {
    let existing = resolve(path);
    const tail: string[] = [];
    while (!existsSync(existing)) {
      const parent = dirname(existing);
      if (parent === existing) break;
      tail.unshift(basename(existing));
      existing = parent;
    }
    return resolve(realpathSync(existing), ...tail);
  };
  const realProject = options.restrictProjectPaths ? canonical(project) : project;
  const at = (p: string) => {
    const path = isAbsolute(p) ? resolve(p) : resolve(project, p);
    if (options.restrictProjectPaths && (!inside(project, path) || !inside(realProject, canonical(path)))) {
      throw new Error(`Path must stay inside the configured project folder: ${project}`);
    }
    return path;
  };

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
  const editable = (catalog.siteSchema?.['']?.fields ?? ['name', 'origin', 'extent', 'timezone', 'table', 'scene', 'basemap', 'branding', 'tv']).filter(
    (k) => !['format', 'id', 'layers', 'groups', 'base', 'at_rest', 'top'].includes(k),
  );
  const editTable = makeEditTable(catalog, at);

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
  /* eslint-enable @typescript-eslint/no-explicit-any */
  const patterns = () => parsePatterns(catalog.docs['experience-design'] ?? '');
  return { project, catalog, at, server, developer, impl, tool, hinted, signalsFor, cardsFor, siteFacts, capabilitiesFor, editable, task, inner, patterns, editTable };
}
