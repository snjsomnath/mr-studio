// Prompts and resources: the same knowledge for clients that list them.

import { ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { RECIPE_VOCABULARY } from '../recipe.ts';
import { brainstormPrompt, buildCodeLayerPrompt, buildControllerAppPrompt, buildFromDataPrompt, compareScenariosPrompt, designExperiencePrompt, planWorkshopPrompt, dashboardPrompt, newProjectPrompt, requestPrompt } from '../prompts.ts';
import { DATA_FORMATS } from '../../../sdk/src/data/data-formats.ts';
import { type Kit } from './kit.ts';

/** The prompts a client can offer. */
export function registerPrompts(kit: Kit): void {
  const { catalog, server } = kit;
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
}

/** The resources a client can read. */
export function registerResources(kit: Kit): void {
  const { catalog, server, capabilitiesFor, patterns } = kit;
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
}
