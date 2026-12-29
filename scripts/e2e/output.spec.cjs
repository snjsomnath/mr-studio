// The output stage (#1042): everything the projected table shows passes through the projector
// calibration, with no exceptions. The projected table is rendered through a strong test warp, and
//  - every marker a test layer draws (one through each way a layer can draw: map shapes, a drawing,
//    a canvas, sprites, strokes) is found where the calibration puts it, and none of its colour is
//    left where the flat, unwarped map would put it;
//  - the plan lane (the margins' strips, notices) carries the projector's homography onto the table top;
//  - nothing on the page shows outside the stage's lanes, even an element pushed onto the surface
//    or the page by hand.
const { test, assert } = require('./studio.cjs');

test.use({ setup: 'output' });

const WIDTH = 1500;
const HEIGHT = 800;
// The test projector of layers.spec.cjs (a 1500 x 800 image above and south of the model, at an
// angle), then moved, turned and shrunk in its image, so that no part of the table, its middle
// included, lands within 60 px of where the flat map draws it.
const BASE = [1242.805279, 295.385556, -503.172347, 720252.706881, -99.105566, -449.278568, -1134.560204, 408103.300056, 0.159737, 0.724142, -0.670896, 966.942839];
const PROJECTOR = (() => {
  const [cx, cy, turn, shrink, dx, dy] = [WIDTH / 2, HEIGHT / 2, (14 * Math.PI) / 180, 0.8, 90, -60];
  const [c, s] = [Math.cos(turn) * shrink, Math.sin(turn) * shrink];
  // x' = c x - s y + tx, y' = s x + c y + ty, around the image's centre, then moved.
  const H = [c, -s, cx - c * cx + s * cy + dx, s, c, cy - s * cx - c * cy + dy, 0, 0, 1];
  const out = [];
  for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++) out.push(H[r * 3] * BASE[k] + H[r * 3 + 1] * BASE[4 + k] + H[r * 3 + 2] * BASE[8 + k]);
  return out;
})();

/**
 * Takes a screenshot of `page` and returns, for each colour, the pixels within `tolerance` of it as
 * [x, y]. The picture is read in the browser, which decodes PNG.
 */
async function pixelsOf(page, colours, tolerance = 70) {
  const url = `data:image/png;base64,${(await page.screenshot()).toString('base64')}`;
  return page.evaluate(
    async ({ url, colours, tolerance }) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [image.width, image.height];
      const g = canvas.getContext('2d', { willReadFrequently: true });
      g.drawImage(image, 0, 0);
      const data = g.getImageData(0, 0, canvas.width, canvas.height).data;
      const found = colours.map(() => []);
      for (let o = 0, i = 0; o < data.length; o += 4, i++) {
        colours.forEach(([r, gr, b], k) => {
          if (Math.abs(data[o] - r) <= tolerance && Math.abs(data[o + 1] - gr) <= tolerance && Math.abs(data[o + 2] - b) <= tolerance) found[k].push([i % canvas.width, Math.floor(i / canvas.width)]);
        });
      }
      return found;
    },
    { url, colours, tolerance },
  );
}

/** WGS84 to the site's local metres: the tangent plane the host and the model view use. */
function toLocal(origin, [lon, lat]) {
  const A = 6_378_137;
  const E2 = 0.006_694_379_990_14;
  const phi = (origin.lat * Math.PI) / 180;
  const s = 1 - E2 * Math.sin(phi) ** 2;
  const perDegLon = ((A / Math.sqrt(s)) * Math.cos(phi) * Math.PI) / 180;
  const perDegLat = (((A * (1 - E2)) / s ** 1.5) * Math.PI) / 180;
  return [(lon - origin.lon) * perDegLon, (lat - origin.lat) * perDegLat];
}

/** Where the test projector puts a model point, in the window's pixels. */
function project([x, y, z]) {
  const P = PROJECTOR;
  const w = P[8] * x + P[9] * y + P[10] * z + P[11];
  return [(P[0] * x + P[1] * y + P[2] * z + P[3]) / w, (P[4] * x + P[5] * y + P[6] * z + P[7]) / w];
}

