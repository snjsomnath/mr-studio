// The server's add, set, data and group tools ask the app to make the change (#1143): each is the
// editor's own requests through `mrstudio table edit`, worded as the tool always worded it.
// Run with `pnpm --filter @mrstudio/mcp test` (builds first; needs `cargo build -p mrs-cli`).
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const pkg = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const root = resolve(pkg, '..', '..');
const bundle = join(pkg, 'dist', 'mrstudio-mcp.mjs');
const cli = join(root, 'target', process.env.MRSTUDIO_CLI_PROFILE ?? 'debug', process.platform === 'win32' ? 'mrstudio.exe' : 'mrstudio');
const skip = existsSync(cli) || process.env.CI ? false : 'the mrstudio command line is not built (cargo build -p mrs-cli)';

type Result = { content: { type: string; text: string }[]; isError?: boolean; structuredContent?: any };

describe('edit tools through the app', { skip }, () => {
  let work: string;
  let dir: string;
  let client: Client;
  const edit = async (args: Record<string, unknown>) => (await client.callTool({ name: 'edit_layer', arguments: { site: dir, ...args } })) as Result;
  const text = (r: Result) => r.content.map((c) => c.text).join('\n');
  const site = () => JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8'));

  before(async () => {
    work = mkdtempSync(join(tmpdir(), 'mrs-edit-tools-'));
    dir = join(work, 'table');
    cpSync(join(root, 'sites', 'sample'), dir, { recursive: true });
    client = new Client({ name: 'test', version: '0.0.0' });
    const env = { PATH: dirname(process.execPath), MRSTUDIO_CLI: cli, MRSTUDIO_REPO: 'example/not-a-repo', MRSTUDIO_GITHUB_API: 'http://127.0.0.1:9', MRSTUDIO_NO_GH: '1' };
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [bundle, '--project', work], cwd: work, env, stderr: 'ignore' }));
  });
  after(async () => {
    await client?.close();
    rmSync(work, { recursive: true, force: true });
  });

  test('a layer is added beside another with its labels, and its analysis settings go to the data', async () => {
    const labelled = await edit({ action: 'set', layer: 'wind', labels: ['Climate'] });
    assert.ok(!labelled.isError, text(labelled));
    assert.deepEqual(site().top[0], { ref: 'wind', labels: ['Climate'] });
    assert.ok(site().labels.some((l: { name: string }) => l.name === 'Climate'), 'the label is made with its first item');

    const added = await edit({ action: 'add', layer: 'sunlight', id: 'morning', after: 'wind', settings: { hour: 8 } });
    assert.ok(!added.isError, text(added));
    assert.match(text(added), /^Added .* as 'morning' in the controller's list\. It draws the data '/);
    const now = site();
    assert.deepEqual(now.top[1], { ref: 'morning', labels: ['Climate'] });
    const drawn = now.layers.morning.draws.find((d: string) => now.data[d]?.analysis?.kind === 'sunlight');
    assert.equal(now.data[drawn].analysis.settings.hour, 8);
    assert.equal(now.layers.morning.settings?.hour, undefined, 'the hour is the data\'s, not the layer\'s');
    assert.equal(JSON.parse(readFileSync(join(dir, '.mrstudio', 'next-change.json'), 'utf8')).by, 'mcp');

    const taken = await edit({ action: 'add', layer: 'trees', id: 'morning' });
    assert.equal(taken.isError, true);
    const unknown = await edit({ action: 'add', layer: 'wind', settings: { no_such_control: 1 } });
    assert.ok(unknown.isError || /no_such_control/.test(text(unknown)), text(unknown));
  });

  test('a setting given as a whole replaces the old one, and null removes', async () => {
    const first = await edit({ action: 'set', layer: 'trees', card: { name: '  Street trees ', credit: 'City' }, sound: { play: { builtin: 'wind' }, when: 'showing' }, hide_controls: ['sway', 'sway'] });
    assert.ok(!first.isError, text(first));
    assert.match(text(first), /^Updated 'trees'/);
    assert.equal(site().layers.trees.card.name, 'Street trees');
    assert.deepEqual(site().layers.trees.hide_controls, ['sway']);

    const second = await edit({ action: 'set', layer: 'trees', card: { credit: null }, sound: { play: { column: 'noise' }, when: 'value' }, hide_controls: [] });
    assert.ok(!second.isError, text(second));
    const trees = site().layers.trees;
    assert.deepEqual(trees.card, { name: 'Street trees' });
    assert.deepEqual(trees.sound, { play: { column: 'noise' }, when: 'value' }, 'the new sound, not the two merged');
    assert.equal(trees.hide_controls, undefined);

    const off = await edit({ action: 'set', layer: 'trees', on: false });
    assert.ok(!off.isError, text(off));
    assert.deepEqual(site().at_rest.find((x: { ref: string }) => x.ref === 'trees'), { ref: 'trees', place: { on: false } });
    await edit({ action: 'set', layer: 'trees', on: true });
    assert.deepEqual(site().at_rest.find((x: { ref: string }) => x.ref === 'trees'), { ref: 'trees' });

    const nowhere = await edit({ action: 'set', layer: 'trees', hidden: true });
    assert.equal(nowhere.isError, true);
    assert.match(text(nowhere), /not on the controller's list/);
    const badCard = await edit({ action: 'set', layer: 'trees', card: { colour: 'red' } });
    assert.match(text(badCard), /A card has no 'colour'/);
  });

  test('data keeps its name and analysis settings through the app', async () => {
    const named = await edit({ action: 'data', layer: 'sunlight', card: { name: ' Sun hours ' }, settings: { hour: 9 } });
    assert.ok(!named.isError, text(named));
    assert.match(text(named), /^Updated the data 'sunlight'/);
    assert.equal(site().data.sunlight.name, 'Sun hours');
    assert.equal(site().data.sunlight.analysis.settings.hour, 9);
    const again = await edit({ action: 'data', layer: 'sunlight', card: { name: null }, settings: { hour: null } });
    assert.ok(!again.isError, text(again));
    assert.equal(site().data.sunlight.name, undefined);
    assert.equal(site().data.sunlight.analysis.settings?.hour, undefined);
    const wrong = await edit({ action: 'data', layer: 'sunlight', settings: { speed: 3 } });
    assert.equal(wrong.isError, true);
    assert.match(text(wrong), /is not a setting of/);
  });

  test('a group is made beside its members, changed, and removed leaving them', async () => {
    const before = site();
    const made = await edit({ action: 'group', layer: 'shade', group: { kind: 'set', members: [{ ref: 'sunlight' }, { ref: 'trees', place: { opacity: 0.5 } }], card: { name: 'Shade' } } });
    assert.ok(!made.isError, text(made));
    assert.match(text(made), /^Made the set 'shade' \(2 members\)\./);
    let now = site();
    assert.deepEqual(now.groups.shade.members, [{ ref: 'sunlight' }, { ref: 'trees', place: { opacity: 0.5 } }]);
    assert.equal(now.top.at(-1).ref, 'shade');
    assert.ok(now.top.some((t: { ref: string }) => t.ref === 'sunlight'), 'its members stay where they were');
    assert.equal(now.at_rest.length, before.at_rest.length);

    const empty = await edit({ action: 'group', layer: 'later', group: { kind: 'slideshow', members: [] }, where: 'top' });
    assert.ok(!empty.isError, text(empty));
    assert.deepEqual(site().groups.later.members ?? [], [], 'a slideshow may start empty');

    const changed = await edit({ action: 'group', layer: 'shade', group: { members: [{ ref: 'trees' }, { ref: 'wind' }, { ref: 'sunlight' }], card: { name: null, description: 'Where it is cool' } } });
    assert.ok(!changed.isError, text(changed));
    assert.match(text(changed), /^Changed the set 'shade' \(3 members\)\./);
    now = site();
    assert.deepEqual(now.groups.shade.members.map((x: { ref: string }) => x.ref), ['trees', 'wind', 'sunlight']);
    assert.deepEqual(now.groups.shade.card, { description: 'Where it is cool' });

    const itself = await edit({ action: 'group', layer: 'shade', group: { members: [{ ref: 'shade' }] } });
    assert.equal(itself.isError, true);
    const gone = await edit({ action: 'group', layer: 'shade', group: null });
    assert.ok(!gone.isError, text(gone));
    assert.equal(site().groups.shade, undefined);
    assert.ok(site().layers.trees && site().layers.wind);
  });
});

