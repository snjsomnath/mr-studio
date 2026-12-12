// Bar glyphs on entities (#678): small flat bars or rings drawn in 2D at each of a set's entities,
// on the table and on map panels, so a value per building reads at a glance (ECOM's KPI bars,
// made a block). The values come from a feature property, the entity's own control value, or a
// map the layer publishes by entity id. Top-down only: no extrusion, no words.

import { entityValues, propertyAt } from '../data/entities.ts';
import type { EntitySet, Params } from '../types.ts';

/** Where one bar or ring of a glyph reads its value, as a map panel's colour rule does. */
export interface GlyphValue {
  /** A feature property of the set's dataset (a dotted path reads into nested properties). */
  property?: string;
  /** One of the set's controls: each entity's own value. */
  entity?: string;
  /** A key the layer publishes as `{ <entity id>: number }`. */
  shared?: string;
  /** The value of a full bar or a closed ring. */
  max: number;
  /** `#rrggbb`, or `data-1` to `data-8` for the table palette's slots. Default the next data slot. */
  color?: string;
}

/** A set's glyph: `bars` side by side beside each entity, or `rings` around its middle. */
export interface EntityGlyph {
  kind: 'bars' | 'rings';
  /** One to four bars, or one to three rings from the outside in. */
  values: GlyphValue[];
  /** How tall a full bar is, or how wide the outer ring, on the model. Default 24 m. */
  size_m?: number;
}

/** What is wrong with a glyph, in words; empty when it is fine. */
export function glyphProblems(glyph: unknown, controls: readonly string[] = []): string[] {
  const problems: string[] = [];
  if (!glyph || typeof glyph !== 'object' || Array.isArray(glyph)) return ['is { "kind": "bars" or "rings", "values": [...] }'];
  const g = glyph as Partial<EntityGlyph> & Record<string, unknown>;
  for (const key of Object.keys(g)) if (!['kind', 'values', 'size_m'].includes(key)) problems.push(`${key} is not a field: kind, values and size_m are`);
  if (g.kind !== 'bars' && g.kind !== 'rings') problems.push('kind is bars or rings');
  const most = g.kind === 'rings' ? 3 : 4;
  if (!Array.isArray(g.values) || g.values.length < 1 || g.values.length > most) problems.push(`values holds 1 to ${most} ${g.kind === 'rings' ? 'rings' : 'bars'}`);
  else
    g.values.forEach((v, i) => {
      const from = ['property', 'entity', 'shared'].filter((k) => typeof (v as unknown as Record<string, unknown>)?.[k] === 'string');
      if (from.length !== 1) problems.push(`values[${i}] reads one of property, entity or shared`);
      if (typeof v?.entity === 'string' && !controls.includes(v.entity)) problems.push(`values[${i}].entity '${v.entity}' is not one of the set's controls`);
      if (!(typeof v?.max === 'number' && v.max > 0 && Number.isFinite(v.max))) problems.push(`values[${i}].max is a number above 0`);
      if (v?.color !== undefined && !(typeof v.color === 'string' && /^(#[0-9a-fA-F]{6}|data-[1-8])$/.test(v.color))) problems.push(`values[${i}].color is #rrggbb or data-1 to data-8`);
    });
  if (g.size_m !== undefined && !(typeof g.size_m === 'number' && g.size_m >= 4 && g.size_m <= 200)) problems.push('size_m is 4 to 200 metres');
  return problems;
}

/**
 * Each bar's or ring's share of its `max` for one entity, 0 to 1, or null where there is no value
 * (an empty track is drawn). `props` are the entity's feature properties.
 */
export function glyphShares(glyph: EntityGlyph, id: string, props: Record<string, unknown> | undefined, set: EntitySet | undefined, params: Params | undefined, shared: Record<string, unknown> | undefined): (number | null)[] {
  return glyph.values.map((v) => {
    let value: unknown;
    if (v.property) value = propertyAt(props ?? {}, v.property);
    else if (v.entity) value = set ? entityValues(set, params, id)[v.entity] : undefined;
    else if (v.shared) {
      const map = shared?.[v.shared];
      value = map && typeof map === 'object' ? (map as Record<string, unknown>)[id] : undefined;
    }
    const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
    return Number.isFinite(n) ? Math.min(1, Math.max(0, n / v.max)) : null;
  });
}

/** The feature properties a glyph reads, so the entities keep them. */
export function glyphProperties(glyph: EntityGlyph | undefined): string[] {
  return (glyph?.values ?? []).flatMap((v) => (v.property ? [v.property] : []));
}

/**
 * Draws one entity's glyph. `box` is the entity's extent on the canvas, in pixels; `size` is a
 * full bar's height or the outer ring's width in pixels; `colours` are resolved CSS colours.
 */
export function drawGlyph(g: CanvasRenderingContext2D, glyph: EntityGlyph, shares: readonly (number | null)[], box: { x0: number; y0: number; x1: number; y1: number }, size: number, colours: readonly string[]): void {
  g.save();
  g.lineCap = 'butt';
  if (glyph.kind === 'bars') {
    const n = shares.length;
    const width = Math.max(3, size / (n * 1.5));
    const gap = width * 0.35;
    // Beside the entity, standing on the line through its middle, so it never hides the shape.
    const left = box.x1 + Math.max(3, width * 0.6);
    const base = (box.y0 + box.y1) / 2 + size / 2;
    // A dark plate under the bars keeps them readable on any map.
    g.fillStyle = 'rgba(8, 10, 16, 0.6)';
    g.fillRect(left - gap, base - size - gap, n * width + (n + 1) * gap, size + 2 * gap);
    shares.forEach((share, i) => {
      const x = left + i * (width + gap);
      g.fillStyle = 'rgba(255, 255, 255, 0.16)';
      g.fillRect(x, base - size, width, size);
      if (share === null) return;
      g.fillStyle = colours[i % colours.length]!;
      g.fillRect(x, base - size * share, width, Math.max(1, size * share));
    });
  } else {
    const cx = (box.x0 + box.x1) / 2;
    const cy = (box.y0 + box.y1) / 2;
    const thick = Math.max(2.5, size / 10);
    shares.forEach((share, i) => {
      const r = size / 2 - i * thick * 1.45;
      if (r <= thick) return;
      g.lineWidth = thick;
      g.strokeStyle = 'rgba(8, 10, 16, 0.55)';
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.stroke();
      g.lineWidth = thick * 0.7;
      g.strokeStyle = 'rgba(255, 255, 255, 0.18)';
      g.stroke();
      if (share === null || share <= 0) return;
      g.strokeStyle = colours[i % colours.length]!;
      g.beginPath();
      // From twelve o'clock, clockwise, as a clock reads.
      g.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * share);
      g.stroke();
    });
  }
  g.restore();
}

/** The colours of a glyph's values: each own colour, else the data slot in turn, through `slot`. */
export function glyphColours(glyph: EntityGlyph, slot: (n: number) => string): string[] {
  return glyph.values.map((v, i) => {
    const data = v.color?.match(/^data-([1-8])$/)?.[1];
    if (data) return slot(Number(data));
    return v.color ?? slot(i + 1);
  });
}
