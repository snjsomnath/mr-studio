// Where a new layer goes (docs/editor-ui.md, "Insert where you are"): right after the row picked
// in the Table tree, in the same list, label and rail, as PowerPoint's New Slide goes after the
// slide picked. Nothing picked, or a pick where a layer cannot go, is the end of the controller's
// list. Several made in one trip go one after another, in the order they were ticked.

import type { Editor } from './editor.ts';
import type { Row } from './tree/model.ts';

/** A place for a new layer, as `layer.create` takes it: the list and position, and the button whose labels and rail it shares. */
export interface NewPlace {
  at: { in: string; index?: number };
  /** On the controller's list: the neighbour whose labels and rail it takes. */
  like?: string;
}

/** The place the next layer of a trip goes once the first is made (undefined before it is). */
let next: NewPlace | null | undefined;
let trip = false;

/** Where a new layer goes after `row`, or null for the usual place (the end of the controller's list). */
export function placeAfter(row: Row | undefined, groupKind: (id: string) => string | undefined): NewPlace | null {
  if (!row) return null;
  const { in: list, index } = row.at;
  // Base and At rest hold map life and base maps, which go there by their kind.
  if (list === 'base' || list === 'at_rest') return null;
  if (list === 'top') return { at: { in: 'top', index: index + 1 }, like: row.ref };
  // A reveal holds one or two: a new layer is not a third. Sets and slideshows take it in.
  const kind = groupKind(list);
  if (!kind || kind === 'reveal') return null;
  return { at: { in: list, index: index + 1 } };
}

/** Where the next new layer goes on this table, for an ordinary layer (not map life or a base map). */
export function newPlace(ed: Editor): NewPlace | null {
  if (trip && next !== undefined) return next;
  const groups = ed.store.state.library?.groups ?? {};
  return placeAfter(ed.panel.tree.picked[0], (id) => groups[id]?.kind);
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
  next = undefined;
  try {
    for (const run of runs) await run();
  } finally {
    trip = false;
    next = undefined;
  }
}

/** Words for where the next layer goes, for New layer's foot: "after Wind, under Simulations on the left". */
export function placeWords(ed: Editor): string {
  const place = newPlace(ed);
  const row = ed.panel.tree.picked[0];
  if (!place || !row) return 'At the end of the controller’s list. Pick a row first to put it after that row.';
  if (place.at.in === 'top') {
    const labels = row.labels.length ? `, under ${row.labels.join(' and ')}` : '';
    return `After ${row.name}${labels}.`;
  }
  return `After ${row.name}, inside ${ed.panel.tree.nameOf(place.at.in)}.`;
}
