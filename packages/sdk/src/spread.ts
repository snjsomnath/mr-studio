// Points at one spot, spaced out (#827): when two or more points that are on at the same time
// share a spot (or touch), each moves out on a short spoke around the true spot, with a thin arrow
// from the spot to it, so they read as separate things at one place. Nothing is merged. Spacing
// works in screen pixels of the table, so it reads at any scale. A point keeps its side while it
// is on (the order is by its key, and the first side faces the most room), so scrubbing time
// doesn't shuffle them, and when the overlap ends it glides back.

export interface SpreadInput {
  /** Stable across frames: the point's id or index. */
  key: string | number;
  x: number;
  y: number;
  /** Its drawn radius, px. */
  r: number;
}

export interface SpreadOffset {
  dx: number;
  dy: number;
  /** The true spot, when this point was moved off it. */
  from: [number, number] | null;
}

/**
 * Where each point goes: groups of points closer than their radii are spread evenly around their
 * centre, the first towards `room` (a point with the most free space, such as the table's middle).
 */
export function spreadPoints(points: readonly SpreadInput[], room: [number, number] = [0, 0], options: { gap?: number } = {}): SpreadOffset[] {
  const gap = options.gap ?? 1.5;
  const out: SpreadOffset[] = points.map(() => ({ dx: 0, dy: 0, from: null }));
  if (points.length < 2) return out;
  // A grid as wide as the largest point, so only neighbours are compared.
  const cell = Math.max(1, ...points.map((p) => p.r * 2));
  const grid = new Map<string, number[]>();
  points.forEach((p, i) => {
    const k = `${Math.floor(p.x / cell)},${Math.floor(p.y / cell)}`;
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(i);
  });
  const parent = points.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  points.forEach((p, i) => {
    const cx = Math.floor(p.x / cell);
    const cy = Math.floor(p.y / cell);
    for (let gx = cx - 1; gx <= cx + 1; gx++)
      for (let gy = cy - 1; gy <= cy + 1; gy++)
        for (const j of grid.get(`${gx},${gy}`) ?? []) {
          if (j <= i) continue;
          const q = points[j]!;
          // Touching: closer than the larger radius, so a point half over another counts.
          if (Math.hypot(p.x - q.x, p.y - q.y) < Math.max(p.r, q.r)) parent[find(j)] = find(i);
        }
  });
  const groups = new Map<number, number[]>();
  points.forEach((_, i) => (groups.get(find(i)) ?? groups.set(find(i), []).get(find(i))!).push(i));
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    members.sort((a, b) => String(points[a]!.key).localeCompare(String(points[b]!.key), 'en', { numeric: true }));
    const n = members.length;
    const cx = members.reduce((s, i) => s + points[i]!.x, 0) / n;
    const cy = members.reduce((s, i) => s + points[i]!.y, 0) / n;
    const r = Math.max(...members.map((i) => points[i]!.r));
    // Far enough that neighbours on the circle don't touch (chord ≥ 2r·gap), and the arrow shows.
    const spoke = Math.max(r * 3.4, (r * gap) / Math.sin(Math.PI / n));
    const first = Math.atan2(room[1] - cy, room[0] - cx) || 0;
    members.forEach((i, k) => {
      // Two points sit either side of the line to the room, not one on it and one behind.
      const angle = first + (n === 2 ? (k === 0 ? -Math.PI / 2 : Math.PI / 2) : (k * 2 * Math.PI) / n);
      out[i] = { dx: cx + Math.cos(angle) * spoke - points[i]!.x, dy: cy + Math.sin(angle) * spoke - points[i]!.y, from: [cx, cy] };
    });
  }
  return out;
}

/** Spreads points frame by frame, gliding each to and from its place (about a third of a second). */
export class Spreader {
  private shown = new Map<string | number, { dx: number; dy: number; from: [number, number] | null; seen: number }>();
  private last = -1;

  frame(points: readonly SpreadInput[], room: [number, number], time: number): SpreadOffset[] {
    const dt = this.last < 0 ? 1 : Math.min(1, Math.max(0, time - this.last));
    this.last = time;
    const k = 1 - Math.exp(-dt * 9);
    const target = spreadPoints(points, room);
    const out = points.map((p, i) => {
      const t = target[i]!;
      const was = this.shown.get(p.key) ?? { dx: 0, dy: 0, from: null, seen: time };
      const dx = was.dx + (t.dx - was.dx) * k;
      const dy = was.dy + (t.dy - was.dy) * k;
      // On the way back the arrow stays until the point is home.
      const from = t.from ?? (Math.hypot(dx, dy) > 0.5 ? was.from : null);
      const now = { dx, dy, from, seen: time };
      this.shown.set(p.key, now);
      return { dx, dy, from };
    });
    // Points not on any more are forgotten after a moment, so the map stays small.
    if (this.shown.size > points.length * 2 + 64) for (const [key, v] of this.shown) if (time - v.seen > 2) this.shown.delete(key);
    return out;
  }
}
