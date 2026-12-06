// Arrange and Organise on the Table tree (docs/authoring-model.md, "The verbs"): which commands a
// selection offers, why a command is greyed, and the host request each one sends. Every move in
// the tree, a drag included, comes down to one of these requests, so each is one undo.

import type { At, GroupKind, Kind, Row, Slot, TableModel } from './model.ts';
import { holds, kindWord, refsIn } from './model.ts';

/** A host request: its method and params. */
export interface Request {
  method: string;
  params: Record<string, unknown>;
}

/** A command as menus and the ribbon show it: greyed with a reason when it does not apply. */
export interface Verb {
  id: string;
  label: string;
  /** Empty when the command applies; otherwise why not, for its tooltip. */
  why: string;
  /** What it does here, for its tooltip when it applies. */
  hint?: string;
  request?: Request;
}

const MEMBERS: Record<GroupKind, [number, number]> = { set: [1, Infinity], reveal: [1, 2], slideshow: [2, Infinity] };

/** Whether a group of `kind` may hold these, and why not. */
export function fits(model: TableModel, kind: GroupKind, refs: readonly string[]): string {
  const [fewest, most] = MEMBERS[kind];
  if (refs.length < fewest || refs.length > most) {
    return { set: 'A set needs a main layer', reveal: 'A reveal holds one or two members', slideshow: 'A slideshow holds two or more members' }[kind];
  }
  if (new Set(refs).size !== refs.length) return 'The same item is picked twice';
  if (kind === 'set' && refs.some((r) => model.groups[r])) return 'A set holds layers only';
  if (kind === 'slideshow' && refs.some((r) => model.groups[r]?.kind === 'slideshow')) return 'A slideshow cannot show another slideshow';
  return '';
}

/** Base and At rest hold layers only, so a group cannot take a place there. */
function groupFitsAt(slot: Slot): string {
  return slot === 'base' || slot === 'at_rest' ? `${slot === 'base' ? 'Base' : 'At rest'} holds layers only` : '';
}

/**
 * Make a set, a reveal or a slideshow of the picked rows, in the order they were picked (the first
 * picked is a set's main layer and goes where it sat).
 */
export function makeGroup(model: TableModel, kind: GroupKind, picked: readonly Row[]): Verb {
  const label = { set: 'Make a layer set', reveal: 'Make a reveal', slideshow: 'Make a slideshow' }[kind];
  const refs = picked.map((r) => r.ref);
  const why = picked.length === 0 ? 'Select what to group first' : fits(model, kind, refs) || groupFitsAt(picked[0]!.at.in);
  if (why) return { id: `group.${kind}`, label, why };
  return { id: `group.${kind}`, label, why: '', request: { method: 'group.make', params: { kind, members: refs, at: { in: picked[0]!.at.in, index: picked[0]!.at.index } } } };
}

/**
 * Sanjay's gesture (2026-12-05): shift-select, right-click, Arrange. Two picked make a reveal, more
 * make a slideshow.
 */
export function arrange(model: TableModel, picked: readonly Row[]): Verb {
  const kind: GroupKind = picked.length === 2 ? 'reveal' : 'slideshow';
  const verb = makeGroup(model, kind, picked);
  const why = picked.length < 2 ? 'Select two for a reveal, or more for a slideshow' : verb.why;
  return { ...verb, id: 'group.arrange', label: picked.length === 2 ? 'Arrange as a reveal' : picked.length > 2 ? 'Arrange as a slideshow' : 'Arrange', why };
}

export function ungroup(model: TableModel, picked: readonly Row[]): Verb {
  const one = picked.length === 1 ? picked[0]! : null;
  const why = !one ? 'Select one group' : !model.groups[one.ref] ? 'Only a group can be ungrouped' : '';
  return { id: 'group.ungroup', label: 'Ungroup', why, ...(why ? {} : { request: { method: 'group.ungroup', params: { group: one!.ref } } }) };
}

/** Change to…: the other kinds whose member count fits. */
export function changeTo(model: TableModel, picked: readonly Row[]): Verb[] {
  const one = picked.length === 1 ? picked[0]! : null;
  const group = one ? model.groups[one.ref] : undefined;
  return (['set', 'reveal', 'slideshow'] as const).map((kind) => {
    const label = `Change to a ${kind === 'set' ? 'layer set' : kind}`;
    const why = !group ? 'Select one group' : group.kind === kind ? `It is a ${kindWord(kind).toLowerCase()} already` : fits(model, kind, group.members.map((m) => m.ref));
    return { id: `group.convert.${kind}`, label, why, ...(why ? {} : { request: { method: 'group.convert', params: { group: one!.ref, kind } } }) };
  });
}

/**
 * Use in…: the groups an item can go into as well, reusing it (an edit changes both). A group
 * never goes inside itself, a set takes layers only, and a slideshow never shows a slideshow.
 */
export function useIn(model: TableModel, picked: readonly Row[]): Verb[] {
  const one = picked.length === 1 ? picked[0]! : null;
  if (!one) return [];
  return Object.entries(model.groups)
    .filter(([id]) => id !== one.ref && one.at.in !== id)
    .map(([id, group]) => {
      const name = group.card?.name ?? id;
      const into = [...group.members.map((m) => m.ref), one.ref];
      const why = holds(model, one.ref, id) ? 'It cannot go inside itself' : fits(model, group.kind, into);
      const to: At = { in: id, index: group.members.length };
      return { id: `group.use.${id}`, label: name, why, ...(why ? {} : { request: { method: 'group.move', params: { ref: one.ref, from: one.at, to, reuse: true } } }) };
    });
}

