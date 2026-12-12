import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DEFAULT_OPENING_SOUND, isOpeningSound, OPENING_SOUNDS, soundLength } from '../src/present/opening/opening-sound.ts';
import { openingSoundOf } from '../src/present/ui-sounds.ts';

test('the opening music is the grand reveal unless the table picks another (#784)', () => {
  assert.equal(DEFAULT_OPENING_SOUND, 'reveal');
  assert.equal(openingSoundOf(null), 'reveal');
  assert.equal(openingSoundOf({ sound: { intro: 'bloom' } }), 'bloom');
  assert.equal(openingSoundOf({ sound: { intro: 'fanfare' } }), 'reveal', 'an unknown name plays the default');
  assert.deepEqual([...OPENING_SOUNDS].sort(), ['bloom', 'reveal', 'sunrise']);
  assert.equal(isOpeningSound('sunrise'), true);
});

test('the music rings on past the reveal, and follows the build\'s length', () => {
  for (const kind of OPENING_SOUNDS) {
    assert.ok(soundLength(kind, 7500) > 7500 * 0.82 / 1000 + 2, `${kind} has a tail after the lift`);
    assert.ok(soundLength(kind, 10000) >= soundLength(kind, 7500));
  }
});
