// Dragging in the Table tree (editor-ui.md rule 7): a shortcut for Move up, Move down and moving
// into and out of groups. A drop comes down to the same group.move request as those commands;
// Alt-drag reuses the item (the same item in a second place) instead of moving it.

import type { Request } from './arrange.ts';
import { fits } from './arrange.ts';
import type { At, Row, TableModel } from './model.ts';
import { holds, refsIn } from './model.ts';

/** What is being dragged: a row of the tree, or a layer or group from the Library, which sits nowhere yet. */
export type Dragged = Pick<Row, 'ref' | 'key' | 'kind'> & { at: At | null };

/** Where a drop lands on a row: above it, below it, or into it (a group). */
export type Drop = 'before' | 'after' | 'into';

/** Which part of a row the pointer is over: the middle half of a group's row drops into it. */
export function dropAt(row: Row, y: number, height: number): Drop {
  const f = height > 0 ? y / height : 0.5;
  if (row.kind !== 'layer' && f > 0.25 && f < 0.75) return 'into';
  return f < 0.5 ? 'before' : 'after';
}

/** The place a drop names, in list terms. Base and At rest are listed top first, so above a row is after it in the list. */
export function dropPlace(target: Row, drop: Drop, model: TableModel): At {
  if (drop === 'into') return { in: target.ref, index: model.groups[target.ref]?.members.length ?? 0 };
  const reversed = target.at.in === 'base' || target.at.in === 'at_rest';
  const after = (drop === 'after') !== reversed;
  return { in: target.at.in, index: target.at.index + (after ? 1 : 0) };
}

/** The request a drop sends, or why it cannot land there. */
export function dropRequest(model: TableModel, dragged: Dragged, target: Row, drop: Drop, reuse: boolean, sideOf: (index: number) => 'left' | 'right'): Request | string {
  if (dragged.key === target.key) return 'It is there already';
  const to = dropPlace(target, drop, model);
  const slot = to.in;
  if (slot === dragged.ref || holds(model, dragged.ref, slot)) return 'An item cannot go inside itself';
  if ((slot === 'base' || slot === 'at_rest') && model.groups[dragged.ref]) return `${slot === 'base' ? 'Base' : 'At rest'} holds layers only`;
  if (slot === 'top') {
    // The rails are set by labels and the Side switch, never by a drag between them (rule 7).
    if (dragged.at?.in === 'top' && sideOf(dragged.at.index) !== sideOf(target.at.index)) return 'Set its side with its label or the Side switch';
    if (dragged.at?.in !== 'top' && refsIn(model, 'top').includes(dragged.ref)) return 'It is on the controller already';
  }
  const group = model.groups[slot];
  if (group && dragged.at?.in !== slot) {
    const why = fits(model, group.kind, [...group.members.map((m) => m.ref), dragged.ref]);
    if (why) return why;
  }
  // Dropped just above or below itself: nowhere to go.
  if (!dragged.at) return { method: 'group.move', params: { ref: dragged.ref, to } };
  if (!reuse && dragged.at.in === slot && (to.index === dragged.at.index || to.index === dragged.at.index + 1)) return 'It is there already';
  return { method: 'group.move', params: { ref: dragged.ref, from: dragged.at, to, ...(reuse ? { reuse: true } : {}) } };
}
