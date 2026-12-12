// Field mapping (#822): guessed from names and values, then rows become points on the table.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guessMapping, mapRows, itemsToGeojson, fieldsOf, feedToGeojson, setSiteFeeds, feedAt, mappingHasTimes } from '../src/feeds/feed-map.ts';
import { readRows } from '../src/data/readers.ts';
import { setTableTimeZone } from '../src/time/time-read.ts';

setTableTimeZone('Europe/Stockholm');

// The shape of api.goteborg.com/v1/events (2026-11-30), cut down. No pictures are kept.
const GOTEBORG = JSON.stringify({
  events: [
    {
      id: 101, slug: 'julkonsert', title: { rendered: 'Julkonsert &#8211; Göteborgs Symfoniker' }, link: 'https://www.goteborg.com/evenemang/julkonsert',
      featured_image: { url: 'https://img.example/photo.jpg', photographer: 'N.N.' },
      information: { place: 'Konserthuset', dates: [{ start: '2026-12-05 19:00', end: '2026-12-05 21:00' }, { start: '2026-12-06 15:00', end: '2026-12-06 17:00' }],
        contact: { location: { lat: 57.6967, lng: 11.9792, address: 'Götaplatsen 8' } } },
      pricing: { free: false }, _embedded: { 'wp:term': [[{ name: 'Music & concerts' }]] },
    },
    {
      id: 102, slug: 'lucia', title: { rendered: 'Lucia i Domkyrkan' }, link: 'https://www.goteborg.com/evenemang/lucia',
      information: { place: 'Domkyrkan', dates: [{ start: '2026-12-13', end: '' }], contact: { location: { lat: '', lng: '', address: 'Kungsgatan 20' } } },
      pricing: { free: true },
    },
  ],
});

test('the Göteborg & Co shape is mapped without help', () => {
  const rows = readRows(GOTEBORG).rows;
  assert.ok(!fieldsOf(rows).some((f) => /image/.test(f)), 'picture fields are never offered');
  const mapping = guessMapping(rows);
  assert.deepEqual(mapping, {
    title: 'title.rendered', dates: 'information.dates', lat: 'information.contact.location.lat', lon: 'information.contact.location.lng',
    place: 'information.place', address: 'information.contact.location.address', link: 'link', free: 'pricing.free', id: 'id', category: '_embedded.wp:term',
  });
  const items = mapRows(rows, mapping);
  assert.equal(items[0]!.title, 'Julkonsert – Göteborgs Symfoniker', 'HTML entities read as text');
  assert.equal(items[0]!.dates.length, 2);
  assert.equal(new Date(items[0]!.start!).toISOString(), '2026-12-05T18:00:00.000Z');
  assert.equal(new Date(items[0]!.end!).toISOString(), '2026-12-06T16:00:00.000Z');
  assert.equal(items[1]!.free, true);
  assert.deepEqual([items[1]!.lon, items[1]!.lat], [null, null], 'an empty place is no place, not 0,0');
  assert.equal(new Date(items[1]!.end!).toISOString(), '2026-12-13T23:00:00.000Z', 'a date lasts the whole day');
  const points = itemsToGeojson(items, { from: Date.parse('2026-12-01'), to: Date.parse('2027-01-31') });
  assert.equal(points.features.length, 2, 'a concert on two dates is two occurrences (#824)');
  assert.equal(points.unplaced, 1);
  assert.deepEqual((points.features as { properties: { id: string; parent: string } }[]).map((f) => [f.properties.id, f.properties.parent]), [['101#0', '101'], ['101#1', '101']]);
  const props = (points.features[0] as { properties: Record<string, unknown> }).properties;
  assert.equal(props.name, 'Julkonsert – Göteborgs Symfoniker');
  assert.equal(props.start, '2026-12-05T18:00:00.000Z');
  assert.ok(!JSON.stringify(points).includes('photo.jpg'));
});

