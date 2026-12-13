import assert from 'node:assert/strict';
import { test } from 'node:test';

import { penRuns, penWeight } from '../src/draw/pen.ts';

test('a pen pressed lightly draws thin, pressed hard draws thick', () => {
  assert.equal(penWeight(0), 0.4);
  assert.equal(penWeight(1), 2);
  assert.equal(penWeight(0.5), 1.2);
  assert.equal(penWeight(Number.NaN), 1.2);
  assert.equal(penWeight(4), 2);
});

test('a pressed stroke splits into parts that join up', () => {
  const line = [0, 1, 2, 3, 4, 5].map((x) => [x, 0]);
  const steady = penRuns(line, [0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
  assert.equal(steady.length, 1);
  assert.equal(steady[0]!.positions.length, 6);
  const harder = penRuns(line, [0.1, 0.1, 0.5, 0.5, 0.9, 0.9]);
  assert.ok(harder.length >= 2);
  for (let i = 1; i < harder.length; i++) assert.deepEqual(harder[i]!.positions[0], harder[i - 1]!.positions.at(-1));
  assert.ok(harder.at(-1)!.weight > harder[0]!.weight);
  assert.deepEqual(penRuns([[0, 0]], [0.5]), []);
});
