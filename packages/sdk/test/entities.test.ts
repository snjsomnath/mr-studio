import assert from 'node:assert/strict';
import { test } from 'node:test';

import { entityChanges, entityFeatures, entityValues, factsOf, pickEntity } from '../src/data/entities.ts';
import type { EntitySet } from '../src/types.ts';

const set: EntitySet = {
  id: 'members',
  dataset: 'buildings',
  key: 'id',
  label: 'name',
  group: 'owner',
  controls: [
    { id: 'in', type: 'toggle', label: 'In', default: false },
    { id: 'pv', type: 'range', label: 'PV', min: 0, max: 80, default: 0 },
  ],
};

const square = (x: number, y: number, d = 0.001) => ({
  type: 'Polygon',
  coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]],
});

const collection = {
  features: [
    { properties: { id: 1, name: 'Kårhuset', owner: 'Chalmers' }, geometry: square(11.97, 57.69) },
    { properties: { id: 2, owner: 'Akademiska Hus' }, geometry: square(11.972, 57.69) },
    { properties: { name: 'no key' }, geometry: square(11.974, 57.69) },
    { properties: { id: 1, name: 'twice' }, geometry: square(11.976, 57.69) },
    { properties: { id: 'stop' }, geometry: { type: 'Point', coordinates: [11.98, 57.69] } },
  ],
};

test('features are listed by key, with their name and group', () => {
  const list = entityFeatures(collection, set);
  assert.deepEqual(list.map((f) => [f.id, f.label, f.group]), [
    ['1', 'Kårhuset', 'Chalmers'],
    ['2', '2', 'Akademiska Hus'],
    ['stop', 'stop', undefined],
  ]);
});

test('a tap picks the area it is in, or the nearest point within reach', () => {
  const list = entityFeatures(collection, set);
  assert.equal(pickEntity(list, [11.9705, 57.6905])?.id, '1');
  assert.equal(pickEntity(list, [11.9725, 57.6905])?.id, '2');
  // About 6 m east of the stop: picked; 60 m away: nothing.
  assert.equal(pickEntity(list, [11.9801, 57.69])?.id, 'stop');
  assert.equal(pickEntity(list, [11.981, 57.69]), null);
});

test('values are the defaults with the changes on top', () => {
  const params = { entities: { members: { '1': { pv: 40 } } } };
  assert.deepEqual(entityValues(set, params, '1'), { in: false, pv: 40 });
  assert.deepEqual(entityValues(set, params, '2'), { in: false, pv: 0 });
  assert.deepEqual(entityValues(set, {}, '1'), { in: false, pv: 0 });
});

test('changes name the entities whose values differ', () => {
  const before = { entities: { members: { '1': { pv: 40 }, '2': { in: true } } } };
  const after = { entities: { members: { '1': { pv: 45 }, '2': { in: true }, '3': { pv: 5 } } } };
  assert.deepEqual(entityChanges(before, after), [{ set: 'members', ids: ['1', '3'] }]);
  assert.deepEqual(entityChanges(after, after), []);
  assert.deepEqual(entityChanges(after, {}), [{ set: 'members', ids: ['1', '2', '3'] }]);
});

test('tap to read: features by their place in the file, with their facts', () => {
  const read = entityFeatures(collection, { key: '#', label: 'name', facts: ['owner', 'floor_area', 'name'] });
  assert.deepEqual(read.map((f) => f.id), ['1', '2', '3', '4', '5']);
  assert.equal(read[0]!.label, 'Kårhuset');
  assert.equal(read[1]!.label, '2');
  assert.deepEqual(read[0]!.facts, [['Owner', 'Chalmers']]);
  assert.deepEqual(factsOf({ floor_area: 12345.678, ok: true }, ['floor_area', 'ok', 'missing']), [['Floor area', '12,345.68'], ['Ok', 'Yes']]);
  // A fact with its own words (#410): a label, a unit and a scale.
  assert.deepEqual(
    factsOf({ noise_db: 48.04, green_share: 0.31, kind: 'park' }, [
      { column: 'noise_db', label: 'Noise', unit: 'dB', decimals: 0 },
      { column: 'green_share', label: 'Green', unit: '%', scale: 100 },
      { column: 'kind', label: '' },
    ]).map(([k, v]) => [k, v.replace(/\s/g, ' ')]),
    [['Noise', '48 dB'], ['Green', '31 %'], ['Kind', 'park']],
  );
  // Without facts nothing extra is kept.
  assert.equal(entityFeatures(collection, set)[0]!.facts, undefined);
});

