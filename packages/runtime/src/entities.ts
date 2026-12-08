// Entities on the table and the controller (#279). A layer declares `entities` in layer.json;
// this file loads each set's features, picks one where the table is tapped and marks the picked
// one, and the ones whose values were changed, on the table. No layer code takes part.

import { categorySlots, drawGlyph, entityFeatures, entityOverrides, glyphColours, glyphProblems, glyphProperties, glyphShares, loadSiteData, pickEntity, tableMmPx, tablePalette } from '@mrstudio/sdk';
import type { CanvasOverlay, Connection, EntityFeature, EntitySet, MapHandle, Position, SiteInfo, TablePointer, ToolGeometry } from '@mrstudio/sdk';

import type { Store } from './store.ts';

/** Each set's features, loaded once per page and dataset. */
const loaded = new Map<string, Promise<EntityFeature[]>>();

export function loadEntities(site: SiteInfo, set: EntitySet): Promise<EntityFeature[]> {
  const key = JSON.stringify([site.data?.[set.dataset], set.key, set.label, set.group, glyphProperties(set.glyph), set.facts, set.headline]);
  let features = loaded.get(key);
  if (!features) {
    features = loadSiteData<Parameters<typeof entityFeatures>[0]>(site, set.dataset)
      .then((collection) => entityFeatures(collection, set, tablePalette(site)))
      .catch((error) => {
        console.warn(`entities '${set.id}': ${error.message}`);
        loaded.delete(key);
        return [];
      });
    loaded.set(key, features);
  }
  return features;
}

/** A press shorter and smaller than this is a tap, which picks. */
const TAP_MS = 450;
const TAP_M = 4;

/**
 * Picking and marking for one running layer with entities: a tap on the table picks the entity
 * under it for every surface (`layer.select`), and a canvas outlines the picked one and marks the
 * ones with changed values.
 */
