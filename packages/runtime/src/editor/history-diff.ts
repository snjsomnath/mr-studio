/**
 * What one version of the table changed (#395), in plain lines for the History panel:
 * "Wind: wind speed 5 → 8" (a layer's setting, or an analysis's on its data), "Added Sun study",
 * "Name: Old → New". Pure, so it is tested alone.
 * It reads site format 4: a layer library, groups, and the places items sit (docs/contracts/site.md).
 */

/** Names the editor knows: a layer package's name and a control's label and unit. */
export interface DiffNames {
  layer(use: string): string | undefined;
  control(use: string, id: string): { label: string; unit?: string; default?: unknown } | undefined;
}

type Json = Record<string, unknown>;
interface Layer {
  package?: string;
  settings?: Json;
  card?: Json;
}
interface Group {
  kind?: string;
  members?: { ref: string }[];
  settings?: Json;
  card?: Json;
}

const short = (value: unknown): string => {
  if (value === undefined || value === null || value === '') return 'nothing';
  if (typeof value === 'number') return String(Number(value.toFixed(3)));
  if (typeof value === 'boolean') return value ? 'on' : 'off';
  if (typeof value === 'string') return value.length > 28 ? `${value.slice(0, 27)}…` : value;
  return 'a new value';
};

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** The keys that say where items sit, read together as one change. */
const PLACES = ['base', 'at_rest', 'top', 'groups', 'labels'];

const TOP: Record<string, string> = {
  name: 'Name',
  timezone: 'Time zone',
  table: 'the table’s size and place',
  tv: 'the controller',
  display: 'the display',
  branding: 'the welcome and languages',
  palette: 'the palette',
  data: 'the table’s data',
  scene: 'the 3D model',
};

/** The lines that say what changed from `before` to `after` (two versions of site.json), at most `limit`. */
export function describeChange(before: Json | null, after: Json, names: DiffNames, limit = 8): string[] {
  const lines: string[] = [];
  if (!before) return ['The table as it was when it was first opened'];
  const was = (before.layers ?? {}) as Record<string, Layer>;
  const now = (after.layers ?? {}) as Record<string, Layer>;
  const wasGroups = (before.groups ?? {}) as Record<string, Group>;
  const nowGroups = (after.groups ?? {}) as Record<string, Group>;
  const name = (layer: Layer, id: string) => (layer.card?.name as string | undefined) ?? names.layer(layer.package ?? '') ?? layer.package ?? id;
  const groupName = (group: Group, id: string) => (group.card?.name as string | undefined) ?? id;
  for (const [id, layer] of Object.entries(now)) if (!(id in was)) lines.push(`Added ${name(layer, id)}`);
  for (const [id, group] of Object.entries(nowGroups)) if (!(id in wasGroups)) lines.push(`Added ${groupName(group, id)}`);
  for (const [id, layer] of Object.entries(was)) if (!(id in now)) lines.push(`Removed ${name(layer, id)}`);
  for (const [id, group] of Object.entries(wasGroups)) if (!(id in nowGroups)) lines.push(`Removed ${groupName(group, id)}`);
  for (const [id, layer] of Object.entries(now)) {
    const old = was[id];
    if (!old) continue;
    const label = name(layer, id);
    const keys = new Set([...Object.keys(old.settings ?? {}), ...Object.keys(layer.settings ?? {})]);
    for (const key of keys) {
      const control = names.control(layer.package ?? '', key);
      // A setting not written down yet is at its default.
      const [a, b] = [old.settings?.[key] ?? control?.default, layer.settings?.[key] ?? control?.default];
      if (same(a, b)) continue;
      const unit = control?.unit && typeof b === 'number' ? ` ${control.unit}` : '';
      lines.push(`${label}: ${control?.label.toLowerCase() ?? key} ${short(a)} → ${short(b)}${unit}`);
    }
    if (!same(old.card, layer.card)) lines.push(`${label}: its card`);
    const rest = (l: Layer) => ({ ...l, package: undefined, settings: undefined, card: undefined });
    if (!same(rest(old), rest(layer))) lines.push(`Changed ${label}`);
  }
  // An analysis's settings are its data's (Sunlight's hour, Wind's speed): named as its package names them.
  type Data = { name?: string; analysis?: { kind: string; settings?: Json } };
  const wasData = (before.data ?? {}) as Record<string, Data>;
  const nowData = (after.data ?? {}) as Record<string, Data>;
  for (const [id, data] of Object.entries(nowData)) {
    const old = wasData[id]?.analysis;
    const kind = data.analysis?.kind;
    if (!old || !kind || old.kind !== kind) continue;
    const label = data.name ?? names.layer(kind) ?? id;
    for (const key of new Set([...Object.keys(old.settings ?? {}), ...Object.keys(data.analysis?.settings ?? {})])) {
      const control = names.control(kind, key);
      const [a, b] = [old.settings?.[key] ?? control?.default, data.analysis?.settings?.[key] ?? control?.default];
      if (same(a, b)) continue;
      const unit = control?.unit && typeof b === 'number' ? ` ${control.unit}` : '';
      lines.push(`${label}: ${control?.label.toLowerCase() ?? key} ${short(a)} → ${short(b)}${unit}`);
    }
  }
  const withoutSettings = (data: unknown) =>
    Object.fromEntries(Object.entries((data ?? {}) as Record<string, Data>).map(([id, d]) => [id, d.analysis ? { ...d, analysis: { kind: d.analysis.kind } } : d]));
  for (const [id, group] of Object.entries(nowGroups)) {
    const old = wasGroups[id];
    if (old && !same({ ...old, members: undefined }, { ...group, members: undefined })) lines.push(`Changed ${groupName(group, id)}`);
  }
  if (lines.length === 0 && PLACES.some((key) => !same(before[key], after[key]))) lines.push('Where the layers sit, or their order');
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (key === 'layers' || PLACES.includes(key) || same(before[key], after[key])) continue;
    if (key === 'data' && same(withoutSettings(before.data), withoutSettings(after.data))) continue;
    const label = TOP[key] ?? key;
    const [a, b] = [before[key], after[key]];
    lines.push(typeof a === 'object' || typeof b === 'object' ? `Changed ${label}` : `${label}: ${short(a)} → ${short(b)}`);
  }
  if (lines.length > limit) return [...lines.slice(0, limit - 1), `and ${lines.length - limit + 1} more changes`];
  return lines.length ? lines : ['No visible change'];
}
