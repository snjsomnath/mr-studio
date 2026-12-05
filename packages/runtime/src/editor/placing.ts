// Where a new layer goes (docs/editor-ui.md, "Insert where you are"): right after the row picked
// in the Table tree, in the same list, label and rail, as PowerPoint's New Slide goes after the
// slide picked. Nothing picked, or a pick where a layer cannot go, is the end of the controller's
// list. Several made in one trip go one after another, in the order they were ticked, on the
// neighbour's rail but under no label: they are often made into a slideshow or set next. A layer
// picked inside a set puts the new one after the set: a set's members are context, added on
// purpose with Add to set. A rail's heading or a label picked in the tree puts it at their end.

import type { Editor } from './editor.ts';
import type { Row } from './tree/model.ts';

/** A place for a new layer, as `layer.create` takes it: the list and position, and the button whose labels and rail it shares. */
export interface NewPlace {
  at: { in: string; index?: number };
  /** On the controller's list: the neighbour whose labels and rail it takes. */
  like?: string;
  /** False in a trip of several: the neighbour's rail only, no label. */
  likeLabels?: boolean;
  /** At the end of a rail picked by its heading. */
  side?: 'left' | 'right';
}

/** What a place needs to know about the tree around a row. */
export interface Around {
  groupKind(id: string): string | undefined;
  /** A group's own row, for a new layer to go after it. */
  rowOf(id: string): Row | undefined;
}

/** The place the next layer of a trip goes once the first is made (undefined before it is). */
let next: NewPlace | null | undefined;
let trip = false;
/** Layers in the trip under way. */
let tripSize = 0;

/** Where a new layer goes after `row`, or null for the usual place (the end of the controller's list). */
export function placeAfter(row: Row | undefined, around: Around): NewPlace | null {
  if (!row) return null;
  const { in: list, index } = row.at;
  // Base and At rest hold map life and base maps, which go there by their kind.
  if (list === 'base' || list === 'at_rest') return null;
  if (list === 'top') return { at: { in: 'top', index: index + 1 }, like: row.ref };
  const kind = around.groupKind(list);
  // A set holds a main layer and its context: a new layer goes after the set, not into it.
  if (kind === 'set') return placeAfter(around.rowOf(list), around);
  // A reveal holds one or two: a new layer is not a third. Slideshows take it in.
  if (!kind || kind === 'reveal') return null;
  return { at: { in: list, index: index + 1 } };
}

/** Where the next new layer goes on this table, for an ordinary layer (not map life or a base map). */
export function newPlace(ed: Editor): NewPlace | null {
  if (trip && next !== undefined) return next;
  const place = firstPlace(ed);
  // Several in one trip: the neighbour's rail, not its label.
  return place?.like && tripSize > 1 ? { ...place, likeLabels: false } : place;
}

function firstPlace(ed: Editor): NewPlace | null {
  const groups = ed.store.state.library?.groups ?? {};
  const tree = ed.panel.tree;
  const around: Around = { groupKind: (id) => groups[id]?.kind, rowOf: (id) => tree.rowOf(id) };
  const row = tree.picked[0];
  if (row) return placeAfter(row, around);
  // A label picked in the tree: after its last button, under it.
  if (ed.context.kind === 'label') {
    const last = tree.lastUnder(ed.context.name);
    if (last) return placeAfter(last, around);
  }
  return tree.aim ? { at: { in: 'top' }, side: tree.aim } : null;
}

/** A layer was made at `place`: the next one of the trip goes right after it. */
export function placed(place: NewPlace | null): void {
  if (!trip) return;
  next = place?.at.index === undefined ? null : { ...place, at: { ...place.at, index: place.at.index + 1 } };
}

/** Whether layers are being made one after another in one trip (New layer's Add N layers). */
export function inTrip(): boolean {
  return trip;
}

/** Makes several layers in one trip, in order, each right after the one before. */
export async function oneTrip(runs: readonly (() => Promise<unknown> | unknown)[]): Promise<void> {
  trip = true;
  tripSize = runs.length;
  next = undefined;
  try {
    for (const run of runs) await run();
  } finally {
    trip = false;
    tripSize = 0;
    next = undefined;
  }
}

/** The parameters of `layer.create` for a place: where, and the neighbour or rail it takes. */
export function createAt(place: NewPlace): Record<string, unknown> {
  return {
    at: place.at,
    ...(place.like ? { like: place.like } : {}),
    ...(place.likeLabels === false ? { like_labels: false } : {}),
    ...(place.side ? { side: place.side } : {}),
  };
}

/** Words for where the next layer goes, for New layer's foot: "after Wind, under Simulations on the left". */
export function placeWords(ed: Editor, many = false): string {
  const tree = ed.panel.tree;
  const place = firstPlace(ed);
  if (place?.side) return `At the end of the ${place.side === 'left' ? 'Left' : 'Right'} rail.`;
  if (!place?.like && place?.at.in === 'top') return 'At the end of the controller’s list.';
  if (!place) return 'At the end of the controller’s list. Pick a row, or a rail’s heading, to put it there.';
  const after = place.like ? tree.rowOf(place.like) : undefined;
  const name = after?.name ?? tree.picked[0]?.name ?? '';
  if (place.at.in === 'top') {
    const labels = !many && after?.labels.length ? `, under ${after.labels.join(' and ')}` : '';
    return `After ${name}${labels}.`;
  }
  return `After ${name}, inside ${tree.nameOf(place.at.in)}.`;
}
