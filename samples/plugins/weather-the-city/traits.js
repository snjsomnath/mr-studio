// What is at stake at each building (#948), from data every table has: its footprint, where
// rain water gathers around it (the stormwater kernel), and the sun on its roof and on the
// ground beside it (the sunlight kernel). Each trait becomes a share, 0 for the least of this
// table and 1 for the most, so every table plays equally hard while its own data decides which
// buildings suffer. No SDK here: the frames and footprints come in as plain data.

/** Area (m²) and centre of a polygon ring, by the shoelace formula. */
export function areaAndCentre(ring) {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const [x0, y0] = ring[i];
    const [x1, y1] = ring[(i + 1) % n];
    const cross = x0 * y1 - x1 * y0;
    a += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  }
  if (Math.abs(a) < 1e-9) {
    const xs = ring.map((p) => p[0]);
    const ys = ring.map((p) => p[1]);
    return { area: 0, centre: [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2] };
  }
  return { area: Math.abs(a / 2), centre: [cx / (3 * a), cy / (3 * a)] };
}

export function inside([x, y], ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/**
 * Points to read a building's roof at (inside its footprint) and the ground around it (a ring
 * `margin` metres out from its outline), at most `most` of each.
 */
export function samplePoints(ring, margin, most = 12) {
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const roof = [];
  const steps = 4;
  for (let i = 0; i < steps && roof.length < most; i++) {
    for (let j = 0; j < steps && roof.length < most; j++) {
      const p = [x0 + ((i + 0.5) / steps) * (x1 - x0), y0 + ((j + 0.5) / steps) * (y1 - y0)];
      if (inside(p, ring)) roof.push(p);
    }
  }
  const { centre } = areaAndCentre(ring);
  if (roof.length === 0) roof.push(centre);
  const ground = [];
  const n = ring.length;
  const every = Math.max(1, Math.floor(n / most));
  for (let i = 0; i < n && ground.length < most; i += every) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[(i + 1) % n];
    const mx = (ax + bx) / 2;
    const my = (ay + by) / 2;
    const dx = mx - centre[0];
    const dy = my - centre[1];
    const d = Math.hypot(dx, dy) || 1;
    ground.push([mx + (dx / d) * margin, my + (dy / d) * margin]);
  }
  return { roof, ground };
}

/** A field frame's value at table metres (x, y), the frame covering width by height metres. Null outside. */
export function valueAt(frame, x, y, width, height) {
  const col = Math.floor((x / width) * frame.width);
  const row = Math.floor((y / height) * frame.height);
  if (col < 0 || row < 0 || col >= frame.width || row >= frame.height) return null;
  const raw = frame.data[row * frame.width + col];
  return frame.data instanceof Uint8Array ? frame.min + (raw / 255) * (frame.max - frame.min) : raw;
}

/** Each value's share of the rest, 0 (least) to 1 (most); equal values share a share. */
export function shares(values) {
  const order = values.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
  const out = new Array(values.length).fill(0.5);
  if (values.length < 2) return out;
  let i = 0;
  while (i < order.length) {
    let j = i;
    while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j++;
    const share = (i + j) / 2 / (order.length - 1);
    for (let k = i; k <= j; k++) out[order[k][1]] = share;
    i = j + 1;
  }
  return out;
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/**
 * The buildings of the table with their traits. `footprints` are outer rings in table metres;
 * `depth` (the stormwater kernel's water after a heavy storm) and `sun` (sun hours on a summer
 * day) are field frames, either of which may be missing: its trait then falls back to the
 * buildings' size and stays fair, and the game says so.
 */
export function buildingTraits(footprints, { depth, sun }, width, height) {
  const scale = Math.max(width, height);
  const margin = scale * 0.006;
  const kept = [];
  for (const ring of footprints) {
    if (!ring || ring.length < 3) continue;
    const { area, centre } = areaAndCentre(ring);
    if (centre[0] < 0 || centre[1] < 0 || centre[0] > width || centre[1] > height || area < 20) continue;
    const { roof, ground } = samplePoints(ring, margin);
    const read = (frame, points, pick) => {
      if (!frame) return null;
      const values = points.map(([x, y]) => valueAt(frame, x, y, width, height)).filter((v) => v !== null && Number.isFinite(v));
      return values.length ? pick(values) : null;
    };
    kept.push({
      ring,
      centre,
      area,
      water: read(depth, ground, (v) => Math.max(...v)),
      groundSun: read(sun, ground, mean),
      roofSun: read(sun, roof, mean),
    });
  }
  const size = kept.map((b) => b.area);
  const flood = shares(kept.map((b, i) => b.water ?? size[i] * 1e-9));
  const heat = shares(kept.map((b, i) => b.groundSun ?? size[i] * 1e-9));
  const roof = shares(kept.map((b, i) => b.roofSun ?? size[i] * 1e-9));
  return kept.map((b, i) => ({ id: i, ring: b.ring, centre: b.centre, area: b.area, flood: flood[i], heat: heat[i], roof: roof[i] }));
}
