// The authoring model in site.json format 4 (docs/authoring-model.md): a library of layers and
// groups, each defined once, placed by reference in Base, At rest, the controller's list (`top`)
// and inside groups. These helpers edit those places; site.ts checks the result.

import type { Group, GroupKind, Layer, Member, TopItem } from '../../sdk/src/site-types.ts';
import type { SiteManifest } from './site.ts';

/** Where an item can sit: Base (always under), At rest, the controller's list, or in a group. */
export type Where = 'base' | 'at_rest' | 'top' | { group: string };

/** One place an item sits, as a list and an index in it. */
export interface Spot {
  where: Where;
  list: (Member | TopItem)[];
  i: number;
}

/** The members a group of each kind holds (rule 12: a slideshow may be empty while it is made). */
export const MEMBERS: Record<GroupKind, [number, number]> = { set: [1, Infinity], reveal: [1, 2], slideshow: [0, Infinity] };

export const ID = /^[a-z0-9-]{1,40}$/;

export function layersOf(m: SiteManifest): Record<string, Layer> {
  return m.layers && typeof m.layers === 'object' && !Array.isArray(m.layers) ? m.layers : {};
}

export function groupsOf(m: SiteManifest): Record<string, Group> {
  return m.groups && typeof m.groups === 'object' && !Array.isArray(m.groups) ? m.groups : {};
}

/** Every layer and group id: one namespace. */
export function itemIds(m: SiteManifest): string[] {
  return [...Object.keys(layersOf(m)), ...Object.keys(groupsOf(m))];
}

/** `wanted` when it is free, then `wanted-2`, `-3`… */
export function freeId(m: SiteManifest, wanted: string): string {
  // Letters with marks keep their letter (Göteborg → goteborg), as in the editor.
  const plain = (wanted.replace(/\/+$/, '').split('/').pop() || 'layer').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const base = plain.toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 36) || 'layer';
  const used = new Set(itemIds(m));
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) if (!used.has(`${base}-${n}`)) return `${base}-${n}`;
}

/** Every place `ref` sits, in Base, At rest, the controller's list and groups. */
export function spotsOf(m: SiteManifest, ref: string): Spot[] {
  const out: Spot[] = [];
  const scan = (where: Where, list: (Member | TopItem)[] | undefined) => list?.forEach((entry, i) => entry?.ref === ref && out.push({ where, list, i }));
  scan('base', m.base);
  scan('at_rest', m.at_rest);
  scan('top', m.top);
  for (const [id, group] of Object.entries(groupsOf(m))) scan({ group: id }, group.members);
  return out;
}

export function whereText(where: Where): string {
  return typeof where === 'string' ? { base: 'Base', at_rest: 'At rest', top: "the controller's list" }[where] : `the group '${where.group}'`;
}

/** The list a place names, made when missing; a string says why there is none. */
export function listAt(m: SiteManifest, where: Where): (Member | TopItem)[] | string {
  if (where === 'base') return (m.base ??= []);
  if (where === 'at_rest') return (m.at_rest ??= []);
  if (where === 'top') return (m.top ??= []);
  const group = groupsOf(m)[where.group];
  if (!group) return `There is no group '${where.group}'. Groups: ${Object.keys(groupsOf(m)).join(', ') || 'none'}.`;
  return (group.members ??= []);
}

/** Whether group `outer` holds `id`, directly or further in. */
export function contains(m: SiteManifest, outer: string, id: string, seen = new Set<string>()): boolean {
  if (seen.has(outer)) return false;
  seen.add(outer);
  return (groupsOf(m)[outer]?.members ?? []).some((member) => member.ref === id || contains(m, member.ref, id, seen));
}

/** Puts `ref` at `where` (at `index`, default the end); a string says why it cannot go there. */
export function place(m: SiteManifest, ref: string, where: Where, index?: number, entry: Partial<Member & TopItem> = {}): string | null {
  const isGroup = Boolean(groupsOf(m)[ref]);
  if ((where === 'base' || where === 'at_rest') && isGroup) return `${whereText(where)} holds layers only; '${ref}' is a group.`;
  if (typeof where === 'object') {
    const group = groupsOf(m)[where.group];
    if (!group) return `There is no group '${where.group}'.`;
    if (where.group === ref || contains(m, ref, where.group)) return `'${ref}' cannot go inside itself.`;
    if (group.kind === 'set' && isGroup) return 'A set holds layers only.';
    if (group.kind === 'slideshow' && groupsOf(m)[ref]?.kind === 'slideshow') return 'A slideshow cannot show another slideshow.';
    if ((group.members ?? []).length >= MEMBERS[group.kind][1]) return `A ${group.kind} holds at most ${MEMBERS[group.kind][1]}.`;
  }
  if (where === 'top' && (m.top ?? []).some((t) => t.ref === ref)) return `'${ref}' is in the controller's list already.`;
  const list = listAt(m, where);
  if (typeof list === 'string') return list;
  const at = index === undefined ? list.length : Math.max(0, Math.min(list.length, index));
  list.splice(at, 0, { ref, ...entry } as Member & TopItem);
  return null;
}

