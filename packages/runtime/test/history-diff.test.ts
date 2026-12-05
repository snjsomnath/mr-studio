// What a version changed (#395): the History panel's lines, read from site format 4.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeChange, type DiffNames } from '../src/editor/history-diff.ts';

const names: DiffNames = {
  layer: (use) => ({ wind: 'Wind', sunlight: 'Sun study', trees: 'Trees' })[use],
  control: (use, id) => (use === 'wind' && id === 'speed' ? { label: 'Wind speed', unit: 'm/s', default: 5 } : undefined),
};

test('a changed setting reads with its label, before and after', () => {
  const before = { name: 'A', layers: { wind: { package: 'wind', settings: { speed: 5 } } } };
  const after = { name: 'A', layers: { wind: { package: 'wind', settings: { speed: 8 } } } };
  assert.deepEqual(describeChange(before, after, names), ['Wind: wind speed 5 → 8 m/s']);
  // Never set before: it was at its default.
  assert.deepEqual(describeChange({ name: 'A', layers: { wind: { package: 'wind' } } }, after, names), ['Wind: wind speed 5 → 8 m/s']);
});

test('an analysis’s setting, kept on its data, reads as its package names it', () => {
  const layers = { wind: { package: 'wind', draws: ['wind'] } };
  const data = (speed?: number) => ({ wind: { source: 'analysis', analysis: { kind: 'wind', ...(speed ? { settings: { speed } } : {}) } } });
  assert.deepEqual(describeChange({ name: 'A', layers, data: data() }, { name: 'A', layers, data: data(8) }, names), ['Wind: wind speed 5 → 8 m/s']);
});

test('added and removed layers and groups, a card, and the name', () => {
  const before = { name: 'A', layers: { wind: { package: 'wind' }, trees: { package: 'trees' } } };
  const after = {
    name: 'B',
    layers: { wind: { package: 'wind', card: { name: 'Draughts' } }, sun: { package: 'sunlight' } },
    groups: { tour: { kind: 'slideshow', members: [{ ref: 'sun' }], card: { name: 'Tour' } } },
  };
  assert.deepEqual(describeChange(before, after, names), ['Added Sun study', 'Added Tour', 'Removed Trees', 'Draughts: its card', 'Name: A → B']);
});

test('the first version, and a move between places', () => {
  assert.deepEqual(describeChange(null, {}, names), ['The table as it was when it was first opened']);
  const layers = { wind: { package: 'wind' }, trees: { package: 'trees' } };
  const before = { layers, top: [{ ref: 'wind' }, { ref: 'trees' }] };
  const after = { layers, top: [{ ref: 'trees' }, { ref: 'wind' }] };
  assert.deepEqual(describeChange(before, after, names), ['Where the layers sit, or their order']);
});