export function entitiesOnTable(options: {
  layer: string;
  sets: EntitySet[];
  store: Store;
  connection: Connection;
  map: MapHandle;
  pointer: TablePointer;
  onFrame(callback: () => void): void;
  /** Plays the attention cue (#105) where an entity picked somewhere else is (#676). */
  cue?(geometry: ToolGeometry): void;
}): void {
  const { layer, sets, store, connection } = options;
  const features = new Map<string, EntityFeature[]>();
  for (const set of sets) void loadEntities(store.state.site, set).then((list) => features.set(set.id, list));

  // A glyph that breaks the rules is left off, with the reason in the console (#678).
  const fine = new Set<string>();
  for (const set of sets) {
    if (!set.glyph) continue;
    const problems = glyphProblems(set.glyph, (set.controls ?? []).map((c) => c.id));
    if (problems.length) console.warn(`[${layer}] entities.${set.id}.glyph: ${problems.join('; ')}`);
    else fine.add(set.id);
  }

  const presses = new Map<string, { at: [number, number]; time: number }>();
  // A pick made on the table is seen where it was tapped; one made on a panel or the controller's
  // list gets the attention cue, so the eye finds it on the model (#676).
  let tapped = '';
  let heard = JSON.stringify(store.state.layers[layer]?.selection ?? null);
  options.pointer.on((sample) => {
    if (sample.phase === 'down') presses.set(sample.id, { at: sample.point, time: sample.time });
    if (sample.phase !== 'up') return;
    const press = presses.get(sample.id);
    presses.delete(sample.id);
    if (!press || (sample.time - press.time) * 1000 > TAP_MS) return;
    if (Math.hypot(sample.point[0] - press.at[0], sample.point[1] - press.at[1]) > TAP_M) return;
    for (const set of sets) {
      const hit = pickEntity(features.get(set.id) ?? [], sample.lonLat as Position);
      if (!hit) continue;
      const now = store.state.layers[layer]?.selection;
      if (now?.set !== set.id || now.id !== hit.id) {
        tapped = `${set.id}/${hit.id}`;
        connection.request('layer.select', { layer, set: set.id, id: hit.id }).catch((error) => console.warn(`[${layer}] ${error.message}`));
      }
      return;
    }
  });

  const canvas: CanvasOverlay = options.map.addCanvas('entities');
  let drawn = '';
  let pulse = 0;
  options.onFrame(() => {
    const state = store.state.layers[layer];
    if (!state) return;
    const selection = state.selection ?? null;
    const now = JSON.stringify(selection);
    if (now !== heard) {
      heard = now;
      const picked = selection ? (features.get(selection.set) ?? []).find((f) => f.id === selection.id) : undefined;
      if (picked && `${selection!.set}/${selection!.id}` !== tapped) {
        const shape = cueShape(picked.geometry);
        if (shape) options.cue?.(shape);
      }
      tapped = '';
    }
    const changed = sets.map((set) => Object.keys(entityOverrides(state.params, set.id)));
    // Glyphs (#678) read the entities' values and what the layer publishes for them.
    const glyphed = sets.filter((set) => set.glyph && fine.has(set.id));
    const glyphKey = glyphed.length ? [state.params.entities, glyphed.map((set) => set.glyph!.values.map((v) => (v.shared ? state.shared?.[v.shared] : null)))] : null;
    const key = JSON.stringify([canvas.revision, canvas.width, selection, changed, features.size, glyphKey]);
    // The picked one breathes, so the eye finds it; the rest is redrawn only when it changes.
    pulse = (pulse + 1 / 60) % 2;
    if (key === drawn && !selection) return;
    drawn = key;
    canvas.clear();
    const g = canvas.context;
    /** Table millimetres in pixels, so outlines keep their real size on any table (#850). */
    const mm = (millimetres: number) => tableMmPx(canvas, store.state.site, millimetres);
    const trace = (feature: EntityFeature) => {
      const geometry = feature.geometry;
      g.beginPath();
      const path = (points: Position[], close: boolean) => {
        points.forEach((p, i) => {
          const [x, y] = canvas.project(p);
          if (i === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        });
        if (close) g.closePath();
      };
      switch (geometry.type) {
        case 'Point': {
          const [x, y] = canvas.project(geometry.coordinates);
          g.arc(x, y, mm(3.2), 0, Math.PI * 2);
          break;
        }
        case 'LineString':
          path(geometry.coordinates, false);
          break;
        case 'MultiLineString':
          for (const line of geometry.coordinates) path(line, false);
          break;
        case 'Polygon':
          for (const ring of geometry.coordinates) path(ring, true);
          break;
        case 'MultiPolygon':
          for (const polygon of geometry.coordinates) for (const ring of polygon) path(ring, true);
          break;
      }
    };
    // Glyphs first, under the outlines, so a pick is never hidden by a bar.
    if (glyphed.length) {
      const slots = categorySlots(tablePalette(store.state.site));
      for (const set of glyphed) {
        const glyph = set.glyph!;
        const colours = glyphColours(glyph, (n) => slots[(n - 1) % slots.length] ?? '#ffc857');
        const size = Math.max(10, (glyph.size_m ?? 24) * canvas.pixelsPerMetre);
        for (const feature of features.get(set.id) ?? []) {
          const box = pixelBox(feature, canvas);
          if (!box) continue;
          drawGlyph(g, glyph, glyphShares(glyph, feature.id, feature.values, set, state.params, state.shared), box, size, colours);
        }
      }
    }
    sets.forEach((set, n) => {
      const list = features.get(set.id) ?? [];
      const marked = new Set(changed[n]);
      g.setLineDash([mm(3.1), mm(2.6)]);
      g.lineWidth = mm(1);
      g.strokeStyle = 'rgba(255, 209, 102, 0.9)';
      for (const feature of list) {
        if (!marked.has(feature.id) || (selection?.set === set.id && selection.id === feature.id)) continue;
        trace(feature);
        g.stroke();
      }
      g.setLineDash([]);
      const picked = selection?.set === set.id ? list.find((f) => f.id === selection.id) : undefined;
      if (!picked) return;
      const glow = 0.5 + 0.5 * Math.cos(pulse * Math.PI);
      trace(picked);
      if (picked.geometry.type.endsWith('Polygon') || picked.geometry.type === 'Point') {
        g.fillStyle = `rgba(255, 255, 255, ${0.12 + 0.12 * glow})`;
        g.fill('evenodd');
      }
      g.shadowColor = 'rgba(255, 255, 255, 0.9)';
      g.shadowBlur = mm(4.2) + mm(5.2) * glow;
      g.lineWidth = mm(1.8);
      g.strokeStyle = '#ffffff';
      g.stroke();
      g.shadowBlur = 0;
    });
  });
}

/** An entity's shape as the attention cue takes it: one point, line or area (the first part of a multi). */
export function cueShape(geometry: EntityFeature['geometry']): ToolGeometry | undefined {
  switch (geometry.type) {
    case 'MultiPolygon':
      return geometry.coordinates[0] ? { type: 'Polygon', coordinates: geometry.coordinates[0] } : undefined;
    case 'MultiLineString':
      return geometry.coordinates[0] ? { type: 'LineString', coordinates: geometry.coordinates[0] } : undefined;
    default:
      return geometry as ToolGeometry;
  }
}

/** An entity's extent on a canvas, in pixels. */
function pixelBox(feature: EntityFeature, canvas: CanvasOverlay): { x0: number; y0: number; x1: number; y1: number } | null {
  let box: { x0: number; y0: number; x1: number; y1: number } | null = null;
  const take = (p: Position) => {
    const [x, y] = canvas.project(p);
    if (!box) box = { x0: x, y0: y, x1: x, y1: y };
    else box = { x0: Math.min(box.x0, x), y0: Math.min(box.y0, y), x1: Math.max(box.x1, x), y1: Math.max(box.y1, y) };
  };
  const g = feature.geometry;
  if (g.type === 'Point') take(g.coordinates);
  else if (g.type === 'LineString') g.coordinates.forEach(take);
  else if (g.type === 'MultiLineString' || g.type === 'Polygon') for (const part of g.coordinates) part.forEach(take);
  else for (const polygon of g.coordinates) for (const ring of polygon) ring.forEach(take);
  return box;
}
