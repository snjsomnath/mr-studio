// Data in (#320): the editor's own import code, through the mrstudio command line.

import { z } from 'zod';

import { describeDataFile, listSiteFiles } from '../files.ts';
import { dropNote, findCli, leaveNote, previewPlan, readSite, runCli, runCliJson, type SiteManifest, validateSiteDir } from '../site.ts';
import { SITE, reply, fail, counts, type ImportReport, noCli } from './result.ts';
import { type Kit } from './kit.ts';

export const TARGETS = 'buildings, trees, water, context (buildings around the table, felt only by the wind), streets, walkways, trips, terrain, or data:<name> for any other dataset (data:zones)';

/** import_data, add_media, add_sound, export_starter_pack. */
export function registerDataIn(kit: Kit): void {
  const { catalog, at, tool } = kit;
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
}

/** list_site_files, validate_site, preview_site. */
export function registerChecks(kit: Kit): void {
  const { catalog, at, tool } = kit;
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
}
