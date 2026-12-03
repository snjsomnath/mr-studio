import assert from 'node:assert/strict';
import { test } from 'node:test';
import { areaAndCentre, buildingTraits, shares, valueAt } from '../traits.js';

const square = (x, y, s) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];

test('area, centre and shares', () => {
  const { area, centre } = areaAndCentre(square(10, 20, 10));
  assert.equal(area, 100);
  assert.deepEqual(centre, [15, 25]);
  assert.deepEqual(shares([3, 1, 2]), [1, 0, 0.5]);
  assert.deepEqual(shares([1, 1, 2]), [0.25, 0.25, 1]);
});

test('a building where water gathers floods more, and a sunny roof is sunnier', () => {
  // A 100 x 100 m table on a 10 x 10 frame: water deep in the left half, sun bright on the right.
  const depth = { width: 10, height: 10, min: 0, max: 1, data: new Float32Array(100).map((_, i) => (i % 10 < 5 ? 0.5 : 0)) };
  const sun = { width: 10, height: 10, min: 0, max: 16, data: new Float32Array(100).map((_, i) => (i % 10 < 5 ? 4 : 12)) };
  const b = buildingTraits([square(20, 40, 10), square(70, 40, 10)], { depth, sun }, 100, 100);
  assert.equal(b.length, 2);
  assert.ok(b[0].flood > b[1].flood);
  assert.ok(b[1].roof > b[0].roof);
  assert.ok(b[1].heat > b[0].heat);
  assert.equal(valueAt(depth, 5, 5, 100, 100), 0.5);
  assert.equal(valueAt(depth, 150, 5, 100, 100), null);
});

test('without the fields the traits still exist, from size', () => {
  const b = buildingTraits([square(20, 40, 10), square(60, 40, 20)], { depth: null, sun: null }, 100, 100);
  assert.deepEqual(b.map((x) => x.flood), [0, 1]);
});
