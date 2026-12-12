import assert from 'node:assert/strict';
import { test } from 'node:test';

import { darkness, hasShape, MOST, planOpening, progress, wave, PHASES } from '../src/present/opening/opening.ts';

const line = (x: number) => ({ type: 'LineString', coordinates: [[x, 0], [x + 0.001, 0]] });

test('streets nearer the middle trace in first, and the far ones end the phase (#697)', () => {
  const plan = planOpening([0, 0], { streets: [line(0.01), line(0)], buildings: [], trees: [] });
  assert.deepEqual(plan.streets.map((s) => s.at), [1, 0]);
  assert.equal(progress(0, PHASES.streets, 0), 0);
  assert.equal(progress(PHASES.streets[1], PHASES.streets, 1), 1, 'the farthest street is drawn by the end of its phase');
  assert.ok(progress(0.1, PHASES.streets, 0) > progress(0.1, PHASES.streets, 1));
});

test('a site with more than the budget keeps its longest streets, largest buildings and trees from all over, not the first in the file (#874)', () => {
  const n = MOST + 500;
  // The first lines in the file are short ones at one end; long ones are spread over the rest.
  const streets = Array.from({ length: n }, (_, i) => ({ type: 'LineString', coordinates: [[i * 0.001, 0], [i * 0.001 + (i < 500 ? 0.0001 : 0.001), 0]] }));
  const square = (x: number, s: number) => ({ type: 'Polygon', coordinates: [[[x, 0], [x + s, 0], [x + s, s], [x, s], [x, 0]]] });
  const buildings = Array.from({ length: n }, (_, i) => square(i * 0.001, i < 500 ? 0.0001 : 0.0005));
  const trees = Array.from({ length: n * 3 }, (_, i) => ({ type: 'Point', coordinates: [i * 0.001, 0] }));
  const plan = planOpening([0, 0], { streets, buildings, trees });
  assert.ok(plan.streets.every((s) => s.line[0]![0] >= 0.5 - 1e-9 || s.line[1]![0] >= 0.5), 'the short ones are the ones left out');
  assert.equal(plan.buildings.length, MOST);
  assert.ok(plan.buildings.every((b) => b.ring[1]![0] - b.ring[0]![0] > 0.0004), 'the small ones are the ones left out');
  assert.equal(plan.trees.length, MOST);
  assert.ok(Math.max(...plan.trees.map((t) => t.point[0])) > n * 3 * 0.001 * 0.99, 'trees reach the far end of the list');
  assert.ok(plan.trees.some((t) => t.at === 1), 'the build still reaches the far edge');
});

test('the dark holds until the lift and is gone at the end; a table with no streets or buildings fades', () => {
  assert.equal(darkness(0.5), 1);
  assert.equal(darkness(1), 0);
  assert.equal(hasShape(planOpening([0, 0], { streets: [], buildings: [], trees: [{ type: 'Point', coordinates: [0, 0] }] })), false);
});

test('the reveal\'s wave of light runs as the dark lifts and is gone before the build ends (#784)', () => {
  assert.ok(wave(0.5) < 0, 'no wave while the place builds');
  assert.ok(wave(PHASES.lift[0]) > 0 && wave(PHASES.lift[0]) < 1, 'it is running when the dark starts to lift');
  assert.ok(wave(0.99) > 1, 'gone before the end');
  assert.deepEqual(planOpening([11, 57], { streets: [], buildings: [], trees: [] }).centre, [11, 57]);
});

test('the opening lasts as long as the table asks, and the other screens know when it reveals (#775)', async () => {
  const { openingLength, openingMoments, OPENING_LENGTHS } = await import('../src/present/opening/opening-time.ts');
  assert.equal(openingLength(null), OPENING_LENGTHS.normal);
  assert.equal(openingLength({ intro_length: 'long' }), OPENING_LENGTHS.long);
  assert.equal(openingLength({ intro_length: 'forever' }), OPENING_LENGTHS.normal, 'an unknown length is normal');
  const short = openingMoments({ intro_length: 'short' });
  assert.equal(short.reveal, OPENING_LENGTHS.short * PHASES.lift[0], 'the screens light up as the dark lifts');
  assert.equal(short.end, OPENING_LENGTHS.short, 'and it ends with the build: no sun sweep after it (#816)');
  assert.equal(OPENING_LENGTHS.normal, 5500, 'the quiet start trimmed by 2 s (#816)');
  assert.ok(openingMoments({ intro: 'fade' }, false).reveal < short.reveal);
  assert.deepEqual(openingMoments({ intro: 'zoom' }, true), openingMoments({ intro: 'fade' }), 'reduced motion fades');
});

test('the build waits out the quiet start, then gathers speed with the harp to reach the lift on time (#790)', async () => {
  const { buildClock, buildTimeOf, PRELUDE_SHARE, LIFT_AT, LIFT_BUILD, OPENING_LENGTHS } = await import('../src/present/opening/opening-time.ts');
  const { borderAt } = await import('../src/present/opening/opening.ts');
  assert.equal(buildClock(PRELUDE_SHARE / 2), 0, 'no streets in the quiet start');
  assert.ok(Math.abs(buildClock(LIFT_AT) - LIFT_BUILD) < 1e-9, 'the build reaches the lift when the dark lifts');
  assert.ok(Math.abs(buildClock(1) - 1) < 1e-9);
  // The chord rings as long after the lift as it did before the trim (#816): 1.35 s at normal.
  assert.ok(Math.abs(OPENING_LENGTHS.normal * (1 - LIFT_AT) - 1350) < 5);
  assert.ok(buildClock(PRELUDE_SHARE + 0.01) > 0, 'the streets set off as the quiet start ends');
  const early = buildClock(PRELUDE_SHARE + 0.1) - buildClock(PRELUDE_SHARE);
  const late = buildClock(LIFT_AT) - buildClock(LIFT_AT - 0.1);
  assert.ok(late > early * 1.5, 'gathering speed towards the reveal');
  // Each harp note lands as the build reaches its share.
  for (const f of [0, 0.3, 0.8]) assert.ok(Math.abs(buildClock(buildTimeOf(f)) - f * LIFT_BUILD) < 1e-9);
  assert.ok(Math.abs(buildTimeOf(0) - PRELUDE_SHARE) < 1e-9, 'the first note starts the streets');
  assert.ok(Math.abs(buildTimeOf(1) - LIFT_AT) < 1e-9);
  // The border is traced by the end of the quiet start, flares at the reveal and is gone at the end.
  assert.equal(borderAt(PRELUDE_SHARE).traced, 1);
  assert.ok(borderAt(0.05).traced < 1);
  assert.ok(borderAt(LIFT_AT + 0.07).glow > borderAt(LIFT_AT - 0.01).glow);
  assert.ok(borderAt(1).glow < 0.01);
});
