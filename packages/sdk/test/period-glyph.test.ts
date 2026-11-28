import assert from 'node:assert/strict';
import { test } from 'node:test';

import { clampPeriod, glyphProblems, glyphShares, isPeriod, periodLabel, periodSteps, stepPeriod } from '../src/index.ts';
import type { EntityGlyph, EntitySet } from '../src/index.ts';

test('a period steps through real years, months, days and hours (#678)', () => {
  assert.equal(stepPeriod('2024-12', 'month', 1), '2025-01');
  assert.equal(stepPeriod('2024-03-01', 'day', -1), '2024-02-29');
  assert.equal(stepPeriod('2024-03-15T23', 'hour', 1), '2024-03-16T00');
  assert.equal(stepPeriod('2024', 'year', -3), '2021');
  assert.equal(isPeriod('2023-02-29', 'day'), false);
  assert.equal(isPeriod('2024-13', 'month'), false);
  assert.equal(isPeriod('2024-03', 'day'), false);
  assert.equal(clampPeriod('2030-01', '2023-01', '2024-12'), '2024-12');
  assert.equal(periodSteps('2023-11', '2024-02', 'month'), 3);
  assert.equal(periodLabel('2024-03', 'month'), 'March 2024');
  assert.match(periodLabel('2024-03-15T14', 'hour'), /15 March.*14:00/);
});

test('a glyph reads a property, an entity value or a published value, as a share of its max (#678)', () => {
  const glyph: EntityGlyph = { kind: 'bars', values: [{ property: 'pv', max: 100 }, { entity: 'share', max: 50 }, { shared: 'kw', max: 10 }] };
  const set = { id: 'b', dataset: 'buildings', key: 'id', controls: [{ id: 'share', type: 'range', label: 'Share', min: 0, max: 50, default: 10 }] } as EntitySet;
  const params = { entities: { b: { '7': { share: 25 } } } };
  assert.deepEqual(glyphShares(glyph, '7', { pv: 40 }, set, params, { kw: { '7': 30 } }), [0.4, 0.5, 1]);
  assert.deepEqual(glyphShares(glyph, '8', {}, set, params, {}), [null, 0.2, null]);
  assert.deepEqual(glyphProblems(glyph, ['share']), []);
  assert.equal(glyphProblems({ kind: 'rings', values: [glyph.values[0], glyph.values[0], glyph.values[0], glyph.values[0]] }).length, 1, 'three rings at most');
  assert.match(glyphProblems({ kind: 'bars', values: [{ max: 1 }] }).join(), /one of property, entity or shared/);
  assert.match(glyphProblems({ kind: 'bars', values: [{ entity: 'nope', max: 1 }] }, ['share']).join(), /not one of the set's controls/);
  assert.match(glyphProblems({ kind: 'bars', values: [{ property: 'pv', max: 0, color: 'red' }] }).join(), /max.*color|color/);
});