describe('design_look through the app', { skip }, () => {
  test('a blocks layer is saved, saved again whole, and removed', async () => {
    const work = mkdtempSync(join(tmpdir(), 'mrs-design-look-'));
    const dir = join(work, 'table');
    cpSync(join(root, 'sites', 'sample'), dir, { recursive: true });
    const client = new Client({ name: 'test', version: '0.0.0' });
    const env = { PATH: dirname(process.execPath), MRSTUDIO_CLI: cli, MRSTUDIO_REPO: 'example/not-a-repo', MRSTUDIO_GITHUB_API: 'http://127.0.0.1:9', MRSTUDIO_NO_GH: '1' };
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [bundle, '--project', work], cwd: work, env, stderr: 'ignore' }));
    const look = async (args: Record<string, unknown>) => (await client.callTool({ name: 'design_look', arguments: { site: dir, ...args } })) as Result;
    const text = (r: Result) => r.content.map((c) => c.text).join('\n');
    const site = () => JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8'));
    try {
      const first = { draws: ['trees'], look: [{ id: 'dots', block: 'points', data: 'trees', props: { color: '#22aa55', radius_mm: 2 } }], card: { name: 'Tree dots', description: 'Every tree' }, legend: [{ label: 'Tree', color: '#22aa55' }] };
      const saved = await look({ id: 'tree-dots', layer: first, place: false });
      assert.ok(!saved.isError, text(saved));
      assert.match(text(saved), /Saved the layer 'tree-dots'/);
      assert.equal(site().layers['tree-dots'].card.description, 'Every tree');

      // Saved again without the description and the legend: neither stays behind.
      const second = { draws: ['trees'], look: [{ id: 'dots', block: 'points', data: 'trees', props: { color: '#118844', radius_mm: 3 } }], card: { name: 'Tree dots' }, legend: [{ label: 'A tree', color: '#118844' }] };
      const again = await look({ id: 'tree-dots', layer: second, place: false });
      assert.ok(!again.isError, text(again));
      const now = site().layers['tree-dots'];
      assert.deepEqual(now.card, { name: 'Tree dots' });
      assert.deepEqual(now.look[0].props, { color: '#118844', radius_mm: 3 });
      assert.deepEqual(now.legend, [{ id: 'row-1', label: 'A tree', color: '#118844' }], 'a row given without an id gets one');

      const gone = await look({ id: 'tree-dots', layer: null });
      assert.ok(!gone.isError, text(gone));
      assert.equal(site().layers['tree-dots'], undefined);
    } finally {
      await client.close();
      rmSync(work, { recursive: true, force: true });
    }
  });
});

