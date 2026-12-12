// How the MCP server's changes are named in the app's version history (#1116).
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { changeSummary, dropNote, leaveNote } from '../src/site.ts';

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
