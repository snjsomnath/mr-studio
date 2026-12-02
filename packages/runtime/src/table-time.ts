/**
 * One table time (#836). A layer that plays through real time (an Events layer, whose play head
 * the guide scrubs on the controller) sets the table time on the projected table. While it does:
 * - every other layer that is on and has a time of day (`clock: "hour"`, and a day, `clock:
 *   "date"`, such as Sunlight's sun or Cool paths) is set to that moment, so one strip moves them all;
 * - place motions with activity over time (cultural gravity's walkers) read their activity at it.
 * The table alone does this: the host keeps the followers' hour and date as usual, so the
 * controller, phones and TV show the same moment.
 */
import type { Connection, LayerManifest } from '@mrstudio/sdk';
import { tableTimeZone } from '@mrstudio/sdk';
import type { Store } from './store.ts';

/** How long a table time holds after its layer last said it: the layer went off or stopped drawing. */
const STALE_MS = 1500;
/** How often the followers are set, at most. */
const EVERY_MS = 250;

let current: { owner: object; ms: number; said: number } | null = null;

/** The table time a layer plays at now, ms since 1970; null when it stops setting one. */
export function setTableTime(owner: object, ms: number | null): void {
  if (ms === null || !Number.isFinite(ms)) {
    if (current?.owner === owner) current = null;
    return;
  }
  // The first layer to set it keeps it while it does; another takes over once it stops.
  if (current && current.owner !== owner && performance.now() - current.said < STALE_MS) return;
  current = { owner, ms, said: performance.now() };
}

/** The table time now, or null when no layer sets one. `owner` is left out: a layer does not follow itself. */
export function tableTime(owner?: object): number | null {
  if (!current || performance.now() - current.said >= STALE_MS || current.owner === owner) return null;
  return current.ms;
}

/** The hour (0 to 24) and the day (YYYY-MM-DD) of an instant, at the table. */
export function wallClock(ms: number, zone = tableTimeZone()): { hour: number; date: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(ms))
      .map((p) => [p.type, p.value]),
  );
  return { hour: Number(parts.hour) + Number(parts.minute) / 60, date: `${parts.year}-${parts.month}-${parts.day}` };
}

/** What a follower is set to at an instant, or null when it is there already. */
export function followerPatch(manifest: LayerManifest | undefined, params: Record<string, unknown>, ms: number, zone?: string): Record<string, unknown> | null {
  const controls = manifest?.controls ?? [];
  const hour = controls.find((c) => c.clock === 'hour' && c.type === 'range') as { id: string; step?: number; min?: number; max?: number } | undefined;
  if (!hour) return null;
  const date = controls.find((c) => c.clock === 'date');
  const play = controls.find((c) => c.clock === 'play');
  const wall = wallClock(ms, zone);
  const step = hour.step && hour.step > 0 ? hour.step : 0.05;
  const value = Math.min(hour.max ?? 24, Math.max(hour.min ?? 0, Math.round(wall.hour / step) * step));
  const patch: Record<string, unknown> = {};
  if (Math.abs(Number(params[hour.id]) - value) >= step / 2 || !Number.isFinite(Number(params[hour.id]))) patch[hour.id] = Number(value.toFixed(4));
  if (date && params[date.id] !== wall.date) patch[date.id] = wall.date;
  // The table time moves it now, not its own play.
  if (play && params[play.id] === true) patch[play.id] = false;
  return Object.keys(patch).length ? patch : null;
}

/** How far the table time moves before the followers are set again: a guide's own change to Sunlight stays until then. */
const MOVE_MS = 3 * 60_000;

/**
 * On the projected table: sets the layers that follow to the table time when it moves. A layer
 * is set when it comes on and each time the table time has moved 3 minutes since, so a guide can
 * still set Sunlight's hour by hand while the events stand still.
 */
export function followTableTime(store: Store, connection: Connection): () => void {
  const applied = new Map<string, number>();
  const timer = setInterval(() => {
    const ms = tableTime();
    if (ms === null) {
      applied.clear();
      return;
    }
    for (const id of store.state.scene) {
      const state = store.state.layers[id];
      if (!state?.active) {
        applied.delete(id);
        continue;
      }
      const last = applied.get(id);
      if (last !== undefined && Math.abs(ms - last) < MOVE_MS) continue;
      const manifest = store.manifest(state.layer);
      if (!manifest?.controls?.some((c) => c.clock === 'hour')) continue;
      applied.set(id, ms);
      const patch = followerPatch(manifest, state.params as Record<string, unknown>, ms);
      if (patch) connection.request('layer.set', { layer: id, params: patch }).catch((error) => console.warn(`[table time] ${id}: ${(error as Error).message}`));
    }
  }, EVERY_MS);
  return () => clearInterval(timer);
}
