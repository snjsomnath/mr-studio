// Drives the built server over stdio as an MCP client would, in a scratch folder.
// Run with `pnpm --filter @mrstudio/mcp test` (builds first).

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildCapabilities, nearDataset, parsePatterns, rank, withSite, type Capability } from '../src/capabilities.ts';
import { loadLive, parseRoadmap, plannedKernelsFrom } from '../src/core.ts';
import { checkPaint, checkRecipe } from '../src/recipe.ts';
import { changeSummary, checkControlValue, dropNote, leaveNote, previewPlan, toolFix } from '../src/site.ts';
import { FEATURE_CARDS, layerCards } from '../src/suggest.ts';
import type { Control } from '../../sdk/src/types.ts';

const pkg = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const bundle = join(pkg, 'dist', 'mrstudio-mcp.mjs');

// No GitHub credentials and no gh on PATH, so nothing can be posted by a test.
// GitHub is a dead local address unless a test stands one in, so a test can never reach the real one.
const safeEnv = { MRSTUDIO_DEVELOPER: '1', PATH: dirname(process.execPath), MRSTUDIO_REPO: 'example/not-a-repo', MRSTUDIO_CLI: join(tmpdir(), 'no-cli-here'), MRSTUDIO_GITHUB_API: 'http://127.0.0.1:9', MRSTUDIO_NO_GH: '1' };

