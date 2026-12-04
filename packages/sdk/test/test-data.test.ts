import assert from 'node:assert/strict';
import { test } from 'node:test';

import { TEST_DATA, makeTestData, parseCsv, placeData, readShapes, resolvePalette, tableFrame } from '../src/index.ts';
import type { GeoJsonCollection } from '../src/index.ts';

// A rotated table, so "inside" is checked in table metres, not in degrees.
const site = { origin: { lon: 11.97, lat: 57.7 }, extent: { width_m: 1000, height_m: 600, rotation_deg: 20 } };
const frame = tableFrame(site);

for (const def of TEST_DATA.filter((d) => d.geometry !== 'raster')) {
  test(`${def.label.toLowerCase()} land inside the table (#308)`, () => {
    const [main] = makeTestData(def.kind, site, 7);
    const shapes = readShapes(JSON.parse(main!.text as string) as GeoJsonCollection, frame);
    const all = [...shapes.spots.map((s) => [s.point]), ...shapes.paths.map((p) => p.points), ...shapes.areas.flatMap((a) => a.polygons.flat())];
    assert.ok(all.length > 0);
    for (const points of all) for (const p of points) assert.ok(frame.contains(p, 0.01), `${p} is off the table`);
    const kind = def.geometry === 'points' ? shapes.spots : def.geometry === 'lines' ? shapes.paths : shapes.areas;
    assert.equal(kind.length, all.length, 'one geometry only');
  });
}

test('the same seed makes the same data, another seed other data', () => {
  assert.equal(makeTestData('points', site, 3)[0]!.text, makeTestData('points', site, 3)[0]!.text);
  assert.notEqual(makeTestData('points', site, 3)[0]!.text, makeTestData('points', site, 4)[0]!.text);
});

test('points carry a category, a number and a year to style by', () => {
  const rows = JSON.parse(makeTestData('points', site, 1)[0]!.text as string).features.map((f: { properties: object }) => f.properties);
  assert.equal(rows.length, 60);
  for (const row of rows) {
    assert.equal(typeof row.kind, 'string');
    assert.ok(row.value >= 0 && row.value <= 100);
    assert.ok(row.year >= 1990 && row.year <= 2025);
  }
});

test('places come with activity, flows and links that every place motion reads without a problem', () => {
  const files = makeTestData('places', site, 11);
  assert.deepEqual(files.map((f) => f.suffix), ['', '-activity', '-flows', '-links']);
  const shapes = readShapes(JSON.parse(files[0]!.text as string) as GeoJsonCollection, frame);
  const table = (suffix: string) => parseCsv(files.find((f) => f.suffix === suffix)!.text as string);
  const data = placeData(shapes.spots, {}, { activity: table('-activity'), flows: table('-flows'), links: table('-links') }, {}, resolvePalette(undefined), frame);
  assert.deepEqual(data.problems, []);
  assert.equal(data.places.length, 12);
  assert.ok(data.hasActivity);
  assert.ok(data.flows.length >= 10);
  assert.ok(data.links.length >= 12);
  assert.ok(new Set(data.places.map((p) => p.category)).size >= 4);
  // Activity rises and falls over the day.
  const levels = Array.from({ length: 24 }, (_, t) => data.activity(0, t));
  assert.ok(Math.max(...levels) - Math.min(...levels) > 0.3);
});

test('the test field is a GeoTIFF of decibels over the table (#983)', () => {
  const [file] = makeTestData('field', site, 7);
  assert.ok(file!.text instanceof Uint8Array);
  const bytes = file!.text as Uint8Array;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(view.getUint16(0, true), 0x4949, 'little-endian TIFF');
  assert.equal(view.getUint16(2, true), 42);
  // Its tags: width, height, 32-bit floats, and the GeoTIFF keys naming EPSG:4326.
  const count = view.getUint16(8, true);
  const tags = new Map<number, number>();
  for (let i = 0; i < count; i++) tags.set(view.getUint16(10 + i * 12, true), view.getUint32(10 + i * 12 + 8, true));
  assert.equal(tags.get(256), 240);
  assert.ok((tags.get(257) ?? 0) >= 40);
  assert.equal(tags.get(258)! & 0xffff, 32);
  assert.ok(tags.has(33550) && tags.has(33922) && tags.has(34735));
  const start = tags.get(273)!;
  const first = view.getFloat32(start, true);
  assert.ok(first > 20 && first < 120, `${first} dB`);
});

test('sources carry a bearing, a width and a reach, and walkers a time (#983)', () => {
  const sources = JSON.parse(makeTestData('sources', site, 3)[0]!.text as string).features.map((f: { properties: Record<string, unknown> }) => f.properties);
  assert.equal(sources.length, 8);
  for (const s of sources) assert.ok(typeof s.bearing === 'string' && Number(s.width_deg) > 0 && Number(s.reach_m) > 0);
  assert.ok(sources.some((s: { bearing: string }) => s.bearing.includes(',')), 'one mast with three sectors');
  const walkers = JSON.parse(makeTestData('walkers', site, 3)[0]!.text as string).features;
  assert.equal(walkers.length, 5 * 121);
  assert.equal(walkers[120].properties.t, 120);
});
