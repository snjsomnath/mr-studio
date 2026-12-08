import assert from 'node:assert/strict';
import { test } from 'node:test';

import { placeAfter } from '../src/editor/placing.ts';
import { soundFor } from '../src/editor/format/sound.ts';

const row = (ref: string, at: { in: string; index: number }) => ({ ref, at, labels: [] }) as never;

test('a new layer goes after the picked row, and after a set, not into it', () => {
  const groups: Record<string, string> = { 'wind-set': 'set', show: 'slideshow', lens: 'reveal' };
  const around = { groupKind: (id: string) => groups[id], rowOf: (id: string) => (id === 'wind-set' ? row('wind-set', { in: 'top', index: 1 }) : undefined) };
  assert.deepEqual(placeAfter(row('sun', { in: 'top', index: 0 }), around), { at: { in: 'top', index: 1 }, like: 'sun' });
  assert.deepEqual(placeAfter(row('trees', { in: 'wind-set', index: 1 }), around), { at: { in: 'top', index: 2 }, like: 'wind-set' }, 'after the set itself');
  assert.deepEqual(placeAfter(row('aerial', { in: 'show', index: 3 }), around), { at: { in: 'show', index: 4 } }, 'a slideshow takes it in');
  assert.equal(placeAfter(row('a', { in: 'lens', index: 0 }), around), null, 'a reveal holds one or two');
  assert.equal(placeAfter(row('glow', { in: 'at_rest', index: 0 }), around), null);
});

test('a sound file named for the layer comes first', () => {
  const files = ['data/sounds/blackbird.mp3', 'data/sounds/city-street.mp3', 'data/sounds/rain.mp3', 'data/sounds/Vind.mp3'];
  assert.deepEqual(soundFor('wind', ['Wind flow', 'wind'], files), { file: 'data/sounds/Vind.mp3', follows: true });
  assert.deepEqual(soundFor('stormwater', [], files), { file: 'data/sounds/rain.mp3', follows: true });
  assert.deepEqual(soundFor('street-life', ['Street life', 'street-life'], files), { file: 'data/sounds/city-street.mp3', follows: false });
  assert.equal(soundFor('sunlight', ['Sun and shade'], files), null, 'nothing fits: the first file, as before');
});
