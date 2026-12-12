// Occurrences (#824): date lists, iCal repeat rules and weekly opening hours into one row per time on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { occurrencesOf, readOpeningHours, rruleStarts } from '../src/time/occurrences.ts';
import { readTime } from '../src/time/time-read.ts';

const zone = 'Europe/Stockholm';
const at = (s: string) => readTime(s, { zone })!.value;
const local = (ms: number) => new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short', timeStyle: 'short' }).format(new Date(ms));

test('a concert on two dates is two occurrences with the parent id', () => {
  const o = occurrencesOf({ id: 'c', start: at('2026-12-05 19:00'), end: at('2026-12-06 17:00'), dates: [[at('2026-12-05 19:00'), at('2026-12-05 21:00')], [at('2026-12-06 15:00'), at('2026-12-06 17:00')]] }, { from: at('2026-12-01'), to: at('2027-01-01'), zone });
  assert.deepEqual(o.map((x) => [x.id, x.parent, local(x.start), local(x.end!)]), [
    ['c#0', 'c', '2026-12-05 19:00', '2026-12-05 21:00'],
    ['c#1', 'c', '2026-12-06 15:00', '2026-12-06 17:00'],
  ]);
});

test('a three-month exhibition open Tue–Sun 11–17 is one occurrence per open day', () => {
  const hours = readOpeningHours('Tue–Sun 11–17')!;
  assert.deepEqual([...hours.keys()].sort(), [0, 2, 3, 4, 5, 6]);
  const item = { id: 'x', start: at('2026-12-01'), end: at('2027-03-01'), repeat: 'Tue–Sun 11–17' };
  const o = occurrencesOf(item, { from: at('2026-11-30'), to: at('2027-03-31'), zone });
  // Dec 1 2026 (a Tuesday) to Feb 28 2027: 90 days, 12 Mondays closed.
  assert.equal(o.length, 90 - 12);
  assert.equal(local(o[0]!.start), '2026-12-01 11:00');
  assert.equal(local(o[0]!.end!), '2026-12-01 17:00');
  assert.ok(o.every((x) => new Date(x.start).getUTCDay() !== 1), 'closed on Mondays');
  // Only the window: the next week.
  assert.equal(occurrencesOf(item, { from: at('2026-12-07'), to: at('2026-12-13 23:59'), zone }).length, 6);
});

test('Swedish hours with several parts, and hours past midnight', () => {
  const hours = readOpeningHours('mån–fre 10.00–18.00, lör 11–16, sön stängt')!;
  assert.deepEqual(hours.get(1), [[600, 1080]]);
  assert.deepEqual(hours.get(6), [[660, 960]]);
  assert.equal(hours.get(0), undefined);
  assert.deepEqual(readOpeningHours('Fri-Sat 22-03')!.get(5), [[1320, 1620]]);
  assert.equal(readOpeningHours('Konserthuset'), null);
});

test('a weekly RRULE keeps its wall-clock time across the change to winter time, and skips EXDATE', () => {
  const first = at('2026-10-15 19:00');
  const starts = rruleStarts(first, 'FREQ=WEEKLY;COUNT=4', { to: at('2027-01-01'), zone, max: 100, exdates: [at('2026-10-29 19:00')] })!;
  assert.deepEqual(starts.map(local), ['2026-10-15 19:00', '2026-10-22 19:00', '2026-11-05 19:00']);
  const byday = rruleStarts(at('2026-12-01 18:00'), 'FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20261211T000000Z', { to: at('2027-01-01'), zone, max: 100 })!;
  assert.deepEqual(byday.map(local), ['2026-12-01 18:00', '2026-12-03 18:00', '2026-12-08 18:00', '2026-12-10 18:00']);
  assert.equal(rruleStarts(first, 'FREQ=DAILY;INTERVAL=2;COUNT=3', { to: at('2027-01-01'), zone, max: 100 })!.map(local)[2], '2026-10-19 19:00');
  assert.deepEqual(rruleStarts(at('2026-01-31 10:00'), 'FREQ=MONTHLY;COUNT=3', { to: at('2027-01-01'), zone, max: 100 })!.map(local), ['2026-01-31 10:00', '2026-03-31 10:00', '2026-05-31 10:00']);
  assert.equal(rruleStarts(first, 'FREQ=MONTHLY;BYDAY=2TU', { to: at('2027-01-01'), zone, max: 100 }), null, 'not read, never guessed');
});

test('an RRULE item gives its occurrences with its length, inside the window', () => {
  const o = occurrencesOf({ id: 'jazz', start: at('2026-12-05 19:00'), end: at('2026-12-05 21:30'), dates: [[at('2026-12-05 19:00'), at('2026-12-05 21:30')]], repeat: 'FREQ=WEEKLY;COUNT=4' }, { from: at('2026-12-10'), to: at('2027-01-31'), zone });
  assert.deepEqual(o.map((x) => [local(x.start), local(x.end!)]), [['2026-12-12 19:00', '2026-12-12 21:30'], ['2026-12-19 19:00', '2026-12-19 21:30'], ['2026-12-26 19:00', '2026-12-26 21:30']]);
});

test('a plain item is itself, if the window holds it', () => {
  assert.equal(occurrencesOf({ id: 'a', start: at('2026-12-05 19:00'), end: null }, { from: at('2026-12-01'), to: at('2026-12-31'), zone }).length, 1);
  assert.equal(occurrencesOf({ id: 'a', start: at('2026-12-05 19:00'), end: null }, { from: at('2027-01-01'), to: at('2027-02-01'), zone }).length, 0);
  assert.equal(occurrencesOf({ id: 'a', start: null, end: null }).length, 0);
});