/** The convex hull of points, counter-clockwise. */
function hull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper = [];
  for (const q of [...p].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** How far a point is outside a convex polygon (0 inside), in pixels. */
function outside(polygon, [x, y]) {
  let inside = true;
  let nearest = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const [a, b] = [polygon[i], polygon[(i + 1) % polygon.length]];
    const [ex, ey] = [b[0] - a[0], b[1] - a[1]];
    if (ex * (y - a[1]) - ey * (x - a[0]) < 0) inside = false;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey || 1)));
    nearest = Math.min(nearest, Math.hypot(x - a[0] - t * ex, y - a[1] - t * ey));
  }
  return inside ? 0 : nearest;
}

test('everything the projected table shows goes through the calibration (#1042)', async ({ studio }) => {
  const table = await studio.open('/table?intro=0', { width: WIDTH, height: HEIGHT });
  await table.locator('canvas.table-model').waitFor();
  await table.waitForFunction(() => window.__outputMarkers && window.__outputSite);
  const twin = await table.evaluate(async () => {
    const view = new DataView(await (await fetch('/api/model')).arrayBuffer());
    return { minZ: view.getFloat32(16, true), maxZ: view.getFloat32(20, true) };
  });
  const remote = await studio.join('dev');
  await remote.request('calibration.set', { projector: { version: 1, matrix: PROJECTOR, image: { width: WIDTH, height: HEIGHT }, pairs: [], error_px: 0, camera: {} } });
  await table.locator('.table-surface.is-projector').waitFor();
  await table.waitForTimeout(2000);
  const { markers, site } = await table.evaluate(() => ({ markers: window.__outputMarkers, site: window.__outputSite }));
  const found = await pixelsOf(table, markers.map((marker) => marker.colour));
  await studio.shot(table, 'output-stage-warped');

  // Each marker's colour is only where the calibration can put the marker: on the ground or on a
  // roof, between the twin's lowest and highest points, a few pixels of softening allowed.
  for (const [k, marker] of markers.entries()) {
    const local = marker.corners.map((corner) => toLocal(site.origin, corner));
    const reach = hull(local.flatMap(([x, y]) => [project([x, y, twin.minZ]), project([x, y, twin.maxZ])]));
    const flat = hull(marker.flat);
    // The test warp moves every point of the table well away from its flat place.
    for (const [i, corner] of marker.flat.entries()) {
      const landed = project([...local[i], twin.minZ]);
      assert.ok(Math.hypot(landed[0] - corner[0], landed[1] - corner[1]) > 60, `the test warp should move ${marker.path}'s corner far from its flat place`);
    }
    let stray = null;
    let unwarped = 0;
    for (const [x, y] of found[k]) {
      const off = outside(reach, [x + 0.5, y + 0.5]) > 3;
      if (off) stray ??= [x, y];
      if (off && outside(flat, [x + 0.5, y + 0.5]) === 0) unwarped++;
    }
    assert.ok(found[k].length > 40, `the ${marker.path} marker should show on the projected table (found ${found[k].length} pixels)`);
    assert.equal(unwarped, 0, `${unwarped} pixels of the ${marker.path} marker are where the unwarped map draws it`);
    assert.equal(stray, null, `the ${marker.path} marker has a pixel at ${stray} that the calibration cannot put there`);
  }

  // The mouse points at what the projector shows under it (#1231): over each marker, wherever the
  // calibration put it, a pointer sample lands inside that marker, not where the flat map would be.
  for (const [k, marker] of markers.entries()) {
    const [mx, my] = found[k].reduce(([sx, sy], [x, y]) => [sx + x / found[k].length, sy + y / found[k].length], [0, 0]);
    // The marker's own pixel nearest its middle, so a marker split by a roof edge is still under the mouse.
    const [x, y] = found[k].reduce((best, p) => (Math.hypot(p[0] - mx, p[1] - my) < Math.hypot(best[0] - mx, best[1] - my) ? p : best));
    await table.evaluate(() => (window.__outputPointer = null));
    await table.mouse.move(x + 0.5, y + 0.5);
    await table.waitForFunction(() => window.__outputPointer);
    const sample = await table.evaluate(() => window.__outputPointer);
    const [ex, ey] = [Math.abs(sample.point[0] - marker.at[0]), Math.abs(sample.point[1] - marker.at[1])];
    assert.ok(ex <= marker.half + 3 && ey <= marker.half + 3, `the mouse over the ${marker.path} marker (at ${x}, ${y}) should point inside it at ${marker.at}, not at ${sample.point.map(Math.round)}`);
  }

  // The plan lane carries plan pixels onto the table top: the model's flat corners land where the
  // projector puts the model's corners.
  const matrix = await table.locator('.table-plan').evaluate((node) => new DOMMatrixReadOnly(getComputedStyle(node).transform).toFloat64Array());
  for (const [i, [x, y]] of site.flat.entries()) {
    const w = matrix[3] * x + matrix[7] * y + matrix[15];
    const landed = [(matrix[0] * x + matrix[4] * y + matrix[12]) / w, (matrix[1] * x + matrix[5] * y + matrix[13]) / w];
    const expected = project([...toLocal(site.origin, site.corners[i]), twin.minZ]);
    assert.ok(Math.hypot(landed[0] - expected[0], landed[1] - expected[1]) < 2, `the plan lane should put corner ${i} at ${expected.map(Math.round)}, not ${landed.map(Math.round)}`);
  }

  // Nothing shows outside the stage's lanes: the page is walked, and each box that paints is in the
  // model view, the plan lane, the calibration tool or the curtain, or is one of the stage's own boxes.
  const strays = async () =>
    table.evaluate(() => {
      const lanes = '.table-model, .table-plan, .calibration, .table-curtain';
      const frame = new Set(['HTML', 'BODY']);
      const stage = (node) => node.matches('#app, .stage, .table-frame, .table-surface, .maplibregl-canvas-container, .maplibregl-control-container');
      const seen = (node) => {
        for (let at = node; at; at = at.parentElement) {
          const style = getComputedStyle(at);
          if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
        }
        const box = node.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && box.right > 0 && box.bottom > 0 && box.left < innerWidth && box.top < innerHeight;
      };
      const out = [];
      for (const node of document.body.querySelectorAll('*')) {
        if (frame.has(node.tagName) || stage(node) || node.closest(lanes) || !seen(node)) continue;
        out.push(`${node.tagName.toLowerCase()}.${[...node.classList].join('.')}`);
      }
      return out;
    });
  assert.deepEqual(await strays(), [], 'everything that shows should be inside the output stage');

  // An element pushed onto the surface or the page by hand, as a layer reaching past its handle
  // would, never shows: the stage keeps it off the projector.
  await table.evaluate(() => {
    for (const host of [document.querySelector('.table-surface'), document.body, document.querySelector('.table-frame')]) {
      const rogue = document.createElement('div');
      rogue.className = 'rogue';
      rogue.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgb(0,255,255)';
      host.append(rogue);
    }
  });
  await table.waitForTimeout(300);
  assert.deepEqual(await strays(), [], 'an element outside the lanes should not show');
  const [cyan] = await pixelsOf(table, [[0, 255, 255]], 40);
  assert.equal(cyan.length, 0, 'the elements added by hand should not reach the projector');
  remote.close();
});