test('an app too old to know a change is named as the cause', { skip: process.platform === 'win32' ? 'a shell script stands in for the old app' : skip }, async () => {
  const work = mkdtempSync(join(tmpdir(), 'mrs-old-app-'));
  const dir = join(work, 'table');
  cpSync(join(root, 'sites', 'sample'), dir, { recursive: true });
  // A stand-in for an older app: it answers as the command line does for a request it does not know.
  const old = join(work, 'old-mrstudio');
  writeFileSync(old, `#!/bin/sh\n/bin/cat > /dev/null\necho '{"ok":false,"written":false,"problems":["table.set: unknown method '"'"'table.set'"'"'"],"version":"0.0.1"}'\nexit 1\n`, { mode: 0o755 });
  const client = new Client({ name: 'test', version: '0.0.0' });
  const env = { PATH: dirname(process.execPath), MRSTUDIO_CLI: old, MRSTUDIO_REPO: 'example/not-a-repo', MRSTUDIO_GITHUB_API: 'http://127.0.0.1:9', MRSTUDIO_NO_GH: '1' };
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [bundle, '--project', work], cwd: work, env, stderr: 'ignore' }));
  try {
    const before = readFileSync(join(dir, 'site.json'), 'utf8');
    const out = (await client.callTool({ name: 'table_settings', arguments: { site: dir, set: { name: 'Renamed' } } })) as Result;
    const said = out.content.map((c) => c.text).join('\n');
    assert.equal(out.isError, true, said);
    assert.match(said, /older than this server/);
    assert.match(said, /Update MR Studio/);
    assert.equal(readFileSync(join(dir, 'site.json'), 'utf8'), before);
  } finally {
    await client.close();
    rmSync(work, { recursive: true, force: true });
  }
});
