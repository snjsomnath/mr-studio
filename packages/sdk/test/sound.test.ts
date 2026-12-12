import assert from 'node:assert/strict';
import test from 'node:test';

import { loops, soundLevel } from '../src/sound/sound.ts';
import type { MixNow, Sounding } from '../src/sound/sound.ts';

const file = { play: { file: 'wind.mp3' }, volume: 0.8 };
const quiet: MixNow = { mix: null, open: false, idle: false, muted: false };

test('a layer sounds at its own volume while it is on, and not when off', () => {
  assert.equal(soundLevel({ sound: file, on: true, atRest: false }, quiet), 0.8);
  assert.equal(soundLevel({ sound: file, on: false, atRest: false }, quiet), 0);
  assert.equal(soundLevel({ sound: null, on: true, atRest: false }, quiet), 0);
});

test('the place, the values and the master volume multiply', () => {
  const layer: Sounding = { sound: { ...file, when: 'value' }, on: true, atRest: false, place: 0.5, loudness: 0.5 };
  assert.equal(soundLevel(layer, { ...quiet, mix: { volume: 0.5 } }), 0.8 * 0.5 * 0.5 * 0.5);
  // Loudness only counts for a value sound.
  assert.equal(soundLevel({ ...layer, sound: file }, quiet), 0.4);
});

test('At rest sounds duck while something is open, and go quiet when idle if asked', () => {
  const rest: Sounding = { sound: { play: { file: 'city.mp3' }, volume: 1 }, on: true, atRest: true };
  assert.equal(soundLevel(rest, quiet), 1);
  assert.equal(soundLevel(rest, { ...quiet, open: true }), 0.25, 'the default duck');
  assert.equal(soundLevel(rest, { ...quiet, open: true, mix: { duck: 0 } }), 0);
  assert.equal(soundLevel(rest, { ...quiet, idle: true }), 1, 'idle keeps playing by default');
  assert.equal(soundLevel(rest, { ...quiet, idle: true, mix: { quiet_when_idle: true } }), 0);
  assert.equal(soundLevel(rest, { ...quiet, muted: true }), 0, 'the one mute silences everything');
});

test('only file sounds loop on their own', () => {
  assert.equal(loops(file), true);
  assert.equal(loops({ play: { file: 'bird.wav' }, when: 'tap' }), false);
  assert.equal(loops({ play: { column: 'sound' } }), false);
  assert.equal(loops({ play: { builtin: 'soundscape' } }), false);
});