async function connect(script: string, cwd: string, args: string[] = [], env: Record<string, string> = {}): Promise<Client> {
  const client = new Client({ name: 'test', version: '0.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [script, ...args], cwd, env: { ...safeEnv, ...env }, stderr: 'ignore' }));
  return client;
}

type Result = { content: { type: string; text: string }[]; isError?: boolean; structuredContent?: any };
// Many tests were written against the implementations' own names (before #863). Those are no longer
// listed, so each goes through the task tool that serves it: the tests exercise what a client calls.
const via: Record<string, (a: any) => [string, Record<string, unknown>]> = {
  overview: () => ['explore', { action: 'overview' }],
  whats_new: (a) => ['explore', { action: 'whats_new', ...a }],
  list_layers: (a) => ['explore', { action: 'layers', ...a }],
  suggest_features: (a) => ['explore', { action: 'suggest', ...a }],
  describe_capability: (a) => ['explore', { action: 'describe', ...a }],
  find_capabilities: ({ limit: _l, ...a }) => ['explore', { action: 'find', ...a }],
  describe_layer: (a) => ['edit_layer', { action: 'describe', ...a }],
  assess_experience: (a) => ['plan_experience', a],
  build_experience: (a) => ['plan_experience', { build: true, ...a }],
  create_site: (a) => ['start_table', a],
  get_site: (a) => ['get_table', { part: 'full', ...a }],
  list_site_files: (a) => ['get_table', { part: 'files', ...a }],
  update_site: (a) => ['table_settings', a],
  validate_site: (a) => ['check_table', a],
  import_data: (a) => ['add_files', a],
  add_media: (a) => ['add_files', { kind: 'picture', ...a }],
  add_sound: (a) => ['add_files', { kind: 'sound', ...a }],
  save_blocks_layer: (a) => ['design_look', { place: false, ...a }],
  add_layer: ({ use, ...a }) => ['edit_layer', { action: 'add', layer: use, ...a }],
  set_layer: ({ id, ...a }) => ['edit_layer', { action: 'set', layer: id, ...a }],
  move_layer: ({ id, ...a }) => ['edit_layer', { action: 'move', layer: id, ...a }],
  remove_layer: ({ id, ...a }) => ['edit_layer', { action: 'remove', layer: id, ...a }],
  set_group: ({ id, ...a }) => ['edit_layer', { action: 'group', layer: id, ...a }],
  copy_layer: ({ id, copy, ...a }) => ['edit_layer', { action: copy, layer: id, ...a }],
  list_versions: (a) => ['history', a],
  restore_version: (a) => ['history', { action: 'restore', ...a }],
  find_related_issues: (a) => ['request_feature', { action: 'search', ...a }],
  draft_development_request: ({ site, ...a }) => ['request_feature', { action: 'draft', site, request: a }],
  submit_development_request: (a) => ['request_feature', { action: 'submit', ...a }],
};
async function call(client: Client, tool: string, input: Record<string, unknown> = {}): Promise<{ text: string; isError: boolean; data: any; structured: any }> {
  const [name, args] = via[tool]?.(input) ?? [tool, input];
  const result = (await client.callTool({ name, arguments: args })) as Result;
  const text = result.content.map((c) => c.text).join('\n');
  const brace = text.indexOf('\n\n{');
  let data: any = null;
  if (brace >= 0) {
    try {
      data = JSON.parse(text.slice(brace + 2));
    } catch {
      data = null;
    }
  }
  return { text, isError: Boolean(result.isError), data, structured: result.structuredContent ?? null };
}

describe('unit', () => {
  test('a dataset the table has under a near name is pointed at, not imported again (#966)', () => {
    const entries = { 'ecom-buildings': { path: 'data/ecom/buildings.geojson' }, 'ecom-nodes': { path: 'data/ecom/nodes.geojson' } };
    assert.equal(nearDataset('ecom_buildings', Object.keys(entries), entries), 'ecom-buildings');
    assert.equal(nearDataset('ecom_flows', Object.keys(entries), entries), null);
    assert.equal(nearDataset('nodes', ['ecom-nodes'], entries), 'ecom-nodes', 'the same file name');
    const cap = { id: 'layer:x', kind: 'layer', status: 'needs_setup', requires: [{ kind: 'data', what: 'ecom_buildings', how: 'add_files' }] } as unknown as Capability;
    const seen = withSite(cap, { data: new Set(Object.keys(entries)), services: new Set(), entries });
    assert.equal(seen.requires[0]!.met, false);
    assert.match(seen.requires[0]!.how, /already has this as 'ecom-buildings'.*table_settings.*"ecom_buildings": \{"path":"data\/ecom\/buildings.geojson"\}/);
  });

  test('a version is named by what changed, and two changes in one version are both named (#1116)', () => {
    const table = (layers: Record<string, unknown>, top: string[] = Object.keys(layers)) => JSON.stringify({ layers, top: top.map((ref) => ({ ref })) });
    const wind = { package: 'wind' };
    // A new layer is made, not moved.
    assert.equal(changeSummary(table({ wind }), table({ wind, culture: { draws: ['b'] } }), "Moved 'culture' in the controller's list"), "Made the layer 'culture'");
    // Every layer a write removed or changed is named.
    assert.equal(changeSummary(table({ wind, culture: {}, probe: {} }), table({ wind }), "Removed the layer 'culture' and its 1 place"), "Removed the layers 'culture', 'probe'");
    assert.equal(changeSummary(table({ wind, sun: { package: 'sunlight' } }), table({ wind: { ...wind, card: { name: 'Wind' } }, sun: { package: 'sunlight', side: 'right' } }), "Updated 'wind'"), "Changed the layers 'wind', 'sun'");
    // One layer, or only a move: the call's own words stand.
    assert.equal(changeSummary(table({ wind }), table({ wind: { ...wind, card: { name: 'Wind' } } }), "Updated 'wind'"), "Updated 'wind'");
    assert.equal(changeSummary(table({ wind, sun: {} }), table({ wind, sun: {} }, ['sun', 'wind']), "Moved 'sun' in the controller's list"), "Moved 'sun' in the controller's list");
    assert.equal(changeSummary(undefined, table({ wind }), 'Created the table'), 'Created the table');

    const dir = mkdtempSync(join(tmpdir(), 'mrs-note-'));
    const note = () => JSON.parse(readFileSync(join(dir, '.mrstudio', 'next-change.json'), 'utf8'));
    leaveNote(dir, "Made the layer 'culture'");
    leaveNote(dir, "Moved 'culture' in the controller's list");
    leaveNote(dir, "Moved 'culture' in the controller's list");
    assert.equal(note().summary, "Made the layer 'culture'; Moved 'culture' in the controller's list");
    assert.equal(note().by, 'mcp');
    dropNote(dir);
    assert.equal(existsSync(join(dir, '.mrstudio', 'next-change.json')), false);
    rmSync(dir, { recursive: true, force: true });
  });

  test('controls follow the host rules', () => {
    const control = (c: object) => c as Control;
    const range = control({ type: 'range', min: 0, max: 24, step: 0.25 });
    assert.deepEqual(checkControlValue(range, 12.5), { ok: true, value: 12.5 });
    assert.equal(checkControlValue(range, 30).value, 24);
    assert.equal(checkControlValue(range, 12.3).value, 12.25);
    assert.equal(checkControlValue(range, '12').ok, false);
    assert.equal(checkControlValue(control({ type: 'select', options: [{ value: 'a' }] }), 'b').ok, false);
    assert.equal(checkControlValue(control({ type: 'date' }), '2026-13-01').ok, false);
    assert.equal(checkControlValue(control({ type: 'color' }), '#00ff00').ok, true);
  });

  test('site keys come from the schema the app writes (#537)', () => {
    const catalog = loadLive(resolve(pkg, '..', '..'));
    const schema = catalog.siteSchema!;
    assert.ok(schema['']!.fields.includes('scene') && schema['']!.required.includes('scene'));
    assert.ok(schema['layers.*']!.fields.includes('package'));
    assert.ok(schema['layers.*.card']!.fields.includes('legend'));
    assert.ok(schema['groups.*']!.required.includes('kind'));
    assert.ok(schema['top[]']!.required.includes('ref'));
    assert.ok(schema['data.*']!.fields.includes('known') && schema['data.*']!.fields.includes('variant'));
    assert.ok(schema['data.*.height']!.fields.includes('storeys'));
  });

  test('roadmap tables become rows', () => {
    const rows = parseRoadmap('## Climate\n\n| Layer | Kernel | Blocks |\n| --- | --- | --- |\n| Sun | `sunlight` (built) | field overlay |\n| Wind | **`wind`** | particles |\n');
    assert.equal(rows.length, 2);
    assert.equal(rows[0]!.built, true);
    assert.equal(rows[1]!.section, 'Climate');
  });

  test('the Built table is read by its headers, so packages are never planned kernels (#319)', () => {
    const rows = parseRoadmap('## Climate\n\n| Layer | Kernel | Blocks |\n| --- | --- | --- |\n| Heat | **`thermal`** | field overlay |\n\n## Built\n\n| Layer | Package | Kernel | Notes |\n| --- | --- | --- | --- |\n| Public transport | `transit` | none | live |\n| Sunlight | `sunlight` | `sunlight` | shadows |\n');
    const transit = rows.find((r) => r.layer === 'Public transport')!;
    assert.equal(transit.kernel, 'none');
    assert.equal(transit.package, 'transit');
    assert.equal(transit.built, true);
    assert.deepEqual(plannedKernelsFrom(rows, ['sunlight'], ['transit', 'sunlight']), ['thermal']);

    const live = loadLive(resolve(pkg, '..', '..'));
    const layerIds = live.layers.map((l) => l.id);
    assert.deepEqual(live.plannedKernels.filter((k) => layerIds.includes(k)), [], 'no core layer is a planned kernel');
    for (const k of ['thermal', 'plume', 'drift', 'noise', 'isochrone']) assert.ok(live.plannedKernels.includes(k), `${k} is planned`);
  });

  test('recipes are checked against the recipe player (#321)', () => {
    const issues = checkRecipe(
      {
        name: 'Junk',
        icon: 'unicorn',
        look: [
          { id: 'a', block: 'extrude', data: 'd', props: { wobble: 3 } },
          { id: 'b', block: 'fill', data: 'd', props: { color: 'red', wobble: 3 } },
          { id: 'c', block: 'points', data: 'd', props: { color: { by: 'kind', kind: 'number', ramp: 'green' }, icon: 'rocket' } },
          { id: 'e', block: 'lines', data: 'd', props: { color: '@accent', dash: 'dashed' } },
        ],
        motion: [
          { id: 'm', block: 'flow', on: 'c', props: {} },
          { id: 'n', block: 'wiggle', on: 'e', props: {} },
          { id: 'o', block: 'draw-in', on: 'e', props: { duration_s: 1, speed: 2 } },
        ],
      },
      'layers.junk',
    );
    const at = (path: string) => issues.filter((i) => i.path === path);
    assert.match(at('layers.junk.look[0].block')[0]!.message, /not a look block/);
    assert.equal(at('layers.junk.look[1].props.color')[0]!.level, 'error');
    assert.equal(at('layers.junk.look[1].props.wobble')[0]!.level, 'error');
    assert.match(at('layers.junk.look[2].props.color')[0]!.message, /not a ramp/);
    assert.match(at('layers.junk.look[2].props.icon')[0]!.message, /not a pictogram/);
    assert.equal(at('layers.junk.look[3].props.color').length + at('layers.junk.look[3].props.dash').length, 0, 'good props pass');
    assert.match(at('layers.junk.motion[0].block')[0]!.message, /does not act on a points look/);
    assert.match(at('layers.junk.motion[1].block')[0]!.message, /not a motion block/);
    assert.equal(at('layers.junk.motion[2].props.speed')[0]!.level, 'error');
    assert.equal(at('layers.junk.icon')[0]!.level, 'warning');
    assert.equal(checkPaint('@accent'), null);
    assert.equal(checkPaint('#12ab9f'), null);
    assert.match(checkPaint('@nope')!, /palette slot/);
  });

  test('the capability catalogue is honest and every pattern resolves (#326)', () => {
    const catalog = loadLive(resolve(pkg, '..', '..'));
    const caps = buildCapabilities(catalog);
    const byId = new Map(caps.map((c) => [c.id, c]));
    // Every core layer is a capability, available or needing setup, with its purpose from layer.json.
    for (const l of catalog.layers) {
      const c = byId.get(`layer:${l.id}`);
      assert.ok(c, `layer ${l.id} missing`);
      assert.ok(['available', 'needs_setup'].includes(c!.status), `${l.id} is ${c!.status}`);
      assert.ok(c!.purpose, `${l.id} has no about.purpose`);
      assert.ok(c!.evidence.length, `${l.id} has no evidence`);
    }
    // Constraints are unsupported; nothing built is also listed as planned.
    assert.equal(byId.get('constraint:table-3d')?.status, 'unsupported');
    assert.equal(byId.get('constraint:hand-tracking')?.status, 'unsupported');
    const planned = caps.filter((c) => c.status === 'planned').map((c) => c.name.toLowerCase());
    for (const built of ['ambient cars and people', 'guided tours']) assert.ok(!planned.includes(built), `${built} is built, not planned`);
    // Every capability a pattern names exists.
    const patterns = parsePatterns(catalog.docs['experience-design'] ?? '');
    assert.ok(patterns.length >= 8);
    for (const p of patterns) for (const id of p.capabilities) assert.ok(byId.has(id), `pattern ${p.id} names unknown ${id}`);
    // Plain-language goals reach the layers that serve them.
    const top = (q: string, n = 6) => rank(caps, q).slice(0, n).map((m) => m.capability.id);
    assert.ok(top('pedestrian comfort in summer heat').includes('layer:coolpaths'));
    assert.ok(top('what can people see from this square').includes('layer:isovist'));
    assert.ok(top('flooding in a cloudburst').includes('layer:stormwater'));
    assert.ok(top('residents place ideas on the map').includes('layer:sketch'));
  });

  test('the preview avoids the app port and serves surfaces it can find (#322)', async () => {
    const root = mkdtempSync(join(tmpdir(), 'mrstudio-core-'));
    const cli = join(root, 'mrstudio');
    for (const d of ['packages/runtime/dist', 'packages/layers']) mkdirSync(join(root, d), { recursive: true });
    writeFileSync(cli, '');
    const before = process.env.MRSTUDIO_CLI;
    process.env.MRSTUDIO_CLI = cli;
    try {
      const plan = await previewPlan(join(root, 'site'), { root } as any, { lan: false });
      assert.equal(plan.how, 'cli');
      assert.notEqual(plan.port, 4170);
      assert.match(plan.command!, /--port \d+ --web .*runtime.dist --layers .*layers/);
      assert.match(plan.urls!.editor, /\/edit$/);
      assert.match(plan.urls!.guide, /\/guide$/);
      assert.match(plan.urls!.controller, /\/tv$/);
    } finally {
      if (before === undefined) delete process.env.MRSTUDIO_CLI;
      else process.env.MRSTUDIO_CLI = before;
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('server over stdio', () => {
  let work: string;
  let client: Client;

  before(async () => {
    assert.ok(existsSync(bundle), 'run the build first');
    work = mkdtempSync(join(tmpdir(), 'mrstudio-mcp-'));
    client = await connect(bundle, work, ['--project', work]);
  });
  after(async () => {
    await client?.close();
    rmSync(work, { recursive: true, force: true });
  });

  test('offers tools, prompts and docs', async () => {
    const tools = (await client.listTools()).tools.map((t) => t.name).sort();
    for (const name of ['read_doc', 'sdk_reference', 'create_layer', 'check_layer', 'build_layer', 'preview_layer', 'add_service', 'add_feed', 'export_starter_pack', 'explore', 'plan_experience', 'start_table', 'get_table', 'edit_layer', 'design_look', 'add_files', 'table_settings', 'check_table', 'history', 'request_feature']) {
      assert.ok(tools.includes(name), `missing tool ${name}`);
    }
    for (const name of ['create_site', 'add_layer', 'import_data', 'get_site']) {
      assert.ok(!tools.includes(name), `${name} is served by a task tool and not listed`);
    }
    const prompts = (await client.listPrompts()).prompts.map((p) => p.name).sort();
    assert.deepEqual(prompts, ['brainstorm_layer', 'build_code_layer', 'build_controller_app', 'build_from_data', 'compare_scenarios', 'design_dashboard', 'design_experience', 'new_project', 'plan_workshop', 'request_module']);
    const design = await client.getPrompt({ name: 'design_experience', arguments: { goal: 'residents see the new blocks' } });
    assert.match((design.messages[0]!.content as { text: string }).text, /plan_experience/);
    const prompt = await client.getPrompt({ name: 'brainstorm_layer', arguments: { idea: 'buses moving' } });
    assert.match((prompt.messages[0]!.content as { text: string }).text, /plan_experience/);
    const docs = await client.listResources();
    assert.ok(docs.resources.some((r) => r.uri === 'mrstudio://docs/contracts/site'));
    const site = await client.readResource({ uri: 'mrstudio://docs/contracts/site' });
    assert.match(String((site.contents[0] as { text: string }).text), /Site package contract/);
    const instructions = client.getInstructions() ?? '';
    assert.match(instructions, /Configure before code/);
  });

  test('every tool says what it touches and returns structured results (#325)', async () => {
    const tools = (await client.listTools()).tools;
    for (const t of tools) {
      assert.equal(typeof t.annotations?.readOnlyHint, 'boolean', `${t.name} has readOnlyHint`);
      assert.equal(typeof t.annotations?.openWorldHint, 'boolean', `${t.name} has openWorldHint`);
      if (!t.annotations?.readOnlyHint) assert.equal(typeof t.annotations?.destructiveHint, 'boolean', `${t.name} has destructiveHint`);
      assert.ok(t.outputSchema, `${t.name} has an output schema`);
    }
    const edit = tools.find((t) => t.name === 'edit_layer')!;
    assert.match(edit.description!, /notes/, 'edit_layer documents presenter notes (#323)');
    const overview = await call(client, 'overview');
    assert.equal(overview.structured.ok, true);
    assert.equal(typeof overview.structured.summary, 'string');
    const missing = await call(client, 'describe_layer', { layer: 'teleporter' });
    assert.equal(missing.structured.ok, false);
    assert.equal(missing.structured.error.code, 'unknown_layer');
    assert.equal(missing.structured.error.recoverable, true);
    assert.ok(Array.isArray(missing.structured.error.next));
    const v = (await client.getServerVersion())!.version;
    assert.match(v, /^\d+\.\d+\.\d+/);
    assert.notEqual(v, '0.1.0');
  });

  test('finds capabilities for a goal and reads them as resources (#326)', async () => {
    const found = await call(client, 'find_capabilities', { goal: 'show residents how a new building changes sunlight', limit: 8 });
    assert.equal(found.isError, false, found.text);
    const ids = found.structured.matches.map((m: any) => m.id);
    assert.ok(ids.includes('layer:sunlight'), ids.join(', '));
    const sun = found.structured.matches.find((m: any) => m.id === 'layer:sunlight');
    assert.ok(sun.matched.length && sun.surfaces.table && sun.evidence.length);
    const missing = await call(client, 'find_capabilities', { kind: 'constraint' });
    assert.ok(missing.structured.matches.every((m: any) => m.status === 'unsupported'));
    const one = await call(client, 'describe_capability', { id: 'sunlight' });
    assert.equal(one.structured.id, 'layer:sunlight');
    assert.ok(one.structured.controls.length);
    const bad = await call(client, 'describe_capability', { id: 'layer:sunlite' });
    assert.equal(bad.structured.error.code, 'unknown_capability');
    assert.ok(bad.structured.similar.includes('layer:sunlight'));

    const read = async (uri: string) => String(((await client.readResource({ uri })).contents[0] as { text: string }).text);
    assert.match(await read('mrstudio://concepts'), /three surfaces/);
    assert.match(await read('mrstudio://patterns/map-it-together'), /layer:sketch/);
    assert.ok(JSON.parse(await read('mrstudio://capabilities')).length > 50);
    assert.equal(JSON.parse(await read('mrstudio://capabilities/layer:sketch')).id, 'layer:sketch');
    assert.ok(JSON.parse(await read('mrstudio://schema/recipe')).look.points);
    assert.ok(JSON.parse(await read('mrstudio://schema/site')));
    const listed = (await client.listResources()).resources.map((r) => r.uri);
    assert.ok(listed.some((u) => u.startsWith('mrstudio://examples/')), 'no example sites listed');
  });

  test('a step that only shares words with a layer is a gap, not that layer (#964)', async () => {
    const steps = [
      { title: 'Energy flows', want: 'Hourly flows from grid, solar and battery travelling along the streets, links widen with flow, rings out of nodes that give and into nodes that take, battery gauge, play and scrub' },
      { title: 'Change the community', want: 'Pick a building on table or phone, toggle membership or solar, optimiser reruns' },
    ];
    const a = await call(client, 'assess_experience', { title: 'Energy community', goal: 'People see who shares energy', steps });
    assert.equal(a.isError, false, a.text);
    const [flows, edit] = a.structured.steps;
    assert.equal(flows.layer, undefined, JSON.stringify(flows));
    assert.equal(flows.status, 'needs_development');
    assert.ok(flows.gap.related.includes('block:network-flows'), JSON.stringify(flows.gap));
    assert.equal(edit.constraint, undefined, 'picking a building on the table is not 3D');
    assert.notEqual(edit.status, 'buildable', JSON.stringify(edit));
  });

  test('designs an experience from a goal, builds what exists and lists the gaps (#327)', async () => {
    const plan = {
      title: 'Harbour 2040',
      goal: 'Residents understand how the proposed development changes sunlight and wind, and contribute ideas',
      at_rest: ['cars', 'trees'],
      steps: [
        { title: 'The harbour today', want: "today's place with the proposal plan revealed phase by phase", notes: 'Ask where people live.' },
        { title: 'Winter shadows', use: 'sunlight', with: ['transit'], controller: 'Shadows on 21 December', notes: 'Which spots lose sun?' },
        { title: 'Wind between the blocks', want: 'how wind moves between the new buildings, draughty corners' },
        { title: 'Your ideas', want: 'residents place ideas and draw routes from their phones' },
        { title: 'Buildings in 3D', want: 'the new buildings extruded in 3D so people see their height' },
      ],
      needs: ["people vote on each other's ideas", 'export the ideas to a report'],
    };
    const a = await call(client, 'assess_experience', plan);
    assert.equal(a.isError, false, a.text);
    assert.equal(a.structured.verdict, 'partly_buildable');
    assert.deepEqual(a.structured.steps.map((s: any) => s.layer?.use ?? null), ['plan', 'sunlight', 'wind', 'sketch', null]);
    assert.equal(a.structured.steps[4].status, 'unsupported');
    assert.equal(a.structured.steps[4].constraint.id, 'constraint:table-3d');
    const vote = a.structured.needs[0];
    assert.equal(vote.gap.kind, 'layer-enhancement');
    assert.deepEqual(vote.gap.related, ['layer:sketch']);
    assert.equal(a.structured.needs[1].status, 'needs_development', 'Sketch does not export reports');

    // A step naming a block, not a layer, is refused with layers to use instead.
    const wrong = await call(client, 'assess_experience', { title: 'x', goal: 'x', steps: [{ title: 'Pick a spot', use: 'block:engine-probe' }] });
    assert.equal(wrong.structured.verdict, 'needs_development');
    assert.match(wrong.structured.steps[0].issues[0].message, /is a block, not a layer/);

    assert.equal((await call(client, 'create_site', { dir: 'harbour-2040', name: 'Harbour 2040', lon: 11.94, lat: 57.7, width_m: 1200, height_m: 720, timezone: 'Europe/Stockholm' })).isError, false);
    const b = await call(client, 'build_experience', { site: 'harbour-2040', ...plan });
    assert.equal(b.isError, false, b.text);
    assert.deepEqual(b.structured.skipped.map((s: any) => s.step), ['Buildings in 3D']);
    assert.equal(b.structured.gaps.length, 2);
    const site = JSON.parse(readFileSync(join(work, 'harbour-2040', 'site.json'), 'utf8'));
    // Format 4: a slideshow group on the controller, each slide a layer (or a set) whose card is the step's words.
    const [storyId, story] = Object.entries(site.groups).find(([, g]: any) => g.kind === 'slideshow') as [string, any];
    assert.equal(story.card.name, 'Harbour 2040');
    assert.ok(site.top.some((t: any) => t.ref === storyId));
    const slides = story.members.map((m: any) => m.ref);
    assert.deepEqual(slides.map((r: any) => site.layers[r]?.package ?? site.groups[r]?.kind), ['plan', 'set', 'wind', 'sketch']);
    const shadows = site.groups[slides[1]];
    assert.equal(shadows.card.notes, 'Which spots lose sun?');
    assert.equal(shadows.card.description, 'Shadows on 21 December');
    assert.deepEqual(shadows.members.map((m: any) => site.layers[m.ref].package), ['sunlight', 'transit']);
    assert.ok(site.at_rest.some((m: any) => site.layers[m.ref].package === 'cars' && m.place?.on !== false));
    assert.ok(!Object.values(site.layers).some((l: any) => l.package === 'blocks-demo'));
    // Building twice changes nothing new.
    const again = await call(client, 'build_experience', { site: 'harbour-2040', ...plan });
    assert.deepEqual(again.structured.built, []);
    assert.equal((await call(client, 'validate_site', { site: 'harbour-2040' })).isError, false);

  });

  // What every chat pays before the first word (#857): the tool list and the instructions, as a
  // client sees them by default. A change that raises these numbers should say why.
  test('the default tool list is the task tools, inside its token budget (#857, #863)', async () => {
    const plain = await connect(bundle, work, [], { MRSTUDIO_DEVELOPER: '0' });
    try {
      const { tools } = await plain.listTools();
      assert.deepEqual(tools.map((t) => t.name).sort(), ['add_files', 'check_table', 'design_look', 'edit_layer', 'explore', 'get_table', 'history', 'plan_experience', 'read_doc', 'request_feature', 'start_table', 'table_settings']);
      const size = JSON.stringify(tools).length;
      // The main tools say what they return (#858).
      const out = (n: string) => Object.keys((tools.find((t) => t.name === n)?.outputSchema as any)?.properties ?? {});
      assert.ok(out('get_table').includes('scene') && out('get_table').includes('files'));
      assert.ok(out('check_table').includes('valid') && out('plan_experience').includes('verdict'));
      const instructions = plain.getInstructions() ?? '';
      assert.ok(size <= 32_000, `the tool list is ${size} characters (about ${Math.round(size / 4)} tokens); the budget is 32,000`);
      assert.ok(instructions.length <= 2_200, `the instructions are ${instructions.length} characters; the budget is 2,200`);
      // Nothing a client lists by default sends the model to a tool it cannot see (#856).
      const hidden = /\b(find_capabilities|describe_capability|suggest_features|list_layers|describe_layer|assess_experience|build_experience|create_site|get_site|update_site|list_site_files|import_data|add_media|add_sound|add_layer|set_layer|move_layer|remove_layer|set_group|save_blocks_layer|validate_site|preview_site|list_versions|restore_version|find_related_issues|draft_development_request|submit_development_request|list_building_blocks|check_layer_idea|draft_module_request|submit_module_request)\b/;
      for (const t of tools) assert.doesNotMatch(t.description ?? '', hidden, `${t.name}'s description names a tool that is not listed`);
      assert.doesNotMatch(instructions, hidden);
      for (const p of (await plain.listPrompts()).prompts) {
        const text = (await plain.getPrompt({ name: p.name, arguments: {} })).messages.map((m) => (m.content as { text: string }).text).join('\n');
        assert.doesNotMatch(text, hidden, `prompt ${p.name} names a tool that is not listed`);
      }
    } finally {
      await plain.close();
    }
  });

  test('start_table takes the physical table first and the scale; the ground follows (redesign change 1)', async () => {
    const made = await call(client, 'start_table', { dir: 'table-first', name: 'Square', lat: 57.7, lon: 11.97, table_width_cm: 80, table_height_cm: 80, scale: 1250, timezone: 'Europe/Stockholm' });
    assert.equal(made.isError, false, made.text);
    const site = JSON.parse(readFileSync(join(work, 'table-first', 'site.json'), 'utf8'));
    assert.deepEqual([site.extent.width_m, site.extent.height_m, site.table.width_cm, site.table.height_cm], [1000, 1000, 80, 80]);
  });

  test('the task tools do what the tools behind them do (#863)', async () => {
    const made = await call(client, 'start_table', { dir: 'tasks-863', name: 'Tasks', lat: 57.7, lon: 11.97, width_m: 500, height_m: 300, timezone: 'Europe/Stockholm' });
    assert.equal(made.isError, false, made.text);
    const found = await call(client, 'explore', { goal: 'sun and shadows on a square' });
    assert.ok(found.structured.matches.some((m: any) => m.id === 'layer:sunlight'));
    assert.equal((await call(client, 'explore', { id: 'sunlight' })).structured.id, 'layer:sunlight');
    const described = await call(client, 'edit_layer', { site: 'tasks-863', action: 'describe', layer: 'wind' });
    assert.ok(described.structured.controls?.length || described.data?.controls?.length, described.text);
    // add with a card and a label, then set, place and remove by id.
    assert.equal((await call(client, 'table_settings', { site: 'tasks-863', set: { labels: [{ name: 'Climate', side: 'left' }] } })).isError, false);
    const added = await call(client, 'edit_layer', { site: 'tasks-863', action: 'add', layer: 'wind', card: { name: 'Draughts' }, labels: ['Climate'] });
    assert.equal(added.isError, false, added.text);
    let site = JSON.parse(readFileSync(join(work, 'tasks-863', 'site.json'), 'utf8'));
    assert.equal(site.layers.wind.card.name, 'Draughts');
    assert.deepEqual(site.top.find((t: any) => t.ref === 'wind').labels, ['Climate']);
    assert.equal((await call(client, 'edit_layer', { site: 'tasks-863', action: 'set', layer: 'sunlight', settings: { hour: 9 } })).isError, false);
    { const mv = await call(client, 'edit_layer', { site: 'tasks-863', action: 'move', layer: 'wind', to: 'top', position: 0 }); assert.equal(mv.isError, false, mv.text); }
    site = JSON.parse(readFileSync(join(work, 'tasks-863', 'site.json'), 'utf8'));
    assert.deepEqual(site.top.map((t: any) => t.ref), ['wind', 'sunlight']);
    assert.deepEqual(site.top[0].labels, ['Climate'], 'a move within the list keeps its labels');
    // Sunlight's hour is the analysis's: it lives on the data the layer draws, shared by every layer drawing it (#1030).
    assert.equal(site.layers.sunlight.settings?.hour, undefined);
    const sunData = site.layers.sunlight.draws.find((d: string) => site.data[d]?.analysis?.kind === 'sunlight');
    assert.equal(site.data[sunData].analysis.settings.hour, 9);
    { const r = await call(client, 'edit_layer', { site: 'tasks-863', action: 'data', layer: sunData, settings: { hour: 15 }, card: { credit: 'SMHI' } }); assert.equal(r.isError, false, r.text); }
    site = JSON.parse(readFileSync(join(work, 'tasks-863', 'site.json'), 'utf8'));
    assert.equal(site.data[sunData].analysis.settings.hour, 15);
    assert.equal(site.data[sunData].credit, 'SMHI');
    assert.equal((await call(client, 'edit_layer', { site: 'tasks-863', action: 'data', layer: sunData, settings: { opacity: 1 } })).isError, true, 'a layer setting is not the analysis\'s');
    // After an item: right after it, with its labels; and one change for several layers in one call.
    { const r = await call(client, 'edit_layer', { site: 'tasks-863', action: 'add', layer: 'stormwater', after: 'wind' }); assert.equal(r.isError, false, r.text); }
    site = JSON.parse(readFileSync(join(work, 'tasks-863', 'site.json'), 'utf8'));
    assert.deepEqual(site.top.map((t: any) => t.ref).slice(0, 2), ['wind', 'stormwater']);
    assert.deepEqual(site.top[1].labels, ['Climate'], 'it takes the labels of the one it follows');
    { const r = await call(client, 'edit_layer', { site: 'tasks-863', action: 'set', layer: 'wind', layers: ['stormwater'], card: { credit: 'SMHI' } }); assert.equal(r.isError, false, r.text); }
    site = JSON.parse(readFileSync(join(work, 'tasks-863', 'site.json'), 'utf8'));
    assert.deepEqual([site.layers.wind.card.credit, site.layers.stormwater.card.credit], ['SMHI', 'SMHI']);
    assert.equal((await call(client, 'edit_layer', { site: 'tasks-863', action: 'add', layer: 'trees', after: 'ghost' })).isError, true);
    // After a set's member: after the set, not into it.
    { const r = await call(client, 'edit_layer', { site: 'tasks-863', action: 'group', layer: 'wind-set', group: { kind: 'set', members: [{ ref: 'stormwater' }] } }); assert.equal(r.isError, false, r.text); }
    { const r = await call(client, 'edit_layer', { site: 'tasks-863', action: 'move', layer: 'wind-set', to: 'top' }); assert.equal(r.isError, false, r.text); }
    { const r = await call(client, 'edit_layer', { site: 'tasks-863', action: 'remove', layer: 'stormwater', from: 'top' }); assert.equal(r.isError, false, r.text); }
    { const r = await call(client, 'edit_layer', { site: 'tasks-863', action: 'add', layer: 'isovist', after: 'stormwater' }); assert.equal(r.isError, false, r.text); }
    site = JSON.parse(readFileSync(join(work, 'tasks-863', 'site.json'), 'utf8'));
    assert.deepEqual(site.groups['wind-set'].members.map((x: any) => x.ref), ['stormwater'], 'the set keeps its members');
    const setAt = site.top.findIndex((t: any) => t.ref === 'wind-set');
    assert.equal(site.top[setAt + 1].ref, 'isovist', 'right after the set');
    assert.equal((await call(client, 'edit_layer', { site: 'tasks-863', action: 'remove', layer: 'isovist' })).isError, false);
    assert.equal((await call(client, 'edit_layer', { site: 'tasks-863', action: 'group', layer: 'wind-set', group: null })).isError, false);
    assert.equal((await call(client, 'edit_layer', { site: 'tasks-863', action: 'remove', layer: 'stormwater' })).isError, false);
    // A layer's sound is one Sound, the same for every layer (#1028).
    { const r = await call(client, 'edit_layer', { site: 'tasks-863', action: 'set', layer: 'wind', sound: { play: { file: 'data/sounds/wind.mp3' }, when: 'value', volume: 0.5 } }); assert.equal(r.isError, false, r.text); }
    assert.deepEqual(JSON.parse(readFileSync(join(work, 'tasks-863', 'site.json'), 'utf8')).layers.wind.sound, { play: { file: 'data/sounds/wind.mp3' }, when: 'value', volume: 0.5 });
    const bad = await call(client, 'edit_layer', { site: 'tasks-863', action: 'set', layer: 'sunlight', settings: { nope: 1 } });
    assert.equal(bad.isError, true);
    // A slideshow of two layers, then the same layer reused in a second place.
    const tour = await call(client, 'edit_layer', { site: 'tasks-863', action: 'group', layer: 'tour', group: { kind: 'slideshow', members: [{ ref: 'sunlight' }, { ref: 'wind' }], card: { name: 'Tour' } } });
    assert.equal(tour.isError, false, tour.text);
    site = JSON.parse(readFileSync(join(work, 'tasks-863', 'site.json'), 'utf8'));
    assert.deepEqual(site.groups.tour.members.map((m: any) => m.ref), ['sunlight', 'wind']);
    assert.ok(site.top.some((t: any) => t.ref === 'tour'));
    const reveal = await call(client, 'edit_layer', { site: 'tasks-863', action: 'group', layer: 'compare', group: { kind: 'reveal', members: [{ ref: 'sunlight' }, { ref: 'wind' }, { ref: 'basemap' }] } });
    assert.equal(reveal.isError, true, 'a reveal holds at most two');
    assert.equal((await call(client, 'edit_layer', { site: 'tasks-863', action: 'remove', layer: 'wind', from: 'top' })).isError, false);
    site = JSON.parse(readFileSync(join(work, 'tasks-863', 'site.json'), 'utf8'));
    assert.ok(site.layers.wind && !site.top.some((t: any) => t.ref === 'wind'), 'taken off the controller, still in the slideshow');
    assert.equal((await call(client, 'edit_layer', { site: 'tasks-863', action: 'remove', layer: 'wind' })).isError, false);
    site = JSON.parse(readFileSync(join(work, 'tasks-863', 'site.json'), 'utf8'));
    assert.ok(!site.layers.wind && !site.groups.tour.members.some((m: any) => m.ref === 'wind'), 'removed from the library and the slideshow');
    // A look from data goes onto the controller in one call.
    mkdirSync(join(work, 'tasks-863', 'data'), { recursive: true });
    writeFileSync(join(work, 'tasks-863', 'data', 'zones.geojson'), JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { use: 'park' }, geometry: { type: 'Polygon', coordinates: [[[11.969, 57.699], [11.971, 57.699], [11.971, 57.701], [11.969, 57.699]]] } }] }));
    assert.equal((await call(client, 'table_settings', { site: 'tasks-863', set: { data: { zones: { source: 'file', path: 'data/zones.geojson' } } } })).isError, false);
    const look = await call(client, 'design_look', { site: 'tasks-863', id: 'land-use', layer: { card: { name: 'Land use' }, draws: ['zones'], look: [{ id: 'f', block: 'fill', data: 'zones', props: { color: { by: 'use', kind: 'category' } } }] } });
    assert.equal(look.isError, false, look.text);
    assert.equal(look.structured.placed, true);
    const summary = await call(client, 'get_table', { site: 'tasks-863' });
    assert.deepEqual(summary.structured.scene.top.map((t: any) => t.ref), ['sunlight', 'tour', 'land-use']);
    assert.equal((await call(client, 'get_table', { site: 'tasks-863', part: 'layer:land-use' })).structured.blocks.card.name, 'Land use');
    assert.ok((await call(client, 'get_table', { site: 'tasks-863', part: 'files' })).structured.files.some((f: any) => f.path === 'data/zones.geojson'));
    assert.equal((await call(client, 'table_settings', { site: 'tasks-863', set: { branding: { languages: ['sv', 'en'] } } })).isError, false);
    // #985: a column the data does not have is warned, with the near name.
    const miswritten = await call(client, 'design_look', { site: 'tasks-863', id: 'zones-typo', place: false, layer: { card: { name: 'Land use typo' }, draws: ['zones'], look: [{ id: 'f', block: 'fill', data: 'zones', props: { color: { by: 'Use', kind: 'category' } } }] } });
    assert.match(miswritten.text, /no column 'Use' \(did you mean 'use'\?\)/, miswritten.text);
    // A standard look by name (Format › Look's gallery): its props, its column from the data, and the table style.
    const styled = await call(client, 'design_look', { site: 'tasks-863', id: 'zones-look', place: false, layer: { card: { name: 'Zones' }, draws: ['zones'], look: [{ id: 'f', data: 'zones', preset: 'by-category', props: { opacity: 0.4 } }] } });
    assert.equal(styled.isError, false, styled.text);
    const stored = JSON.parse(readFileSync(join(work, 'tasks-863', 'site.json'), 'utf8')).layers['zones-look'].look[0];
    assert.equal(stored.block, 'fill');
    assert.deepEqual(stored.props.color, { by: 'use', kind: 'category' });
    assert.equal(stored.props.opacity, 0.4, 'props given win over the look');
    assert.equal(stored.props.preset, 'by-category');
    assert.match((await call(client, 'design_look', { site: 'tasks-863', id: 'zones-bad', place: false, layer: { draws: ['zones'], look: [{ id: 'f', data: 'zones', preset: 'signl' }] } })).text, /no look 'signl'/);
    assert.equal((await call(client, 'table_settings', { site: 'tasks-863', set: { palette: { set: 'quiet', lines: 1.4 } } })).isError, false);
    assert.equal((await call(client, 'table_settings', { site: 'tasks-863', set: { palette: { glow: 7 } } })).isError, true, 'a variant past its limit is refused');
    assert.equal((await call(client, 'check_table', { site: 'tasks-863' })).isError, false);
    // #858: near misses get a "did you mean", readiness hints name the tool call, failed saves say so.
    const typo = await call(client, 'edit_layer', { site: 'tasks-863', action: 'add', layer: 'sunlite' });
    assert.equal(typo.isError, true);
    assert.match(typo.text, /Did you mean 'sunlight'\?/);
    assert.match((await call(client, 'edit_layer', { site: 'tasks-863', action: 'set', layer: 'sunlihgt', settings: { hour: 8 } })).text, /Did you mean 'sunlight'/);
    assert.match((await call(client, 'get_table', { site: 'tasks-863', part: 'layer:land-us' })).text, /Did you mean 'land-use'/);
    const guide = await call(client, 'read_doc', { name: 'guide/20-custom-layers' });
    assert.equal(guide.isError, true);
    assert.match(guide.text, /Did you mean/);
    const hints = (await call(client, 'check_table', { site: 'tasks-863' })).structured.issues.filter((i: any) => i.path.startsWith('ready.'));
    assert.ok(hints.length > 0);
    for (const h of hints) assert.doesNotMatch(h.message, /in the editor\.\)/, h.message);
    assert.ok(hints.some((h: any) => /table_settings \{|edit_layer \{|add_files \{/.test(h.message)), JSON.stringify(hints));
    const props = await call(client, 'design_look', { site: 'tasks-863', id: 'energy', layer: { card: { name: 'Energy' }, draws: ['zones'], look: [{ id: 'f', block: 'fill', data: 'zones', props: { colour: 'red', glow: 2 } }] } });
    assert.equal(props.isError, true);
    assert.doesNotMatch(props.text, /Saved the layer|No legend yet/);
    assert.match(props.structured.summary, /Not saved, nothing was written.*colour' \(did you mean 'color'\?\)/);
    assert.equal(props.structured.saved, false);
    // A plan is checked, then built.
    const plan = { title: 'Sun', goal: 'see the shade', steps: [{ title: 'Morning', use: 'sunlight' }, { title: 'Wind', use: 'wind' }] };
    assert.equal((await call(client, 'plan_experience', { site: 'tasks-863', ...plan })).structured.steps.length, 2);
    assert.ok((await call(client, 'plan_experience', { site: 'tasks-863', build: true, ...plan })).structured.built.length > 0);
    // Wrong arguments are refused with the inner tool's own check, and nothing is written.
    const wrong = await call(client, 'add_files', { site: 'tasks-863', kind: 'data', file: 'x.geojson' });
    assert.equal(wrong.isError, true);
    assert.match((await call(client, 'read_doc', { name: 'schema/recipe' })).text, /fill/);
    assert.match((await call(client, 'read_doc', { name: 'concepts' })).text, /controller/i);
  });

  test('the planner does not overclaim (#853)', async () => {
    assert.equal((await call(client, 'create_site', { dir: 'haga-853', name: 'Haga', lon: 11.955, lat: 57.698, width_m: 400, height_m: 240, timezone: 'Europe/Stockholm' })).isError, false);
    const plan = {
      title: 'Haga courtyards',
      goal: 'People see which courtyards keep their sun',
      steps: [
        { title: 'Evening', use: 'sunlight', controller: 'Shadows at 18 in June' },
        { title: 'Before and after', use: 'swipe' },
        { title: 'Taller', use: 'sunlight', want: 'a building two floors higher' },
      ],
    };
    const a = await call(client, 'assess_experience', { site: 'haga-853', ...plan });
    assert.equal(a.isError, false, a.text);
    const [evening, swipe, taller] = a.structured.steps;
    // Sunlight on a site with no buildings is setup, not ready.
    assert.equal(evening.status, 'needs_setup');
    assert.ok(evening.setup.some((s: any) => /buildings/.test(s.what)), JSON.stringify(evening.setup));
    // The words name a time and a month, so the matching settings are pointed out.
    assert.deepEqual(evening.suggested_params.map((p: any) => p.id).sort(), ['date', 'hour']);
    assert.ok(taller.suggested_params.some((p: any) => p.id === 'whatIfHeight'));
    // A swipe with nothing inside it is not buildable, and is not written.
    assert.equal(swipe.status, 'needs_development');
    assert.match(swipe.issues[0].message, /"with"/);
    // One status per step: a step with a gap is never buildable.
    for (const s of a.structured.steps) assert.ok(!(s.gap && (s.status === 'buildable' || s.status === 'needs_setup')), JSON.stringify(s));
    const b = await call(client, 'build_experience', { site: 'haga-853', ...plan });
    assert.ok(b.structured.skipped.some((s: any) => s.step === 'Before and after'), JSON.stringify(b.structured.skipped));
    const site = JSON.parse(readFileSync(join(work, 'haga-853', 'site.json'), 'utf8'));
    assert.ok(!Object.values(site.layers).some((l: any) => l.package === 'swipe') && !Object.values(site.groups ?? {}).some((g: any) => g.kind === 'reveal'));
    // With the two states named, a swipe step becomes a reveal across a line, in the slideshow.
    const compare = await call(client, 'build_experience', { site: 'haga-853', title: 'Haga then and now', goal: 'Compare', steps: [{ title: 'Evening', use: 'sunlight' }, { title: 'Then and now', use: 'swipe', with: ['sunlight', 'basemap'] }] });
    assert.equal(compare.isError, false, compare.text);
    const after = JSON.parse(readFileSync(join(work, 'haga-853', 'site.json'), 'utf8'));
    const reveal = after.groups['then-and-now'];
    assert.equal(reveal.kind, 'reveal');
    assert.equal(reveal.settings.shape, 'line');
    assert.deepEqual(reveal.members.map((x: any) => x.ref).sort(), ['basemap', 'sunlight']);
    assert.ok(Object.values(after.groups).some((g: any) => g.kind === 'slideshow' && g.members.some((x: any) => x.ref === 'then-and-now')));
  });

  test('knows the core layers and docs', async () => {
    const layers = await call(client, 'list_layers');
    assert.ok(layers.data.available.some((l: any) => l.use === 'sunlight'));
    assert.ok(layers.data.planned.length > 10);
    const sun = await call(client, 'describe_layer', { layer: 'sunlight' });
    assert.ok(sun.data.controls.some((c: any) => c.id === 'hour'));
    const doc = await call(client, 'read_doc', { name: 'site' });
    assert.match(doc.text, /A site is a folder/);
    const missing = await call(client, 'describe_layer', { layer: 'teleporter' });
    assert.equal(missing.isError, true);
  });

  test("says what's new and knows the recent building blocks", async () => {
    const news = await call(client, 'whats_new');
    assert.ok(!news.isError, news.text);
    const blocks = await call(client, 'explore', { action: 'find', kind: 'block' });
    const built = new Set(blocks.structured.matches.filter((b: any) => b.status !== 'planned').map((b: any) => b.id.replace(/^block:/, '')));
    for (const id of ['marks', 'place-motions', 'palette', 'ribbons', 'engine-probe', 'street-network', 'thermal-comfort', 'view-analysis', 'sound', 'languages', 'guided-tour', 'attract-loop']) {
      assert.ok(built.has(id), `block ${id} should be found in the core source`);
    }
  });

  test('assembles a site through the tools', async () => {
    const created = await call(client, 'create_site', {
      dir: 'harbour', name: 'Harbour district', lon: 11.94, lat: 57.705, width_m: 1200, height_m: 720, timezone: 'Europe/Stockholm', title: 'Harbour 2040',
    });
    assert.equal(created.isError, false, created.text);
    const dir = join(work, 'harbour');
    assert.ok(existsSync(join(dir, 'site.json')) && existsSync(join(dir, 'README.md')) && existsSync(join(dir, 'requests')));
    assert.equal((await call(client, 'create_site', { dir: 'harbour', name: 'x', lon: 0, lat: 0, width_m: 1, height_m: 1, timezone: 'UTC' })).isError, true);

    // Bad settings are refused and nothing is written.
    const bad = await call(client, 'set_layer', { site: 'harbour', id: 'sunlight', settings: { mode: 'night', nope: 1 } });
    assert.equal(bad.isError, true);
    assert.match(bad.text, /no control 'nope'/);
    assert.equal(JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8')).layers.sunlight.settings, undefined);

    // A value is snapped like the host would, with a warning.
    const set = await call(client, 'set_layer', { site: 'harbour', id: 'sunlight', settings: { hour: 17.03, date: '2026-09-22' } });
    assert.equal(set.isError, false, set.text);
    const manifest = JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8'));
    // A new site starts with the base map in Base and the sunlight on the controller.
    assert.equal(manifest.format, 4);
    assert.deepEqual(Object.keys(manifest.layers), ['basemap', 'sunlight']);
    assert.deepEqual(manifest.base, [{ ref: 'basemap' }]);
    assert.deepEqual(manifest.top, [{ ref: 'sunlight' }]);
    // The hour is Sunlight's, kept on the data the layer draws (#1030).
    assert.deepEqual(manifest.layers.sunlight.draws, ['sunlight']);
    assert.equal(manifest.data.sunlight.analysis.settings.hour, 17.05);
    assert.equal(manifest.layers.sunlight.settings, undefined);

    // A second sunlight gets its own id; then it is moved and removed by that id.
    assert.equal((await call(client, 'add_layer', { site: 'harbour', use: 'sunlight', settings: { mode: 'day' }, position: 0 })).isError, false);
    const two = await call(client, 'get_site', { site: 'harbour' });
    assert.equal(two.data.library.length, 3);
    assert.deepEqual(two.data.scene.top.map((t: any) => t.ref), ['sunlight-2', 'sunlight']);
    assert.equal((await call(client, 'move_layer', { site: 'harbour', id: 'sunlight-2', to: 'top', position: 1 })).isError, false);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8')).top.map((t: any) => t.ref), ['sunlight', 'sunlight-2']);
    assert.equal((await call(client, 'add_layer', { site: 'harbour', use: 'trees', id: 'sunlight' })).isError, true, 'ids are unique');

    // A set: trees that show only with the sun study, and a label on the controller.
    assert.equal((await call(client, 'table_settings', { site: 'harbour', set: { labels: [{ name: 'Simulations', side: 'left' }] } })).isError, false);
    const made = await call(client, 'set_group', { site: 'harbour', id: 'sun-and-trees', group: { kind: 'set', members: [{ ref: 'sunlight' }] } });
    assert.equal(made.isError, false, made.text);
    const item = await call(client, 'add_layer', { site: 'harbour', use: 'trees', parent: 'sun-and-trees' });
    assert.equal(item.isError, false, item.text);
    assert.equal((await call(client, 'move_layer', { site: 'harbour', id: 'sun-and-trees', to: 'top', position: 0 })).isError, false);
    assert.equal((await call(client, 'remove_layer', { site: 'harbour', id: 'sunlight', from: 'top' })).isError, false);
    assert.equal((await call(client, 'set_layer', { site: 'harbour', id: 'sun-and-trees', labels: ['Simulations'] })).isError, false);
    assert.equal((await call(client, 'set_layer', { site: 'harbour', id: 'trees', labels: ['Simulations'] })).isError, true, 'labels belong to the controller list');
    let saved = JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8'));
    assert.deepEqual(saved.groups['sun-and-trees'], { kind: 'set', members: [{ ref: 'sunlight' }, { ref: 'trees' }] });
    assert.deepEqual(saved.top[0], { ref: 'sun-and-trees', labels: ['Simulations'] });
    assert.ok(!saved.top.some((t: any) => t.ref === 'sunlight'));

    // A slideshow: members exist, a slide's words are its member's card.
    const steps = { kind: 'slideshow' as const, settings: { advance: 'tap', loop: true }, members: [{ ref: 'sunlight' }, { ref: 'sunlight-2' }] };
    const show = await call(client, 'set_group', { site: 'harbour', id: 'tour', group: steps });
    assert.equal(show.isError, false, show.text);
    assert.equal((await call(client, 'set_group', { site: 'harbour', id: 'tour', group: { members: [{ ref: 'ghost' }] } })).isError, true);
    // Presenter notes are kept (#323).
    const noted = await call(client, 'set_layer', { site: 'harbour', id: 'sunlight', card: { name: 'Morning', notes: 'Ask who walks here at nine.' } });
    assert.equal(noted.isError, false, noted.text);
    assert.match(noted.text, /used in/);
    saved = JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8'));
    assert.equal(saved.layers.sunlight.card.notes, 'Ask who walks here at nine.');
    assert.ok(saved.top.some((t: any) => t.ref === 'tour'));
    assert.equal((await call(client, 'move_layer', { site: 'harbour', id: 'tour', to: 'tour', also: true })).isError, true, 'a group never holds itself');
    // Make separate: the slideshow's sunlight becomes its own layer; the set keeps the original.
    assert.equal((await call(client, 'copy_layer', { site: 'harbour', id: 'sunlight', copy: 'separate' })).isError, true, 'used twice: say which place');
    const apart = await call(client, 'copy_layer', { site: 'harbour', id: 'sunlight', copy: 'separate', from: 'tour' });
    assert.equal(apart.isError, false, apart.text);
    saved = JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8'));
    const own = saved.groups.tour.members[0].ref;
    assert.notEqual(own, 'sunlight');
    assert.deepEqual(saved.layers[own], saved.layers.sunlight);
    assert.ok(saved.groups['sun-and-trees'].members.some((m: any) => m.ref === 'sunlight'));
    // Duplicate: a deep copy of the slideshow, its slides copied too, just after it.
    const twin = await call(client, 'copy_layer', { site: 'harbour', id: 'tour', copy: 'duplicate' });
    assert.equal(twin.isError, false, twin.text);
    saved = JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8'));
    const at = saved.top.findIndex((t: any) => t.ref === 'tour');
    const copy = saved.top[at + 1].ref;
    assert.equal(saved.groups[copy].kind, 'slideshow');
    assert.ok(saved.groups[copy].members.every((m: any, i: number) => m.ref !== saved.groups.tour.members[i].ref));
    assert.match(saved.groups[copy].card?.name ?? copy, /copy|tour/);
    assert.equal((await call(client, 'remove_layer', { site: 'harbour', id: copy })).isError, false);
    // Put the slideshow's original sunlight back for the checks below.
    assert.equal((await call(client, 'move_layer', { site: 'harbour', id: 'sunlight', to: 'tour', position: 0, also: true })).isError, false);
    assert.equal((await call(client, 'remove_layer', { site: 'harbour', id: own })).isError, false);
    // A picture that is not in the site is refused (#321).
    const pic = await call(client, 'add_layer', { site: 'harbour', use: 'media', id: 'pic', settings: { file: 'data/media/missing.mp4' } });
    assert.equal(pic.isError, true, pic.text);
    assert.match(pic.text, /missing\.mp4 does not exist/);
    // A refusal never reads as a success.
    assert.doesNotMatch(pic.structured.summary, /Added/);
    assert.equal(pic.structured.error.code, 'would_invalidate');

    // Layers drawn by blocks: the data comes from the library.
    assert.equal((await call(client, 'table_settings', { site: 'harbour', set: { data: { aerial: { source: 'service', wms: { url: 'https://example.org/wms', layers: 'ortho' } } } } })).isError, false);
    const bright = await call(client, 'design_look', { site: 'harbour', id: 'bright', place: false, layer: { card: { name: 'Bright paths' }, draws: ['aerial'], look: [{ id: 'photo', block: 'raster', data: 'aerial' }] } });
    assert.equal(bright.isError, false, bright.text);
    // The legend is worked out from the looks and their data, as the editor does (#326).
    mkdirSync(join(dir, 'data', 'zones'), { recursive: true });
    const square = (x: number) => [[[x, 57.7], [x + 0.001, 57.7], [x + 0.001, 57.701], [x, 57.701], [x, 57.7]]];
    writeFileSync(join(dir, 'data', 'zones', 'use.geojson'), JSON.stringify({ type: 'FeatureCollection', features: ['homes', 'shops', 'park'].map((use, i) => ({ type: 'Feature', properties: { use }, geometry: { type: 'Polygon', coordinates: square(11.9 + i * 0.002) } })) }));
    assert.equal((await call(client, 'table_settings', { site: 'harbour', set: { data: { z: { source: 'file', path: 'data/zones/use.geojson' } } } })).isError, false);
    const zones = await call(client, 'save_blocks_layer', { site: 'harbour', id: 'zones', layer: { card: { name: 'Land use' }, draws: ['z'], look: [{ id: 'fill', block: 'fill', data: 'z', props: { color: { by: 'use', kind: 'category' } } }] } });
    assert.equal(zones.isError, false, zones.text);
    const legend = JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8')).layers.zones.legend;
    assert.deepEqual(legend.map((r: any) => r.label).sort(), ['homes', 'park', 'shops']);
    assert.match(zones.structured.summary, /legend has 3 rows \(/);
    // A look's "where" decides the rows: values it never draws are not listed (#1113).
    const some = await call(client, 'save_blocks_layer', { site: 'harbour', id: 'zones-some', layer: { card: { name: 'Homes and parks' }, draws: ['z'], look: [{ id: 'fill', block: 'fill', data: 'z', props: { color: { by: 'use', kind: 'category' }, where: ['in', ['get', 'use'], ['literal', ['homes', 'park']]] } }] } });
    assert.equal(some.isError, false, some.text);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8')).layers['zones-some'].legend.map((r: any) => r.label).sort(), ['homes', 'park']);
    assert.match(some.structured.summary, /legend has 2 rows \(homes, park\)|legend has 2 rows \(park, homes\)/);
    assert.equal((await call(client, 'remove_layer', { site: 'harbour', id: 'zones-some' })).isError, false);
    // A file nothing names is noted by the check, with its path (#1117).
    writeFileSync(join(dir, 'data', 'zones', 'earlier.geojson'), JSON.stringify({ type: 'FeatureCollection', features: [] }));
    const spare = await call(client, 'check_table', { site: 'harbour' });
    const note = spare.structured.issues.find((i: any) => i.level === 'note' && /not used by site\.json/.test(i.message));
    assert.match(note?.message ?? '', /data\/zones\/earlier\.geojson/);
    rmSync(join(dir, 'data', 'zones', 'earlier.geojson'));
    // The files tool sees the dataset, its category column and who uses it (#320).
    writeFileSync(join(dir, 'data', 'zones', 'spots.csv'), 'name,lon,lat,visitors\nPier,11.90,57.70,120\n"Old, dock",11.91,57.701,40\n');
    const files = await call(client, 'list_site_files', { site: 'harbour' });
    assert.equal(files.isError, false, files.text);
    const use = files.structured.files.find((f: any) => f.path === 'data/zones/use.geojson');
    assert.equal(use.features, 3);
    assert.deepEqual(use.geometry, ['Polygon']);
    assert.deepEqual(use.columns.find((c: any) => c.name === 'use').values, ['homes', 'park', 'shops']);
    assert.deepEqual(use.used_by, ['data.z']);
    const spots = files.structured.files.find((f: any) => f.path === 'data/zones/spots.csv');
    assert.equal(spots.points, true);
    assert.equal(spots.features, 2);
    assert.deepEqual(spots.columns.find((c: any) => c.name === 'visitors').range, [40, 120]);
    assert.deepEqual(spots.used_by, []);
    assert.equal((await call(client, 'save_blocks_layer', { site: 'harbour', id: 'broken', layer: { card: { name: 'x' }, draws: ['nope'], look: [{ id: 'a', block: 'lines', data: 'nope' }] } })).isError, true);
    const junk = await call(client, 'save_blocks_layer', { site: 'harbour', id: 'junk', layer: { card: { name: 'Junk' }, draws: ['aerial'], look: [{ id: 'a', block: 'extrude', data: 'aerial', props: { wobble: 3 } }] } });
    assert.equal(junk.isError, true, 'unknown blocks are refused (#321)');
    assert.equal(junk.structured.error.code, 'would_invalidate');
    assert.doesNotMatch(junk.structured.summary, /Saved/);
    assert.equal((await call(client, 'move_layer', { site: 'harbour', id: 'bright', to: 'top' })).isError, false);
    const listed = await call(client, 'list_layers', { site: 'harbour', include_roadmap: false });
    assert.ok(listed.data.available.some((l: any) => l.use === 'bright'), JSON.stringify(listed.data.available.map((l: any) => l.use)));

    // Removing a layer takes it out of every place, the slideshow too.
    assert.equal((await call(client, 'remove_layer', { site: 'harbour', id: 'sunlight-2' })).isError, false);
    saved = JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8'));
    assert.deepEqual(saved.groups.tour.members.map((s: any) => s.ref), ['sunlight']);
    assert.ok(!saved.layers['sunlight-2'] && !saved.top.some((t: any) => t.ref === 'sunlight-2'));

    // Settings: allowed keys merge; unknown keys point at a module request.
    assert.equal((await call(client, 'update_site', { site: 'harbour', set: { basemap: { background: '#101418' } } })).isError, false);
    const welcome = await call(client, 'update_site', { site: 'harbour', set: { welcome: { title: 'Hi' } } });
    assert.equal(welcome.isError, true);
    assert.match(welcome.text, /request_feature/);
    assert.equal(welcome.structured.error.code, "unknown_setting");
    const badLogo = await call(client, 'update_site', { site: 'harbour', set: { branding: { logo: '../logo.png' } } });
    assert.equal(badLogo.isError, true);

    const valid = await call(client, 'validate_site', { site: 'harbour' });
    assert.equal(valid.isError, false, valid.text);
    assert.ok(!valid.data.issues.some((i: any) => /check the layer's docs/.test(i.message)), 'no boilerplate data notes (#321)');

    // With the real CLI built (cargo build -p mrs-cli), the app's own check agrees.
    const exe = join(pkg, '..', '..', 'target', 'debug', process.platform === 'win32' ? 'mrstudio.exe' : 'mrstudio');
    if (existsSync(exe)) {
      const withCli = await call(client, 'validate_site', { site: 'harbour' });
      assert.equal(withCli.data.cli.ran, true);
      assert.equal(withCli.data.cli.ok, true, withCli.data.cli.output);
    }

    // Hand edits are caught.
    const broken = JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8'));
    broken.extra = true;
    broken.layers.ghost = { package: 'no-such-layer' };
    writeFileSync(join(dir, 'site.json'), JSON.stringify(broken));
    const invalid = await call(client, 'validate_site', { site: 'harbour' });
    assert.equal(invalid.isError, true);
    if (invalid.data.cli.ran) assert.equal(invalid.data.cli.ok, false, 'mrstudio validate refuses the unknown key too');
    assert.ok(invalid.data.issues.some((i: any) => i.path === 'extra'));
    assert.ok(invalid.data.issues.some((i: any) => i.path === 'layers.ghost.package'), JSON.stringify(invalid.data.issues));
  });

  test('works from the embedded snapshot outside a core checkout', async () => {
    const copy = join(work, 'mrstudio-mcp.mjs');
    copyFileSync(bundle, copy);
    const standalone = await connect(copy, work);
    try {
      const overview = await call(standalone, 'overview');
      assert.equal(overview.data.core.source, 'snapshot');
      assert.ok(overview.data.layers.some((l: string) => l.startsWith('sunlight')));
    } finally {
      await standalone.close();
    }
  });
});

describe('development requests against a stand-in GitHub (#328)', () => {
  let work: string;
  let api: Server;
  let base: string;
  const created: any[] = [];
  const existing = [
    { number: 401, title: 'Voting on sketch marks from phones', state: 'open', html_url: 'https://github.com/example/not-a-repo/issues/401', body: 'People want to vote on each other\'s sketch marks.', labels: [{ name: 'phones' }] },
    { number: 402, title: 'Sketch layer polish', state: 'closed', html_url: 'https://github.com/example/not-a-repo/issues/402', body: 'Colours of marks.', labels: [] },
    { number: 403, title: 'Voting PR', state: 'open', html_url: 'https://github.com/example/not-a-repo/pull/403', body: '', labels: [], pull_request: {} },
  ];

  before(async () => {
    work = mkdtempSync(join(tmpdir(), 'mrstudio-dev-'));
    api = createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const json = (status: number, body: unknown) => {
          res.writeHead(status, { 'content-type': 'application/json' });
          res.end(JSON.stringify(body));
        };
        if (req.method === 'GET' && req.url?.startsWith('/search/issues')) {
          assert.match(decodeURIComponent(req.url), /repo:example\/not-a-repo is:issue/);
          return json(200, { items: existing });
        }
        if (req.method === 'POST' && req.url === '/repos/example/not-a-repo/issues') {
          if (req.headers.authorization === 'Bearer forbidden') return json(403, { message: 'Resource not accessible by integration' });
          const body = JSON.parse(raw);
          created.push(body);
          return json(201, { number: 500 + created.length, html_url: `https://github.com/example/not-a-repo/issues/${500 + created.length}`, title: body.title });
        }
        json(404, { message: 'Not Found' });
      });
    });
    await new Promise<void>((done) => api.listen(0, '127.0.0.1', () => done()));
    base = `http://127.0.0.1:${(api.address() as { port: number }).port}`;
  });
  after(() => {
    api.close();
    rmSync(work, { recursive: true, force: true });
  });

  const request = (title: string) => ({
    kind: 'layer-change',
    title,
    context: 'Residents at an open evening sketch ideas for the harbour.',
    user_story: 'As a resident, I want to support other people\'s ideas, so that the group sees what matters most.',
    proposal: 'A vote on each sketch mark from the phone; the table grows the mark with its votes.',
    experience: { table: 'Marks grow with votes', controller: 'The most supported ideas', phone: 'A heart on each mark' },
    acceptance: ['A phone can vote once per mark', 'The controller lists the top five marks'],
    related_capabilities: ['layer:sketch'],
    site: 'harbour',
  });

  test('finds an existing issue, refuses a duplicate, sends a batch, and reports only what GitHub returned', async () => {
    const client = await connect(bundle, work, ['--project', work], { MRSTUDIO_GITHUB_API: base, GITHUB_TOKEN: 'test-token' });
    try {
      assert.equal((await call(client, 'create_site', { dir: 'harbour', name: 'Harbour', lon: 11.94, lat: 57.7, width_m: 800, height_m: 500, timezone: 'Europe/Stockholm' })).isError, false);

      const found = await call(client, 'find_related_issues', { title: 'Voting on sketch marks from phones' });
      assert.equal(found.isError, false, found.text);
      assert.deepEqual(found.structured.likely_duplicates, [401]);
      assert.ok(!found.structured.issues.some((i: any) => i.number === 403), 'pull requests are not issues');
      assert.ok(found.structured.capabilities.some((c: any) => c.id === 'layer:sketch'));

      const dup = await call(client, 'draft_development_request', request('Vote on sketch marks from phones'));
      assert.equal(dup.isError, false, dup.text);
      assert.match(dup.text, /#401/);
      assert.deepEqual(dup.structured.labels, ['development-request', 'layer-enhancement', 'needs-triage']);
      for (const heading of ['Context', 'User story', 'Proposed functionality', 'Experience across the table, controller and phones', 'Acceptance criteria', 'Current limitations']) assert.match(dup.structured.body, new RegExp(`### ${heading}`));

      const other = await call(client, 'draft_development_request', { ...request('Export the group\'s ideas as a PDF report'), kind: 'data-integration', context: 'After the evening the planners want the ideas.' });
      assert.deepEqual(other.structured.likely_duplicates, []);

      // One yes for both: the duplicate is held back, the other is sent.
      const batch = await call(client, 'submit_development_request', { paths: [dup.structured.path, other.structured.path] });
      assert.equal(batch.isError, false, batch.text);
      assert.deepEqual(batch.structured.submitted.map((s: any) => s.number), [501]);
      assert.equal(batch.structured.results[0].error.code, 'possible_duplicate');
      assert.equal(batch.structured.results[0].duplicates[0].number, 401);
      assert.equal(created.length, 1);
      assert.deepEqual(created[0].labels, ['development-request', 'data-integration', 'needs-triage']);
      assert.match(readFileSync(other.structured.path, 'utf8'), /status: submitted\nissue: https:\/\/github.com\/example\/not-a-repo\/issues\/501/);

      // The person says it differs from #401: it is sent, and a second send is refused.
      const confirmed = await call(client, 'submit_development_request', { paths: [dup.structured.path], not_duplicate_of: [401] });
      assert.deepEqual(confirmed.structured.submitted, [{ number: 502, url: 'https://github.com/example/not-a-repo/issues/502', title: 'Vote on sketch marks from phones' }]);
      const again = await call(client, 'submit_development_request', { paths: [dup.structured.path], not_duplicate_of: [401] });
      assert.equal(again.isError, true);
      assert.equal(again.structured.error.code, 'already_submitted');
    } finally {
      await client.close();
    }
  });

  test('a refused or missing sign-in sends nothing and hands back the link', async () => {
    const forbidden = await connect(bundle, work, ['--project', work], { MRSTUDIO_GITHUB_API: base, GITHUB_TOKEN: 'forbidden' });
    try {
      const draft = await call(forbidden, 'draft_development_request', { ...request('Sound of the harbour at dawn'), kind: 'new-layer' });
      const sent = await call(forbidden, 'submit_development_request', { paths: [draft.structured.path] });
      assert.equal(sent.isError, true);
      assert.equal(sent.structured.error.code, 'github_forbidden');
      assert.match(sent.structured.results[0].issue_link, /^https:\/\/github\.com\/example\/not-a-repo\/issues\/new\?/);
      assert.doesNotMatch(sent.text, /#5\d\d/);
      assert.match(readFileSync(draft.structured.path, 'utf8'), /status: draft/);
    } finally {
      await forbidden.close();
    }
    const signedOut = await connect(bundle, work, ['--project', work], { MRSTUDIO_GITHUB_API: base });
    try {
      const draft = await call(signedOut, 'draft_development_request', { ...request('Night lighting walk'), kind: 'new-layer' });
      const sent = await call(signedOut, 'submit_development_request', { paths: [draft.structured.path] });
      assert.equal(sent.structured.error.code, 'github_not_signed_in');
      const bad = await call(signedOut, 'draft_development_request', { ...request('x'), kind: 'wish' });
      assert.equal(bad.structured.error.code, 'invalid_params');
    } finally {
      await signedOut.close();
    }
  });
});

describe('bringing data in through the mrstudio command line (#320)', () => {
  const root = resolve(pkg, '..', '..');
  const exe = join(root, 'target', process.env.MRSTUDIO_CLI_PROFILE ?? 'debug', process.platform === 'win32' ? 'mrstudio.exe' : 'mrstudio');
  const kit = join(root, 'samples', 'kit');

  test('checks, then writes, buildings, a picture and a sound; refuses a broken file', { skip: existsSync(exe) ? false : 'build mrs-cli first (cargo build -p mrs-cli)' }, async () => {
    const work = mkdtempSync(join(tmpdir(), 'mrstudio-data-'));
    const client = await connect(bundle, work, ['--project', work], { MRSTUDIO_CLI: exe, MRS_OVERPASS_URL: 'http://127.0.0.1:9' });
    try {
      assert.equal((await call(client, 'create_site', { dir: 'kit', name: 'Kit', lon: 11.97, lat: 57.7, width_m: 1000, height_m: 600, timezone: 'Europe/Stockholm' })).isError, false);
      const dry = await call(client, 'import_data', { site: 'kit', target: 'buildings', file: join(kit, 'buildings.geojson') });
      assert.equal(dry.isError, false, dry.text);
      assert.equal(dry.structured.written, false);
      assert.ok(dry.structured.report.count > 0);
      assert.equal(dry.structured.report.preview, undefined, 'the preview is left out');
      // The columns come back before anything is written, for clients with no file reader (#862).
      assert.deepEqual(dry.structured.report.columns.find((c: any) => c.name === 'kind')?.values, ['housing', 'offices', 'public', 'shops']);
      assert.equal(existsSync(join(work, 'kit', 'data', 'buildings.geojson')), false);
      const wrote = await call(client, 'import_data', { site: 'kit', target: 'buildings', file: join(kit, 'buildings.geojson'), write: true });
      assert.equal(wrote.isError, false, wrote.text);
      assert.match(wrote.text, /in the library/);
      const site = JSON.parse(readFileSync(join(work, 'kit', 'site.json'), 'utf8'));
      assert.equal(site.data.buildings?.known, 'buildings', 'known buildings are in the library');
      assert.ok(existsSync(join(work, 'kit', site.data.buildings.path)));
      const files = await call(client, 'list_site_files', { site: 'kit' });
      assert.ok(files.structured.files.some((f: any) => f.path === site.data.buildings.path));
      const picture = await call(client, 'add_media', { site: 'kit', file: join(kit, 'overlay.png') });
      assert.equal(picture.isError, false, picture.text);
      assert.ok(existsSync(join(work, 'kit', picture.structured.path)));
      const notSound = await call(client, 'add_sound', { site: 'kit', file: join(kit, 'overlay.png') });
      assert.equal(notSound.isError, true);
      const swapped = await call(client, 'import_data', { site: 'kit', target: 'buildings', file: join(kit, 'broken', 'buildings-lat-lon-swapped.geojson') });
      assert.equal(swapped.structured.error.code, 'import_refused');
      assert.ok(swapped.structured.error.next.some((n: string) => /swap: true/.test(n)), swapped.text);
      const missing = await call(client, 'import_data', { site: 'kit', target: 'buildings' });
      assert.equal(missing.structured.error.code, 'invalid_params');
      const offline = await call(client, 'import_data', { site: 'kit', target: 'trees', source: 'osm' });
      assert.equal(offline.isError, true, offline.text);
    } finally {
      await client.close();
      rmSync(work, { recursive: true, force: true });
    }
  });
});

describe('for layer developers (#284)', () => {
  const root = resolve(pkg, '..', '..');
  const template = join(root, 'crates', 'mrs-cli', 'templates', 'layer');
  /** A site with the CLI's layer template filled in, as `mrstudio layer new` writes it. */
  const siteWithLayer = (id: string) => {
    const site = mkdtempSync(join(tmpdir(), 'mrstudio-layer-'));
    writeFileSync(join(site, 'site.json'), JSON.stringify({ format: 4, id: 's', name: 'S', origin: { lon: 11.97, lat: 57.7 }, extent: { width_m: 1000, height_m: 600 }, scene: {}, layers: {} }));
    for (const f of ['layer.json', 'src/index.ts', 'locales/sv.json']) {
      const to = join(site, 'layers', id, f);
      mkdirSync(dirname(to), { recursive: true });
      writeFileSync(to, readFileSync(join(template, f), 'utf8').replaceAll('__ID__', id).replaceAll('__NAME__', 'Rings'));
    }
    return site;
  };

  test('the template follows the layer rules, and breaking them is caught', async () => {
    const { checkLayerPackage } = await import('../src/devlayer.ts');
    const site = siteWithLayer('rings');
    const dir = join(site, 'layers', 'rings');
    try {
      const clean = checkLayerPackage(dir, { manifest: JSON.parse(readFileSync(join(site, 'site.json'), 'utf8')), kernels: ['sun'] });
      assert.deepEqual(clean.issues.filter((i) => i.level === 'error'), []);
      assert.ok(clean.issues.some((i) => i.rule === 'build'), 'not built yet');
      const manifest = JSON.parse(readFileSync(join(dir, 'layer.json'), 'utf8'));
      manifest.api = 99;
      manifest.controls.push({ id: 'speed', type: 'range', label: 'Speed', min: 0, max: 1 });
      manifest.panels.push({ id: 'big', widget: 'custom', size: 'chip', title: 'Lots', props: { reads: 4 } });
      manifest.requires = { data: ['flows'], services: ['ecom'], kernels: ['weather'] };
      writeFileSync(join(dir, 'layer.json'), JSON.stringify(manifest));
      writeFileSync(join(dir, 'src', 'index.ts'), `${readFileSync(join(dir, 'src', 'index.ts'), 'utf8')}\nconst home = [11.9702, 57.7064];\nconst ws = new WebSocket('ws://localhost:4170/ws');\nimport { x } from '../../../packages/runtime/src/main.ts';\n`);
      const rules = new Set(checkLayerPackage(dir, { manifest: {}, kernels: ['sun'] }).issues.filter((i) => i.level === 'error').map((i) => i.rule));
      for (const rule of ['api', 'translations', 'density', 'requires', 'no-site-coordinates', 'no-direct-messaging', 'sdk-only']) assert.ok(rules.has(rule), `missing ${rule}`);
      // A stage made of panels (#357) passes the same rules, and its control and map panels must name real ones.
      manifest.api = 1;
      manifest.stage = { panels: [{ id: 'pick', widget: 'map', size: 'block', title: 'Rings so far', props: { tool: 'nope' } }, { id: 'c', widget: 'control', size: 'wide', props: { control: 'nothing' } }, { id: 'g', widget: 'grid-link', size: 'tile' }] };
      writeFileSync(join(dir, 'layer.json'), JSON.stringify(manifest));
      const stage = checkLayerPackage(dir, { manifest: {}, kernels: ['sun'] }).issues.filter((i) => /stage/.test(i.message));
      assert.ok(stage.some((i) => /tool 'nope'/.test(i.message)), JSON.stringify(stage));
      assert.ok(stage.some((i) => /control 'nothing'/.test(i.message)));
      assert.ok(stage.some((i) => i.rule === 'widgets' && /grid-link/.test(i.message)));
    } finally {
      rmSync(site, { recursive: true, force: true });
    }
  });

  test('sdk_reference, check_layer, preview_layer and add_service over stdio', async () => {
    const site = siteWithLayer('rings');
    const client = await connect(bundle, site, ['--project', site]);
    try {
      const one = await call(client, 'sdk_reference', { name: 'defineLayer' });
      assert.equal(one.isError, false, one.text);
      assert.match(one.structured.export.signature, /defineLayer/);
      const publish = await call(client, 'sdk_reference', { query: 'ctx.publish' });
      assert.ok(publish.structured.exports.some((e: any) => /Context/.test(e.name)), publish.text);
      assert.equal((await call(client, 'sdk_reference', { name: 'teleport' })).structured.error.code, 'not_found');
      const checked = await call(client, 'check_layer', { site: '.', id: 'rings' });
      assert.equal(checked.isError, false, checked.text);
      assert.equal(checked.structured.ok_to_build, true);
      assert.equal(checked.structured.used_by_scene, false);
      const preview = await call(client, 'preview_layer', { site: '.', id: 'rings' });
      assert.match(preview.text, /build_layer/);
      assert.match(preview.text, /edit_layer/);
      const both = await call(client, 'add_service', { site: '.', id: 'ecom', url: 'https://ecom.example.org', cwd: 'services/ecom', command: ['x'] });
      assert.equal(both.structured.error.code, 'invalid_params');
      const added = await call(client, 'add_service', { site: '.', id: 'ecom', cwd: 'services/ecom', command: ['{python}', '-m', 'uvicorn', 'app:app', '--port', '{port}'], venv: '.venv', requirements: 'requirements.txt' });
      assert.equal(added.isError, false, added.text);
      const saved = JSON.parse(readFileSync(join(site, 'site.json'), 'utf8'));
      assert.deepEqual(saved.services[0].run.command.at(-1), '{port}');
      assert.ok(added.structured.issues.some((i: any) => /does not exist/.test(i.message)));
      // A data feed (#820, #822): the sample's fields are read and the mapping guessed and saved.
      writeFileSync(join(site, 'answer.json'), JSON.stringify({ events: [
        { id: 1, title: { rendered: 'Julkonsert' }, information: { place: 'Konserthuset', dates: [{ start: '2026-12-05 19:00', end: '2026-12-05 21:00' }], contact: { location: { lat: 57.6967, lng: 11.9792 } } }, featured_image: { url: 'x.jpg' } },
      ] }));
      const feed = await call(client, 'add_feed', { site: '.', name: 'events', source: 'goteborg-co', path: '/v1/events?lang=en', sample: 'answer.json' });
      assert.equal(feed.isError, false, feed.text);
      assert.equal(feed.structured.mapping.title, 'title.rendered');
      assert.equal(feed.structured.preview[0].place, 'Konserthuset');
      assert.ok(!feed.structured.fields.some((f: string) => /image/.test(f)), 'pictures are never offered');
      const kept = JSON.parse(readFileSync(join(site, 'site.json'), 'utf8')).data.events.feed;
      assert.deepEqual([kept.source, kept.list, kept.mapping.dates], ['goteborg-co', 'events', 'information.dates']);
      assert.equal((await call(client, 'add_feed', { site: '.', name: 'events', source: 'goteborg-co', mapping: { when: 'x' } })).structured.error.code, 'invalid_params');
      // Items that only name a place are listed until the person gives its position (#825).
      writeFileSync(join(site, 'named.json'), JSON.stringify([{ id: 'm', title: 'Match', start: '2026-12-05T15:00:00+01:00', venue: 'Ullevi' }]));
      const named = { site: '.', name: 'matches', source: 'goteborg-co', sample: 'named.json', mapping: { id: 'id', title: 'title', start: 'start', place: 'venue' } };
      const unplaced = await call(client, 'add_feed', named);
      assert.deepEqual(unplaced.structured.unknown_places, [{ place: 'Ullevi', count: 1 }]);
      const placed = await call(client, 'add_feed', { ...named, venues: [{ name: 'Ullevi', lon: 11.9866, lat: 57.7058 }] });
      assert.deepEqual(placed.structured.unknown_places, []);
      assert.match(readFileSync(join(site, 'data', 'matches-venues.csv'), 'utf8'), /^Ullevi,,11\.986600,57\.705800$/m);
      assert.equal(JSON.parse(readFileSync(join(site, 'site.json'), 'utf8')).data.matches.feed.venues, 'data/matches-venues.csv');
      // A category map (#826).
      const grouped = await call(client, 'add_feed', { ...named, mapping: { ...named.mapping, category: 'title' }, groups: [{ name: 'Sport', colour: '@cat2', match: ['Match'] }], credit: 'Source: Malmö stad', licence: 'CC0' });
      assert.deepEqual(grouped.structured.categories, [{ category: 'Match', count: 1 }]);
      assert.equal(JSON.parse(readFileSync(join(site, 'site.json'), 'utf8')).data.matches.feed.groups[0].colour, '@cat2');
      assert.equal(JSON.parse(readFileSync(join(site, 'site.json'), 'utf8')).data.matches.feed.credit, 'Source: Malmö stad');
      // The Göteborg & Co preset (#833): one call, then its Events layer.
      const ready = await call(client, 'add_feed', { site: '.', name: 'goteborg-events', preset: 'goteborg-co', sample: 'answer.json' });
      assert.equal(ready.isError, false, ready.text);
      const gbg = JSON.parse(readFileSync(join(site, 'site.json'), 'utf8')).data['goteborg-events'].feed;
      assert.deepEqual([gbg.source, gbg.preset, gbg.credit, gbg.pages.size_param], ['goteborg-co', 'goteborg-co', 'Source: goteborg.com/Göteborg & Co', 'per_page']);
      assert.ok(gbg.groups.some((g: any) => g.name === 'Christmas' && g.season === '11-15/01-06'));
      const recipe = ready.structured.layer_recipe;
      assert.deepEqual(recipe.draws, ['goteborg-events']);
      assert.equal(recipe.motion.find((m: any) => m.block === 'place').props.effects['Music & stage'], 'light-cones');
      const layer = await call(client, 'design_look', { site: '.', id: 'events', layer: recipe });
      assert.equal(layer.isError, false, layer.text);
    } finally {
      await client.close();
      rmSync(site, { recursive: true, force: true });
    }
  });

  test('create_layer and build_layer through the command line', { skip: existsSync(join(root, 'target', 'debug', process.platform === 'win32' ? 'mrstudio.exe' : 'mrstudio')) ? false : 'build mrs-cli first' }, async () => {
    const site = siteWithLayer('rings');
    const client = await connect(bundle, site, ['--project', site], { MRSTUDIO_CLI: join(root, 'target', 'debug', process.platform === 'win32' ? 'mrstudio.exe' : 'mrstudio') });
    try {
      const made = await call(client, 'create_layer', { site: '.', id: 'energy-flows', name: 'Energy flows' });
      assert.equal(made.isError, false, made.text);
      assert.ok(made.structured.files.includes('src/index.ts'));
      assert.equal(made.structured.use, './layers/energy-flows');
      assert.equal((await call(client, 'create_layer', { site: '.', id: 'energy-flows' })).isError, true, 'it exists already');
      assert.equal((await call(client, 'check_layer', { site: '.', id: 'energy-flows' })).structured.ok_to_build, true);
      // Plain JavaScript (#680): index.js, nothing to build, and only files beside it imported.
      const plain = await call(client, 'create_layer', { site: '.', id: 'plain-rings', plain: true });
      assert.equal(plain.isError, false, plain.text);
      assert.ok(plain.structured.files.includes('index.js') && !plain.structured.files.includes('build.mjs'));
      const checked = await call(client, 'check_layer', { site: '.', id: 'plain-rings' });
      assert.equal(checked.structured.ok_to_build, true, JSON.stringify(checked.structured.issues));
      assert.ok(!checked.structured.issues.some((i: { rule: string }) => i.rule === 'build'), 'nothing to build');
      const code = join(site, 'layers', 'plain-rings', 'index.js');
      writeFileSync(code, `import { withAlpha } from '@mrstudio/sdk';\n${readFileSync(code, 'utf8')}`);
      const bare = await call(client, 'check_layer', { site: '.', id: 'plain-rings' });
      assert.ok(bare.structured.issues.some((i: { rule: string }) => i.rule === 'plain-imports'));
    } finally {
      await client.close();
      rmSync(site, { recursive: true, force: true });
    }
  });
});

describe('two writers of site.json (#515)', () => {
  test('a write replaces the file in one step, and never undoes a change the app saved meanwhile', async () => {
    const { readSite, writeSite } = await import('../src/site.ts');
    const dir = mkdtempSync(join(tmpdir(), 'mrs-writers-'));
    try {
      writeFileSync(join(dir, 'site.json'), '{"name":"Then","layers":[]}\n');
      const site = readSite(dir);
      site.name = 'From the assistant';
      writeSite(dir, site, 'Renamed');
      assert.equal(JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8')).name, 'From the assistant');
      assert.deepEqual(readdirSync(dir).filter((f) => f.endsWith('.tmp')), [], 'nothing is left beside it');
      // Its own write is what it now knows, so a second change goes through.
      site.name = 'Again';
      writeSite(dir, site);
      // The app saves between the read and the write: the write is refused, the app's change stays.
      const read = readSite(dir);
      writeFileSync(join(dir, 'site.json'), '{"name":"From the app","layers":[]}\n');
      read.name = 'Too late';
      assert.throws(() => writeSite(dir, read), /changed by MR Studio or someone else/);
      assert.equal(JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8')).name, 'From the app');
      // Read again, and the change can be made.
      const fresh = readSite(dir);
      fresh.name = 'In time';
      writeSite(dir, fresh);
      assert.equal(JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8')).name, 'In time');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('saved versions (#395)', () => {
  test('lists the app\'s kept versions and puts one back with a note for the history', async () => {
    const { listVersions, restoreVersion } = await import('../src/site.ts');
    const dir = mkdtempSync(join(tmpdir(), 'mrs-versions-'));
    try {
      writeFileSync(join(dir, 'site.json'), '{"name":"Now","layers":[]}\n');
      assert.deepEqual(listVersions(dir), []);
      mkdirSync(join(dir, '.mrstudio', 'history'), { recursive: true });
      const keep = (rev: number, name: string, summary: string) =>
        writeFileSync(join(dir, '.mrstudio', 'history', `r${String(rev).padStart(8, '0')}.json`), JSON.stringify({ revision: { rev, at: 1700000000 + rev, by: 'editor', summary, keys: ['name'] }, text: `{"name":"${name}","layers":[]}\n` }));
      keep(1, 'Then', 'Opened');
      keep(2, 'Now', 'Renamed to Now');
      assert.deepEqual(listVersions(dir).map((v) => v.rev), [2, 1]);
      restoreVersion(dir, 1);
      assert.equal(JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8')).name, 'Then');
      assert.equal(JSON.parse(readFileSync(join(dir, '.mrstudio', 'next-change.json'), 'utf8')).summary, 'Went back to: Opened');
      assert.throws(() => restoreVersion(dir, 9), /not kept/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('AutoSave off in the editor (#931)', () => {
  test('a change says it waits for Save, and nothing is said with AutoSave on', async () => {
    const { autosaveNote, autosaveOff } = await import('../src/site.ts');
    const dir = mkdtempSync(join(tmpdir(), 'mrs-autosave-'));
    try {
      writeFileSync(join(dir, 'site.json'), '{"name":"Now","layers":[]}\n');
      assert.equal(autosaveOff(dir), false);
      assert.equal(autosaveNote(dir), '');
      mkdirSync(join(dir, '.mrstudio'), { recursive: true });
      writeFileSync(join(dir, '.mrstudio', 'autosave.json'), '{"at":1700000000,"texts":{},"data":[]}\n');
      assert.equal(autosaveOff(dir), true);
      assert.match(autosaveNote(dir), /Not saved until someone presses Save/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('suggesting features that fit an idea (#477)', () => {
  let work: string;
  let client: Client;
  before(async () => {
    work = mkdtempSync(join(tmpdir(), 'mrstudio-suggest-'));
    client = await connect(bundle, work, ['--project', work]);
  });
  after(async () => {
    await client?.close();
    rmSync(work, { recursive: true, force: true });
  });

  test('suggests from the idea and the table, explains each, and gives the call that switches it on', async () => {
    // A wide area on a squarer table: the model leaves bands of the projection free.
    const created = await call(client, 'create_site', { dir: 'tram', name: 'Tram line', lon: 11.97, lat: 57.70, width_m: 1600, height_m: 600, timezone: 'Europe/Stockholm', table_width_cm: 120 });
    assert.equal(created.isError, false, created.text);
    const site = JSON.parse(readFileSync(join(work, 'tram', 'site.json'), 'utf8'));
    site.table.height_cm = 80;
    writeFileSync(join(work, 'tram', 'site.json'), JSON.stringify(site, null, 2));
    // A big step carries one quiet hint.
    assert.ok(created.structured.you_might_also_like?.reason, created.text);

    const s = await call(client, 'suggest_features', { goal: 'an exhibition for residents about the new tram line, with a guide', site: 'tram' });
    assert.equal(s.isError, false, s.text);
    const ids = s.structured.suggestions.map((x: any) => x.id);
    assert.ok(ids.length >= 3 && ids.length <= 5, ids.join(', '));
    assert.ok(ids.includes('site:languages'), ids.join(', '));
    assert.ok(!ids.includes('layer:sunlight'), 'a layer already on is not suggested');
    for (const x of s.structured.suggestions) {
      assert.ok(x.reason.length > 10, `${x.id} has a reason`);
      assert.ok('tool' in x.enable || 'how' in x.enable, `${x.id} says how to switch it on`);
      if (x.enable.tool) assert.equal(x.enable.arguments.site, 'tram', 'the call names the site');
    }
    // Ambient glow is built (#476): never offered as coming, and a call that switches it on when it fits.
    assert.ok(!s.structured.coming.some((x: any) => x.id === 'feature:ambient-glow'), JSON.stringify(s.structured.coming));
    const look = await call(client, 'suggest_features', { goal: 'a beautiful lobby table that frames the model', site: 'tram' });
    const glow = look.structured.suggestions.find((x: any) => x.id === 'feature:ambient-glow');
    assert.ok(glow && /free/.test(glow.reason) && glow.enable.arguments.set.table.glow.on === true, look.text);

    // Without words, the table alone gives the reasons, and layers that fit for the same reason show once.
    const quiet = await call(client, 'suggest_features', { site: 'tram' });
    const layerReasons = quiet.structured.suggestions.filter((x: any) => x.id.startsWith('layer:')).map((x: any) => x.reason.split(' ').slice(0, 3).join(' '));
    assert.equal(new Set(layerReasons).size, layerReasons.length, quiet.text);
    assert.ok(quiet.structured.suggestions.some((x: any) => x.id === 'site:ribbons' && /free/.test(x.reason)), quiet.text);

    // Once languages are on, they are not suggested again.
    await call(client, 'update_site', { site: 'tram', set: { branding: { languages: ['en', 'sv'] } } });
    const again = await call(client, 'suggest_features', { goal: 'residents and visitors', site: 'tram' });
    assert.ok(!again.structured.suggestions.some((x: any) => x.id === 'site:languages'));

    // Hints after big steps never repeat one already given.
    const seen = new Set<string>(s.structured.suggestions.map((x: any) => x.id));
    for (const use of ['trees', 'cars', 'wind']) {
      const r = await call(client, 'add_layer', { site: 'tram', use });
      assert.equal(r.isError, false, r.text);
      const h = r.structured.you_might_also_like;
      if (!h) continue;
      assert.ok(!seen.has(h.id), `hint ${h.id} repeated`);
      seen.add(h.id);
      assert.match(r.text, /You might also like/);
    }

    assert.equal((await call(client, 'suggest_features', {})).isError, true);
  });
});

test('a layer.json-only layer with a map stage passes check_layer, and the map stage rules hold (#374)', async () => {
  const { checkLayerPackage } = await import('../src/devlayer.ts');
  const dir = join(pkg, '..', '..', 'samples', 'map-stage-example', 'layers', 'building-uses');
  const site = { manifest: { scene: { cell_m: 1 }, data: { buildings: { source: 'file' as const, path: 'data/buildings.geojson', known: 'buildings' as const } }, layers: {} }, kernels: [] };
  const ok = checkLayerPackage(dir, site);
  assert.deepEqual(ok.issues.filter((i) => i.rule === 'code' || i.rule === 'build' || i.rule === 'stage'), [], JSON.stringify(ok.issues));
  const work = mkdtempSync(join(tmpdir(), 'mrstudio-stage-'));
  const m = JSON.parse(readFileSync(join(dir, 'layer.json'), 'utf8'));
  m.stage.panels = Array.from({ length: 5 }, (_, i) => ({ id: `p${i}`, widget: 'stat', size: i ? 'tile' : 'wide', title: `P${i}` }));
  writeFileSync(join(work, 'layer.json'), JSON.stringify(m));
  const bad = checkLayerPackage(work, site).issues.filter((i) => i.rule === 'stage').map((i) => i.message).join(' ');
  assert.match(bad, /at most 4 panels/);
  assert.match(bad, /must be chip or tile/);
  rmSync(work, { recursive: true, force: true });
});

test('a web map setting takes a built-in map id, or your own service, and names the ids otherwise (#1097)', () => {
  const control = { id: 'map', type: 'text', webMaps: ['wms'] } as unknown as Parameters<typeof checkControlValue>[0];
  assert.equal(checkControlValue(control, 'sgu-soil').ok, true);
  assert.equal(checkControlValue(control, '').ok, true);
  assert.equal(checkControlValue(control, 'custom').ok, true);
  const wrong = checkControlValue(control, 'soil');
  assert.equal(wrong.ok, false);
  assert.match(wrong.message ?? '', /sgu-soil/);
  assert.doesNotMatch(wrong.message ?? '', /data$/, 'WFS entries are not offered for a WMS map');
});

// The MCP asks the app's own rules (`mrstudio check`) before it writes, so what it saves is what the app opens (#1118).
describe("the app's own rules decide (#1118)", () => {
  const appCli = resolve(pkg, '..', '..', 'target', 'debug', process.platform === 'win32' ? 'mrstudio.exe' : 'mrstudio');
  let work: string;
  before(() => {
    assert.ok(existsSync(bundle), 'run the build first');
    work = mkdtempSync(join(tmpdir(), 'mrstudio-rules-'));
  });
  after(() => rmSync(work, { recursive: true, force: true }));

  test('a sunlight step with a time writes that time on the data, and building twice adds nothing', async () => {
    // The real app's rules when it is built here (cargo build -p mrs-cli); otherwise this server's own.
    const client = await connect(bundle, work, ['--project', work], existsSync(appCli) ? { MRSTUDIO_CLI: appCli } : {});
    try {
      const made = await call(client, 'start_table', { dir: 'sun-1118', name: 'Sun', lat: 57.49, lon: 12.07, width_m: 600, height_m: 400, timezone: 'Europe/Stockholm' });
      assert.equal(made.isError, false, made.text);
      const plan = { title: 'Sun', goal: 'Shadows in winter', steps: [{ title: 'Winter noon', use: 'sunlight', params: { date: '2026-12-21', hour: 12 } }, { title: 'Ideas', use: 'sketch' }] };
      const b = await call(client, 'plan_experience', { site: 'sun-1118', build: true, ...plan });
      assert.equal(b.isError, false, b.text);
      const site = JSON.parse(readFileSync(join(work, 'sun-1118', 'site.json'), 'utf8'));
      // The table's own sun study keeps its time; the step's layer draws data of its own.
      const sun = Object.values(site.layers).filter((l: any) => l.package === 'sunlight') as any[];
      for (const l of sun) assert.ok(l.settings?.date === undefined && l.settings?.hour === undefined, 'the date and hour belong to the data');
      const step = sun.filter((l) => (l.draws ?? []).some((d: string) => site.data[d]?.analysis?.settings?.date === '2026-12-21'));
      assert.equal(step.length, 1, JSON.stringify(site.layers));
      assert.deepEqual(site.data[step[0].draws.at(-1)].analysis.settings, { date: '2026-12-21', hour: 12 });
      const again = await call(client, 'plan_experience', { site: 'sun-1118', build: true, ...plan });
      assert.deepEqual(again.structured.built, []);
      const check = await call(client, 'check_table', { site: 'sun-1118' });
      assert.equal(check.isError, false, check.text);
    } finally {
      await client.close();
    }
  });

  test('when the app would refuse a change, nothing is written', { skip: process.platform === 'win32' }, async () => {
    const plain = await connect(bundle, work, ['--project', work]);
    try {
      assert.equal((await call(plain, 'start_table', { dir: 'refused', name: 'Refused', lat: 57.7, lon: 11.97, width_m: 500, height_m: 300, timezone: 'Europe/Stockholm' })).isError, false);
    } finally {
      await plain.close();
    }
    // A stand-in app that refuses any table named "Nope", the way the real one answers.
    const fake = join(work, 'fake-mrstudio');
    writeFileSync(
      fake,
      `#!/bin/sh\ninput=$(/bin/cat)\ncase "$input" in\n  *Nope*) echo '{"ok":false,"problems":["layer x: is a setting of the data it draws"],"version":"9.9.9"}'; exit 1;;\nesac\necho '{"ok":true,"problems":[],"version":"9.9.9"}'\n`,
      { mode: 0o755 },
    );
    const client = await connect(bundle, work, ['--project', work], { MRSTUDIO_CLI: fake });
    try {
      const path = join(work, 'refused', 'site.json');
      const before = readFileSync(path, 'utf8');
      const no = await call(client, 'table_settings', { site: 'refused', set: { name: 'Nope' } });
      assert.equal(no.isError, true, no.text);
      assert.match(no.text, /MR Studio would refuse/);
      assert.match(JSON.stringify(no.structured ?? no.data), /is a setting of the data it draws/);
      assert.equal(readFileSync(path, 'utf8'), before, 'nothing written');
      const yes = await call(client, 'table_settings', { site: 'refused', set: { name: 'Fine' } });
      assert.equal(yes.isError, false, yes.text);
      assert.match(readFileSync(path, 'utf8'), /"Fine"/);
    } finally {
      await client.close();
    }
  });
});

// A plan uses the layers the table already has, and leaves At rest as it is (#1114).
test('plan_experience uses the table\'s own layers instead of copying them (#1114)', async () => {
  const work = mkdtempSync(join(tmpdir(), 'mrstudio-reuse-'));
  const client = await connect(bundle, work, ['--project', work]);
  try {
    assert.equal((await call(client, 'start_table', { dir: 'kb', name: 'Kb', lat: 57.49, lon: 12.07, width_m: 600, height_m: 400, timezone: 'Europe/Stockholm' })).isError, false);
    const path = join(work, 'kb', 'site.json');
    const before = JSON.parse(readFileSync(path, 'utf8'));
    for (const use of ['sunlight', 'sketch', 'trees']) if (!before.layers[use]) assert.equal((await call(client, 'add_layer', { site: 'kb', use })).isError, false);
    const m0 = JSON.parse(readFileSync(path, 'utf8'));
    if (!(m0.at_rest ?? []).some((r: any) => m0.layers[r.ref]?.package === 'trees')) assert.equal((await call(client, 'edit_layer', { site: 'kb', action: 'move', layer: 'trees', to: 'at_rest' })).isError, false);
    const start = JSON.parse(readFileSync(path, 'utf8'));
    const restingTrees = (s: any) => (s.at_rest ?? []).filter((r: any) => s.layers[r.ref]?.package === 'trees').length;
    assert.equal(restingTrees(start), 1, JSON.stringify(start.at_rest));

    const plan = { title: 'Probe tour', goal: 'Test reuse', at_rest: ['trees'], steps: [{ title: 'Sol', use: 'sunlight' }, { title: 'Rita', use: 'sketch' }] };
    const dry = await call(client, 'plan_experience', { site: 'kb', ...plan });
    assert.deepEqual(dry.structured.would_use.sort(), ['sketch', 'sunlight'], dry.text);
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), start, 'a dry run writes nothing');

    const b = await call(client, 'plan_experience', { site: 'kb', build: true, ...plan });
    assert.equal(b.isError, false, b.text);
    const site = JSON.parse(readFileSync(path, 'utf8'));
    const count = (p: string) => Object.values(site.layers).filter((l: any) => l.package === p).length;
    assert.equal(count('sunlight'), 1, 'no sunlight-2');
    assert.equal(count('sketch'), 1, 'no sketch-2');
    assert.equal(count('trees'), 1, 'no trees-2');
    assert.equal(restingTrees(site), 1, 'one trees At rest');
    assert.deepEqual(b.structured.reused.sort(), ['sketch', 'sunlight']);
    // Each step's words are on its slide: a set around the table's own layer.
    const story = Object.values(site.groups).find((g: any) => g.kind === 'slideshow') as any;
    const slides = story.members.map((x: any) => site.groups[x.ref]);
    assert.deepEqual(slides.map((g: any) => g.card.name), ['Sol', 'Rita']);
    assert.deepEqual(slides.map((g: any) => g.members.map((x: any) => x.ref)), [['sunlight'], ['sketch']]);
    // Building again changes nothing.
    const again = await call(client, 'plan_experience', { site: 'kb', build: true, ...plan });
    assert.deepEqual(again.structured.built, []);

    // A step that sets what the table's layer lacks gets a copy, and says why.
    const copy = await call(client, 'plan_experience', { site: 'kb', build: true, title: 'Days', goal: 'x', steps: [{ title: 'Sun hours', use: 'sunlight', params: { mode: 'day' } }] });
    assert.equal(copy.isError, false, copy.text);
    assert.match(copy.text, /a copy because this step sets mode/);
  } finally {
    await client.close();
    rmSync(work, { recursive: true, force: true });
  }
});

/** The tool and top-level keys of a hint such as `edit_layer { action: "set", card: { icon: "x" } }`. */
function hintCalls(text: string): { tool: string; keys: string[] }[] {
  const out: { tool: string; keys: string[] }[] = [];
  for (const m of text.matchAll(/\b([a-z_]+) \{/g)) {
    // The object's own level only: nested objects, arrays and strings left out.
    let flat = '';
    let depth = 0;
    let quote = false;
    for (let i = m.index! + m[0].length - 1; i < text.length; i++) {
      const c = text[i]!;
      if (c === '"' && depth === 1) quote = !quote;
      if (!quote && (c === '{' || c === '[')) depth++;
      if (depth === 1 && !quote) flat += c;
      if (!quote && (c === '}' || c === ']') && --depth === 0) break;
    }
    out.push({ tool: m[1]!, keys: [...flat.matchAll(/[{,]\s*([a-z_]+):/g)].map((k) => k[1]!) });
  }
  return out;
}

// Every fix and suggestion a reply gives is a call the model can make as written (#1115).
test('hints and suggestions name listed tools with arguments they take (#1115)', async () => {
  const work = mkdtempSync(join(tmpdir(), 'mrstudio-hints-'));
  const plain = await connect(bundle, work, [], { MRSTUDIO_DEVELOPER: '0' });
  try {
    const { tools } = await plain.listTools();
    const props = new Map(tools.map((t) => [t.name, Object.keys((t.inputSchema as any).properties ?? {})]));
    const ok = (tool: string, keys: string[], where: string) => {
      assert.ok(props.has(tool), `${where}: ${tool} is not a listed tool`);
      for (const k of keys) assert.ok(props.get(tool)!.includes(k), `${where}: ${tool} has no ${k} (it takes ${props.get(tool)!.join(', ')})`);
    };
    // The readiness checks the editor shows, each with the call that fixes it.
    const checks = ['data:buildings', 'layers:none', 'layers:hidden', 'words:wind:name', 'words:wind:about', 'icon:wind', 'rest:empty', 'table:size', 'table:timezone', 'table:welcome', 'controller:one-side', 'controller:crowded'];
    for (const id of checks) {
      const fix = toolFix({ id, level: 'should', text: '', action: 'x', fix: id.startsWith('icon:') || id.startsWith('words:') ? { kind: 'layer', id: 'wind' } : { kind: 'table' } } as any);
      assert.doesNotMatch(fix, /in the MR Studio editor/, `${id}: ${fix}`);
      const calls = hintCalls(fix);
      assert.ok(calls.length, `${id}: ${fix}`);
      for (const c of calls) ok(c.tool, c.keys, id);
    }
    // Every feature card's enable, including the generated layer cards.
    const caps = buildCapabilities(loadLive(resolve(pkg, '..', '..')));
    for (const card of [...FEATURE_CARDS, ...layerCards(caps)]) {
      if ('tool' in card.enable) ok(card.enable.tool, Object.keys(card.enable.arguments), card.id);
    }
  } finally {
    await plain.close();
    rmSync(work, { recursive: true, force: true });
  }
});

test('design_look says what it did, not a fix it already made (#1115)', async () => {
  const work = mkdtempSync(join(tmpdir(), 'mrstudio-look-'));
  const client = await connect(bundle, work, ['--project', work]);
  try {
    assert.equal((await call(client, 'start_table', { dir: 't', name: 'T', lat: 57.7, lon: 11.97, width_m: 500, height_m: 300, timezone: 'Europe/Stockholm' })).isError, false);
    // The dataset written as add_files would (that needs the command line, which CI does not have).
    mkdirSync(join(work, 't', 'data'), { recursive: true });
    writeFileSync(join(work, 't', 'data', 'places.geojson'), JSON.stringify({ type: 'FeatureCollection', features: [0, 1, 2].map((i) => ({ type: 'Feature', properties: { name: `P${i}` }, geometry: { type: 'Point', coordinates: [11.97 + i * 0.001, 57.7] } })) }));
    const sitePath = join(work, 't', 'site.json');
    const m = JSON.parse(readFileSync(sitePath, 'utf8'));
    (m.data ??= {}).places = { source: 'file', path: 'data/places.geojson' };
    writeFileSync(sitePath, JSON.stringify(m, null, 2));
    const look = await call(client, 'design_look', { site: 't', id: 'places', layer: { draws: ['places'], look: [{ id: 'dots', block: 'points', data: 'places', props: { color: '@accent' } }], card: { name: 'Places' } } });
    assert.equal(look.isError, false, look.text);
    assert.doesNotMatch(look.text, /Place it with/, 'design_look places it itself');
    assert.match(look.text, /No legend rows: a look in one colour has none/, 'the data was read; one colour has no rows');
  } finally {
    await client.close();
    rmSync(work, { recursive: true, force: true });
  }
});

test('a motion that cannot run is caught: data instead of on, unknown props (#1112)', () => {
  const recipe = {
    id: 'probe',
    data: [{ id: 'platser', dataset: 'platser' }],
    look: [{ id: 'p', block: 'points', data: 'platser', props: { color: '@accent' } }],
    motion: [{ id: 'm', block: 'place', data: 'platser', props: { motion: 'tours', streets: true, made_up: 42, groups: 2 } }],
  } as any;
  const issues = checkRecipe(recipe, 'layers.probe');
  const on = issues.find((i) => i.path === 'layers.probe.motion[0].on');
  assert.equal(on?.level, 'error');
  assert.match(on!.message, /did you mean on: "p"/);
  assert.equal(issues.find((i) => i.path.endsWith('props.made_up'))?.level, 'warning');
  assert.match(issues.find((i) => i.path.endsWith('props.streets'))!.message, /id of a dataset/);
  assert.ok(!issues.some((i) => i.path.endsWith('props.groups')), 'groups is a knob of tours');
  // As the editor writes it, it passes.
  const good = { ...recipe, motion: [{ id: 'm', block: 'place', on: 'p', props: { motion: 'pilgrims', streets: 'streets', speed: 1.2 } }] };
  assert.deepEqual(checkRecipe(good, 'layers.probe').filter((i) => i.path.includes('motion')), []);
});
