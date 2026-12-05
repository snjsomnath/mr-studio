// Tests for the retired-words ratchet (scripts/check-retired.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pattern, count, compare } from './check-retired.mjs';

test('whole words only, any case', () => {
  assert.equal('items Items itemsList myitems'.match(pattern('items')).length, 2);
});

test('a word ending in a colon is a prefix', () => {
  assert.equal('"use": "custom:epc", custom: {}'.match(pattern('custom:')).length, 2);
});

test('two-word terms span spaces and take a plural', () => {
  assert.equal('a custom layer, two Custom  layers'.match(pattern('custom layer')).length, 2);
});

test('allowed files are not counted', () => {
  const files = [
    { rel: 'a.rs', text: 'stack\nstack' },
    { rel: 'b.rs', text: 'stack' },
  ];
  assert.equal(count(['stack'], files).totals.stack, 3);
  assert.equal(count(['stack'], files, { stack: { 'a.rs': 'error stack trace' } }).totals.stack, 1);
});

test('up fails, down asks for an update', () => {
  const { up, down } = compare({ items: 5, steps: 5 }, { items: 6, steps: 4 });
  assert.deepEqual(up, [{ word: 'items', was: 5, now: 6 }]);
  assert.deepEqual(down, [{ word: 'steps', was: 5, now: 4 }]);
});

test('a plain English word is counted by its old-model forms only', () => {
  const forms = { items: ['\\bLayerItem\\b', '\\bctx\\.items\\b'], stack: ['\\bsurface stack\\b'] };
  const files = [{ rel: 'a.ts', text: 'align-items: center; const items = []; ctx.items; type T = LayerItem;\nthe surface stack, an error stack' }];
  const { totals } = count(['items', 'stack', 'custom layer'], files, {}, forms);
  assert.deepEqual(totals, { items: 2, stack: 1, 'custom layer': 0 });
});
