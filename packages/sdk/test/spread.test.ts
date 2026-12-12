import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Spreader, spreadPoints } from '../src/draw/spread.ts';

test('points apart are left where they are', () => {
  const out = spreadPoints([{ key: 'a', x: 0, y: 0, r: 5 }, { key: 'b', x: 50, y: 0, r: 5 }]);
  assert.deepEqual(out.map((o) => [o.dx, o.dy, o.from]), [[0, 0, null], [0, 0, null]]);
});

test('two at one spot move either side of the line to the room, with arrows from the spot', () => {
  const out = spreadPoints([{ key: 'b', x: 100, y: 100, r: 5 }, { key: 'a', x: 100, y: 100, r: 5 }], [200, 100]);
  // Room is to the right: they sit above and below, a apart from b by at least two radii.
  const a = [100 + out[1]!.dx, 100 + out[1]!.dy];
  const b = [100 + out[0]!.dx, 100 + out[0]!.dy];
  assert.ok(Math.abs(a[0]! - 100) < 1e-9 && Math.abs(b[0]! - 100) < 1e-9);
  assert.ok(a[1]! < 100 && b[1]! > 100, 'a, first by key, goes on one side and keeps it');
  assert.ok(Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!) >= 20);
  assert.deepEqual(out[0]!.from, [100, 100]);
});

test('touching points count, and n points spread evenly without touching', () => {
  const pts = [0, 1, 2, 3, 4].map((k) => ({ key: k, x: 10 + k, y: 10, r: 6 }));
  const out = spreadPoints(pts, [100, 10]);
  const placed = pts.map((p, i) => [p.x + out[i]!.dx, p.y + out[i]!.dy]);
  for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) assert.ok(Math.hypot(placed[i]![0]! - placed[j]![0]!, placed[i]![1]! - placed[j]![1]!) >= 12, `${i} and ${j} apart`);
});

test('the spreader glides out and back, and keeps the arrow until home', () => {
  const s = new Spreader();
  const both = [{ key: 'a', x: 0, y: 0, r: 5 }, { key: 'b', x: 0, y: 0, r: 5 }];
  let out = s.frame(both, [100, 0], 0);
  for (let t = 1; t <= 30; t++) out = s.frame(both, [100, 0], t / 30);
  assert.ok(Math.abs(out[0]!.dy) > 5);
  out = s.frame([both[0]!], [100, 0], 1.02);
  assert.ok(out[0]!.from, 'still on its way back');
  for (let t = 1; t <= 60; t++) out = s.frame([both[0]!], [100, 0], 1.02 + t / 30);
  assert.ok(Math.abs(out[0]!.dy) < 0.5 && out[0]!.from === null);
});
