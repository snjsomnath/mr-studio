// A legend of number classes reads as one bar, the unit once (#1223).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { numberScale } from '../src/controller/legend-scale.ts';

const rows = (labels: string[]) => labels.map((label, i) => ({ id: String(i), label, color: '#808080', shape: 'fill' }));

test('number classes become one scale with the unit taken out of every label', () => {
  assert.deepEqual(numberScale(rows(['< 35 dB', '35 – 40 dB', '40 – 45 dB', '≥ 80 dB'])), { labels: ['< 35', '35–40', '40–45', '≥ 80'], unit: 'dB', smooth: false });
  assert.deepEqual(numberScale(rows(['< -20', '-20 – 0', '0 – 20', '>= 20'])), { labels: ['< -20', '-20–0', '0–20', '≥ 20'], unit: '', smooth: false });
  // Plain values are a smooth ramp: one gradient.
  assert.deepEqual(numberScale(rows(['1 200 kWh/m²', '2 400 kWh/m²', '3 600 kWh/m²'])), { labels: ['1 200', '2 400', '3 600'], unit: 'kWh/m²', smooth: true });
});

test('categories, mixed units, lines and short legends stay a list', () => {
  assert.equal(numberScale(rows(['Clay', 'Sand', 'Till'])), null);
  assert.equal(numberScale(rows(['1 m', '2 m', '3 dB'])), null);
  assert.equal(numberScale(rows(['1', '2'])), null);
  assert.equal(numberScale(rows(['1', '2', '3']).map((row) => ({ ...row, shape: 'line' }))), null);
});
