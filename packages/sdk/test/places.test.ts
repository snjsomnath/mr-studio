import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ARRIVAL_S, EVENT_EFFECT_IDS, PLACE_MOTIONS, ambientGlow, eventEffectFor, PLACE_DATA_HELP, drawnPlaceMotion, placeData, placeFit, placeMotion, placeSpacing, placeStepTitles, placeUnit, resolvePalette } from '../src/index.ts';
import type { Pen, Shapes, Spot, View } from '../src/index.ts';

const spots: Spot[] = [
  { id: 1, point: [100, 100], properties: { name: 'Library', weight: 80, kind: 'culture' } },
  { id: 2, point: [400, 150], properties: { name: 'Station', weight: 200, kind: 'transport' } },
  { id: 3, point: [250, 400], properties: { name: 'Market', weight: 40, kind: 'culture' } },
];
const grid = (): Shapes => {
  const paths: Shapes['paths'] = [];
  let id = 0;
  for (let x = 0; x <= 500; x += 100) paths.push({ id: id++, points: [[x, 0], [x, 500]], stations: [0, 500], length: 500, properties: {} });
  for (let y = 0; y <= 500; y += 100) paths.push({ id: id++, points: [[0, y], [500, y]], stations: [0, 500], length: 500, properties: {} });
  return { paths, areas: [], spots: [] };
};
const buildings: Shapes = {
  paths: [],
  spots: [],
  areas: [{ id: 'b', centre: [150, 150], polygons: [[[[140, 140], [160, 140], [160, 160], [140, 160], [140, 140]]]], area: 400, properties: {} } as unknown as Shapes['areas'][number]],
};

test('place data reads a location, a weight and a label, and nothing else (#1149)', () => {
  const data = placeData(spots, {}, { streets: grid(), buildings }, resolvePalette(), { width: 500, height: 500 });
  assert.equal(data.places[1]!.weight, 1);
  assert.equal(data.places[2]!.weight, 0.2);
  assert.equal(data.places[0]!.name, 'Library');
  assert.deepEqual(Object.keys(data).sort(), ['buildings', 'frame', 'places', 'problems', 'streets']);
  assert.ok(data.streets && data.buildings.length === 1);
  // A label column is the name; without a category, places with the same label share a colour.
  const labelled: Spot[] = [
    { id: 1, point: [0, 0], properties: { label: 'Café', value: 3 } },
    { id: 2, point: [50, 0], properties: { label: 'Café', value: 1 } },
    { id: 3, point: [0, 50], properties: { label: 'Park', value: 2 } },
  ];
  const l = placeData(labelled, { colours: 'category' }, {}, resolvePalette(), { width: 100, height: 100 });
  assert.equal(l.places[0]!.name, 'Café');
  assert.deepEqual(l.places[0]!.colour, l.places[1]!.colour);
  assert.notDeepEqual(l.places[0]!.colour, l.places[2]!.colour);
  assert.equal(l.places[0]!.weight, 1, 'value is found as the weight');
});

