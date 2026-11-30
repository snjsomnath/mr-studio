import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventStrength, eventTimeLabel, inRange, periodRange } from '../src/event-time.ts';
import { timeReveal } from '../src/marks.ts';
import { setTableTimeZone } from '../src/time-read.ts';

setTableTimeZone('Europe/Stockholm');
const T = (iso: string) => Date.parse(iso);
const start = T('2026-12-05T18:00:00Z'); // 19:00 in Göteborg
const end = T('2026-12-05T20:00:00Z');

test('an item comes up faintly, starts, is on, then winds down', () => {
  assert.equal(eventStrength(start, end, start - 61 * 60000).phase, 'off');
  const coming = eventStrength(start, end, start - 30 * 60000);
  assert.equal(coming.phase, 'coming');
  assert.ok(coming.alpha > 0.2 && coming.alpha < 0.5);
  assert.ok(eventStrength(start, end, start - 5 * 60000).alpha > coming.alpha, 'brightens towards its start');
  assert.deepEqual(eventStrength(start, end, start), { alpha: 1, fresh: 1, phase: 'starting' });
  assert.equal(eventStrength(start, end, start + 1000).phase, 'starting');
  assert.equal(eventStrength(start, end, start + 3000).phase, 'on');
  // At an hour per second, the start moment is two hours of play head.
  assert.equal(eventStrength(start, end, start + 60 * 60000, {}, 3600000).phase, 'starting');
  const winding = eventStrength(start, end, end + 10 * 60000);
  assert.equal(winding.phase, 'winding');
  assert.ok(winding.alpha > 0 && winding.alpha < 0.5);
  assert.equal(eventStrength(start, end, end + 21 * 60000).alpha, 0);
});

test('long-running items are calmer, and an item without an end lasts two hours', () => {
  const exhibition = eventStrength(T('2026-11-01T10:00:00Z'), T('2027-01-31T16:00:00Z'), start);
  assert.equal(exhibition.alpha, 0.5);
  assert.equal(eventStrength(start, null, start + 119 * 60000).phase, 'on');
  assert.equal(eventStrength(start, null, start + 141 * 60000).phase, 'off');
});

test('labels', () => {
  assert.equal(eventTimeLabel(start, 'Europe/Stockholm'), 'Sat 5 Dec, 19:00');
  assert.equal(eventTimeLabel(start, 'Europe/Stockholm', true), 'Sat 19:00');
});

test('the same play head gives the same picture, back or forth', () => {
  const at = start + 37 * 60000;
  assert.deepEqual(eventStrength(start, end, at), eventStrength(start, end, at));
});

test('periods at the table: tonight, this weekend, next 7 days, dates', () => {
  const iso = (r: [number, number]) => r.map((v) => new Date(v).toISOString());
  // Thursday 3 Dec 2026, 14:00 in Göteborg.
  const thu = T('2026-12-03T13:00:00Z');
  assert.deepEqual(iso(periodRange('tonight', thu)), ['2026-12-03T16:00:00.000Z', '2026-12-04T02:00:00.000Z']);
  assert.deepEqual(iso(periodRange('weekend', thu)), ['2026-12-04T16:00:00.000Z', '2026-12-06T23:00:00.000Z']);
  // Sunday afternoon is still this weekend; 01:00 on Saturday is still Friday night.
  assert.deepEqual(iso(periodRange('weekend', T('2026-12-06T14:00:00Z'))), ['2026-12-04T16:00:00.000Z', '2026-12-06T23:00:00.000Z']);
  assert.deepEqual(iso(periodRange('tonight', T('2026-12-05T00:30:00Z'))), ['2026-12-04T16:00:00.000Z', '2026-12-05T02:00:00.000Z']);
  assert.deepEqual(iso(periodRange('next7', thu)), ['2026-12-02T23:00:00.000Z', '2026-12-09T23:00:00.000Z']);
  assert.deepEqual(iso(periodRange('custom', thu, { from: '2026-12-24', to: '2026-12-26' })), ['2026-12-23T23:00:00.000Z', '2026-12-26T23:00:00.000Z']);
  assert.deepEqual(iso(periodRange('custom', thu, { from: '2026-12-05T17:00', to: '2026-12-06T01:00' })), ['2026-12-05T16:00:00.000Z', '2026-12-06T00:00:00.000Z']);
  // Over the change to summer time the evening still starts at 17:00.
  assert.equal(new Date(periodRange('tonight', T('2027-03-28T12:00:00Z'))[0]).toISOString(), '2027-03-28T15:00:00.000Z');
  assert.equal(inRange(start, end, periodRange('tonight', T('2026-12-05T10:00:00Z'))), true);
  assert.equal(inRange(start, end, periodRange('tonight', thu)), false);
});

test('a CSV of events with start and end gets the same envelope and period as a feed', () => {
  const rows = [
    { name: 'Konsert', start: '2026-12-05 19:00', end: '2026-12-05 21:00' },
    { name: 'Next week', start: '2026-12-12 19:00', end: '2026-12-12 21:00' },
  ];
  const now = T('2026-12-05T10:00:00Z');
  let held = 0;
  const reveal = timeReveal(rows, { column: 'start', end_column: 'end', period: 'tonight', now: () => now, position: () => held })!;
  // Tonight runs 17:00 to 03:00: the concert at 19:00 is 20% in.
  held = 0.2;
  assert.equal(reveal.at(rows[0], 0).alpha, 1);
  assert.equal(reveal.at(rows[1], 0).alpha, 0, 'outside the period');
  held = 0;
  assert.equal(reveal.at(rows[0], 0).alpha, 0, 'at 17:00 it is two hours off');
  held = 0.15;
  const coming = reveal.at(rows[0], 0).alpha;
  assert.ok(coming > 0 && coming < 0.5, 'at 18:30 it is coming up');
  assert.equal(reveal.label(0), 'Sat 18:30');
});
