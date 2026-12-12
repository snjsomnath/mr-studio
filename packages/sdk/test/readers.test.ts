// Readers (#821) on real-shaped samples: Göteborg & Co's JSON, a GeoJSON, a CSV, a venue's
// iCal calendar and Visit Sweden's schema.org JSON-LD.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectFormat, readRows, listPaths } from '../src/data/readers.ts';
import { setTableTimeZone } from '../src/time/time-read.ts';

setTableTimeZone('Europe/Stockholm');

const GOTEBORG = JSON.stringify({
  events: [
    { id: 101, title: { rendered: 'Julkonsert' }, information: { place: 'Konserthuset', dates: [{ start: '2026-12-05 19:00', end: '2026-12-05 21:00' }], contact: { location: { lat: 57.6967, lng: 11.9792 } } }, pricing: { free: false } },
    { id: 102, title: { rendered: 'Lucia' }, information: { place: 'Domkyrkan', dates: [{ start: '2026-12-13 18:00', end: '' }], contact: { location: { lat: 57.7045, lng: 11.9637 } } }, pricing: { free: true } },
  ],
  paging: { total: 2, pages: 1 },
  markers: { type: 'FeatureCollection', features: [{ type: 'Feature' }] },
});

test('formats are told apart by type, name and content', () => {
  assert.equal(detectFormat(GOTEBORG), 'json');
  assert.equal(detectFormat('{"type":"FeatureCollection","features":[]}'), 'geojson');
  assert.equal(detectFormat('BEGIN:VCALENDAR\r\n'), 'ical');
  assert.equal(detectFormat('a,b\n1,2', { contentType: 'text/csv' }), 'csv');
  assert.equal(detectFormat('{"@context":"https://schema.org","@type":"Event"}'), 'jsonld');
  assert.equal(detectFormat('[]', { contentType: 'application/ld+json' }), 'jsonld');
});

test('JSON: the longest list of objects, flattened to dotted keys', () => {
  const read = readRows(GOTEBORG);
  assert.equal(read.list, 'events');
  assert.deepEqual(read.lists!.map((l) => l.path), ['events', 'markers.features']);
  assert.equal(read.rows.length, 2);
  assert.equal(read.rows[0]!['title.rendered'], 'Julkonsert');
  assert.equal(read.rows[0]!['information.contact.location.lng'], 11.9792);
  assert.deepEqual(read.rows[1]!['information.dates'], [{ start: '2026-12-13 18:00', end: '' }], 'lists stay lists');
  assert.equal(readRows(GOTEBORG, { list: 'markers.features' }).rows.length, 1);
  assert.throws(() => readRows(GOTEBORG, { list: 'paging' }), /no list at 'paging'/);
  assert.deepEqual(listPaths([{ a: 1 }]), [{ path: '', count: 1 }]);
});

test('GeoJSON: properties with lon and lat for points', () => {
  const rows = readRows(JSON.stringify({ type: 'FeatureCollection', features: [
    { type: 'Feature', id: 'a', geometry: { type: 'Point', coordinates: [11.97, 57.69] }, properties: { name: 'Stage', info: { free: true } } },
    { type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, properties: { name: 'Route' } },
  ] })).rows;
  assert.deepEqual(rows[0], { name: 'Stage', 'info.free': true, lon: 11.97, lat: 57.69, id: 'a' });
  assert.equal((rows[1]!.geometry as { type: string }).type, 'LineString');
});

test('CSV with semicolons, as Swedish spreadsheets save it', () => {
  const read = readRows('namn;start;lat;lon\nJulmarknad;2026-12-05 11:00;57,70;11,97\n', { name: 'evenemang.csv' });
  assert.equal(read.format, 'csv');
  assert.equal(read.rows[0]!.namn, 'Julmarknad');
});

