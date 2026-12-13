import assert from 'node:assert/strict';
import { test } from 'node:test';

import { radiusOf, strength } from '../src/light.ts';

test('the light is a share of the shorter side of the table', () => {
  assert.equal(radiusOf(20, 100, 60), 6);
  assert.equal(radiusOf(50, 60, 100), 15);
});

test('the light comes up, holds while it is moved, and fades after standing still', () => {
  assert.equal(strength(0, 20, 0), 0);
  assert.equal(strength(0, 20, 1), 1);
  assert.equal(strength(19, 20, 30), 1);
  assert.ok(strength(20.75, 20, 30) > 0.4 && strength(20.75, 20, 30) < 0.6);
  assert.equal(strength(30, 20, 40), 0);
  // 0 keeps it on, once someone has moved it.
  assert.equal(strength(600, 0, 600), 1);
  assert.equal(strength(Infinity, 0, Infinity), 0);
});