test('a set reads nested properties by a dotted path (#373)', () => {
  const collection = {
    features: [
      { properties: { ecom: { id: 'b1', name: 'Library', role: 'consumer', area: 1200 } }, geometry: { type: 'Point', coordinates: [0, 0] } },
      { properties: { 'ecom.id': 'b2', ecom: { id: 'ignored', name: 'Kårhuset' } }, geometry: { type: 'Point', coordinates: [1, 1] } },
    ],
  };
  const list = entityFeatures(collection, { key: 'ecom.id', label: 'ecom.name', group: 'ecom.role', facts: ['ecom.area'] });
  assert.deepEqual(list.map((e) => [e.id, e.label, e.group]), [['b1', 'Library', 'consumer'], ['b2', 'Kårhuset', undefined]]);
  // The fact is named by the last part of its path.
  assert.deepEqual(list[0]!.facts, [['Area', '1,200']]);
});

test('a log lists the picked one’s layers from the top down (#602)', async () => {
  const { logLayers, materialColour } = await import('../src/data/entities.ts');
  const row = (id: number, from: number, to: number, what: string, note = '') => ({ properties: { ID: id, top: from, bottom: to, what, note }, geometry: null });
  const logs = {
    features: [row(7, 3, 140, 'BERG', 'KROSSZON 4-5 M'), row(7, 0, 3, 'FYLLN.+JORD'), row(8, 0, 2, 'LERA'), row(7, 0, 0, ''), row(7, 3, 20, 'BERG')],
  };
  const log = { dataset: 'logs', key: 'ID', from: 'top', to: 'bottom', material: 'what', note: 'note' };
  assert.deepEqual(logLayers(logs, log, '7'), [
    { from: 0, to: 3, material: 'FYLLN.+JORD' },
    { from: 3, to: 140, material: 'BERG', note: 'KROSSZON 4-5 M' },
  ]);
  assert.deepEqual(logLayers(logs, log, '9'), []);
  assert.equal(materialColour('BERG'), materialColour('rock'));
  assert.notEqual(materialColour('LERA'), materialColour('BERG'));
  assert.equal(materialColour('something else'), materialColour('something else'));
});

test('a card reads a headline in its table colour and compares numbers with the rest (#1045)', async () => {
  const { tablePalette } = await import('../src/draw/palette.ts');
  const epc = {
    features: [
      { properties: { addr: 'Verkmästaregatan 2', energy_class: 'E', kwh: 146, built: 1997 }, geometry: square(11.93, 57.7) },
      { properties: { addr: 'Lindholmspiren 3', energy_class: 'B', kwh: 61, built: 2014 }, geometry: square(11.932, 57.7) },
      { properties: { addr: 'Pumpgatan 1', energy_class: 'C', kwh: 90, built: 2006 }, geometry: square(11.934, 57.7) },
      { properties: { addr: 'No certificate' }, geometry: square(11.936, 57.7) },
    ],
  };
  const list = entityFeatures(
    epc,
    {
      key: '#',
      label: 'addr',
      headline: { column: 'energy_class', label: 'Energy class', colour: { by: 'energy_class', kind: 'category', scheme: 'epc' } },
      facts: [{ column: 'kwh', label: 'Energy use', unit: 'kWh/m²', compare: true }, 'built'],
    },
    tablePalette({}),
  );
  const [e, b, , none] = list;
  assert.equal(e!.headline!.value, 'E');
  assert.equal(e!.headline!.label, 'Energy class');
  assert.match(e!.headline!.colour!, /^(#|rgb)/);
  assert.notEqual(e!.headline!.colour, b!.headline!.colour, 'each class has its own colour');
  // The compared number leaves the plain facts; the headline is not repeated either.
  assert.deepEqual(e!.facts, [['Built', '1997']]);
  const c = e!.compared![0]!;
  assert.equal(c.label, 'Energy use');
  assert.equal(c.at, 1);
  assert.equal(c.lower, 1);
  assert.equal(c.others, 2);
  assert.equal(b!.compared![0]!.at, 0);
  assert.equal(none!.headline, undefined);
  assert.equal(none!.compared, undefined);
});

test('yes/no columns read as one fact: the ones that are set (#1045)', () => {
  const flags = { 'd.FTX': 'FTX', 'd.F': 'Exhaust', 'd.Self': 'Natural' };
  const fact = { column: 'ventilation', label: 'Ventilation', flags };
  assert.deepEqual(factsOf({ d: { FTX: 'Ja', F: 'Ja', Self: 'Nej' } }, [fact]), [['Ventilation', 'FTX + Exhaust']]);
  assert.deepEqual(factsOf({ d: { FTX: 'Nej' } }, [fact]), []);
});
