// Add media sends each file where it belongs (#306), GIS files included (#620).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileTitle, kindOf, routeOf } from '../src/media.ts';

test('zipped shapefiles and GeoPackages go through the importer as map data', () => {
  for (const file of ['geology.zip', 'Jordarter.GPKG', 'wells.geojson']) {
    assert.equal(routeOf(file), 'dataset', file);
    assert.equal(kindOf(file), 'map', file);
  }
  assert.equal(routeOf('photo.jpg'), 'media');
  assert.equal(routeOf('notes.txt'), null);
});

test('a picture or video layer is first named in words from its file', () => {
  assert.equal(fileTitle('data/media/satellite_current.png'), 'Satellite current');
  assert.equal(fileTitle('data/media/FCC-DTCC  VR.mp4'), 'FCC DTCC VR');
});
