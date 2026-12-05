// The Format pane's rules (docs/authoring-model.md, "Format pane"): every core layer's controls
// sit in one of the six tabs, and an analysis's settings, which live on its computed data, are
// exactly its package's Data controls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const ROOT = new URL('../../../', import.meta.url);
const TABS = new Set(['data', 'look', 'motion', 'sound', 'interaction']);

type Manifest = { id: string; analysis?: string; controls?: { id: string; tab?: string; tier?: string }[] };
const packages: Manifest[] = readdirSync(new URL('packages/layers/', ROOT)).map((dir) => JSON.parse(readFileSync(new URL(`packages/layers/${dir}/layer.json`, ROOT), 'utf8')) as Manifest);
const analyses = (JSON.parse(readFileSync(new URL('crates/mrs-site/analyses.json', ROOT), 'utf8')) as { analyses: { kind: string; settings?: string[] }[] }).analyses;

test('every core layer control names a tab of the Format pane, or none for Look', () => {
  for (const m of packages) for (const c of m.controls ?? []) if (c.tab !== undefined) assert.ok(TABS.has(c.tab), `${m.id}.${c.id}: tab "${c.tab}" is one of ${[...TABS].join(', ')}`);
});

test('an analysis’s settings are its package’s Data controls, and nothing else is', () => {
  for (const a of analyses) {
    const m = packages.find((p) => p.analysis === a.kind);
    assert.ok(m, `a core layer declares the analysis ${a.kind}`);
    const data = (m.controls ?? []).filter((c) => c.tab === 'data').map((c) => c.id);
    assert.deepEqual([...data].sort(), [...(a.settings ?? [])].sort(), `${a.kind}: analyses.json settings and ${m.id}'s Data controls agree`);
  }
});

test('no core layer leaves a long list in one tab: Look holds at most 12 settings', () => {
  for (const m of packages) {
    const look = (m.controls ?? []).filter((c) => c.tier !== 'state' && (c.tab ?? 'look') === 'look');
    assert.ok(look.length <= 12, `${m.id} has ${look.length} Look settings; give the others their tab`);
  }
});
