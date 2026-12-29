import type { InputSource, PointerSample, TablePointer } from '@mrstudio/sdk';

/** Where a point of the surface, in CSS pixels from its top left corner, is in table metres and WGS84; null when it is on nothing. */
export type Locate = (x: number, y: number) => { point: [number, number]; lonLat: [number, number] } | null;

const PHASES: Record<string, PointerSample['phase']> = {
  pointermove: 'move',
  pointerdown: 'down',
  pointerup: 'up',
  pointerleave: 'leave',
  pointercancel: 'leave',
};

/**
 * Pointer input on the table surface for one layer: DOM pointer events become
 * samples in table metres. Every mouse, finger and pen is its own pointer, so
 * several people can act at once. Listeners are removed through `track`. `locate` turns a
 * surface pixel into the map point shown there, through the projector calibration when there is
 * one, so a pick lands under the pointer anywhere on the table.
 */
export function tablePointer(surface: HTMLElement, locate: Locate, track: (cleanup: () => void) => void): TablePointer {
  return {
    on(callback) {
      const last = new Map<string, { point: [number, number]; lonLat: [number, number] }>();
      const listener = (event: Event) => {
        const e = event as PointerEvent;
        const rect = surface.getBoundingClientRect();
        const source: InputSource = e.pointerType === 'touch' || e.pointerType === 'pen' ? e.pointerType : 'mouse';
        const id = `${source}:${e.pointerId}`;
        // Off everything the projector shows (above the horizon): only a leave still counts, where the pointer last was.
        const at = locate(e.clientX - rect.left, e.clientY - rect.top) ?? (PHASES[e.type] === 'leave' ? last.get(id) : undefined);
        if (!at) return;
        if (PHASES[e.type] === 'leave') last.delete(id);
        else last.set(id, at);
        const { point, lonLat } = at;
        const sample: PointerSample = {
          id,
          source,
          phase: PHASES[e.type] ?? 'move',
          point,
          lonLat,
          pressed: e.buttons !== 0 && e.type !== 'pointerup',
          time: e.timeStamp / 1000,
        };
        callback(sample);
        // A lifted finger is gone; a released mouse button is still a pointer.
        if (e.type === 'pointerup' && source !== 'mouse') callback({ ...sample, phase: 'leave', pressed: false });
      };
      const types = Object.keys(PHASES);
      for (const type of types) surface.addEventListener(type, listener);
      track(() => {
        for (const type of types) surface.removeEventListener(type, listener);
      });
    },
  };
}
