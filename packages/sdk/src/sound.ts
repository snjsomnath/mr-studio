// ---- Sound -------------------------------------------------------------------------
// One sound model for every layer (docs/authoring-model.md, Sound). A layer says what it plays
// and when; the table plays it. The place a layer sits in sets its volume, At rest sounds duck
// when something opens, and the table's mix sets the master volume.

/** What a layer plays: a sound file in the library, a column naming a file per feature, or a built-in. */
export type SoundPlay = { file: string } | { column: string } | { builtin: string };

/**
 * When a layer's sound plays.
 * - `showing`: loops while the layer shows.
 * - `value`: loops while it shows, as loud as the layer's values say (`LayerModule.loudness`):
 *   the wind's speed, the rain.
 * - `motion`: a feature's sound plays on a motion event (a point's pulse).
 * - `tap`: a feature's sound plays when it is tapped.
 */
export type SoundWhen = 'showing' | 'value' | 'motion' | 'tap';

/** A layer's sound: its Sound tab. */
export interface LayerSound {
  play: SoundPlay;
  /** Default `showing`. */
  when?: SoundWhen;
  /** 0 to 1, default 0.6. */
  volume?: number;
  /** For point sounds: how far from a point it is heard, in metres. */
  reach_m?: number;
}

/** The table's mix (`table.sound`): Present › Sound and quality. */
export interface TableSound {
  /** Master volume of the table's speakers, 0 to 1. Default 1. */
  volume?: number;
  /** The opening's music. Default `reveal`. */
  intro?: 'reveal' | 'bloom' | 'sunrise' | 'none';
  /** At rest sounds go silent while the table is idle (nobody has used it since the last reset). Default false. */
  quiet_when_idle?: boolean;
  /** How loud At rest sounds stay while something is open, 0 to 1. Default 0.25. */
  duck?: number;
}

export const SOUND_VOLUME = 0.6;
export const SOUND_DUCK = 0.25;

/** Whether a layer's sound loops on its own (a file played while it shows), so the table plays it without the layer's code. */
export function loops(sound: LayerSound | undefined | null): sound is LayerSound & { play: { file: string } } {
  return Boolean(sound && 'file' in sound.play && sound.play.file && (sound.when ?? 'showing') !== 'motion' && sound.when !== 'tap');
}

const clamp01 = (v: number | undefined, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback);

/** One layer as the sound player sees it. */
export interface Sounding {
  sound: LayerSound | undefined | null;
  /** On now: open, in a member that is showing, or on in At rest (even while its drawing stands aside). */
  on: boolean;
  /** Part of At rest, and not opened on its own. */
  atRest: boolean;
  /** The volume its place sets (`place.volume`), 0 to 1. */
  place?: number;
  /** For `when: value`: how loud the layer's values say, 0 to 1. */
  loudness?: number;
}

/** The table at this moment, as the mix sees it. */
export interface MixNow {
  mix: TableSound | undefined | null;
  /** Something other than At rest is open. */
  open: boolean;
  /** Nobody has used the table since it went home. */
  idle: boolean;
  /** The table's one mute (the ♪ on the controller). */
  muted: boolean;
}

/**
 * How loud a layer's sound plays now, 0 to 1: its own volume, times its place, times how loud its
 * values say, times the table's master volume. At rest sounds duck while something is open and
 * keep playing; they go quiet while idle when the mix says so.
 */
export function soundLevel(layer: Sounding, now: MixNow): number {
  if (now.muted || !layer.sound) return 0;
  if (!layer.on) return 0;
  let level = clamp01(layer.sound.volume, SOUND_VOLUME) * clamp01(layer.place, 1) * clamp01(now.mix?.volume, 1);
  if ((layer.sound.when ?? 'showing') === 'value') level *= clamp01(layer.loudness, 1);
  if (layer.atRest) {
    if (now.open) level *= clamp01(now.mix?.duck, SOUND_DUCK);
    else if (now.idle && now.mix?.quiet_when_idle) return 0;
  }
  return level;
}