test('every place motion draws on a pen without throwing, and says what data it needs', () => {
  const pen = new Proxy({}, { get: (_, key) => (key === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}), set: () => true }) as unknown as Pen;
  const view: View = { pen, scale: 2, time: 0, detail: 1, toPx: ([x, y]) => [x * 2, y * 2] };
  const palette = resolvePalette();
  const data = placeData(spots, {}, { streets: grid(), buildings }, palette, { width: 500, height: 500 });
  assert.equal(PLACE_MOTIONS.length, 34, '19 place motions, the 8 cinematic ones (#1149) and the 7 event effects (#830)');
  assert.equal(new Set(PLACE_MOTIONS.map((m) => m.id)).size, 34);
  for (const gone of ['constellations', 'gravity-well', 'comets', 'orbiters']) assert.equal(placeMotion(gone), undefined, `${gone} is gone (#1149)`);
  // A table that still names one keeps moving: each draws the motion that replaced it (#1190).
  for (const gone of ['constellations', 'gravity-well', 'comets', 'orbiters']) assert.ok(drawnPlaceMotion(gone), `${gone} draws a stand-in`);
  assert.equal(drawnPlaceMotion('gravity-well')?.id, 'cultural-gravity');
  assert.equal(drawnPlaceMotion('no-such-motion'), undefined);
  for (const id of ['cultural-gravity', 'spotlight', 'shockwave', 'dusk', 'fog', 'long-exposure', 'focus', 'ink', 'heartbeat']) assert.ok(placeMotion(id), id);
  assert.deepEqual(Object.keys(PLACE_DATA_HELP), ['places', 'events'], 'no extra tables');
  for (const def of PLACE_MOTIONS) {
    assert.ok(def.data in PLACE_DATA_HELP, `${def.id} names a data setup the ? panel knows`);
    const motion = def.create({ data, props: {}, u: placeUnit(0.5), palette });
    for (let t = 0; t < 3; t += 0.2) motion.draw(view, t, 1);
  }
  assert.equal(placeMotion('pilgrims')?.group, 'Cultural gravity');
  assert.equal(placeMotion('spotlight')?.group, 'Cinematic');
  // No streets: the street motions draw nothing rather than fail.
  const bare = placeData(spots, {}, {}, palette, { width: 500, height: 500 });
  for (const def of PLACE_MOTIONS) def.create({ data: bare, props: {}, u: 0.625, palette }).draw(view, 1, 1);
});

test('a place motion fits the places on the table: closer places, shorter reach, smaller marks (#341)', () => {
  // Seven places on a 1600 x 1000 du district, as in the preview: the fit is about 1.
  const u = placeUnit(1);
  const preview = [[200, 206], [680, 206], [1280, 323], [440, 559], [920, 677], [1400, 677], [800, 441]].map(([x, y], i) => ({ id: i, point: [x! * u, y! * u] as [number, number], properties: {} }));
  const fit = placeFit(placeData(preview, {}, {}, resolvePalette(), { width: 2000, height: 1250 }), u);
  assert.ok(fit.scale > 0.85 && fit.scale < 1.2, `preview fit ${fit.scale}`);
  // The same places five times closer: distances shrink five times, marks by the square root, kept at half or more.
  const close = preview.map((s) => ({ ...s, point: [s.point[0] / 5, s.point[1] / 5] as [number, number] }));
  const near = placeFit(placeData(close, {}, {}, resolvePalette(), { width: 400, height: 250 }), u);
  assert.ok(Math.abs(near.scale / fit.scale - 0.2) < 0.01);
  assert.ok(near.mark >= 0.45 * u && near.mark < fit.mark);
  // The author's Scale multiplies it; one place has nothing to fit to.
  assert.ok(Math.abs(placeFit(placeData(close, {}, {}, resolvePalette(), { width: 400, height: 250 }), u, 2).scale / near.scale - 2) < 1e-9);
  assert.equal(placeFit(placeData(close.slice(0, 1), {}, {}, resolvePalette(), { width: 400, height: 250 }), u).scale, 1);
  assert.ok(Number.isNaN(placeSpacing([[0, 0]])));
});

