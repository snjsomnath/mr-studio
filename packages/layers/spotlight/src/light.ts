// The spotlight's size and how lit it is (#1018), apart from drawing so they can be tested.

/** The light's radius in table metres: `size` is its width as a share of the table's shorter side. */
export function radiusOf(size: number, width: number, height: number): number {
  return ((size / 100) * Math.min(width, height)) / 2;
}

/** Seconds the light takes to come up after a move, and to fade away after `fade` seconds of none. */
const RISE_S = 0.25;
const FALL_S = 1.5;
/** Seconds the colour and animal of the phone that moved it stay. */
export const WHO_S = 2.5;

/**
 * How lit the spotlight is, 0 to 1, `idle` seconds after its last move. It stays at 1 while it
 * moves and fades out once it has stood `fade` seconds; `fade` 0 keeps it on once moved.
 */
export function strength(idle: number, fade: number, sinceShown: number): number {
  // Never moved: it waits, dark, for the first person to point.
  if (!Number.isFinite(idle)) return 0;
  const rise = Math.min(1, Math.max(0, sinceShown / RISE_S));
  if (fade <= 0 || idle <= fade) return rise;
  return rise * Math.max(0, 1 - (idle - fade) / FALL_S);
}
