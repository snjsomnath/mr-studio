/**
 * When the opening's moments come (#775), for the table and for the screens that follow it:
 * the controller fades its layer buttons in as the place is revealed, and joined phones pulse
 * once at the same moment. Times are in milliseconds from the start of the build.
 */

export type IntroLength = 'short' | 'normal' | 'long';

/** How long the build lasts for each length: normal leaves the music time to rise before the reveal (#784). */
export const OPENING_LENGTHS: Readonly<Record<IntroLength, number>> = { short: 4500, normal: 7500, long: 11000 };

/** The build's length when the table does not say. */
export const DEFAULT_LENGTH_MS = OPENING_LENGTHS.normal;

/** When the dark starts to lift, as a part of the build (PHASES.lift in opening.ts, LIFT in opening-sound.ts). */
export const LIFT_AT = 0.72;

/** The sun's sweep after the build (#775), as a part of the build's length. */
export const SWEEP_SHARE = 0.4;

/** How long the curtain takes to close over the table before a replay (#775): after a Reset, the idle reset, and at the end of Present. */
export const CURTAIN_MS = 700;

/** How long the controller and the phones were told the curtain closed for: a replay with none closes its own first. */
export const CURTAIN_SEEN_MS = 3000;

/** The fade opening and the zoom: when the place shows, and when they are done (table.ts). */
const FADE = { reveal: 600, end: 4800 };
const ZOOM = { reveal: 5200, end: 7400 };

/** The build's length the table asks for (`table.intro_length`), else normal. */
export function openingLength(table: { intro_length?: unknown } | null | undefined): number {
  const length = table?.intro_length;
  return typeof length === 'string' && length in OPENING_LENGTHS ? OPENING_LENGTHS[length as IntroLength] : DEFAULT_LENGTH_MS;
}

/**
 * When the table reveals its place and when the opening is over, from the start of the build,
 * for the opening the table asks for. With reduced motion the table fades.
 */
export function openingMoments(table: { intro?: unknown; intro_length?: unknown } | null | undefined, calm = false): { reveal: number; end: number } {
  if (table?.intro === 'zoom' && !calm) return ZOOM;
  if (table?.intro === 'fade' || calm) return FADE;
  const length = openingLength(table);
  return { reveal: length * LIFT_AT, end: length * (1 + SWEEP_SHARE) };
}