test('a place motion that steps draws nothing, then the places, then the motion (#341)', () => {
  let drawn = 0;
  const pen = new Proxy({}, { get: (_, key) => (key === 'createRadialGradient' ? () => ({ addColorStop() {} }) : key === 'drawImage' || key === 'arc' ? () => drawn++ : () => {}), set: () => true }) as unknown as Pen;
  const view: View = { pen, scale: 2, time: 0, detail: 1, toPx: ([x, y]) => [x * 2, y * 2] };
  const stage = { revealed: 0, since: 0 };
  const data = placeData(spots, {}, {}, resolvePalette(), { width: 500, height: 500 });
  const motion = placeMotion('ripples')!.create({ data, props: {}, u: placeUnit(1), palette: resolvePalette(), stage: () => stage });
  motion.draw(view, 5, 1);
  assert.equal(drawn, 0, 'nothing before the first Next');
  Object.assign(stage, { revealed: 1, since: 5 });
  motion.draw(view, 5.1, 1);
  const first = drawn;
  assert.ok(first > 0, 'the first place arrives');
  drawn = 0;
  motion.draw(view, 5 + 3 * ARRIVAL_S, 1);
  assert.ok(drawn > first, 'more places later');
  assert.deepEqual(placeStepTitles('pilgrims'), ['The places', 'Pilgrims']);
  // The original Cultural Gravity steps with its own halos.
  drawn = 0;
  Object.assign(stage, { revealed: 0, since: 0 });
  const gravity = placeMotion('cultural-gravity')!.create({ data, props: {}, u: placeUnit(1), palette: resolvePalette(), stage: () => stage });
  gravity.draw(view, 1, 1);
  assert.equal(drawn, 0);
  Object.assign(stage, { revealed: 1, since: 1 });
  gravity.draw(view, 1 + 3 * ARRIVAL_S, 1);
  assert.ok(drawn > 0, 'halos arrive');
});

test('event effects play a prelude, a start, the effect and a wind-down, on any points (#830)', () => {
  let drawn = 0;
  const pen = new Proxy({}, { get: (_, key) => (key === 'createRadialGradient' ? () => ({ addColorStop() {} }) : key === 'fill' || key === 'drawImage' || key === 'fillRect' ? () => drawn++ : () => {}), set: () => true }) as unknown as Pen;
  const view: View = { pen, scale: 2, time: 0, detail: 1, toPx: ([x, y]) => [x * 2, y * 2] };
  const palette = resolvePalette();
  const data = placeData(spots, {}, { streets: grid(), buildings }, palette, { width: 500, height: 500 });
  assert.deepEqual(EVENT_EFFECT_IDS, ['light-cones', 'paint', 'snow', 'crowd-wave', 'festoon', 'tours']);
  for (const id of ['event-mix', ...EVENT_EFFECT_IDS]) {
    const def = placeMotion(id)!;
    assert.equal(def.group, 'Event effects');
    for (const phase of ['off', 'coming', 'starting', 'on', 'winding'] as const) {
      const g = { off: 0, coming: 0.35, starting: 1, on: 1, winding: 0.4 }[phase];
      const motion = def.create({ data, props: {}, u: placeUnit(0.5), palette, envelope: () => ({ alpha: g, fresh: phase === 'starting' ? 0.5 : 0, phase, age: phase === 'coming' ? -5 : 4 }) });
      drawn = 0;
      for (let t = 0; t < 2; t += 0.25) motion.draw(view, t, 1);
      if (phase === 'off') assert.equal(drawn, 0, `${id} draws nothing while its event is off`);
      else assert.ok(drawn > 0, `${id} draws while ${phase}`);
    }
    // No times: each place plays the sequence on its own.
    drawn = 0;
    const own = def.create({ data, props: {}, u: placeUnit(0.5), palette });
    for (let t = 0; t < 20; t += 0.5) own.draw(view, t, 1);
    assert.ok(drawn > 0, `${id} plays without times`);
  }
  const phases = new Set(Array.from({ length: 36 }, (_, s) => ambientGlow(0, s * 0.5).phase));
  assert.deepEqual([...phases].sort(), ['coming', 'off', 'on', 'starting', 'winding']);
  assert.equal(eventEffectFor('Konserter'), 'light-cones');
  assert.equal(eventEffectFor('Julmarknad'), 'snow');
  assert.equal(eventEffectFor('Konst & design'), 'paint');
  assert.equal(eventEffectFor('Stadsvandring'), 'tours');
  assert.equal(eventEffectFor('Sport'), 'crowd-wave');
  assert.equal(eventEffectFor('Something else'), 'festoon');
});
