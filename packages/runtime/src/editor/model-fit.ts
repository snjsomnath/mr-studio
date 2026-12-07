// Snap to buildings for a 3D model (#56): fits the model's buildings to the footprints. No DOM
// here, so the search is tested on its own; model-import.ts draws the dialog around it.

import type { SiteInfo } from '@mrstudio/sdk';
import type { Heightfield, ModelPlacement, Projection } from './model-import.ts';

/** Footprint rings in local metres around the site origin. */
export type Rings = [number, number][][];

/** A model cell standing this many metres above its ground counts as a building. */
export const BUILDING_M = 2.5;

export interface Fit {
  placement: ModelPlacement;
  before: number;
  after: number;
  moved: number;
  turned: number;
}

/**
 * Fits a model to building footprints. Both are sampled: points on the model's buildings
 * (cells standing `BUILDING_M` above their ground) should fall in a footprint, and points in
 * the footprints should fall on a model building. The score is the mean of the two shares,
 * so neither shrinking the model into one building nor growing it over everything pays.
 * A coarse search over place and turn, then a finer one over place, turn and scale.
 */
export function fitToFootprints(field: Heightfield, rings: Rings, site: SiteInfo, start: ModelPlacement, projection: Projection): Fit {
  // Footprints as a mask in local metres around the table.
  const half = Math.hypot(site.extent.width_m, site.extent.height_m) * 0.75;
  const cell = Math.max(0.5, (2 * half) / 1200);
  const size = Math.ceil((2 * half) / cell);
  const mask = rasterise(rings, size, cell, half);
  const inMask = (e: number, n: number) => {
    const c = Math.floor((e + half) / cell);
    const r = Math.floor((half - n) / cell);
    return c >= 0 && r >= 0 && c < size && r < size && mask[r * size + c] === 1;
  };

  // Points on the model's buildings, in model units.
  const tall = BUILDING_M / start.unit_m;
  const modelPoints: [number, number][] = [];
  const building = new Uint8Array(field.width * field.height);
  for (let i = 0; i < building.length; i++) if (field.above[i]! > tall) building[i] = 1;
  const cells: number[] = [];
  for (let i = 0; i < building.length; i++) if (building[i]) cells.push(i);
  const pick = (list: number[], n: number) => (list.length <= n ? list : Array.from({ length: n }, (_, k) => list[Math.floor(((k + 0.5) * list.length) / n)]!));
  for (const i of pick(cells, 3000)) modelPoints.push([field.minX + ((i % field.width) + 0.5) * field.cell, field.maxY - (Math.floor(i / field.width) + 0.5) * field.cell]);
  if (modelPoints.length < 20) throw new Error('the model has too few buildings standing above the ground to fit; check its units and axes');

  // Points in the footprints that lie on the table, in local metres.
  const r = (site.extent.rotation_deg * Math.PI) / 180;
  const [w, h] = [site.extent.width_m / 2, site.extent.height_m / 2];
  const footCells: number[] = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    const e = -half + ((i % size) + 0.5) * cell;
    const n = half - (Math.floor(i / size) + 0.5) * cell;
    const x = e * Math.cos(r) - n * Math.sin(r);
    const y = e * Math.sin(r) + n * Math.cos(r);
    if (Math.abs(x) <= w && Math.abs(y) <= h) footCells.push(i);
  }
  const footPoints: [number, number][] = pick(footCells, 3000).map((i) => [-half + ((i % size) + 0.5) * cell, half - (Math.floor(i / size) + 0.5) * cell]);

  type State = { e: number; n: number; b: number; u: number };
  const score = ({ e, n, b, u }: State): number => {
    const [s, c] = [Math.sin((b * Math.PI) / 180), Math.cos((b * Math.PI) / 180)];
    let hits = 0;
    for (const [x, y] of modelPoints) if (inMask(e + u * (x * c + y * s), n + u * (-x * s + y * c))) hits++;
    // The model covers only part of the table: footprints it does not reach are not counted against it.
    let found = 0;
    let reached = 0;
    for (const [fe, fn] of footPoints) {
      const [de, dn] = [(fe - e) / u, (fn - n) / u];
      const x = de * c - dn * s;
      const y = de * s + dn * c;
      const col = Math.floor((x - field.minX) / field.cell);
      const row = Math.floor((field.maxY - y) / field.cell);
      if (col < 0 || row < 0 || col >= field.width || row >= field.height) continue;
      reached++;
      if (building[row * field.width + col]) found++;
    }
    return (hits / modelPoints.length + (reached ? found / reached : 0)) / 2;
  };

  const [e0, n0] = projection.toLocal(start.lon, start.lat);
  let best: State = { e: e0, n: n0, b: start.bearing_deg, u: start.unit_m };
  const before = score(best);
  let bestScore = before;
  // Coarse: place on a grid, a few turns, in each quarter turn. A printed model often starts a
  // quarter turn out (its file's axes, or a table turned after it was placed), and small turns
  // alone never get it back (#1072). The start's own quarter wins a tie.
  const reach = Math.max(30, 0.06 * Math.max(site.extent.width_m, site.extent.height_m));
  const step = reach / 10;
  const origin = { ...best };
  for (const quarter of [0, 90, 270, 180])
    for (const db of [-3, -1.5, 0, 1.5, 3])
      for (let i = -10; i <= 10; i++)
        for (let j = -10; j <= 10; j++) {
          const trial = { ...origin, e: origin.e + i * step, n: origin.n + j * step, b: origin.b + quarter + db };
          const value = score(trial);
          if (value > bestScore + (quarter ? 0.02 : 0)) [best, bestScore] = [trial, value];
        }
  // Fine: one parameter at a time, steps halving when nothing helps.
  let [dt, db, du] = [step / 2, 0.75, 0.02];
  for (let round = 0; round < 200 && (dt > 0.1 || db > 0.01 || du > 0.0005); round++) {
    let improved = false;
    const trials: State[] = [
      { ...best, e: best.e + dt },
      { ...best, e: best.e - dt },
      { ...best, n: best.n + dt },
      { ...best, n: best.n - dt },
      { ...best, b: best.b + db },
      { ...best, b: best.b - db },
      { ...best, u: best.u * (1 + du) },
      { ...best, u: best.u / (1 + du) },
    ];
    for (const trial of trials) {
      if (Math.abs(Math.log(trial.u / start.unit_m)) > 0.15) continue;
      const value = score(trial);
      if (value > bestScore + 1e-6) [best, bestScore, improved] = [trial, value, true];
    }
    if (!improved) [dt, db, du] = [dt / 2, db / 2, du / 2];
  }
  const placement = { ...start, ...projection.toLonLat(best.e, best.n), bearing_deg: normalise(best.b), unit_m: best.u };
  return { placement, before, after: bestScore, moved: Math.hypot(best.e - e0, best.n - n0), turned: normalise(best.b - start.bearing_deg) };
}

