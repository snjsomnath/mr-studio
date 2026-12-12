import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readTime, readTimeRange, combineDateTime, readTimeColumn, describeTime, setTableTimeZone, tableTimeZone } from '../src/time/time-read.ts';

const SE = { zone: 'Europe/Stockholm' };
const utc = (s: string) => Date.parse(s);
const near = utc('2026-11-30T12:00:00Z');

test('ISO with and without a zone', () => {
  assert.deepEqual(readTime('2026-12-05T19:00', SE), { value: utc('2026-12-05T18:00:00Z'), kind: 'instant' });
  assert.equal(readTime('2026-12-05 19:00', SE)!.value, utc('2026-12-05T18:00:00Z'));
  assert.equal(readTime('2026-12-05 19:00:30.5', SE)!.value, utc('2026-12-05T18:00:30.500Z'));
  assert.equal(readTime('2026-12-05T19:00Z', SE)!.value, utc('2026-12-05T19:00:00Z'));
  assert.equal(readTime('2026-12-05T19:00+01:00', SE)!.value, utc('2026-12-05T18:00:00Z'));
  assert.equal(readTime('2026-12-05T19:00:00-0500', SE)!.value, utc('2026-12-06T00:00:00Z'));
  assert.deepEqual(readTime('2026-12-05', SE), { value: utc('2026-12-04T23:00:00Z'), kind: 'date' });
});

test('summer time is the zone\'s, not the computer\'s', () => {
  assert.equal(readTime('2026-07-01 12:00', SE)!.value, utc('2026-07-01T10:00:00Z'));
  assert.equal(readTime('2026-03-29 03:30', SE)!.value, utc('2026-03-29T01:30:00Z'));
  assert.equal(readTime('2026-07-01 12:00', { zone: 'America/New_York' })!.value, utc('2026-07-01T16:00:00Z'));
});

test('iCal basic form', () => {
  assert.equal(readTime('20261205T190000Z', SE)!.value, utc('2026-12-05T19:00:00Z'));
  assert.equal(readTime('20261205T190000', SE)!.value, utc('2026-12-05T18:00:00Z'));
  assert.equal(readTime('20261205', SE)!.kind, 'date');
});

test('day first, month first, dotted', () => {
  assert.equal(readTime('05/12/2026', SE)!.value, utc('2026-12-04T23:00:00Z'));
  assert.equal(readTime('05/12/2026', { ...SE, order: 'mdy' })!.value, utc('2026-05-11T22:00:00Z'));
  assert.equal(readTime('25/12/2026', { ...SE, order: 'mdy' })!.value, utc('2026-12-24T23:00:00Z'));
  assert.equal(readTime('5.12.2026 19.00', SE)!.value, utc('2026-12-05T18:00:00Z'));
  assert.equal(readTime('2026/12/05', SE)!.kind, 'date');
  assert.equal(readTime('31/02/2026', SE), null);
});

test('month and day names in Swedish and English', () => {
  assert.equal(readTime('5 december 2026', SE)!.value, utc('2026-12-04T23:00:00Z'));
  assert.equal(readTime('lör 5 dec 2026 kl 19.30', SE)!.value, utc('2026-12-05T18:30:00Z'));
  assert.equal(readTime('Saturday 5 December 2026 at 7:30 pm', SE)!.value, utc('2026-12-05T18:30:00Z'));
  assert.equal(readTime('December 5, 2026 7pm', SE)!.value, utc('2026-12-05T18:00:00Z'));
  assert.equal(readTime('1 maj 2027', SE)!.value, utc('2027-04-30T22:00:00Z'));
  assert.equal(readTime('5 dec', { ...SE, near })!.value, utc('2026-12-04T23:00:00Z'));
  assert.equal(readTime('15 jan', { ...SE, near })!.value, utc('2027-01-14T23:00:00Z'));
});

