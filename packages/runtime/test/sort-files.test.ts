import assert from 'node:assert/strict';
import { test } from 'node:test';

import { type Look, datasetName, guessKind, lookOf, nameHint, sortFiles, targetsOf } from '../src/editor/data/sort-files.ts';

const look = (shape: Partial<Look>): Look => ({ points: 0, lines: 0, areas: 0, raster: false, columns: {}, ...shape });

test('areas with heights are buildings, whatever the file or its columns are called', () => {
  assert.deepEqual(guessKind('export.geojson', look({ areas: 40, columns: { hojd: [12, 9.5] } })), { kind: 'buildings', why: 'heights in hojd' });
  assert.deepEqual(guessKind('Gebäude.gpkg', look({ areas: 40, columns: { Geschosse: [3] } })).kind, 'buildings');
  assert.equal(guessKind('byggnader.gpkg', look({ areas: 40 })).kind, 'buildings');
  // Areas with nothing to say what they are stay data of their own: never buildings by default.
  assert.equal(guessKind('zoning.geojson', look({ areas: 12, columns: { zone: ['B', 'C'] } })).kind, 'own');
  assert.equal(guessKind('vatten.geojson', look({ areas: 3 })).kind, 'water');
  assert.equal(guessKind('buildings_around.geojson', look({ areas: 300, columns: { height: [20] } })).kind, 'context');
});

test('lines go by their road type, so one OpenStreetMap file fills streets and walking paths', () => {
  const both = look({ lines: 50, columns: { highway: ['residential', 'footway', 'primary'] } });
  assert.equal(guessKind('vagar.geojson', both).kind, 'streets+walkways');
  assert.equal(guessKind('osm.geojson', look({ lines: 9, columns: { highway: ['footway', 'path'] } })).kind, 'walkways');
  assert.equal(guessKind('gator.geojson', look({ lines: 9 })).kind, 'streets');
  assert.equal(guessKind('gangvagar.geojson', look({ lines: 9 })).kind, 'walkways');
  assert.equal(guessKind('isolines.geojson', look({ lines: 9 })).kind, 'own');
});

test('points with a species column are trees; a raster is ground only by its name', () => {
  assert.deepEqual(guessKind('points.csv', look({ points: 800, columns: { tradslag: ['Lind'] } })), { kind: 'trees', why: 'points with tradslag' });
  assert.equal(guessKind('trad.geojson', look({ points: 800 })).kind, 'trees');
  assert.equal(guessKind('epc.csv', look({ points: 200, columns: { energy_class: ['A', 'B'] } })).kind, 'own');
  assert.equal(guessKind('dem_2m.tif', look({ raster: true })).kind, 'terrain');
  assert.equal(guessKind('jorddjup.tif', look({ raster: true })).kind, 'own');
  assert.equal(guessKind('underground.tif', look({ raster: true })).kind, 'own');
});

test('pictures, sounds, models and drawings go by their name', () => {
  assert.equal(guessKind('aerial 1960.jpg', null).kind, 'media');
  assert.equal(guessKind('city.mp3', null).kind, 'sound');
  assert.equal(guessKind('campus.stl', null).kind, 'model');
  assert.equal(guessKind('plan.svg', null).kind, 'own');
  assert.equal(guessKind('trips.json', null).kind, 'trips');
  assert.equal(nameHint('readme.txt'), null);
});

test('a second file for the same slot is kept by its own name instead of replacing the first', () => {
  const areas = look({ areas: 10, columns: { height: [10] } });
  const guesses = sortFiles([
    { name: 'buildings.geojson', look: areas },
    { name: 'buildings-2035.geojson', look: areas },
    { name: 'roads.geojson', look: look({ lines: 5, columns: { highway: ['primary', 'footway'] } }) },
    { name: 'paths.geojson', look: look({ lines: 5 }) },
  ]);
  assert.deepEqual(guesses.map((g) => g.kind), ['buildings', 'own', 'streets+walkways', 'own']);
  assert.deepEqual(targetsOf('streets+walkways', 'roads.geojson'), ['streets', 'walkways']);
  assert.deepEqual(targetsOf('own', 'Gång vägar 2.geojson'), ['data:gang-vagar-2']);
  assert.deepEqual(targetsOf('media', 'a.jpg'), []);
  assert.equal(datasetName('Höjd.tif'), 'hojd');
});

test('the plainly named file takes the slot, whatever order the files were dropped in (#1074)', () => {
  const footprints = look({ areas: 788, columns: { objektidentitet: ['a'], andamal1: ['Bostad'] } });
  const certificates = look({ areas: 788, columns: { objektidentitet: ['a'], energy_class: ['C'] } });
  for (const order of [0, 1]) {
    const files = [
      { name: 'building-footprints-epc.geojson', look: certificates },
      { name: 'buildings.geojson', look: footprints },
    ];
    if (order) files.reverse();
    const kinds = Object.fromEntries(sortFiles(files).map((g, i) => [files[i]!.name, g.kind]));
    assert.deepEqual(kinds, { 'buildings.geojson': 'buildings', 'building-footprints-epc.geojson': 'own' });
  }
  // Heights still win over a plain name.
  const tall = sortFiles([
    { name: 'buildings.geojson', look: footprints },
    { name: 'byggnader-lm.gpkg', look: look({ areas: 9, columns: { hojd: [12] } }) },
  ]);
  assert.deepEqual(tall.map((g) => g.kind), ['own', 'buildings']);
});

test('the host’s first read gives the shapes and columns', () => {
  const read = lookOf(
    {
      preview: {
        features: [
          { geometry: { type: 'Polygon' }, properties: { height: 9, name: null } },
          { geometry: { type: 'MultiPolygon' }, properties: { height: 12 } },
          { geometry: { type: 'Point' }, properties: {} },
        ],
      },
    },
    'b.geojson',
  );
  assert.deepEqual([read.areas, read.points, read.lines, read.raster, read.columns], [2, 1, 0, false, { height: [9, 12] }]);
  assert.equal(lookOf({ layers: [{ chosen: true, shape: 'raster' }] }, 'soil.gpkg').raster, true);
});
