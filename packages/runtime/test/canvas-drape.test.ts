import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clipPolygon } from '../src/table/overlays/canvas-overlay.ts';

test('a draped canvas is clipped as its page canvas was (#1002)', () => {
  assert.equal(clipPolygon(''), null);
  assert.equal(clipPolygon('none'), null);
  assert.equal(clipPolygon('polygon(0 0, 0 0, 0 0)'), 'none');
  assert.equal(clipPolygon('polygon(0px 0px, 0px 0px, 0px 0px)'), 'none');
  assert.deepEqual(clipPolygon('polygon(10.5px 20px, 30px 40px, 50px 60.25px)'), [
    [10.5, 20],
    [30, 40],
    [50, 60.25],
  ]);
});