/**
 * Move to…: the other top lists an item can go to, without a drag (#1067). A layer goes to At rest,
 * Base or the controller; a group only to the controller. It lands at the end of that list.
 */
export function moveTo(model: TableModel, picked: readonly Row[]): Verb[] {
  const one = picked.length === 1 ? picked[0]! : null;
  if (!one || (one.at.in !== 'top' && one.at.in !== 'base' && one.at.in !== 'at_rest')) return [];
  const places: { slot: Slot; label: string; size: number }[] = [
    { slot: 'at_rest', label: 'At rest', size: model.at_rest.length },
    { slot: 'base', label: 'Base', size: model.base.length },
    { slot: 'top', label: 'the controller', size: model.top.length },
  ];
  return places
    .filter((p) => p.slot !== one.at.in)
    .map(({ slot, label, size }) => {
      const why = one.kind === 'layer' ? '' : groupFitsAt(slot);
      const to: At = { in: slot, index: size };
      return { id: `group.moveto.${slot}`, label: `Move to ${label}`, why, ...(why ? {} : { request: { method: 'group.move', params: { ref: one.ref, from: one.at, to } } }) };
    });
}

/** What Move up and Move down mean in each list. */
export function orderWords(slot: Slot, model: TableModel): { up: string; down: string } {
  if (slot === 'top') return { up: 'Move up: higher on the controller', down: 'Move down: lower on the controller' };
  if (slot === 'base' || slot === 'at_rest') return { up: 'Move up: draws over the one above', down: 'Move down: draws under the one below' };
  const kind = model.groups[slot]?.kind;
  if (kind === 'slideshow') return { up: 'Move up: an earlier slide', down: 'Move down: a later slide' };
  if (kind === 'reveal') return { up: 'Move up: shown on top', down: 'Move down: shown underneath' };
  return { up: 'Move up: draws higher in the set', down: 'Move down: draws lower in the set' };
}

/**
 * Move up or down one row as the tree shows it. Base and At rest are listed top first, which is
 * the end of their list; the controller's list moves past the next button on the same rail.
 */
export function moveBy(model: TableModel, picked: readonly Row[], delta: -1 | 1, sideOf: (index: number) => 'left' | 'right'): Verb {
  const label = delta < 0 ? 'Move up' : 'Move down';
  const id = delta < 0 ? 'item.up' : 'item.down';
  const one = picked.length === 1 ? picked[0]! : null;
  if (!one) return { id, label, why: 'Select one item' };
  const { in: slot, index } = one.at;
  const list = refsIn(model, slot);
  let target: number;
  if (slot === 'base' || slot === 'at_rest') target = index - delta;
  else if (slot === 'top') {
    const side = sideOf(index);
    const same = list.map((_, i) => i).filter((i) => sideOf(i) === side);
    const at = same.indexOf(index);
    target = same[at + delta] ?? -1;
  } else target = index + delta;
  const words = orderWords(slot, model);
  if (target < 0 || target >= list.length) return { id, label, why: delta < 0 ? 'It is first already' : 'It is last already' };
  // group.move puts it before the entry at `to.index`; moving down the same list counts the gap it leaves.
  const to = target > index ? target + 1 : target;
  return { id, label, why: '', hint: delta < 0 ? words.up : words.down, request: { method: 'group.move', params: { ref: one.ref, from: one.at, to: { in: slot, index: to } } } };
}

/** The eye: a top item is hidden from the controller, a member's place is turned off. It is saved. */
export function eye(row: Row): Request {
  if (row.at.in === 'top') return { method: 'place.set', params: { at: row.at, patch: { hidden: row.off ? null : true } } };
  return { method: 'place.set', params: { at: row.at, patch: { on: row.off ? null : false } } };
}

/** Delete: a layer or group used once goes; one used in more places asks first (edge-case rule 3). */
export function remove(row: Row, everywhere: boolean): Request {
  if (row.uses > 1 && !everywhere) return { method: 'place.remove', params: { ref: row.ref, at: row.at } };
  return { method: row.kind === 'layer' ? 'layer.remove' : 'group.remove', params: row.kind === 'layer' ? { layer: row.ref, everywhere: true } : { group: row.ref, everywhere: true } };
}

/** Duplicate: an independent copy just after the original. */
export function duplicate(row: Row): Request {
  return row.kind === 'layer' ? { method: 'layer.duplicate', params: { layer: row.ref, at: row.at } } : { method: 'group.duplicate', params: { group: row.ref, at: row.at } };
}

/** Make separate: the item in this place becomes its own copy, its other places keep the original. */
export function separate(row: Row): Verb {
  const why = row.uses > 1 ? '' : 'It is used in one place only';
  return { id: 'group.separate', label: 'Make separate', why, ...(why ? {} : { request: { method: 'group.separate', params: { ref: row.ref, at: row.at } } }) };
}

/** The kind a set of picked rows has in common, for the Format pane's view of several picked. */
export function sharedKind(picked: readonly Row[]): Kind | null {
  const kinds = new Set(picked.map((r) => r.kind));
  return kinds.size === 1 ? picked[0]!.kind : null;
}
