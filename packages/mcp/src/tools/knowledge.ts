// Tools that explain MR Studio: the overview, the docs, what is new, the layers.

import { z } from 'zod';

import { changelogVersions } from '../core.ts';
import { didYouMeanLine } from '../capabilities.ts';
import { KNOWN, knownOfSite, missingKnown } from '../analyses.ts';
import { RECIPE_VOCABULARY } from '../recipe.ts';
import { serverInstructions } from '../prompts.ts';
import { DATA_FORMATS } from '../../../sdk/src/data/data-formats.ts';
import { availableLayers, findCli, findLayer, installedAppVersion, olderThan, readSite, SITE_FORMAT } from '../site.ts';
import { SERVER_VERSION, reply, fail, layerSummary } from './result.ts';
import { type Kit } from './kit.ts';

/** overview, read_doc, whats_new, list_layers, describe_layer. */
export function registerKnowledge(kit: Kit): void {
  const { project, catalog, at, tool, patterns } = kit;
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
}