/** A camera's 3 x 4 matrix from its lens and pose: rows of R are right, down and forward in model axes. */
function compose({ fx, fy, cx, cy, rotation: [r1, r2, r3], position }) {
  const t = [r1, r2, r3].map((r) => -(r[0] * position[0] + r[1] * position[1] + r[2] * position[2]));
  return [
    ...[0, 1, 2].map((i) => fx * r1[i] + cx * r3[i]), fx * t[0] + cx * t[2],
    ...[0, 1, 2].map((i) => fy * r2[i] + cy * r3[i]), fy * t[1] + cy * t[2],
    ...r3, t[2],
  ];
}

test('a far, shifted calibration still shows the table, and one that cannot is not used (#1135)', async ({ studio }) => {
  const table = await studio.open('/table?intro=0', { width: WIDTH, height: HEIGHT });
  await table.locator('canvas.table-model').waitFor();
  await table.waitForFunction(() => window.__outputMarkers && window.__outputSite);
  const twin = await table.evaluate(async () => {
    const view = new DataView(await (await fetch('/api/model')).arrayBuffer());
    return { minZ: view.getFloat32(16, true), maxZ: view.getFloat32(20, true) };
  });
  const { markers, site } = await table.evaluate(() => ({ markers: window.__outputMarkers, site: window.__outputSite }));
  const local = site.corners.map((corner) => toLocal(site.origin, corner));
  const xs = local.map((p) => p[0]);
  const ys = local.map((p) => p[1]);
  const centre = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2, (twin.minZ + twin.maxZ) / 2];
  const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));

  // The Lindholmen fit (#1135): a camera 30 model sizes away with a tiny picture, its lens shifted
  // 13 pictures, tilted so the table is still in the middle of its picture. Its straight-line
  // distance to the model is far more than the model's depth along the lens axis, and the old near
  // clipping plane, set from that distance, cut the whole twin away: only the border and glow showed.
  const distance = 30 * size;
  const fx = (0.7 * WIDTH * distance) / size;
  const cy = HEIGHT / 2 - 13.3 * HEIGHT;
  const tilt = 0.3;
  const rotation = [[1, 0, 0], [0, -Math.cos(tilt), Math.sin(tilt)], [0, -Math.sin(tilt), -Math.cos(tilt)]];
  const ray = [0, (HEIGHT / 2 - cy) / fx, 1];
  const length = Math.hypot(...ray);
  const world = [0, 1, 2].map((i) => (rotation[0][i] * ray[0] + rotation[1][i] * ray[1] + rotation[2][i] * ray[2]) / length);
  const far = compose({ fx, fy: fx, cx: WIDTH / 2, cy, rotation, position: centre.map((c, i) => c - distance * world[i]) });
  // The corners it was made from, so the controller can tell the model's box too.
  const pairs = (matrix) =>
    local.flatMap(([x, y]) =>
      [twin.minZ, twin.maxZ].map((z) => {
        const w = matrix[8] * x + matrix[9] * y + matrix[10] * z + matrix[11];
        return { model: [x, y, z], image: [(matrix[0] * x + matrix[1] * y + matrix[2] * z + matrix[3]) / w, (matrix[4] * x + matrix[5] * y + matrix[6] * z + matrix[7]) / w] };
      }),
    );
  const remote = await studio.join('dev');
  const calibrate = (matrix) => remote.request('calibration.set', { projector: { version: 1, matrix, image: { width: WIDTH, height: HEIGHT }, pairs: pairs(matrix), error_px: 0, camera: {} } });
  await calibrate(far);
  await table.locator('.table-surface.is-projector').waitFor();
  await table.waitForTimeout(2000);
  const found = await pixelsOf(table, markers.map((marker) => marker.colour));
  await studio.shot(table, 'calibration-far-camera');
  for (const [k, marker] of markers.entries()) assert.ok(found[k].length > 40, `the ${marker.path} marker should show through the far camera (found ${found[k].length} pixels)`);

  const tv = await studio.open('/tv', { width: 1280, height: 800 });
  await tv.locator('.controller').first().waitFor();
  await tv.waitForTimeout(500);
  assert.equal(await tv.locator('.calibration-cue').isVisible(), false, 'a calibration the table can use needs no word on the controller');

  // A camera over the table looking up, away from it: nothing of the model can show through it, so
  // the table does not use it and shows the flat map, and the controller says why.
  const away = compose({ fx: 1500, fy: 1500, cx: WIDTH / 2, cy: HEIGHT / 2, rotation: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], position: [centre[0], centre[1], centre[2] + 2 * size] });
  await calibrate(away);
  await table.locator('.table-surface.is-projector').waitFor({ state: 'detached' });
  await tv.locator('.calibration-cue').waitFor();
  assert.match(await tv.locator('.calibration-cue').innerText(), /behind the projector.*flat map.*Calibrate/s);
  const [flat] = await pixelsOf(table, [markers[0].colour]);
  assert.ok(flat.length > 40, 'the table should show the flat map instead of going blank');
  await studio.shot(tv, 'calibration-cue-controller');
  remote.close();
});
