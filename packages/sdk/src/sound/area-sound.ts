// Sound by area (#984): a sound per category of an areas layer (park, road, water, square),
// blended around a listening point. Moving the mouse, a phone's point or a slide's spot across a
// park edge crossfades traffic into birdsong, in the share each category has around the listener.
//
// The mix is worked out from the areas themselves: points spread over a circle of `radius_m`
// around the listener, the near ones counting more, each landing in an area or not. A category
// with half the weight is at half volume; ground with no area is quiet. Each sound loops and
// eases in and out (`AmbientLoop`), so nothing clicks, and the table draws the listening circle
// with its shares as a ring split by colour.

import { AmbientLoop, soundFilePath } from './audio.ts';
import { clamp01, css } from '../blocks/scale.ts';
import type { Rgba } from '../blocks/scale.ts';
import type { Point } from '../blocks/geo.ts';
import type { Area } from '../blocks/sources.ts';
import type { View } from '../blocks/view.ts';

export interface AmbienceProps {
  /** The column whose value picks the sound (`landuse`, `kind`). */
  column: string | null;
  /** The sound for each value: a file in the table's sounds (`birds.mp3`) or a path in the site. */
  sounds: Record<string, string>;
  /** How far around the listener the areas are heard, in metres. */
  radius_m: number;
  /** 0 to 1, the loudest the mix plays. */
  volume: number;
  /** `pointer`: where the mouse or a finger is on the table. `centre`: the middle of the table, for a slide. */
  listener: 'pointer' | 'centre';
  /** The listening circle and its shares on the table. */
  ring: boolean;
}
export const AMBIENCE_DEFAULTS: AmbienceProps = { column: null, sounds: {}, radius_m: 60, volume: 0.8, listener: 'pointer', ring: true };

/** The points a listener hears from: a sunflower spiral over the disc, each with its weight (near counts more). */
function listeningPoints(count = 160): { x: number; y: number; w: number }[] {
  const out: { x: number; y: number; w: number }[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const r = Math.sqrt((i + 0.5) / count);
    const a = i * golden;
    out.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, w: 1 - 0.7 * r });
  }
  return out;
}
const DISC = listeningPoints();

function inRing(ring: readonly Point[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** An area's box, for skipping the ones far from the listener. */
const boxes = new WeakMap<Area, [number, number, number, number]>();
function boxOf(area: Area): [number, number, number, number] {
  let box = boxes.get(area);
  if (!box) {
    box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const polygon of area.polygons) for (const [x, y] of polygon[0] ?? []) box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
    boxes.set(area, box);
  }
  return box;
}

/**
 * The share of each value of `column` around `at` (table metres), within `radius` metres: 0 to 1
 * each, adding up to at most 1 (the rest is ground with no area). Later areas win where they overlap.
 */
export function areaShares(areas: readonly Area[], column: string, at: Point, radius: number): Map<string, number> {
  const near = areas.filter((a) => {
    const [x0, y0, x1, y1] = boxOf(a);
    return x1 >= at[0] - radius && x0 <= at[0] + radius && y1 >= at[1] - radius && y0 <= at[1] + radius;
  });
  const shares = new Map<string, number>();
  let total = 0;
  for (const p of DISC) {
    total += p.w;
    const x = at[0] + p.x * radius;
    const y = at[1] + p.y * radius;
    for (let i = near.length - 1; i >= 0; i--) {
      const area = near[i]!;
      const [x0, y0, x1, y1] = boxOf(area);
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      if (!area.polygons.some((poly) => inRing(poly[0] ?? [], x, y) && !poly.slice(1).some((hole) => inRing(hole, x, y)))) continue;
      const value = String((area.properties as Record<string, unknown> | undefined)?.[column] ?? '');
      if (value) shares.set(value, (shares.get(value) ?? 0) + p.w);
      break;
    }
  }
  for (const [k, v] of shares) shares.set(k, v / (total || 1));
  return shares;
}

/** The sound file for a value, as a path in the site, or null. */
export function ambienceFile(sounds: Record<string, string>, value: string): string | null {
  const name = sounds[value] ?? Object.entries(sounds).find(([k]) => k.toLowerCase() === value.toLowerCase())?.[1];
  return name ? soundFilePath(name) : null;
}

/** Plays one loop per sound and keeps them at the mix. The player owns it and stops it with the layer. */
export class AmbienceStage {
  private readonly loops = new Map<string, AmbientLoop>();
  private stopped = false;
  audible: boolean;
  constructor(options: { audible: boolean }) {
    this.audible = options.audible;
  }

  /** Eases each file towards its level (0 to 1); files not named fade out. Call once per frame. */
  update(levels: Map<string, number>, dt: number): void {
    if (this.stopped) return;
    for (const file of levels.keys()) {
      if (!this.loops.has(file)) this.loops.set(file, new AmbientLoop({ audible: this.audible }));
    }
    for (const [file, loop] of this.loops) {
      loop.audible = this.audible;
      loop.update(file, levels.get(file) ?? 0, dt);
    }
  }

  stop(): void {
    this.stopped = true;
    for (const loop of this.loops.values()) loop.stop();
    this.loops.clear();
  }
}

/**
 * The listening circle (#984): a faint disc at `at`, and around it a ring split into arcs, one per
 * category, as long as its share and in its colour.
 */
export function drawListening(view: View, at: Point, radius_m: number, parts: { share: number; colour: Rgba }[], alpha: number): void {
  const pen = view.pen;
  const [x, y] = view.toPx(at);
  const r = radius_m * view.scale;
  pen.save();
  pen.fillStyle = css([248, 250, 252, 1], 0.05 * alpha);
  pen.strokeStyle = css([248, 250, 252, 1], 0.35 * alpha);
  pen.lineWidth = 1 * view.detail;
  pen.setLineDash([3 * view.detail, 4 * view.detail]);
  pen.beginPath();
  pen.arc(x, y, r, 0, Math.PI * 2);
  pen.fill();
  pen.stroke();
  pen.setLineDash([]);
  let start = -Math.PI / 2;
  pen.lineWidth = Math.max(2, r * 0.08);
  pen.lineCap = 'butt';
  for (const part of parts) {
    const sweep = clamp01(part.share) * Math.PI * 2;
    if (sweep <= 0.01) continue;
    pen.strokeStyle = css(part.colour, 0.9 * alpha);
    pen.beginPath();
    pen.arc(x, y, r * 1.06, start, start + sweep);
    pen.stroke();
    start += sweep;
  }
  pen.fillStyle = css([248, 250, 252, 1], alpha);
  pen.beginPath();
  pen.arc(x, y, Math.max(2, r * 0.05), 0, Math.PI * 2);
  pen.fill();
  pen.restore();
}
