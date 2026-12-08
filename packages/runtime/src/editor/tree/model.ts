// The Table tree of the editor's left panel (docs/authoring-model.md, "Left panel"): Base and At
// rest pinned at the top, then the controller's list down the Left and Right rails with its
// labels, each group opening onto its members. No DOM here, so the rules are tested on their own;
// tree/panel.ts draws the rows these answer.

/** A list an item can sit in: the controller's list, Base, At rest or a group (by id). */
export type Slot = 'top' | 'base' | 'at_rest' | (string & {});

/** One place: a list and the position in it, as host requests name it. */
export interface At {
  in: Slot;
  index: number;
}

import type { SiteModel } from '@mrstudio/sdk';

// The format 4 types, from the SDK (one definition per concept).
export type GroupKind = SiteModel.GroupKind;
export type Kind = 'layer' | GroupKind;
export type Card = SiteModel.Card;
export type Place = SiteModel.Place;
export type Member = SiteModel.Member;
export type TopItem = SiteModel.TopItem;
export type Label = SiteModel.Label;
export type LayerDef = SiteModel.Layer;
export type GroupDef = SiteModel.Group;

/** What the tree reads: the places and the library, as the session carries them. */
export interface TableModel {
  top: TopItem[];
  base: Member[];
  at_rest: Member[];
  labels: Label[];
  layers: Record<string, LayerDef>;
  groups: Record<string, GroupDef>;
}

/** What the tree asks of the rest of the editor about one item. */
export interface RowFacts {
  /** The name and icon a layer's package gives it when its card has none. */
  fallback(ref: string): { name: string; icon?: string };
  /** Which rail a top item's button is on. */
  side(ref: string, index: number): 'left' | 'right';
  /** Why the item needs attention, if it does. */
  problem(ref: string): string | undefined;
}

/** One row of the tree. */
export interface Row {
  /** Unique in the tree: the chain of places down to this row, "top:2/tour:0". */
  key: string;
  ref: string;
  kind: Kind;
  at: At;
  depth: number;
  name: string;
  icon?: string;
  /** How many places use this item; above 1 it shows "used N×". */
  uses: number;
  sound: boolean;
  problem?: string;
  /** Off: a member whose place is off, or a top item hidden from the controller. */
  off: boolean;
  /** Labels of a top item. */
  labels: string[];
  /** A group's members as rows (empty for a layer). */
  children: Row[];
}

export interface Section {
  id: 'base' | 'at_rest' | 'left' | 'right';
  title: string;
  /** What the section is for, for its tooltip. */
  hint: string;
  rows: Row[];
}

const KIND_WORD: Record<Kind, string> = { layer: 'Layer', set: 'Set', reveal: 'Reveal', slideshow: 'Slideshow' };

export function kindWord(kind: Kind): string {
  return KIND_WORD[kind];
}

export function kindOf(model: TableModel, ref: string): Kind {
  return model.groups[ref]?.kind ?? 'layer';
}

/** The refs of one list, in order. */
export function refsIn(model: TableModel, slot: Slot): string[] {
  if (slot === 'top') return model.top.map((t) => t.ref);
  if (slot === 'base') return model.base.map((m) => m.ref);
  if (slot === 'at_rest') return model.at_rest.map((m) => m.ref);
  return model.groups[slot]?.members.map((m) => m.ref) ?? [];
}

/** Every place an item sits. */
export function placesOf(model: TableModel, ref: string): At[] {
  const out: At[] = [];
  const slots: Slot[] = ['top', 'base', 'at_rest', ...Object.keys(model.groups)];
  for (const slot of slots) refsIn(model, slot).forEach((r, index) => r === ref && out.push({ in: slot, index }));
  return out;
}

/** How many places use an item. The controller's list and a group both count; a layer reached only through a reused group counts once. */
export function usesOf(model: TableModel, ref: string): number {
  return placesOf(model, ref).length;
}

/** Whether the item sounds: a layer with a sound, or a group with a member that sounds. */
export function sounds(model: TableModel, ref: string, seen = new Set<string>()): boolean {
  if (seen.has(ref)) return false;
  seen.add(ref);
  const layer = model.layers[ref];
  if (layer) return Boolean(layer.sound);
  return (model.groups[ref]?.members ?? []).some((m) => sounds(model, m.ref, seen));
}

/** Whether group `outer` holds `ref`, directly or further in. */
export function holds(model: TableModel, outer: string, ref: string, seen = new Set<string>()): boolean {
  if (seen.has(outer)) return false;
  seen.add(outer);
  return (model.groups[outer]?.members ?? []).some((m) => m.ref === ref || holds(model, m.ref, ref, seen));
}

export function nameOf(model: TableModel, facts: Pick<RowFacts, 'fallback'>, ref: string): string {
  const card = model.layers[ref]?.card ?? model.groups[ref]?.card;
  if (card?.name) return card.name;
  const named = facts.fallback(ref).name;
  const group = model.groups[ref];
  // A group with no name of its own: its id, as words, else its kind.
  if (group && (!named || named === ref)) return ref === group.kind ? KIND_WORD[group.kind] : `${KIND_WORD[group.kind]} ${ref.replace(/-/g, ' ')}`;
  return named;
}

/**
 * A new group's name, from what it holds. A set is its main layer with what lies under it, so it
 * takes the main layer's name ("Wind"); a reveal or slideshow names its members ("Sunlight and
 * Building uses", "Wind and 3 more").
 */
export function groupName(model: TableModel, facts: Pick<RowFacts, 'fallback'>, refs: readonly string[], kind?: GroupKind): string {
  const names = refs.map((r) => nameOf(model, facts, r));
  if (kind === 'set' && names[0]) return names[0];
  const name = names.length <= 2 ? names.join(' and ') : `${names[0]} and ${names.length - 1} more`;
  return name.length > 40 ? `${name.slice(0, 39)}…` : name;
}