test('times of day', () => {
  assert.deepEqual(readTime('19:00', SE), { value: 19 * 60, kind: 'time' });
  assert.equal(readTime('19.30', SE)!.value, 19 * 60 + 30);
  assert.equal(readTime('kl 19', SE)!.value, 19 * 60);
  assert.equal(readTime('7pm', SE)!.value, 19 * 60);
  assert.equal(readTime('12:15 AM', SE)!.value, 15);
  assert.equal(readTime('25:00', SE), null);
});

test('numbers: Unix seconds, ms, Excel, years, plain', () => {
  assert.equal(readTime(1796065200, SE)!.value, 1796065200000);
  assert.equal(readTime('1796065200000', SE)!.value, 1796065200000);
  assert.deepEqual(readTime(2026, SE), { value: 2026, kind: 'year' });
  assert.deepEqual(readTime(42, SE), { value: 42, kind: 'number' });
  assert.equal(readTime(46361, { numbers: 'excel' })!.value, utc('2026-12-05T00:00:00Z'));
});

test('not a time is null, never a guess', () => {
  for (const v of ['', 'Concert Hall', 'abc 12', 'Mon', null, undefined, {}, '2026-13-01']) assert.equal(readTime(v, SE), null, String(v));
});

test('ranges', () => {
  const r = readTimeRange('30 nov – 28 mar', { ...SE, near })!;
  assert.equal(r.start.value, utc('2026-11-29T23:00:00Z'));
  assert.equal(r.end!.value, utc('2027-03-27T23:00:00Z'));
  const c = readTimeRange('19:00–21:00', SE)!;
  assert.deepEqual([c.start.value, c.end!.value], [1140, 1260]);
  const d = readTimeRange('5 dec 2026 19:00 - 21:30', SE)!;
  assert.equal(d.end!.value, utc('2026-12-05T20:30:00Z'));
  const n = readTimeRange('2026-12-05 22:00 - 01:00', SE)!;
  assert.equal(n.end!.value, utc('2026-12-06T00:00:00Z'));
  const i = readTimeRange('2026-12-05T19:00/2026-12-05T21:00', SE)!;
  assert.equal(i.end!.value, utc('2026-12-05T20:00:00Z'));
  assert.equal(readTimeRange('2026-12-05', SE)!.end, null);
});

test('date and time from two columns', () => {
  assert.equal(combineDateTime('2026-12-05', '19:00', SE)!.value, utc('2026-12-05T18:00:00Z'));
  assert.equal(combineDateTime('2026-12-05', '', SE)!.kind, 'date');
  assert.equal(combineDateTime('nope', '19:00', SE), null);
});

test('column reading finds the order, numbers and what didn\'t read', () => {
  const us = readTimeColumn(['12/25/2026', '01/02/2026', ''], SE);
  assert.equal(us.order, 'mdy');
  assert.equal(us.ambiguous, false);
  const both = readTimeColumn(['05/04/2026', '01/02/2026'], SE);
  assert.equal(both.ambiguous, true);
  const mixed = readTimeColumn(['2026-12-05', 'soon', '2026-12-06'], SE);
  assert.deepEqual([mixed.kind, mixed.read, mixed.of, mixed.unreadable], ['date', 2, 3, [1]]);
  assert.equal(readTimeColumn([1796065200, 1796068800], SE).numbers, 'seconds');
});

test('describe a read time back to the author', () => {
  const t = readTime('2026-12-05 19:00', SE)!;
  assert.equal(describeTime(t, SE), 'Sat 5 Dec 2026, 19:00, Stockholm time');
  assert.equal(describeTime({ value: 1140, kind: 'time' }, SE), '19:00 every day');
});

test('the table zone is used when none is given', () => {
  setTableTimeZone('Asia/Tokyo');
  assert.equal(tableTimeZone(), 'Asia/Tokyo');
  assert.equal(readTime('2026-12-05 19:00')!.value, utc('2026-12-05T10:00:00Z'));
  setTableTimeZone('Not/AZone');
  assert.notEqual(tableTimeZone(), 'Not/AZone');
  setTableTimeZone(null);
});
