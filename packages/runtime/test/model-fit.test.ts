import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SiteInfo } from '@mrstudio/sdk';
import { fitToFootprints } from '../src/editor/place/model-fit.ts';
import type { Rings } from '../src/editor/place/model-fit.ts';
import type { Heightfield, ModelPlacement, Projection } from '../src/editor/place/model-import.ts';

// An uneven campus: blocks of different sizes, so no quarter turn of it matches itself.
const blocks: [number, number, number, number][] = [
  [-150, -80, -90, 40], [-60, -60, 20, -20], [-40, 0, 60, 30], [80, -70, 140, 70], [-130, 60, -20, 100], [30, 50, 60, 110],
];
const CELL = 2;
const [W, H] = [180, 180];
function field(): Heightfield {
  const above = new Float32Array(W * H);
  for (let r = 0; r < H; r++)
    for (let c = 0; c < W; c++) {
      const [x, y] = [-180 + (c + 0.5) * CELL, 180 - (r + 0.5) * CELL];
      if (blocks.some(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1)) above[r * W + c] = 15;
    }
  return { width: W, height: H, cell: CELL, minX: -180, maxY: 180, minZ: 0, maxZ: 15, top: new Float32Array(W * H), above };
}
const rings: Rings = blocks.map(([x0, y0, x1, y1]) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]);
const projection = { toLocal: (lon: number, lat: number) => [lon, lat], toLonLat: (e: number, n: number) => ({ lon: e, lat: n }) } as unknown as Projection;
const site = { extent: { width_m: 400, height_m: 300, rotation_deg: 0 } } as unknown as SiteInfo;
const start = (bearing_deg: number): ModelPlacement => ({ lon: 4, lat: -3, unit_m: 1, bearing_deg, base_m: 0, up: 'z', mirror: false, extrude: false });

test('Snap to buildings finds a model a quarter turn out, not only small turns (#1072)', () => {
  for (const off of [90, -90, 180]) {
    const fit = fitToFootprints(field(), rings, site, start(off), projection);
    assert.ok(Math.abs(fit.placement.bearing_deg) < 1, `from ${off}°: ${fit.placement.bearing_deg}°`);
    assert.ok(fit.after > 0.9, `from ${off}°: ${fit.after}`);
  }
  // Close to right, it stays in its own quarter and only nudges.
  const near = fitToFootprints(field(), rings, site, start(2), projection);
  assert.ok(Math.abs(near.placement.bearing_deg) < 1 && Math.abs(near.turned) < 3, String(near.turned));
});
