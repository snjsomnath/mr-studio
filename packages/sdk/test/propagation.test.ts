// Phase 1.1 blocks (#979-#984): rays that bounce, rings stopped by walls, directions, frames, sound by area.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { areaShares, ambienceFile, bearingAngle, bearings, castRays, framesAt, framesScale, obstacles, openReach } from '../src/index.ts';
import type { Area } from '../src/index.ts';

/** A square building, `size` metres, with its south-west corner at (x, y) in table metres. */
const rect = (x: number, y: number, w: number, h: number, properties: Record<string, unknown> = {}): Area => ({
  id: `${x},${y}`,
  centre: [x + w / 2, y + h / 2],
  properties,
  polygons: [[[[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]]],
});
const square = (x: number, y: number, size: number, properties: Record<string, unknown> = {}) => rect(x, y, size, size, properties);

test('a ray reflects off a wall, angle in equals angle out (#980)', () => {
  // A wall 20 m to the right of the source, 100 m tall: a ray sent right comes straight back.
  const scene = obstacles([rect(20, -50, 10, 100)]);
  const paths = castRays(scene, [0, 0], { rays: 4, bounces: 1, reach_m: 60 });
  const right = paths.find((p) => p.points[1]![0] > 15)!;
  assert.ok(right, 'one ray meets the wall');
  assert.ok(Math.abs(right.points[1]![0] - 20) < 0.01, 'it stops at the wall');
  assert.equal(right.points.length, 3, 'one bounce');
  assert.ok(right.points[2]![0] < right.points[1]![0], 'and comes back');
  assert.ok(Math.abs(right.length - 60) < 0.01, 'until its reach is spent');
  assert.ok(right.levels[1]! < right.levels[0]!, 'fainter after the bounce');
  // No bounces: the ray stops at the wall.
  const straight = castRays(scene, [0, 0], { rays: 4, bounces: 0, reach_m: 60 }).find((p) => p.points[1]![0] > 15)!;
  assert.equal(straight.points.length, 2);
});

test('rays towards targets keep only the paths that reach one (#980)', () => {
  const scene = obstacles([rect(20, -50, 10, 100)]);
  const paths = castRays(scene, [0, 0], { rays: 360, bounces: 1, reach_m: 100, catch_m: 2 }, [[-10, 0]]);
  assert.ok(paths.length > 0);
  for (const p of paths) {
    const end = p.points.at(-1)!;
    assert.ok(Math.hypot(end[0] + 10, end[1]) < 1e-9, 'each ends at the target');
  }
  // One goes straight there; at least one bounces off the wall first.
  assert.ok(paths.some((p) => p.points.length === 2));
  assert.ok(paths.some((p) => p.points.length === 3));
});

test('a wave stops at a wall and the shadow is behind it (#981)', () => {
  const scene = obstacles([square(20, -5, 10)]);
  const reach = openReach(scene, [0, 0], 100, 72);
  // Angle 0 points along +x, at the wall 20 m away; angle π (index 36) is open to 100 m.
  assert.ok(Math.abs(reach[0]! - 20) < 0.5, `${reach[0]}`);
  assert.ok(Math.abs(reach[36]! - 100) < 0.01);
});

test('bearings read one number or a list, and turn with the table (#982)', () => {
  assert.deepEqual(bearings('30,150,270'), [30, 150, 270]);
  assert.deepEqual(bearings(45), [45]);
  assert.deepEqual(bearings('north'), []);
  // North up the table (y down): a bearing of 0 points up, 90 to the right.
  const north: [number, number] = [0, -1];
  assert.ok(Math.abs(bearingAngle(0, north) + Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(bearingAngle(90, north)) < 1e-9);
  // A table turned so north points right: a bearing of 90 points down.
  assert.ok(Math.abs(bearingAngle(90, [1, 0]) - Math.PI / 2) < 1e-9);
});

test('frames sweep through, hold, and blend from one to the next (#979)', () => {
  const o = { duration_s: 10, hold_s: 2, blend: true };
  assert.deepEqual(framesAt(3, 0, o), { index: 0, blend: 0 });
  const mid = framesAt(3, 2.5, o);
  assert.equal(mid.index, 0);
  assert.ok(Math.abs(mid.blend - 0.5) < 1e-9);
  assert.deepEqual(framesAt(3, 11, o), { index: 2, blend: 0 }, 'holds the last');
  assert.deepEqual(framesAt(3, 12.1, o).index, 0, 'then starts again');
  assert.deepEqual(framesAt(3, 2.5, { ...o, blend: false }), { index: 0, blend: 0 }, 'cuts without blending');
  assert.deepEqual(framesAt(3, 99, o, 0.5), { index: 1, blend: 0 }, 'the controller holds it');
  assert.deepEqual(framesAt(1, 5, o), { index: 0, blend: 0 });
  const scale = framesScale([{ data: new Float32Array([1, 2, NaN]) }, { data: new Float32Array([-3, 9]) }]);
  assert.deepEqual(scale.range, [-3, 9], 'one scale over every frame');
});

test('sound by area hears the share of each kind around the listener (#984)', () => {
  const areas = [square(0, 0, 100, { use: 'park' }), square(100, 0, 100, { use: 'road' })];
  const edge = areaShares(areas, 'use', [100, 50], 40);
  assert.ok(Math.abs(edge.get('park')! - edge.get('road')!) < 0.08, 'half and half on the edge');
  const inside = areaShares(areas, 'use', [40, 50], 20);
  assert.ok(inside.get('park')! > 0.99 && !inside.has('road'));
  const outside = areaShares(areas, 'use', [100, 300], 20);
  assert.equal(outside.size, 0, 'no area, no sound');
  assert.equal(ambienceFile({ Park: 'birds.mp3' }, 'park'), 'data/sounds/birds.mp3');
  assert.equal(ambienceFile({ park: 'birds.mp3' }, 'water'), null);
});

test('a source on a roof sends its waves and rays out from the roof edge (#980, #981)', () => {
  const scene = obstacles([square(-10, -10, 20), square(60, -10, 20)]);
  const reach = openReach(scene, [0, 0], 100, 36);
  assert.ok(Math.max(...reach) >= 99, 'open sides reach the full distance');
  assert.ok(reach[0]! < 65, 'the next building still stops it');
  assert.ok(castRays(scene, [0, 0], { rays: 12, bounces: 1, reach_m: 100 }).length > 0);
});

test('a wedge stops at the walls its rings stop at (#1002)', async () => {
  const { drawWedge } = await import('../src/index.ts');
  const scene = obstacles([square(20, -5, 10)]);
  const reach = openReach(scene, [0, 0], 100, 72);
  const path: [number, number][] = [];
  let clipped = false;
  const pen = new Proxy({} as Record<string, unknown>, {
    get: (_t, key) => {
      if (key === 'moveTo' || key === 'lineTo') return (x: number, y: number) => !clipped && path.push([x, y]);
      if (key === 'clip') return () => (clipped = true);
      if (key === 'createRadialGradient') return () => ({ addColorStop: () => {} });
      return () => {};
    },
    set: () => true,
  });
  drawWedge({ pen, scale: 2, detail: 1 } as never, [0, 0], 0, 0.3, 200, [255, 255, 255, 1], 1, { reach, scale: 2 });
  assert.ok(clipped, 'the wedge should be clipped');
  // Along +x the wall is 20 m away, 40 px at 2 px a metre; behind the source the way is open.
  assert.ok(Math.abs(path[0]![0] - 40) < 1, `${path[0]}`);
  assert.ok(Math.abs(path[36]![0] + 200) < 1, `${path[36]}`);
});
