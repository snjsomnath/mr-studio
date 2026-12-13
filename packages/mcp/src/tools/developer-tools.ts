// For layer developers (#284): site code layers (#277), services (#278) and feeds.

import { existsSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { z } from 'zod';

import { checkLayerPackage, searchSdk } from '../devlayer.ts';
import { findCli, previewPlan, readSite, runCli, type Issue, type SiteManifest } from '../site.ts';
import type { Service } from '../../../sdk/src/site-types.ts';
import { layersOf } from '../model.ts';
import type { SiteFeed } from '../../../sdk/src/types.ts';
import { FEED_ROLES, fieldsOf, guessMapping, itemsToGeojson, mappingHasTimes, mapRows, type FeedMapping } from '../../../sdk/src/feeds/feed-map.ts';
import { readRows } from '../../../sdk/src/data/readers.ts';
import { placeItems, readVenues, venuesCsv, type Venue } from '../../../sdk/src/feeds/venues.ts';
import { categoryCounts } from '../../../sdk/src/feeds/feed-groups.ts';
import { FEED_PRESETS, eventsLayer, feedPreset } from '../../../sdk/src/feeds/feed-presets.ts';
import { layerOf } from '../../../sdk/src/recipe/recipe-layer.ts';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { SITE, reply, fail, noCli } from './result.ts';
import { type Kit } from './kit.ts';

/** sdk_reference, create_layer, check_layer, build_layer, preview_layer. */
export function registerLayerDevelopment(kit: Kit): void {
  const { project, catalog, at, tool } = kit;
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
}

/** add_service, add_feed. */
export function registerServicesAndFeeds(kit: Kit): void {
  const { at, tool, editTable } = kit;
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
      return editTable(site, (m) => {
        // Without url, cwd and command were checked above.
        const entry: Service = { id, ...(name ? { name } : {}), ...(url ? { url } : { run: { cwd: cwd!, command: command!, ...(venv ? { venv } : {}), ...(requirements ? { requirements } : {}), ...(env && Object.keys(env).length ? { env } : {}), ...(secrets && Object.keys(secrets).length ? { secrets } : {}), ...(start_s ? { start_s } : {}) } }), ...(health ? { health } : {}) };
        const list: Service[] = Array.isArray(m.services) ? m.services : [];
        const at_ = list.findIndex((s) => s?.id === id);
        if (at_ >= 0) list[at_] = entry;
        else list.push(entry);
        return { requests: [{ method: 'table.set', params: { set: { services: list } } }], summary: `${at_ >= 0 ? 'Replaced' : 'Added'} service '${id}'`, issues, message: () => `${at_ >= 0 ? 'Replaced' : 'Added'} service '${id}'${url ? ` at ${url}` : `, started from ${cwd}`}. Layers reach it with requires.services ["${id}"] and ctx.service("${id}").` };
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
      const out = await editTable(site, (m) => {
        const feed: SiteFeed = { source: source!, ...(preset ? { preset: preset.id } : {}), ...(display_name ? { name: display_name } : {}), ...(path ? { path } : {}), ...(list ? { list } : {}), ...(pages ? { pages } : {}), ...(every_min ? { every_min } : {}), ...(used && Object.keys(used).length ? { mapping: used } : {}), ...(known.length ? { venues: venuesFile } : {}), ...(groups?.length ? { groups } : {}), ...(other_group ? { other_group } : {}), ...(other_colour ? { other_colour } : {}), ...(credit ? { credit } : {}), ...(licence ? { licence } : {}) };
        const had = m.data?.[name]?.source === 'feed';
        if (m.data?.[name] && !had) return `'${name}' is already in the library as ${m.data[name]!.source} data; give the feed another name.`;
        const words = counts ? ` The sample has ${counts.items} items: ${counts.on_map} with a place on the map, ${counts.timed} with a time.` : '';
        const needs = preset ? ` '${source}' is ready-made, so it works on any computer without adding it in Sources.` : ` The person needs '${source}' in Sources and keys (a Data feed) on the computer that runs the table.`;
        said = `${had ? 'Replaced' : 'Added'} the feed '${name}' through the source '${source}'.${words}${needs} Layers read it as dataset "${name}".`;
        return { requests: [{ method: 'table.set', params: { set: { data: { [name]: { source: 'feed', feed } } } } }], summary: `${had ? 'Replaced' : 'Added'} the feed '${name}'`, message: () => said };
      });
      if (out.isError) return out;
      // Things at times get the Events layer (#842); any other feed is styled like a file of points.
      const layerRecipe = preset || mappingHasTimes(used) ? layerOf(eventsLayer(name, display_name ?? name, preset?.effects ?? {})) : undefined;
      if (!fields) return layerRecipe ? reply(said, { layer_recipe: layerRecipe, next: [`Save layer_recipe with design_look (as its layer) to show it on the table.`] }) : out;
      const placesNext = unknownPlaces?.length ? [`${unknownPlaces.length} places have no position (unknown_places). Ask the person where they are, or for a map link, then call add_feed again with venues. Never guess a position.`] : [];
      return reply(said, { fields, lists, mapping: used, preview, unknown_places: unknownPlaces, categories, ...(layerRecipe ? { layer_recipe: layerRecipe } : {}), next: [...(layerRecipe ? ['Save layer_recipe with design_look (as its layer) to show it on the table.'] : []), ...(categories?.length && !groups?.length ? ['Fold categories into a few groups with groups (ask the person which, and their colours).'] : []), 'Check the preview; to correct a role, call add_feed again with mapping (roles: ' + FEED_ROLES.join(', ') + ', keep).', ...placesNext] });
    },
  );
}
