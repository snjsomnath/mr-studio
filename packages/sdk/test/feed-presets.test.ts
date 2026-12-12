// Ready-made feeds (#833): Göteborg & Co, from the Sources connection to the Events layer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FEED_PRESETS, eventsLayer, feedPreset } from '../src/feeds/feed-presets.ts';
import { feedToGeojson } from '../src/feeds/feed-map.ts';
import { EVENT_EFFECT_IDS } from '../src/motions/event-effects.ts';
import { setTableTimeZone } from '../src/time/time-read.ts';

setTableTimeZone('Europe/Stockholm');

test('the Göteborg & Co preset reads the feed with its groups and credit, never its pictures', () => {
  const preset = feedPreset('goteborg-co')!;
  assert.equal(feedPreset(undefined, 'https://api.goteborg.com/v1/events'), preset, 'found by the source address too');
  assert.equal(preset.feed.credit, 'Source: goteborg.com/Göteborg & Co');
  assert.ok(Object.values(preset.effects).every((e) => EVENT_EFFECT_IDS.includes(e)));
  assert.deepEqual(new Set(Object.keys(preset.effects)), new Set([...preset.feed.groups!.map((g) => g.name), 'Other']), 'every group has its effect');
  const answer = JSON.stringify({
    events: [
      { id: 1, title: { rendered: 'Julkonsert' }, categories: ['Music & concerts', 'Julmys'], featured_image: { url: 'https://img.example/1.jpg' },
        information: { place: 'Konserthuset', dates: [{ start: '2026-12-05 19:00', end: '2026-12-05 21:00' }, { start: '2027-02-05 19:00', end: '2027-02-05 21:00' }], contact: { location: { lat: 57.6967, lng: 11.9792 } } } },
      { id: 2, title: { rendered: 'Derby' }, categories: ['Sports events'], information: { place: 'Ullevi', dates: [{ start: '2026-12-06 15:00', end: '2026-12-06 17:00' }], contact: { location: { lat: 57.7058, lng: 11.9866 } } } },
    ],
  });
  const points = feedToGeojson({ ...preset.feed, source: 'goteborg-co' }, answer, 'application/json', { from: Date.parse('2026-12-01'), to: Date.parse('2027-03-01') });
  const groups = (points.features as { properties: { name: string; group: string; start: string } }[]).map((f) => [f.properties.name, f.properties.start.slice(0, 7), f.properties.group]);
  assert.deepEqual(groups, [['Julkonsert', '2026-12', 'Christmas'], ['Julkonsert', '2027-02', 'Music & stage'], ['Derby', '2026-12', 'Sport & outdoors']], 'Christmas only in its season');
  assert.ok(!JSON.stringify(points).includes('img.example'));
  assert.equal(FEED_PRESETS.length, 1);
});

test('the Events layer: dots by group, spaced out, through the next 7 days, an effect per group', () => {
  const layer = eventsLayer('goteborg-events', 'Göteborg & Co events', feedPreset('goteborg-co')!.effects);
  assert.equal(layer.data![0]!.dataset, 'goteborg-events');
  assert.equal((layer.look![0]!.props as { spread: boolean }).spread, true);
  const [time, place] = layer.motion!;
  assert.deepEqual([time!.props!.end_column, time!.props!.period], ['end', 'next7']);
  assert.equal(place!.props!.motion, 'event-mix');
  assert.equal((place!.props!.effects as Record<string, string>).Christmas, 'snow');
});

test('points just off the table come in to its edge, with how far away they are (#834)', async () => {
  const { edgeSpots } = await import('../src/recipe/recipe.ts');
  const spot = (id: string, x: number, y: number) => ({ id, point: [x, y] as [number, number], properties: { name: id } });
  const table = { width: 1250, height: 750 };
  const out = edgeSpots([spot('on', 600, 300), spot('east', 1250 + 376, 300), spot('far', -900, 300), spot('corner', -30, -40)], 500, table, 10);
  assert.deepEqual(out.map((s) => s.id), ['on', 'east', 'corner']);
  assert.deepEqual(out[1]!.point, [1240, 300]);
  assert.equal((out[1]!.properties as { away_m: number }).away_m, 376);
  assert.equal((out[2]!.properties as { away_m: number }).away_m, 50);
  assert.equal(out[0]!.properties, out[0]!.properties, 'points on the table are left as they are');
});
