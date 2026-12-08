import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Row, TableModel } from '../src/editor/tree/model.ts';
import { filterTree, flatRows, labelNames, placesOf, tableTree } from '../src/editor/tree/model.ts';
import { arrange, changeTo, duplicate, eye, makeGroup, moveBy, moveTo, remove, separate, ungroup, useIn } from '../src/editor/tree/arrange.ts';
import { dropAt, dropPlace, dropRequest } from '../src/editor/tree/drag.ts';

// Chalmers in miniature: a base map, two pieces of map life, and the controller's list with a
// set, a reveal and a slideshow that reuses the wind layer.
const model = (): TableModel => ({
  base: [{ ref: 'basemap' }],
  at_rest: [{ ref: 'trees' }, { ref: 'traffic', place: { on: false } }],
  top: [
    { ref: 'wind-set', labels: ['Simulations'] },
    { ref: 'sun' },
    { ref: 'tour', side: 'right' },
    { ref: 'peel', side: 'right', hidden: true },
  ],
  labels: [{ name: 'Simulations', side: 'left' }],
  layers: {
    basemap: {},
    trees: { card: { name: 'Trees', icon: 'tree' } },
    traffic: { sound: { play: { file: 'city.mp3' } } },
    wind: { card: { name: 'Wind' }, sound: { play: { builtin: 'wind' } } },
    buildings: {},
    sun: { card: { name: 'Sun study' } },
    aerial: {},
    surface: {},
    under: {},
  },
  groups: {
    'wind-set': { kind: 'set', members: [{ ref: 'wind' }, { ref: 'buildings', place: { opacity: 0.5 } }] },
    tour: { kind: 'slideshow', members: [{ ref: 'aerial' }, { ref: 'wind' }], card: { name: 'Campus tour' } },
    peel: { kind: 'reveal', members: [{ ref: 'surface' }, { ref: 'under' }] },
  },
});

const facts = {
  fallback: (ref: string) => ({ name: ref.replace(/^./, (c) => c.toUpperCase()) }),
  side: (ref: string, index: number) => (index >= 2 ? 'right' : 'left') as 'left' | 'right',
  problem: (ref: string) => (ref === 'aerial' ? 'The picture is missing' : undefined),
};
const side = (i: number) => facts.side('', i);

function rowOf(m: TableModel, ref: string, where?: string): Row {
  const r = flatRows(tableTree(m, facts)).find((x) => x.ref === ref && (!where || x.at.in === where));
  assert.ok(r, ref);
  return r;
}

test('the tree pins Base and At rest, then the rails in order', () => {
  const sections = tableTree(model(), facts);
  assert.deepEqual(sections.map((s) => s.id), ['base', 'at_rest', 'left', 'right']);
  // At rest is listed as drawn: the last in the list draws on top, so it is the first row.
  assert.deepEqual(sections[1]!.rows.map((r) => r.ref), ['traffic', 'trees']);
  assert.deepEqual(sections[2]!.rows.map((r) => r.ref), ['wind-set', 'sun']);
  assert.deepEqual(sections[3]!.rows.map((r) => r.ref), ['tour', 'peel']);
  assert.deepEqual(sections[2]!.rows[0]!.children.map((r) => r.ref), ['wind', 'buildings']);
});

test('rows show kind, reuse, sound, problems and off', () => {
  const m = model();
  const wind = rowOf(m, 'wind', 'wind-set');
  assert.equal(wind.uses, 2);
  assert.equal(wind.sound, true);
  assert.equal(rowOf(m, 'tour').kind, 'slideshow');
  assert.equal(rowOf(m, 'tour').name, 'Campus tour');
  assert.equal(rowOf(m, 'tour').sound, true, 'a group sounds when a member does');
  // A group with no name of its own goes by its button, as the controller shows it.
  assert.equal(rowOf(m, 'peel').name, 'Peel');
  assert.equal(rowOf(m, 'peel').off, true, 'hidden from the controller');
  assert.equal(rowOf(m, 'traffic').off, true, 'place turned off');
  assert.equal(rowOf(m, 'aerial').problem, 'The picture is missing');
  assert.equal(rowOf(m, 'trees').icon, 'tree');
  assert.deepEqual(placesOf(m, 'wind'), [{ in: 'wind-set', index: 0 }, { in: 'tour', index: 1 }]);
});

