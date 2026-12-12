// The controller's rules that need no browser (#742): which buttons go on which rail, typed
// values, what phones may do, and two layers at once.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isAmbient, isAtRest, parseValue, phoneControl, phoneMaySwitch, railButtons, visibleControls } from '../src/controller/controls.ts';
import type { Store } from '../src/shared/store.ts';
import { canJoin, chosenLayers } from '../src/controller/two-layers.ts';

import { groupItem } from '../src/shared/store.ts';

type Layer = { layer: string; active?: boolean; by?: string; rest?: 'base' | 'at_rest'; button?: { side?: 'left' | 'right'; order?: number; group?: string; hidden?: boolean } };
type Manifest = { id: string; category?: string; alongside?: boolean; combine?: boolean; phone_switch?: boolean };
type Group = { kind: 'set' | 'reveal' | 'slideshow'; active: boolean; members: string[]; places: object[]; button: object };

/** Just enough of a Store: the layers and groups, the controller's list (every layer not at rest unless `top` says) and the manifests. */
function store(layers: Record<string, Layer>, manifests: Manifest[], tv: Record<string, unknown> = {}, groups: Record<string, Group> = {}, top?: string[]): Store {
  const listed = top ?? [...Object.keys(layers).filter((id) => !layers[id]!.rest), ...Object.keys(groups)];
  const state = { scene: Object.keys(layers), layers, groups, top: listed.map((ref) => ({ ref })), at_rest: [], site: { tv } };
  return {
    state,
    manifest: (id: string) => manifests.find((m) => m.id === id) ?? (id.startsWith('group:') ? { id, category: 'analysis' } : undefined),
    item: (id: string) => layers[id] ?? (groups[id] ? groupItem(groups[id] as never) : undefined),
    group: (id: string) => groups[id],
    isGroup: (id: string) => id in groups,
    onLayer: () => () => {},
    onGroup: () => () => {},
  } as unknown as Store;
}

const analysis = (id: string, extra: Partial<Manifest> = {}): Manifest => ({ id, category: 'analysis', ...extra });

test('a layer in Base or At rest is at rest, unless it is a tool kept alongside', () => {
  assert.equal(isAmbient({ category: 'base' } as never), true);
  assert.equal(isAmbient({ category: 'analysis' } as never), false);
  assert.equal(isAtRest({ category: 'analysis' } as never, undefined), false);
  assert.equal(isAtRest({ category: 'analysis' } as never, { rest: 'at_rest' } as never), true);
  assert.equal(isAtRest({ category: 'base' } as never, { rest: 'base' } as never), true);
  assert.equal(isAtRest({ category: 'analysis', alongside: true } as never, { rest: 'at_rest' } as never), false);
});

test('rail buttons: the controller’s list, layers and groups, shared over both sides', () => {
  const s = store(
    {
      map: { layer: 'basemap', rest: 'base' },
      sun: { layer: 'sunlight' },
      wind: { layer: 'wind' },
      rain: { layer: 'stormwater' },
      flood: { layer: 'stormwater', by: 'story' },
    },
    [{ id: 'basemap', category: 'base' }, analysis('sunlight'), analysis('wind'), analysis('stormwater')],
    {},
    { story: { kind: 'slideshow', active: false, members: ['flood', 'sun'], places: [{}, {}], button: {} } },
    ['story', 'rain', 'wind', 'sun'],
  );
  const buttons = railButtons(s);
  assert.deepEqual(buttons.map((b) => b.id), ['story', 'rain', 'wind', 'sun'], 'in the order of the list');
  assert.deepEqual(buttons.map((b) => b.side), ['left', 'left', 'right', 'right'], 'half on each side');
});

test('rail buttons: a placed side stays, groups keep together, order wins, hidden ones go', () => {
  const s = store(
    {
      a: { layer: 'x', button: { group: 'Sim' } },
      b: { layer: 'x', button: { order: 1 } },
      c: { layer: 'x', button: { group: 'Sim' } },
      d: { layer: 'x', button: { side: 'right' } },
      e: { layer: 'x', button: { hidden: true } },
    },
    [analysis('x')],
  );
  const buttons = railButtons(s);
  assert.equal(buttons[0]!.id, 'b', 'order 1 comes first');
  const ids = buttons.map((b) => b.id);
  assert.equal(Math.abs(ids.indexOf('a') - ids.indexOf('c')), 1, 'a group sits together');
  assert.equal(buttons.find((b) => b.id === 'd')!.side, 'right');
  assert.ok(!ids.includes('e'));
  assert.ok(railButtons(s, true).some((b) => b.id === 'e'), 'the editor still lists a hidden one');
});

