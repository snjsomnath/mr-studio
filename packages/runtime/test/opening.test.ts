import assert from 'node:assert/strict';
import { test } from 'node:test';

import { darkness, hasShape, planOpening, progress, wave, PHASES } from '../src/opening.ts';

const line = (x: number) => ({ type: 'LineString', coordinates: [[x, 0], [x + 0.001, 0]] });

test('streets nearer the middle trace in first, and the far ones end the phase (#697)', () => {
  const plan = planOpening([0, 0], { streets: [line(0.01), line(0)], buildings: [], trees: [] });
  assert.deepEqual(plan.streets.map((s) => s.at), [1, 0]);
  assert.equal(progress(0, PHASES.streets, 0), 0);
  assert.equal(progress(PHASES.streets[1], PHASES.streets, 1), 1, 'the farthest street is drawn by the end of its phase');
  assert.ok(progress(0.1, PHASES.streets, 0) > progress(0.1, PHASES.streets, 1));
});

test('the dark holds until the lift and is gone at the end; a table with no streets or buildings fades', () => {
  assert.equal(darkness(0.5), 1);
  assert.equal(darkness(1), 0);
  assert.equal(hasShape(planOpening([0, 0], { streets: [], buildings: [], trees: [{ type: 'Point', coordinates: [0, 0] }] })), false);
});

test('the reveal\'s wave of light runs as the dark lifts and is gone before the build ends (#784)', () => {
  assert.ok(wave(0.5) < 0, 'no wave while the place builds');
  assert.ok(wave(PHASES.lift[0]) > 0 && wave(PHASES.lift[0]) < 1, 'it is running when the dark starts to lift');
  assert.ok(wave(0.95) > 1, 'gone before the end');
  assert.deepEqual(planOpening([11, 57], { streets: [], buildings: [], trees: [] }).centre, [11, 57]);
});

test('the opening lasts as long as the table asks, and the other screens know when it reveals (#775)', async () => {
  const { openingLength, openingMoments, OPENING_LENGTHS, SWEEP_SHARE } = await import('../src/opening-time.ts');
  assert.equal(openingLength(null), OPENING_LENGTHS.normal);
  assert.equal(openingLength({ intro_length: 'long' }), OPENING_LENGTHS.long);
  assert.equal(openingLength({ intro_length: 'forever' }), OPENING_LENGTHS.normal, 'an unknown length is normal');
  const short = openingMoments({ intro_length: 'short' });
  assert.equal(short.reveal, OPENING_LENGTHS.short * PHASES.lift[0], 'the screens light up as the dark lifts');
  assert.equal(short.end, OPENING_LENGTHS.short * (1 + SWEEP_SHARE), 'then the sun sweeps');
  assert.ok(openingMoments({ intro: 'fade' }, false).reveal < short.reveal);
  assert.deepEqual(openingMoments({ intro: 'zoom' }, true), openingMoments({ intro: 'fade' }), 'reduced motion fades');
});

test('the sun crosses the day once and its shadows settle at the time it is now (#775)', async () => {
  const { sunSweep, sweepAt } = await import('../src/opening.ts');
  // Gothenburg, 28 November 2026 at 14:00 local (13:00 UTC).
  const now = Date.UTC(2026, 10, 28, 13);
  const sweep = sunSweep([11.97, 57.7], now)!;
  assert.ok(sweep.morning < now && now < sweep.evening, 'the sun is up');
  const east = sweepAt(sweep, 0.05).sun.azimuth;
  const west = sweepAt(sweep, 0.6).sun.azimuth;
  assert.ok(east < 180 && west > 180, 'from the south east to the south west');
  const settled = sweepAt(sweep, 0.9).sun;
  assert.ok(Math.abs(settled.azimuth - sweepAt({ ...sweep, morning: now, evening: now }, 0.5).sun.azimuth) < 0.5, 'it ends where the sun is now');
  assert.equal(sweepAt(sweep, 1).strength, 0, 'and hands over to the table at rest');
  assert.ok(sweepAt(sweep, 0.4).strength > 0.5);
  // Midwinter at the North Cape: no sun, no sweep.
  assert.equal(sunSweep([25.78, 71.17], Date.UTC(2026, 11, 21, 11)), null);
});

test('buildings keep their height for their shadow, or the scene default', () => {
  const square = { type: 'Polygon', coordinates: [[[0, 0], [0.001, 0], [0.001, 0.001], [0, 0.001], [0, 0]]] };
  const plan = planOpening([0, 0], { streets: [], buildings: [square, square], trees: [], heights: [30, undefined] });
  assert.deepEqual(plan.buildings.map((b) => b.height), [30, 12]);
});

test('the build waits out the quiet start, then gathers speed with the harp to reach the lift on time (#790)', async () => {
  const { buildClock, buildTimeOf, PRELUDE_SHARE, LIFT_AT } = await import('../src/opening-time.ts');
  const { borderAt } = await import('../src/opening.ts');
  assert.equal(buildClock(PRELUDE_SHARE / 2), 0, 'no streets in the quiet start');
  assert.equal(buildClock(LIFT_AT), LIFT_AT, 'the build reaches the lift when the dark lifts');
  assert.equal(buildClock(0.9), 0.9);
  const early = buildClock(PRELUDE_SHARE + 0.1) - buildClock(PRELUDE_SHARE);
  const late = buildClock(LIFT_AT) - buildClock(LIFT_AT - 0.1);
  assert.ok(late > early * 3, 'slow at first, quick near the reveal');
  // Each harp note lands as the build reaches its share.
  for (const f of [0, 0.3, 0.8]) assert.ok(Math.abs(buildClock(buildTimeOf(f)) - f * LIFT_AT) < 1e-9);
  assert.equal(buildTimeOf(0), PRELUDE_SHARE, 'the first note starts the streets');
  // The border is traced by the end of the quiet start, flares at the reveal and is gone at the end.
  assert.equal(borderAt(PRELUDE_SHARE).traced, 1);
  assert.ok(borderAt(0.05).traced < 1);
  assert.ok(borderAt(LIFT_AT + 0.07).glow > borderAt(LIFT_AT - 0.01).glow);
  assert.ok(borderAt(1).glow < 0.01);
});
