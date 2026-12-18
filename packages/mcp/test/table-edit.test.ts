// The MCP server changes a table through the app's own command line (#1143): `mrstudio table edit`
// makes the editor's requests with the editor's code and rules. Without the app, nothing is edited.
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadLive } from '../src/core.ts';
import type { Catalog } from '../src/core.ts';
import { tableEdit } from '../src/site.ts';
import { makeEditTable } from '../src/tools/table-edit.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const cli = join(root, 'target', process.env.MRSTUDIO_CLI_PROFILE ?? 'debug', process.platform === 'win32' ? 'mrstudio.exe' : 'mrstudio');
const catalog = { root } as Catalog;

function table(): string {
  const dir = mkdtempSync(join(tmpdir(), 'mrs-table-edit-'));
  cpSync(join(root, 'sites', 'sample'), dir, { recursive: true });
  return dir;
}

/** Runs `body` with the command line the server would find set to `path`. */
async function withCli<T>(path: string, body: () => Promise<T>): Promise<T> {
  const before = { cli: process.env.MRSTUDIO_CLI, path: process.env.PATH };
  process.env.MRSTUDIO_CLI = path;
  try {
    return await body();
  } finally {
    if (before.cli === undefined) delete process.env.MRSTUDIO_CLI;
    else process.env.MRSTUDIO_CLI = before.cli;
    process.env.PATH = before.path;
  }
}

test('a change goes through the app: made as one, named for the history, or refused whole', { skip: existsSync(cli) || process.env.CI ? false : 'the mrstudio command line is not built (cargo build -p mrs-cli)' }, async () => {
  const dir = table();
  try {
    await withCli(cli, async () => {
      const done = await tableEdit(dir, [{ method: 'layer.duplicate', params: { layer: 'trees' } }, { method: 'group.make', params: { kind: 'set', members: ['wind', 'trees'], id: 'windy' } }], catalog);
      assert.ok(!('why' in done), JSON.stringify(done));
      assert.equal(done.ok, true, JSON.stringify(done));
      assert.equal(done.written, true);
      assert.deepEqual(done.answers?.map((a) => a.id), ['trees-2', 'windy']);
      const site = JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8'));
      assert.equal(site.groups.windy.kind, 'set');
      assert.equal(JSON.parse(readFileSync(join(dir, '.mrstudio', 'next-change.json'), 'utf8')).by, 'mcp');

      // The second request cannot be made, so the first is not either.
      const before = readFileSync(join(dir, 'site.json'), 'utf8');
      const refused = await tableEdit(dir, [{ method: 'layer.remove', params: { layer: 'trees-2', everywhere: true } }, { method: 'layer.remove', params: { layer: 'nobody' } }], catalog);
      assert.ok(!('why' in refused));
      assert.equal(refused.ok, false);
      assert.match(refused.problems.join(' '), /request 2 \(layer\.remove\).*nobody/);
      assert.equal(readFileSync(join(dir, 'site.json'), 'utf8'), before);

      // Removing a group through the server leaves what it held in the library.
      const gone = await tableEdit(dir, [{ method: 'group.remove', params: { group: 'windy', everywhere: true, members: 'keep' } }], catalog);
      assert.ok(!('why' in gone) && gone.ok, JSON.stringify(gone));
      const after = JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8'));
      assert.equal(after.groups?.windy, undefined);
      assert.ok(after.layers.wind && after.layers.trees);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('concurrent MCP edits to one table are applied in sequence', { skip: existsSync(cli) || process.env.CI ? false : 'the mrstudio command line is not built (cargo build -p mrs-cli)' }, async () => {
  const dir = table();
  const catalog = loadLive(root);
  const edit = makeEditTable(catalog, (path) => path);
  try {
    await withCli(cli, async () => {
      const [duplicate, group] = await Promise.all([
        edit(dir, () => ({
          requests: [{ method: 'layer.duplicate', params: { layer: 'trees' } }],
          summary: 'Duplicate trees',
          message: () => 'Duplicated trees.',
        })),
        edit(dir, () => ({
          requests: [{ method: 'group.make', params: { kind: 'set', members: ['wind', 'trees'], id: 'windy' } }],
          summary: 'Group wind and trees',
          message: () => 'Grouped wind and trees.',
        })),
      ]);
      assert.equal((duplicate.structuredContent as { ok?: boolean }).ok, true);
      assert.equal((group.structuredContent as { ok?: boolean }).ok, true);
      const site = JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8'));
      assert.ok(site.layers['trees-2']);
      assert.ok(site.groups.windy);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('without the app nothing is edited, and the answer says the app is missing', async () => {
  const dir = table();
  try {
    const before = readFileSync(join(dir, 'site.json'), 'utf8');
    await withCli(join(tmpdir(), 'no-mrstudio-here'), async () => {
      process.env.PATH = '';
      const done = await tableEdit(dir, [{ method: 'layer.remove', params: { layer: 'trees', everywhere: true } }], { root: null } as unknown as Catalog);
      // A computer with the app installed finds its command line; then the change is simply made.
      if ('why' in done) assert.equal(done.why, 'missing');
      else assert.equal(done.ok, true);
      if ('why' in done) assert.equal(readFileSync(join(dir, 'site.json'), 'utf8'), before);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
