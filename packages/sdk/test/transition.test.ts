import assert from 'node:assert/strict';
import { test } from 'node:test';

import { stepTransition, transitionGain } from '../src/draw/transition.ts';

test('a slide takes its place’s transition, else the slideshow’s, else a 0.7 s fade', () => {
  const show = { settings: { transition: 'dip', transition_s: 2 }, places: [{}, { transition: 'cut' as const }, { transition_s: 30 }] };
  assert.deepEqual(stepTransition(show, 0), { kind: 'dip', seconds: 2 });
  assert.deepEqual(stepTransition(show, 1), { kind: 'cut', seconds: 0 });
  assert.deepEqual(stepTransition(show, 2), { kind: 'dip', seconds: 10 });
  assert.deepEqual(stepTransition(undefined, 0), { kind: 'fade', seconds: 0.7 });
  assert.deepEqual(stepTransition({ settings: { transition_s: 0 }, places: [{}] }, 0), { kind: 'cut', seconds: 0 });
});

test('a fade crosses over, a dip goes through the empty map', () => {
  assert.equal(transitionGain('fade', 'in', 0), 0);
  assert.equal(transitionGain('fade', 'in', 1), 1);
  assert.equal(transitionGain('fade', 'in', 0.5) + transitionGain('fade', 'out', 0.5), 1);
  assert.equal(transitionGain('dip', 'out', 0.5), 0);
  assert.equal(transitionGain('dip', 'in', 0.5), 0);
  assert.equal(transitionGain('dip', 'in', 1), 1);
  assert.equal(transitionGain('cut', 'out', 0), 0);
});