function iconOf(model: TableModel, facts: RowFacts, ref: string): string | undefined {
  const card = model.layers[ref]?.card ?? model.groups[ref]?.card;
  if (card?.icon) return card.icon;
  const group = model.groups[ref];
  if (group) return { set: 'layers', reveal: 'contrast', slideshow: 'play' }[group.kind];
  return facts.fallback(ref).icon;
}

function row(model: TableModel, facts: RowFacts, ref: string, at: At, parentKey: string, depth: number, off: boolean, labels: string[], path: Set<string>): Row {
  const key = `${parentKey}${parentKey ? '/' : ''}${at.in}:${at.index}`;
  const group = model.groups[ref];
  const inner = new Set(path).add(ref);
  // A cycle is refused by the host; the tree still never follows one.
  const children = group && !path.has(ref) ? group.members.map((m, index) => row(model, facts, m.ref, { in: ref, index }, key, depth + 1, m.place?.on === false, [], inner)) : [];
  const problem = facts.problem(ref) ?? groupProblem(group);
  return {
    key,
    ref,
    kind: group?.kind ?? 'layer',
    at,
    depth,
    name: nameOf(model, facts, ref),
    icon: iconOf(model, facts, ref),
    uses: usesOf(model, ref),
    sound: sounds(model, ref),
    ...(problem ? { problem } : {}),
    off,
    labels,
    children,
  };
}

/** A group below its kind's minimum is flagged, not removed (edge-case rule 12). */
export function groupProblem(group: GroupDef | undefined): string | undefined {
  if (!group) return undefined;
  const n = group.members.length;
  if (group.kind === 'slideshow' && n < 2) return 'A slideshow needs two or more slides';
  if (group.kind === 'reveal' && (n < 1 || n > 2)) return 'A reveal holds one or two members';
  if (group.kind === 'set' && n < 1) return 'A set needs a main layer';
  return undefined;
}

/**
 * The tree: Base, At rest, then the Left and Right rails in the controller's order. Base and At
 * rest are listed top first, as drawn: the last in the list draws over the others, so it is
 * the first row. A group's members are listed in their own order.
 */
export function tableTree(model: TableModel, facts: RowFacts): Section[] {
  const members = (slot: 'base' | 'at_rest'): Row[] =>
    model[slot]
      .map((m, index) => row(model, facts, m.ref, { in: slot, index }, '', 0, m.place?.on === false, [], new Set()))
      .reverse();
  const rails: Record<'left' | 'right', Row[]> = { left: [], right: [] };
  model.top.forEach((t, index) => {
    rails[facts.side(t.ref, index)].push(row(model, facts, t.ref, { in: 'top', index }, '', 0, Boolean(t.hidden), t.labels ?? [], new Set()));
  });
  return [
    { id: 'base', title: 'Base', hint: 'Always on the table, under everything else', rows: members('base') },
    { id: 'at_rest', title: 'At rest', hint: 'The map with nothing open; it makes way when something opens', rows: members('at_rest') },
    { id: 'left', title: 'Left', hint: 'Buttons down the left of the controller, in order', rows: rails.left },
    { id: 'right', title: 'Right', hint: 'Buttons down the right of the controller, in order', rows: rails.right },
  ];
}

/** Every row, depth first, with collapsed groups' members left out. */
export function flatRows(sections: readonly Section[], collapsed: ReadonlySet<string> = new Set()): Row[] {
  const out: Row[] = [];
  const walk = (rows: Row[]): void => {
    for (const r of rows) {
      out.push(r);
      if (!collapsed.has(r.key)) walk(r.children);
    }
  };
  for (const s of sections) walk(s.rows);
  return out;
}

export function findRow(sections: readonly Section[], key: string): Row | undefined {
  return flatRows(sections).find((r) => r.key === key);
}

// ---- Filter -----------------------------------------------------------------

export interface TreeFilter {
  text?: string;
  kind?: Kind;
  label?: string;
  sound?: boolean;
  problems?: boolean;
}

export function filterOn(filter: TreeFilter): boolean {
  return Boolean(filter.text?.trim() || filter.kind || filter.label || filter.sound || filter.problems);
}

function matches(r: Row, f: TreeFilter, label: string | undefined): boolean {
  const text = f.text?.trim().toLowerCase();
  if (text && !r.name.toLowerCase().includes(text) && !r.ref.includes(text)) return false;
  if (f.kind && r.kind !== f.kind) return false;
  if (f.label && label !== f.label && !r.labels.includes(f.label)) return false;
  if (f.sound && !r.sound) return false;
  if (f.problems && !r.problem) return false;
  return true;
}

/**
 * The tree with only the rows the filter keeps: a row that matches, with the groups above it so
 * it is shown where it sits. Sections stay, empty.
 */
export function filterTree(sections: readonly Section[], f: TreeFilter): Section[] {
  if (!filterOn(f)) return [...sections];
  const keep = (rows: Row[], label: string | undefined): Row[] =>
    rows.flatMap((r) => {
      const own = r.labels[0] ?? label;
      const children = keep(r.children, own);
      // A group that matches keeps the members that match, or all of them when none does.
      if (matches(r, f, own)) return [children.length ? { ...r, children } : r];
      return children.length ? [{ ...r, children }] : [];
    });
  return sections.map((s) => ({ ...s, rows: keep(s.rows, undefined) }));
}

/** The labels in use, in the table's order, for the filter. */
export function labelNames(model: TableModel): string[] {
  const used = new Set(model.top.flatMap((t) => t.labels ?? []));
  return model.labels.map((l) => l.name).filter((n) => used.has(n));
}
