import assert from 'node:assert/strict';
import { test } from 'node:test';

import { namesRows, profileColumns, rankColumns } from '../src/index.ts';

// An energy certificate table as Boverket's register gives it: a UUID per building, a class A to G,
// a number, a kind of building and a running number.
const kinds = ['Bostad', 'Kontor', 'Skola', 'Bostad'];
const rows = Array.from({ length: 40 }, (_, i) => ({
  objektidentitet: `5423${i}eb7-8159-4bf2-b8d9-ccf08ef2ebc${i}`,
  fid: i + 1,
  energy_class: 'ABCDEFG'[i % 7],
  energy_performance: 60 + ((i * 37) % 140) + 0.5,
  building_category: kinds[i % 4],
  lon: 11.97 + i / 1000,
}));

test('columns that name each row are found by their values, in any language', () => {
  assert.equal(namesRows(rows, 'objektidentitet'), true);
  assert.equal(namesRows(rows, 'fid'), true, 'whole numbers counting up');
  assert.equal(namesRows(rows, 'energy_performance'), false, 'measured values have decimals');
  assert.equal(namesRows(rows, 'energy_class'), false);
  assert.equal(namesRows([{ a: 1 }, { a: 2 }], 'a'), false, 'too few rows to tell');
});

test('By data offers the column that tells the most first, never an id', () => {
  const order = rankColumns(profileColumns(rows), rows).map((c) => c.name);
  assert.equal(order[0], 'energy_class', 'a known scheme leads');
  assert.equal(order[1], 'building_category', 'then a few kinds');
  assert.equal(order[2], 'energy_performance', 'then numbers');
  assert.deepEqual(order.slice(-3).sort(), ['fid', 'lon', 'objektidentitet'], 'ids and coordinates last');
});