test('a group below its minimum is flagged', () => {
  const m = model();
  m.groups.tour!.members = [{ ref: 'aerial' }];
  assert.match(rowOf(m, 'tour').problem ?? '', /two or more/);
});

test('the filter keeps matches where they sit', () => {
  const sections = tableTree(model(), facts);
  const sound = filterTree(sections, { sound: true });
  assert.deepEqual(flatRows(sound).map((r) => r.ref), ['traffic', 'wind-set', 'wind', 'tour', 'wind']);
  const named = filterTree(sections, { text: 'wind' });
  assert.deepEqual(flatRows(named).map((r) => r.key), ['top:0', 'top:0/wind-set:0', 'top:2', 'top:2/tour:1']);
  const label = filterTree(sections, { label: 'Simulations' });
  assert.deepEqual(label[2]!.rows.map((r) => r.ref), ['wind-set']);
  assert.deepEqual(flatRows(filterTree(sections, { kind: 'reveal' })).map((r) => r.ref), ['peel', 'surface', 'under']);
  assert.deepEqual(labelNames(model()), ['Simulations']);
});

test('Arrange: two picked make a reveal, more make a slideshow', () => {
  const m = model();
  const two = arrange(m, [rowOf(m, 'sun'), rowOf(m, 'tour')]);
  assert.equal(two.label, 'Arrange as a reveal');
  assert.deepEqual(two.request, { method: 'group.make', params: { kind: 'reveal', members: ['sun', 'tour'], at: { in: 'top', index: 1 } } });
  const three = arrange(m, [rowOf(m, 'sun'), rowOf(m, 'peel'), rowOf(m, 'wind-set')]);
  assert.equal(three.request?.params.kind, 'slideshow');
  assert.match(arrange(m, [rowOf(m, 'sun')]).why, /Select two/);
  assert.match(arrange(m, [rowOf(m, 'sun'), rowOf(m, 'tour'), rowOf(m, 'peel')]).why, /another slideshow/);
});

test('sets hold layers only; groups never go into Base or At rest', () => {
  const m = model();
  assert.match(makeGroup(m, 'set', [rowOf(m, 'sun'), rowOf(m, 'tour')]).why, /layers only/);
  assert.equal(makeGroup(m, 'set', [rowOf(m, 'sun'), rowOf(m, 'trees')]).why, '');
  assert.match(makeGroup(m, 'reveal', [rowOf(m, 'trees'), rowOf(m, 'sun')]).why, /At rest holds layers only/);
});

test('Ungroup and Change to', () => {
  const m = model();
  assert.deepEqual(ungroup(m, [rowOf(m, 'peel')]).request, { method: 'group.ungroup', params: { group: 'peel' } });
  assert.match(ungroup(m, [rowOf(m, 'sun')]).why, /Only a group/);
  const kinds = changeTo(m, [rowOf(m, 'peel')]);
  assert.deepEqual(kinds.map((v) => v.why === ''), [true, false, true]);
  const fromSet = changeTo(m, [rowOf(m, 'tour')]);
  assert.equal(fromSet[0]!.why, '', 'a slideshow of two layers can become a set');
  m.groups.tour!.members.push({ ref: 'peel' });
  assert.match(changeTo(m, [rowOf(m, 'tour')])[0]!.why, /layers only/);
});

test('Use in… reuses an item where it fits', () => {
  const m = model();
  const verbs = useIn(m, [rowOf(m, 'sun')]);
  const tour = verbs.find((v) => v.id === 'group.use.tour')!;
  assert.deepEqual(tour.request, { method: 'group.move', params: { ref: 'sun', from: { in: 'top', index: 1 }, to: { in: 'tour', index: 2 }, reuse: true } });
  assert.match(verbs.find((v) => v.id === 'group.use.peel')!.why, /one or two/);
  const self = useIn(m, [rowOf(m, 'tour')]);
  assert.match(self.find((v) => v.id === 'group.use.wind-set')!.why, /layers only/);
});

