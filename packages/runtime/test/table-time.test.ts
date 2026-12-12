import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { LayerManifest } from '@mrstudio/sdk';
import { followerPatch, setTableTime, tableTime, wallClock } from '../src/shared/table-time.ts';

const sunlight = {
  id: 'sunlight',
  controls: [
    { id: 'hour', type: 'range', min: 0, max: 24, step: 0.05, clock: 'hour' },
    { id: 'date', type: 'date', clock: 'date' },
    { id: 'play', type: 'toggle', clock: 'play' },
  ],
} as unknown as LayerManifest;

test('the table time is the hour and day at the table', () => {
  assert.deepEqual(wallClock(Date.parse('2026-12-05T20:30:00+01:00'), 'Europe/Stockholm'), { hour: 20.5, date: '2026-12-05' });
  assert.deepEqual(wallClock(Date.parse('2026-12-05T23:30:00Z'), 'Europe/Stockholm'), { hour: 0.5, date: '2026-12-06' }, 'past midnight at the table');
});

test('a layer with an hour and a day follows the table time, and stops its own play (#836)', () => {
  const at = Date.parse('2026-12-05T20:30:00+01:00');
  assert.deepEqual(followerPatch(sunlight, { hour: 12, date: '2026-06-21', play: true }, at, 'Europe/Stockholm'), { hour: 20.5, date: '2026-12-05', play: false });
  assert.equal(followerPatch(sunlight, { hour: 20.5, date: '2026-12-05', play: false }, at, 'Europe/Stockholm'), null, 'already there');
  assert.equal(followerPatch({ id: 'x', controls: [] } as unknown as LayerManifest, {}, at, 'Europe/Stockholm'), null, 'a layer without an hour does not follow');
});

test('one layer holds the table time while it sets it, and a layer does not follow itself', () => {
  const events = {};
  const other = {};
  setTableTime(events, 1000);
  setTableTime(other, 2000);
  assert.equal(tableTime(), 1000, 'the first holds it');
  assert.equal(tableTime(events), null);
  setTableTime(events, null);
  assert.equal(tableTime(), null);
  setTableTime(other, 2000);
  assert.equal(tableTime(), 2000);
  setTableTime(other, null);
});