test('rail buttons: tv.rail puts every unplaced button on one side', () => {
  const s = store({ a: { layer: 'x' }, b: { layer: 'x' }, c: { layer: 'x', button: { side: 'left' } } }, [analysis('x')], { rail: 'right' });
  assert.deepEqual(Object.fromEntries(railButtons(s).map((b) => [b.id, b.side])), { a: 'right', b: 'right', c: 'left' });
});

test('a typed value is read in its unit, as a time of day for hours, inside the range and on its steps', () => {
  const speed = { type: 'range', id: 's', min: 0, max: 20, step: 0.5, unit: 'm/s' } as never;
  assert.equal(parseValue('5.5 m/s', speed), 5.5);
  assert.equal(parseValue('5,5', speed), 5.5);
  assert.equal(parseValue('5.7', speed), 5.5);
  assert.equal(parseValue('99', speed), 20);
  assert.equal(parseValue('windy', speed), null);
  const hour = { type: 'range', id: 'h', min: 0, max: 24, step: 0.25, unit: 'h' } as never;
  assert.equal(parseValue('13:30', hour), 13.5);
  assert.equal(parseValue('9', hour), 9);
  // A share from 0 to 1 is typed as a percentage (#710).
  const opacity = { type: 'range', id: 'o', min: 0.1, max: 1, step: 0.05 } as never;
  assert.equal(parseValue('85', opacity), 0.85);
  assert.equal(parseValue('85 %', opacity), 0.85);
  assert.equal(parseValue('2', opacity), 0.1);
});

test('people see all controls but state ones; phones get primary ones unless the layer says', () => {
  const controls = [{ id: 'a', tier: 'primary' }, { id: 'b', tier: 'state' }, { id: 'c' }] as never;
  assert.deepEqual(visibleControls(controls).map((c) => c.id), ['a', 'c']);
  assert.deepEqual(visibleControls(undefined), []);
  assert.equal(phoneControl({ tier: 'primary' }), true);
  assert.equal(phoneControl({ tier: 'secondary' }), false);
  assert.equal(phoneControl({ tier: 'primary', phone: false }), false);
  assert.equal(phoneControl({ phone: true }), true);
});

test('phones may switch layers unless the table, the layer or a running slideshow says no', () => {
  const sun = analysis('sunlight');
  assert.equal(phoneMaySwitch(store({ sun: { layer: 'sunlight' } }, [sun]), sun as never), true);
  assert.equal(phoneMaySwitch(store({ sun: { layer: 'sunlight' } }, [sun], { phone_switch: false }), sun as never), false);
  assert.equal(phoneMaySwitch(store({ sun: { layer: 'sunlight' } }, [sun]), { ...sun, phone_switch: false } as never), false);
  const tour = { kind: 'slideshow' as const, active: true, members: ['sun'], places: [{}], button: {} };
  assert.equal(phoneMaySwitch(store({ sun: { layer: 'sunlight', by: 'tour' } }, [sun], {}, { tour }), sun as never), false);
  assert.equal(phoneMaySwitch(store({ sun: { layer: 'sunlight' } }, [sun], {}, { tour: { ...tour, active: false } }), sun as never), true);
});

test('two layers at once: a second joins the open one, not with a layer that fills the table', () => {
  const manifests = [{ id: 'basemap', category: 'base' }, analysis('sunlight'), analysis('wind'), analysis('video', { combine: false }), analysis('ruler', { alongside: true })];
  const layers: Record<string, Layer> = {
    map: { layer: 'basemap', active: true, rest: 'base' },
    sun: { layer: 'sunlight', active: true },
    wind: { layer: 'wind' },
    film: { layer: 'video' },
    ruler: { layer: 'ruler', active: true },
  };
  const s = store(layers, manifests);
  assert.deepEqual(chosenLayers(s), ['sun'], 'not the map at rest, not a tool kept alongside');
  assert.equal(canJoin(s, 'wind'), true);
  assert.equal(canJoin(s, 'film'), false, 'a layer that will not share the table opens alone');
  assert.equal(canJoin(s, 'sun'), false, 'already open');
  assert.equal(canJoin(store(layers, manifests, { two_layers: false }), 'wind'), false, 'the table allows one');
  assert.equal(canJoin(store({ ...layers, sun: { layer: 'sunlight' } }, manifests), 'wind'), false, 'nothing open to join');
});
