// Checks on a solved projector (#1135): a fit from points nearly all at one height ran off to a far,
// near-flat camera on the Lindholmen table, and the twin was clipped away so the table went blank.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { checkProjector, composeProjector, decomposeProjector, modelBoxOf, projectPoint, projectorDepthRange, projectorHidesModel, solveProjector } from '../src/projector.ts';
import type { CalibrationPair, ProjectorCamera, Vec3 } from '../src/projector.ts';

const image = { width: 1920, height: 1080 };
const box = { min: [0, 0, 0] as Vec3, max: [1280, 770, 35] as Vec3 };

function camera(position: Vec3, rotation: [Vec3, Vec3, Vec3], fx: number, fy: number, cx: number, cy: number): ProjectorCamera {
  const translation = rotation.map((r) => -(r[0] * position[0] + r[1] * position[1] + r[2] * position[2])) as Vec3;
  return { fx, fy, cx, cy, skew: 0, rotation, translation, position, mirrored: false };
}

/** A real projector 2 km over a 1280 x 770 m model, looking straight down with its lens shifted. */
const fx = 1920 / (2 * Math.tan((38.9 / 2) * (Math.PI / 180)));
const truth = composeProjector(camera([640, 385, 2035], [[1, 0, 0], [0, -1, 0], [0, 0, -1]], fx, fx, 960, 540 + 0.42 * 1080), image);

function pairs(seed: number, flatRoofs: boolean, noise = 3): CalibrationPair[] {
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
  // As on the Lindholmen table: four base corners, ten tile seams, thirteen low roofs.
  return Array.from({ length: 27 }, (_, i) => {
    const z = i < 4 ? rnd() * 22 : i < 14 ? 2 : 9 + rnd() * 26;
    const model: Vec3 = [rnd() * 1280, rnd() * 770, z];
    // flatRoofs: the twin says the roofs are 9-35 m up but the physical model's are not (no buildings in the twin, wrong heights).
    const [u, v] = projectPoint(truth, flatRoofs && i >= 14 ? [model[0], model[1], 0] : model);
    return { model, image: [u + gauss() * noise, v + gauss() * noise] as [number, number] };
  });
}

test('a fit from good points passes the checks', () => {
  for (const seed of [101, 202, 303]) {
    const p = pairs(seed, false);
    const { matrix, error_px } = solveProjector(p, image);
    assert.deepEqual(checkProjector({ matrix, image, pairs: p, error_px }), []);
  }
});

test('a fit whose heights do not match the model runs off and is refused', () => {
  let refused = 0;
  for (const seed of [101, 202, 303, 404, 505]) {
    const p = pairs(seed, true);
    const { matrix, error_px } = solveProjector(p, image);
    // The points still fit well: the error alone does not give it away.
    assert.ok(error_px < 6, `error ${error_px}`);
    const problems = checkProjector({ matrix, image, pairs: p, error_px });
    if (problems.some((problem) => problem.level === 'refuse')) refused++;
  }
  // One of the five runs lands close to the real camera by luck; the rest run off.
  assert.ok(refused >= 4, `refused ${refused} of 5`);
});

/** The Lindholmen calibration from the issue: 41 km up, a 2° x 1.3° picture, lens shifted 13.3 pictures down. */
function lindholmen(): number[] {
  const fx = 1920 / (2 * Math.tan(1 * (Math.PI / 180)));
  const fy = 1080 / (2 * Math.tan(0.65 * (Math.PI / 180)));
  const cy = 540 - 13.3 * 1080;
  const tilt = 0.3;
  const rotation: [Vec3, Vec3, Vec3] = [[1, 0, 0], [0, -Math.cos(tilt), Math.sin(tilt)], [0, -Math.sin(tilt), -Math.cos(tilt)]];
  // Placed so the model's centre is in the middle of the picture.
  const ray = [0, (540 - cy) / fy, 1];
  const length = Math.hypot(...ray);
  const world = [0, 1, 2].map((i) => (rotation[0][i]! * ray[0]! + rotation[1][i]! * ray[1]! + rotation[2][i]! * ray[2]!) / length);
  const centre: Vec3 = [640, 385, 17];
  const position = centre.map((c, i) => c - 41100 * world[i]!) as Vec3;
  return composeProjector(camera(position, rotation, fx, fy, 960, cy), image);
}

test('the depth range covers the model through a far, shifted camera (#1135)', () => {
  const matrix = lindholmen();
  const lens = decomposeProjector(matrix, image);
  const range = projectorDepthRange(lens, box)!;
  const centre: Vec3 = [640, 385, 17];
  const depth = projectPoint(matrix, centre)[2];
  assert.ok(range.near < depth && depth < range.far, `near ${range.near} far ${range.far} depth ${depth}`);
  // The old range, from the straight-line distance to the model, cut it all away.
  const distance = Math.hypot(lens.position[0] - centre[0], lens.position[1] - centre[1], lens.position[2] - centre[2]);
  assert.ok(distance - Math.hypot(640, 385, 17) > depth, 'the old near plane was beyond the model');
  // The model is still in the picture, so the table can show it; the panel refuses to keep such a fit.
  assert.equal(projectorHidesModel(matrix, image, box), null);
  const codes = checkProjector({ matrix, image, pairs: [], error_px: 14.48 }, box).map((problem) => problem.code);
  assert.deepEqual(codes, ['projector.far', 'projector.narrow', 'projector.shifted', 'projector.error']);
});

test('a calibration that shows none of the model says why', () => {
  // Over the table but looking up, away from it.
  const up = composeProjector(camera([640, 385, 2035], [[1, 0, 0], [0, 1, 0], [0, 0, 1]], fx, fx, 960, 540), image);
  assert.match(projectorHidesModel(up, image, box) ?? '', /behind/);
  // Under the table looking up: it sees the model, but no projector is there.
  const under = composeProjector(camera([640, 385, -2000], [[1, 0, 0], [0, 1, 0], [0, 0, 1]], fx, fx, 960, 540), image);
  assert.equal(projectorHidesModel(under, image, box), null);
  assert.deepEqual(checkProjector({ matrix: under, image, pairs: [] }, box).map((problem) => problem.code), ['projector.below']);
  // Looking straight down, but at somewhere else.
  const away = composeProjector(camera([20000, 385, 2035], [[1, 0, 0], [0, -1, 0], [0, 0, -1]], fx, fx, 960, 540), image);
  assert.match(projectorHidesModel(away, image, box) ?? '', /outside/);
  assert.equal(checkProjector({ matrix: away, image, pairs: [] }, box)[0]!.code, 'projector.hidden');
  assert.equal(projectorHidesModel(truth, image, box), null);
  assert.equal(modelBoxOf([]), null);
});