/** Takes `ref` out of every place, or only out of `where`. Returns how many places it left. */
export function unplace(m: SiteManifest, ref: string, where?: Where): number {
  const same = (a: Where, b: Where) => (typeof a === 'string' || typeof b === 'string' ? a === b : a.group === b.group);
  const spots = spotsOf(m, ref).filter((s) => !where || same(s.where, where));
  // From the end, so indexes stay right.
  for (const spot of [...spots].sort((a, b) => b.i - a.i)) spot.list.splice(spot.i, 1);
  for (const key of ['base', 'at_rest', 'top'] as const) if (Array.isArray(m[key]) && !m[key]!.length) delete m[key];
  return spots.length;
}

/** Removes a layer or a group from the library and from every place it sits. */
export function removeItem(m: SiteManifest, id: string): { places: number } {
  const places = unplace(m, id);
  if (layersOf(m)[id]) delete m.layers![id];
  if (groupsOf(m)[id]) delete m.groups![id];
  if (m.groups && !Object.keys(m.groups).length) delete m.groups;
  return { places };
}

/** What uses a data id: the layers that draw or read it. */
export function dataUsers(m: SiteManifest, data: string): string[] {
  return Object.entries(layersOf(m))
    .filter(([, layer]) => [...(layer.draws ?? []), ...(layer.inputs ?? [])].includes(data))
    .map(([id]) => id);
}

/** The groups and places that hold `id`, in words: "the controller's list, the group 'tour'". */
export function placesText(m: SiteManifest, id: string): string {
  const spots = spotsOf(m, id);
  return spots.length ? [...new Set(spots.map((s) => whereText(s.where)))].join(', ') : 'nowhere yet (in the library only)';
}

/** The item's card name, or its id. */
export function itemName(m: SiteManifest, id: string): string {
  return (layersOf(m)[id]?.card?.name ?? groupsOf(m)[id]?.card?.name ?? id) as string;
}

/** Copies `id` and, for a group, its members under new ids; an item met twice is copied once. */
function copyDeep(m: SiteManifest, id: string, done: Map<string, string>): string {
  const known = done.get(id);
  if (known) return known;
  const copy = freeId(m, id);
  done.set(id, copy);
  const layer = layersOf(m)[id];
  if (layer) (m.layers ??= {})[copy] = structuredClone(layer);
  const group = groupsOf(m)[id];
  if (group) {
    // Hold the id while the members are copied.
    (m.groups ??= {})[copy] = { ...structuredClone(group), members: [] };
    m.groups[copy]!.members = (group.members ?? []).map((member) => ({ ...structuredClone(member), ref: copyDeep(m, member.ref, done) }));
  }
  return copy;
}

/**
 * Duplicate: a deep copy under new ids, named "<name> copy", placed just after the item in
 * `spot` (its first place without one). A group's copy holds copies of its members, so editing
 * the copy never changes the original. Same as the host's layer.duplicate and group.duplicate.
 */
export function duplicateItem(m: SiteManifest, id: string, spot?: Spot): string {
  const copy = copyDeep(m, id, new Map());
  const card = (layersOf(m)[copy] ?? groupsOf(m)[copy])!.card;
  if (card?.name) card.name = `${card.name} copy`;
  const at = spot ?? spotsOf(m, id)[0];
  if (at) at.list.splice(at.i + 1, 0, { ...structuredClone(at.list[at.i]!), ref: copy });
  return copy;
}

/**
 * Make separate: the item in `spot` becomes a copy of its own under a new id; its other places
 * keep the original. A group's copy shares its members. Same as the host's group.separate.
 */
export function separateItem(m: SiteManifest, id: string, spot: Spot): string {
  const copy = freeId(m, id);
  const layer = layersOf(m)[id];
  if (layer) (m.layers ??= {})[copy] = structuredClone(layer);
  const group = groupsOf(m)[id];
  if (group) (m.groups ??= {})[copy] = structuredClone(group);
  spot.list[spot.i]!.ref = copy;
  return copy;
}

