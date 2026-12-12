// A reveal's own drawing has the reveal's id, and the host says the reveal shows it. As a button
// it is the reveal: pressing it again closes it, and opening another layer closes it.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Store } from '../src/shared/store.ts';

function storeWith(groupBy?: string): Store {
  const store = Object.create(Store.prototype) as Store;
  store.state = {
    scene: ['peel', 'surface'],
    layers: {
      peel: { layer: 'swipe', active: true, by: 'peel', intensity: 1, params: {}, shared: {} },
      surface: { layer: 'blocks', active: true, by: 'peel', intensity: 1, params: {}, shared: {} },
    },
    groups: { peel: { kind: 'reveal', active: true, members: ['surface'], places: [{}], button: {}, ...(groupBy ? { by: groupBy } : {}) } },
  } as never;
  return store;
}

test("a reveal's drawing is open on its own as a button", () => {
  const store = storeWith();
  assert.equal(store.item('peel')?.active, true);
  assert.equal(store.item('peel')?.by, undefined, 'pressed again, it closes');
  assert.equal(store.item('surface')?.by, 'peel', 'a member is still shown by the reveal');
});

test('a reveal a slideshow shows is shown by the slideshow', () => {
  assert.equal(storeWith('tour').item('peel')?.by, 'tour');
});
