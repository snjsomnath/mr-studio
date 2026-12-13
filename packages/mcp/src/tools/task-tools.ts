// The task tools (#863): what an author does. Each is a few lines over the implementations,
// which keep every check they had: arguments are checked against the implementation's own
// schema before it runs. They pass arguments and results between tools of many shapes, so they
// are loosely typed.
/* eslint-disable @typescript-eslint/no-explicit-any */

import { z } from 'zod';

import { didYouMeanLine } from '../capabilities.ts';
import { DEV_KINDS } from '../devrequests.ts';
import { CORE_REPO } from '../requests.ts';
import { SLOT_WORDS, lookOf, sortFiles, targetsOf } from '../../../sdk/src/data/sort-files.ts';
import { autosaveOff, findCli, readSite, runCliJson, type Issue, type SiteManifest } from '../site.ts';
import { groupsOf, itemIds, layersOf, placesText, spotsOf } from '../model.ts';
import { type Content, SITE, reply, fail, type ImportReport, noCli, sc, firstText } from './result.ts';
import { SOUND } from './table-edit.ts';
import { type Kit } from './kit.ts';
import { KINDS } from './capability-tools.ts';
import { PLAN } from './experience-tools.ts';
import { TARGETS } from './data-tools.ts';
import { DRAFT_FIELDS } from './request-tools.ts';

/** explore, plan_experience, start_table, get_table. */
export function registerStartTasks(kit: Kit): void {
  const { at, task, inner } = kit;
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
}

/** edit_layer, design_look, add_files. */
export function registerEditTasks(kit: Kit): void {
  const { catalog, at, task, inner } = kit;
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
}

/** table_settings, check_table, history, request_feature. */
export function registerKeepTasks(kit: Kit): void {
  const { impl, editable, task, inner } = kit;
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
}
