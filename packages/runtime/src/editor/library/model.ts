// The Library tab of the editor's left panel (docs/authoring-model.md, "Left panel"): what the
// table is made of. Known data first, then the rest of the data, each saying how many layers use
// it, then the layers and groups that are in the library but placed nowhere yet. No DOM here.

import type { LayerDef, TableModel } from '../tree/model.ts';
import { kindOf, nameOf, placesOf } from '../tree/model.ts';

/** One dataset of the library. */
export interface DataRow {
  id: string;
  label: string;
  detail: string;
  icon: string;
  /** The known kind it fills (buildings, terrain…), when it is known data. */
  known?: string;
  /** The layers that draw it or read it. */
  users: string[];
  feed: boolean;
}

/** One layer or group of the library that no place shows. */
export interface LooseRow {
  ref: string;
  name: string;
  kind: ReturnType<typeof kindOf>;
}

/** What a dataset is, from its file: the row's icon and its kind. */
export function fileKind(path: string): { icon: string; kind: string } {
  if (/\.geojson$/i.test(path)) return { icon: 'map', kind: 'Places and shapes' };
  if (/\.json$/i.test(path)) return { icon: 'file', kind: 'Data' };
  if (/\.csv$/i.test(path)) return { icon: 'grid', kind: 'Table' };
  if (/\.tiff?$|\.f32$/i.test(path)) return { icon: 'contrast', kind: 'Raster' };
  if (/\.(mp4|mov|webm)$/i.test(path)) return { icon: 'video', kind: 'Video' };
  if (/\.(mp3|wav|ogg|m4a)$/i.test(path)) return { icon: 'sound', kind: 'Sound' };
  if (/\.(png|jpe?g|webp)$/i.test(path)) return { icon: 'images', kind: 'Picture' };
  if (/\.svg$/i.test(path)) return { icon: 'plan', kind: 'Drawing' };
  return { icon: 'layers', kind: 'File' };
}

/** Whether a layer reads a dataset: it draws it, takes it as an input, or names it in a setting. */
export function reads(layer: LayerDef & { inputs?: string[]; settings?: Record<string, unknown> }, id: string): boolean {
  if (layer.draws?.includes(id) || layer.inputs?.includes(id)) return true;
  const named = (value: unknown): boolean =>
    value === id || (Array.isArray(value) ? value.some(named) : Boolean(value) && typeof value === 'object' && Object.values(value as object).some(named));
  return named(layer.settings);
}

/** The layers that use a dataset, by id. */
export function dataUsers(model: TableModel, id: string): string[] {
  return Object.entries(model.layers)
    .filter(([, layer]) => reads(layer, id))
    .map(([ref]) => ref);
}

/**
 * The library's data: known data first in its own order, then the rest by name. `data` and
 * `feeds` are the table's datasets by id; `known` names the known kind a dataset fills.
 */
export function dataRows(
  model: TableModel,
  data: Readonly<Record<string, string>>,
  feeds: readonly string[],
  known: (id: string) => { name: string; icon?: string; order: number } | undefined,
): { known: DataRow[]; other: DataRow[] } {
  const rows = [
    ...Object.entries(data).map(([id, path]) => {
      const k = known(id);
      const { icon, kind } = fileKind(path);
      return { row: { id, label: k?.name ?? id, detail: `${kind} · ${path.split('/').pop()}`, icon: k?.icon ?? icon, ...(k ? { known: k.name } : {}), users: dataUsers(model, id), feed: false }, order: k?.order };
    }),
    ...feeds.map((id) => ({ row: { id, label: id, detail: 'From a web address, fetched on a timer', icon: 'globe', users: dataUsers(model, id), feed: true }, order: undefined })),
  ];
  return {
    known: rows.filter((r) => r.order !== undefined).sort((a, b) => a.order! - b.order!).map((r) => r.row),
    other: rows.filter((r) => r.order === undefined).map((r) => r.row).sort((a, b) => a.label.localeCompare(b.label)),
  };
}

/** Layers and groups placed nowhere, or used only inside groups that are placed nowhere. */
export function loose(model: TableModel, fallback: (ref: string) => { name: string }): LooseRow[] {
  return [...Object.keys(model.layers), ...Object.keys(model.groups)]
    .filter((ref) => placesOf(model, ref).length === 0)
    .map((ref) => ({ ref, name: nameOf(model, { fallback }, ref), kind: kindOf(model, ref) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** "Used by 3 layers", "Not used yet". */
export function usedWords(users: readonly string[]): string {
  if (!users.length) return 'Not used yet';
  return users.length === 1 ? 'Used by 1 layer' : `Used by ${users.length} layers`;
}