test('Move to… takes a layer to At rest without a drag; groups only to the controller', () => {
  const m = model();
  const sun = moveTo(m, [rowOf(m, 'sun')]);
  assert.deepEqual(sun.map((v) => v.label), ['Move to At rest', 'Move to Base']);
  assert.deepEqual(sun[0]!.request, { method: 'group.move', params: { ref: 'sun', from: { in: 'top', index: 1 }, to: { in: 'at_rest', index: 2 } } });
  const trees = moveTo(m, [rowOf(m, 'trees')]);
  assert.deepEqual(trees.map((v) => v.id), ['group.moveto.base', 'group.moveto.top']);
  assert.match(moveTo(m, [rowOf(m, 'tour')]).find((v) => v.id === 'group.moveto.at_rest')!.why, /layers only/);
  assert.deepEqual(moveTo(m, [rowOf(m, 'wind', 'wind-set')]), []);
});

test('Move up and down follow what the tree shows', () => {
  const m = model();
  // On the right rail, Move up from peel passes tour.
  assert.deepEqual(moveBy(m, [rowOf(m, 'peel')], -1, side).request, { method: 'group.move', params: { ref: 'peel', from: { in: 'top', index: 3 }, to: { in: 'top', index: 2 } } });
  assert.match(moveBy(m, [rowOf(m, 'tour')], -1, side).why, /first/, 'the first on its rail');
  assert.match(moveBy(m, [rowOf(m, 'sun')], 1, side).why, /last/, 'the last on the left rail');
  // At rest is listed top first: Move up on trees (the bottom row) moves it later in the list.
  assert.deepEqual(moveBy(m, [rowOf(m, 'trees')], -1, side).request?.params.to, { in: 'at_rest', index: 2 });
  assert.equal(moveBy(m, [rowOf(m, 'aerial')], 1, side).hint, 'Move down: a later slide');
});

test('the eye saves off; delete asks about reused ones', () => {
  const m = model();
  assert.deepEqual(eye(rowOf(m, 'sun')), { method: 'place.set', params: { at: { in: 'top', index: 1 }, patch: { hidden: true } } });
  assert.deepEqual(eye(rowOf(m, 'traffic')), { method: 'place.set', params: { at: { in: 'at_rest', index: 1 }, patch: { on: null } } });
  const wind = rowOf(m, 'wind', 'tour');
  assert.equal(remove(wind, false).method, 'place.remove');
  assert.deepEqual(remove(wind, true), { method: 'layer.remove', params: { layer: 'wind', everywhere: true } });
  assert.equal(remove(rowOf(m, 'peel'), false).method, 'group.remove');
  assert.equal(separate(wind).why, '');
  assert.deepEqual(duplicate(rowOf(m, 'peel')), { method: 'group.duplicate', params: { group: 'peel', at: { in: 'top', index: 3 } } });
  assert.equal(duplicate(wind).method, 'layer.duplicate');
  assert.match(separate(rowOf(m, 'sun')).why, /one place/);
});

test('drops come down to group.move', () => {
  const m = model();
  const sun = rowOf(m, 'sun');
  const tour = rowOf(m, 'tour');
  assert.equal(dropAt(tour, 10, 20), 'into');
  assert.equal(dropAt(sun, 9, 20), 'before');
  assert.deepEqual(dropRequest(m, sun, tour, 'into', false, side), { method: 'group.move', params: { ref: 'sun', from: { in: 'top', index: 1 }, to: { in: 'tour', index: 2 } } });
  assert.deepEqual((dropRequest(m, sun, tour, 'into', true, side) as { params: Record<string, unknown> }).params.reuse, true);
  assert.match(dropRequest(m, sun, rowOf(m, 'peel'), 'after', false, side) as string, /side/);
  assert.match(dropRequest(m, rowOf(m, 'tour'), rowOf(m, 'trees'), 'before', false, side) as string, /layers only/);
  assert.match(dropRequest(m, rowOf(m, 'wind-set'), rowOf(m, 'buildings'), 'after', false, side) as string, /inside itself/);
  assert.match(dropRequest(m, sun, rowOf(m, 'peel'), 'into', false, side) as string, /one or two/);
  // Above a row of At rest is after it in the list.
  assert.deepEqual(dropPlace(rowOf(m, 'trees'), 'before', m), { in: 'at_rest', index: 1 });
  assert.match(dropRequest(m, sun, rowOf(m, 'sun'), 'after', false, side) as string, /already/);
});
