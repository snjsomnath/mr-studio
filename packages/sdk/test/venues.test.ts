import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findVenue, placeItems, readPosition, readVenues, venueKey, venuesCsv } from '../src/feeds/venues.ts';
import { feedToGeojson } from '../src/feeds/feed-map.ts';

const venues = readVenues('name,aliases,lon,lat\nGöteborgs Konserthus,Konserthuset|The Concert Hall,11.9806,57.6968\nLiseberg,,11.9925,57.6952\nBroken,,x,57\n');

test('a venue list is read, rows without a position left out', () => {
  assert.equal(venues.length, 2);
  assert.deepEqual(venues[0]!.aliases, ['Konserthuset', 'The Concert Hall']);
  assert.deepEqual(readVenues(venuesCsv(venues)), venues);
});

test('venues match on name, alias or address, without accents or case', () => {
  assert.equal(venueKey('Göteborgs  Konserthus!'), 'goteborgs konserthus');
  assert.equal(findVenue(venues, 'GÖTEBORGS KONSERTHUS')?.name, 'Göteborgs Konserthus');
  assert.equal(findVenue(venues, 'Concert Hall')?.name, 'Göteborgs Konserthus');
  assert.equal(findVenue(venues, '', 'Liseberg, Örgrytevägen 5')?.name, 'Liseberg');
  assert.equal(findVenue(venues, 'Ullevi'), null);
});

test('items without coordinates take their venue; the rest are listed, most named first', () => {
  const item = (place: string, lon: number | null = null) => ({ place, address: '', lon, lat: lon === null ? null : 57 });
  const { items, unknown } = placeItems([item('Konserthuset'), item('Ullevi'), item('Ullevi'), item('Nya Ullevi', 12), item('Slottsskogen')], venues);
  assert.deepEqual([items[0]!.lon, items[0]!.lat], [11.9806, 57.6968]);
  assert.equal(items[3]!.lon, 12);
  assert.deepEqual(unknown.map((u) => [u.place, u.count]), [['Ullevi', 2], ['Slottsskogen', 1]]);
});

test('a pasted position is read lat first, or from a map link', () => {
  assert.deepEqual(readPosition('57.6968, 11.9806'), { lat: 57.6968, lon: 11.9806 });
  assert.deepEqual(readPosition('57,6968 11,9806'), { lat: 57.6968, lon: 11.9806 });
  assert.deepEqual(readPosition('https://www.openstreetmap.org/#map=17/57.69680/11.98060'), { lat: 57.6968, lon: 11.9806 });
  assert.deepEqual(readPosition('https://www.google.com/maps/@57.6968,11.9806,17z'), { lat: 57.6968, lon: 11.9806 });
  assert.deepEqual(readPosition('120.5, 57'), { lat: 57, lon: 120.5 });
  assert.equal(readPosition('Konserthuset'), null);
});

test('a feed that only names venues shows once they are placed', () => {
  const text = JSON.stringify([{ id: 'a', title: 'Symphony', start: '2026-12-05T19:00:00+01:00', venue: 'Konserthuset' }, { id: 'b', title: 'Match', start: '2026-12-05T15:00:00+01:00', venue: 'Ullevi' }]);
  const feed = { source: 's', mapping: { id: 'id', title: 'title', start: 'start', place: 'venue' } };
  const window = { from: Date.UTC(2026, 11, 1), to: Date.UTC(2026, 11, 31) };
  const out = feedToGeojson(feed, text, 'application/json', window, venues);
  assert.equal(out.features.length, 1);
  assert.equal(out.unplaced, 1);
  assert.deepEqual(out.unknown?.map((u) => u.place), ['Ullevi']);
});