/**
 * Footprints filled into a square mask `size` cells across, centred on the site origin: an
 * even-odd scanline fill at each row's middle, with no canvas, so it runs anywhere.
 */
function rasterise(rings: Rings, size: number, cell: number, half: number): Uint8Array {
  const crossings: number[][] = Array.from({ length: size }, () => []);
  for (const ring of rings)
    for (let i = 0; i < ring.length; i++) {
      const [e0, n0] = ring[i]!;
      const [e1, n1] = ring[(i + 1) % ring.length]!;
      const [x0, y0, x1, y1] = [(e0 + half) / cell, (half - n0) / cell, (e1 + half) / cell, (half - n1) / cell];
      if (y0 === y1) continue;
      const [top, bottom] = y0 < y1 ? [y0, y1] : [y1, y0];
      for (let r = Math.max(0, Math.ceil(top - 0.5)); r < size && r + 0.5 < bottom; r++) {
        const y = r + 0.5;
        if (y < top) continue;
        crossings[r]!.push(x0 + ((y - y0) / (y1 - y0)) * (x1 - x0));
      }
    }
  const mask = new Uint8Array(size * size);
  for (let r = 0; r < size; r++) {
    const xs = crossings[r]!.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.max(0, Math.ceil(xs[k]! - 0.5));
      const to = Math.min(size - 1, Math.floor(xs[k + 1]! - 0.5));
      for (let c = from; c <= to; c++) mask[r * size + c] = 1;
    }
  }
  return mask;
}

/** The heightfield as a picture: ground dark, buildings lighter the taller they stand, shaded from the north-west. */

export function normalise(degrees: number): number {
  const d = ((((degrees + 180) % 360) + 360) % 360) - 180;
  return Math.round(d * 10000) / 10000;
}