test('flat CSV-like names and a range in one field', () => {
  const rows = [
    { Namn: 'Julmarknad', Datum: '30 nov – 23 dec', Latitud: '57.70', Longitud: '11.97', Kategori: 'Markets; Christmas', Webbplats: 'https://x.se' },
  ];
  const mapping = guessMapping(rows.map((r) => ({ ...r, lat: r.Latitud, lon: r.Longitud })));
  assert.equal(mapping.title, 'Namn');
  assert.equal(mapping.start, 'Datum');
  assert.equal(mapping.category, 'Kategori');
  const [item] = mapRows(rows, { title: 'Namn', start: 'Datum', lat: 'Latitud', lon: 'Longitud', category: 'Kategori', keep: ['Webbplats', 'bild.url'] });
  assert.deepEqual(item!.category, ['Markets', 'Christmas']);
  assert.ok(item!.end! > item!.start!, 'the range gives an end');
  assert.deepEqual(item!.keep, { Webbplats: 'https://x.se' });
});

test('a feed read by its address is mapped as the site says', () => {
  setSiteFeeds({ events: { source: 'gbg', list: 'events', mapping: { title: 'title.rendered', start: 'information.dates.0.start', lat: 'information.contact.location.lat', lon: 'information.contact.location.lng' } } });
  assert.equal(feedAt('/api/feeds/events')!.name, 'events');
  assert.equal(feedAt('/api/feeds/other'), null);
  assert.equal(feedAt('/site/data/x.geojson'), null);
  const points = feedToGeojson(feedAt('http://127.0.0.1:4170/api/feeds/events')!.feed, GOTEBORG, undefined, { from: Date.parse('2026-12-01'), to: Date.parse('2027-01-31') });
  assert.equal(points.features.length, 1);
  setSiteFeeds(null);
});

test('the first page is the address the host asks for', async () => {
  const { feedFirstPage } = await import('../src/feeds/feed-map.ts');
  assert.equal(feedFirstPage('https://api.goteborg.com', { path: '/v1/events?lang=en&page=7', pages: { by: 'page', param: 'page', size_param: 'per_page', size: 100 } }), 'https://api.goteborg.com/v1/events?lang=en&page=1&per_page=100');
  assert.equal(feedFirstPage('https://api.goteborg.com/v1/events?per_page=1', { path: '/v1/events?lang=sv' }), 'https://api.goteborg.com/v1/events?lang=sv');
  assert.equal(feedFirstPage('https://api.example.org/v2', { path: 'events' }), 'https://api.example.org/v2/events');
  assert.equal(feedFirstPage('https://api.example.org/v2', { path: '/events' }), 'https://api.example.org/v2/events');
  assert.equal(feedFirstPage('https://x.org/cal.ics', {}), 'https://x.org/cal.ics');
});

test('a WordPress feed: the place title, and category names from wp:term, not a type that is the same for all (#819)', () => {
  const rows = ['Music & concerts', 'Arts & culture', 'Christmas markets', 'Sports events'].map((c, i) => ({
    id: i,
    'title.rendered': `Event ${i}`,
    type: 'event',
    'information.place.title': `Venue ${i}`,
    '_embedded.wp:term': [[{ name: c }, { name: 'Free' }], []],
  }));
  const mapping = guessMapping(rows);
  assert.equal(mapping.place, 'information.place.title');
  assert.equal(mapping.category, '_embedded.wp:term');
  const items = mapRows(rows, mapping);
  assert.deepEqual(items[0]!.category, ['Music & concerts', 'Free']);
  assert.equal(items[2]!.place, 'Venue 2');
});

test('a feed with times becomes events, one without becomes points (#842)', () => {
  assert.equal(mappingHasTimes(guessMapping([{ title: 'Concert', start: '2026-12-05T19:00', lat: 57.7, lon: 11.9 }])), true);
  assert.equal(mappingHasTimes({ dates: 'information.dates' }), true);
  assert.equal(mappingHasTimes({ repeat: 'opening_hours' }), true);
  assert.equal(mappingHasTimes(guessMapping([{ name: 'Sensor 1', value: 12.5, lat: 57.7, lon: 11.9 }])), false);
  assert.equal(mappingHasTimes(undefined), false);
});
