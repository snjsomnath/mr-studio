// A table as a whole: start one, read it, change its settings, its history.

import { z } from 'zod';

import { autosaveNote, createSite, layerFor, listVersions, restoreVersion, SITE_FORMAT, validateSiteDir } from '../site.ts';
import { groupsOf, layersOf, placesText } from '../model.ts';
import { SITE, reply, fail, counts } from './result.ts';
import { type Kit } from './kit.ts';

/** create_site, get_site, update_site, list_versions, restore_version. */
export function registerTables(kit: Kit): void {
  const { catalog, at, tool, editable, editTable } = kit;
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
      for (const key of Object.keys(set)) {
        if (['layers', 'groups', 'base', 'at_rest', 'top'].includes(key)) return fail('Use edit_layer (actions add, set, move, remove and group) and design_look to change the layers and where they sit.');
        if (key === 'format' || key === 'id') return fail(`'${key}' cannot be changed here.`);
        if (!editable.includes(key)) {
          return fail(`'${key}' is not a site.json setting in format ${SITE_FORMAT}. Settable: ${editable.join(', ')}.`, undefined, { code: 'unknown_setting', next: ['If the site really needs it, it is a core change: request_feature (action search), then request_feature (action draft) (kind "site-setting").'] });
        }
      }
      // The app merges each setting into the old one a level deep, as this tool always has, and checks the whole table.
      const out = await editTable(site, () => ({ requests: [{ method: 'table.set', params: { set } }], summary: `Changed ${Object.keys(set).join(', ')}`, message: () => 'Saved.' }));
      if (!out.isError && out.structuredContent) Object.assign(out.structuredContent, { changed: Object.keys(set) });
      return out;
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
}
