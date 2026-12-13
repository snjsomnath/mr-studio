// check_table says the app's verdict in the app's words, plus what only this server knows
// (#1143): the server holds no copy of the rules that decide whether a table opens.
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { loadLive } from '../src/core.ts';
import { validateManifest, type SiteManifest } from '../src/site.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const cli = join(root, 'target', process.env.MRSTUDIO_CLI_PROFILE ?? 'debug', process.platform === 'win32' ? 'mrstudio.exe' : 'mrstudio');
const skip = existsSync(cli) || process.env.CI ? false : 'the mrstudio command line is not built (cargo build -p mrs-cli)';

function sample(): { dir: string; site: SiteManifest } {
  const dir = mkdtempSync(join(tmpdir(), 'mrs-table-check-'));
  cpSync(join(root, 'sites', 'sample'), dir, { recursive: true });
  return { dir, site: JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8')) };
}

test("the app's rules are the app's, and this server adds what only it knows", { skip }, () => {
  const catalog = loadLive(root);
  const { dir, site } = sample();
  try {
    assert.deepEqual(validateManifest(site, dir, catalog).filter((i) => i.level === 'error'), [], 'the sample table opens');

    // A rule of the app's: a set holds layers only. The server has no such rule; the app says it.
    const nested = structuredClone(site);
    nested.groups = { ...nested.groups, inner: { kind: 'set', members: [{ ref: 'trees' }] }, outer: { kind: 'set', members: [{ ref: 'inner' }] } };
    const refused = validateManifest(nested, dir, catalog).filter((i) => i.level === 'error');
    assert.equal(refused.length, 1, JSON.stringify(refused));
    assert.equal(refused[0]!.path, 'groups.outer');

    // What only the server knows: a setting no control of the layer has, and a layer the core lacks.
    const advised = structuredClone(site);
    advised.layers!.wind!.settings = { no_such_control: 1 };
    advised.layers!.ghost = { package: 'no-such-layer' };
    const issues = validateManifest(advised, dir, catalog);
    assert.ok(issues.some((i) => i.path.startsWith('layers.wind.settings')), JSON.stringify(issues.filter((i) => i.level !== 'note')));
    const ghost = issues.filter((i) => i.level === 'error' && i.path.startsWith('layers.ghost'));
    assert.equal(ghost.length, 1, `said once, in the words that name the core's layers: ${JSON.stringify(ghost)}`);
    assert.match(ghost[0]!.message, /is not a core layer/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('without the app the shape is still checked, and the answer says the rules were not', () => {
  const catalog = { ...loadLive(root), root: null as unknown as string };
  const before = { cli: process.env.MRSTUDIO_CLI, path: process.env.PATH };
  process.env.MRSTUDIO_CLI = join(tmpdir(), 'no-mrstudio-here');
  process.env.PATH = '';
  const { dir, site } = sample();
  try {
    const issues = validateManifest({ ...site, extent: { width_m: '1000', height_m: 600 } } as unknown as SiteManifest, dir, catalog);
    assert.ok(issues.some((i) => i.level === 'error' && i.path === 'extent.width_m'), JSON.stringify(issues.filter((i) => i.level === 'error')));
    // A computer with the app installed finds it anyway; then its rules were asked.
    const note = issues.find((i) => i.level === 'note' && i.path === 'site.json');
    if (note) assert.match(note.message, /Only the shape was checked/);
  } finally {
    if (before.cli === undefined) delete process.env.MRSTUDIO_CLI;
    else process.env.MRSTUDIO_CLI = before.cli;
    process.env.PATH = before.path;
    rmSync(dir, { recursive: true, force: true });
  }
});