const ICS = [
  'BEGIN:VCALENDAR', 'VERSION:2.0', 'X-WR-TIMEZONE:Europe/Stockholm',
  'BEGIN:VTIMEZONE', 'TZID:Europe/Stockholm', 'BEGIN:STANDARD', 'DTSTART:19701025T030000', 'END:STANDARD', 'END:VTIMEZONE',
  'BEGIN:VEVENT', 'UID:abc@venue', 'SUMMARY:Jazz på Nefertiti\\, sen kväll', 'DTSTART;TZID=Europe/Stockholm:20261205T190000',
  'DTEND;TZID=Europe/Stockholm:20261205T213000', 'LOCATION:Nefertiti\\, Hvitfeldtsplatsen 6', 'GEO:57.7011;11.9620',
  'DESCRIPTION:Ett långt stycke text som viks', ' över två rader.', 'CATEGORIES:Musik,Jazz', 'RRULE:FREQ=WEEKLY;COUNT=4',
  'EXDATE;TZID=Europe/Stockholm:20261212T190000',
  'BEGIN:VALARM', 'SUMMARY:not the event', 'END:VALARM', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:x2', 'SUMMARY:Julmarknad', 'DTSTART;VALUE=DATE:20261128', 'DTEND;VALUE=DATE:20261224', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:x3', 'SUMMARY:UTC', 'DTSTART:20261205T120000Z', 'END:VEVENT',
  'END:VCALENDAR', '',
].join('\r\n');

test('iCal: times in their zone, folded lines, escapes, GEO, RRULE and EXDATE kept', () => {
  const rows = readRows(ICS).rows;
  assert.equal(rows.length, 3);
  const jazz = rows[0]!;
  assert.equal(jazz.name, 'Jazz på Nefertiti, sen kväll');
  assert.equal(jazz.start, '2026-12-05T18:00:00Z');
  assert.equal(jazz.end, '2026-12-05T20:30:00Z');
  assert.equal(jazz.place, 'Nefertiti, Hvitfeldtsplatsen 6');
  assert.equal(jazz.description, 'Ett långt stycke text som viksöver två rader.');
  assert.deepEqual([jazz.lat, jazz.lon], [57.7011, 11.962]);
  assert.deepEqual(jazz.categories, ['Musik', 'Jazz']);
  assert.equal(jazz.rrule, 'FREQ=WEEKLY;COUNT=4');
  assert.deepEqual(jazz.exdate, ['2026-12-12T18:00:00Z']);
  assert.deepEqual([rows[1]!.start, rows[1]!.end, rows[1]!.all_day], ['2026-11-28', '2026-12-24', true]);
  assert.equal(rows[2]!.start, '2026-12-05T12:00:00Z');
  assert.throws(() => readRows('hello', { format: 'ical' }), /isn't an iCal calendar/);
});

test('JSON-LD: schema.org Events in a graph, with place, address and geo', () => {
  const rows = readRows(JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'Place', name: 'not an event' },
      {
        '@type': 'MusicEvent', '@id': 'https://example.se/e/1', name: { '@value': 'Vinterkonsert', '@language': 'sv' },
        startDate: '2026-12-05T19:00:00+01:00', endDate: '2026-12-05T21:00:00+01:00',
        location: { '@type': 'Place', name: 'Konserthuset', address: { streetAddress: 'Götaplatsen 8', postalCode: '412 56', addressLocality: 'Göteborg' }, geo: { latitude: '57.6967', longitude: '11.9792' } },
        offers: [{ price: '0', url: 'https://tickets.example.se/1' }], keywords: ['music', 'classical'],
      },
    ],
  })).rows;
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], {
    id: 'https://example.se/e/1', type: 'MusicEvent', name: 'Vinterkonsert', start: '2026-12-05T19:00:00+01:00', end: '2026-12-05T21:00:00+01:00',
    place: 'Konserthuset', address: 'Götaplatsen 8, 412 56, Göteborg', lat: 57.6967, lon: 11.9792, categories: ['music', 'classical'], free: true, tickets: 'https://tickets.example.se/1',
  });
});
