import { hearsSound } from '@mrstudio/sdk';
import type { LayerState } from '@mrstudio/sdk';

import { DEFAULT_LENGTH_MS } from './opening/opening-time.ts';
import { DEFAULT_OPENING_SOUND, isOpeningSound, playOpeningSound, type OpeningSound } from './opening/opening-sound.ts';
import type { Store } from '../shared/store.ts';

/**
 * Interface sounds on the table's speakers (#703): a soft tap when a layer comes on from the
 * controller, which helps across a room with a 46" TV, and the opening's music when the table
 * opens for presenting (#784, opening-sound.ts). They are made here, not loaded. Only the table page plays them, never the
 * editor, and only while the controller's sound switch is on. `display.sounds` in site.json is
 * their volume, 0 for none.
 */

/** The volume when the table does not say: quiet, under the layers' own sounds. */
export const DEFAULT_VOLUME = 0.35;

/** After an opening or a reset, layers coming back on are not taps of a visitor. */
const QUIET_AFTER_OPENING_MS = 2500;

export function uiVolume(display: { sounds?: number } | null | undefined): number {
  const v = display?.sounds;
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : DEFAULT_VOLUME;
}

/** Whether a change of a layer's state is one a visitor made by pressing its button. */
export function isPress(state: LayerState, previous: LayerState | undefined): boolean {
  return state.active && previous !== undefined && !previous.active && !state.by;
}

let context: AudioContext | null = null;
function audio(): AudioContext | null {
  if (context) return context;
  const Ctor = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
  if (!Ctor) return null;
  context = new Ctor();
  return context;
}

/** One soft note: a sine that starts at `from` Hz and glides to `to`, with a quick fall. */
function note(ctx: AudioContext, at: number, from: number, to: number, length: number, volume: number): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(from, at);
  osc.frequency.exponentialRampToValueAtTime(to, at + length);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), at + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + length + 0.02);
}

export function playTap(volume: number): void {
  const ctx = audio();
  if (!ctx || volume <= 0) return;
  void ctx.resume().catch(() => {});
  note(ctx, ctx.currentTime, 880, 620, 0.09, 0.25 * volume);
}

/** The opening's music the table's sound mix asks for (`table.sound.intro`), else the grand reveal. */
export function openingSoundOf(table: { sound?: { intro?: unknown } } | null | undefined): OpeningSound {
  const intro = table?.sound?.intro;
  return isOpeningSound(intro) ? intro : DEFAULT_OPENING_SOUND;
}

/** Plays the opening's music now, for a build `buildMs` long. The editor's preview uses it too. */
export function playOpening(kind: OpeningSound, volume: number, buildMs = DEFAULT_LENGTH_MS): void {
  const ctx = audio();
  if (!ctx || volume <= 0) return;
  void ctx.resume().catch(() => {});
  playOpeningSound(ctx, kind, ctx.currentTime + 0.05, buildMs, volume);
}

/** Plays the table's interface sounds from now on. `opened` is called when the table plays its opening, `buildMs` long. */
export function tableSounds(store: Store): { opened(buildMs?: number): void } {
  let quietUntil = performance.now() + QUIET_AFTER_OPENING_MS;
  const volume = () => (hearsSound() ? uiVolume(store.state.site.display as { sounds?: number } | null) : 0);
  store.onLayer((id, state, previous) => {
    // A reveal's drawing is pressed as the reveal (Store.item).
    if (performance.now() < quietUntil || !isPress(store.item(id) ?? state, previous)) return;
    playTap(volume());
  });
  return {
    opened(buildMs = DEFAULT_LENGTH_MS) {
      quietUntil = performance.now() + QUIET_AFTER_OPENING_MS;
      const table = store.state.site.table as { sound?: { intro?: unknown; volume?: number } } | null;
      if (table?.sound?.intro === 'none') return;
      playOpening(openingSoundOf(table), volume() * (table?.sound?.volume ?? 1), buildMs);
    },
  };
}
