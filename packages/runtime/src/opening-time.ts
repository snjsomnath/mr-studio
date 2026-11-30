/**
 * When the opening's moments come (#775), for the table and for the screens that follow it:
 * the controller fades its layer buttons in as the place is revealed, and joined phones pulse
 * once at the same moment. Times are in milliseconds from the start of the build.
 */

export type IntroLength = 'short' | 'normal' | 'long';

/**
 * How long the build lasts for each length. Normal was 7.5 s (#784); its quiet start, where the
 * music was hardly heard, was trimmed by 2 s in #816, and short and long by the same share.
 */
export const OPENING_LENGTHS: Readonly<Record<IntroLength, number>> = { short: 3300, normal: 5500, long: 8000 };

/** The build's length when the table does not say. */
export const DEFAULT_LENGTH_MS = OPENING_LENGTHS.normal;

/**
 * When the dark starts to lift, as a part of the build's length (PHASES.lift in opening.ts, the
 * chord in opening-sound.ts): 4.15 s into a normal build, which leaves the chord the same 1.35 s
 * to ring before the build ends as before the trim (#816).
 */
export const LIFT_AT = 0.7545;

/** How far the build has got when the dark starts to lift: the place is whole (PHASES in opening.ts). */
export const LIFT_BUILD = 0.82;

/**
 * The quiet start (#790), as a part of the build: a light traces the table's border while the
 * music comes in; the streets start with the harp's first note when it ends. 0.8 s at normal
 * (was 1.2 s, #816).
 */
export const PRELUDE_SHARE = 0.1455;

/** How the build gathers speed with the music between the quiet start and the lift (#790): progress is time to this power. */
export const BUILD_CURVE = 1.6;

/**
 * Where on that curve the build now starts (#816): its slowest first third was trimmed with the
 * music's quiet start, so the streets set off at once instead of creeping.
 */
export const BUILD_FROM = 0.323;

const FROM = BUILD_FROM ** BUILD_CURVE;

/**
 * Where the build is (0 to 1 of its phases) at time `t` (0 to 1 of its length): held at 0
 * through the quiet start, then gathering speed with the harp, so it reaches LIFT_BUILD exactly
 * when the dark starts to lift; after that, on to 1 at the end.
 */
export function buildClock(t: number): number {
  if (t >= LIFT_AT) return LIFT_BUILD + ((t - LIFT_AT) * (1 - LIFT_BUILD)) / (1 - LIFT_AT);
  if (t <= PRELUDE_SHARE) return 0;
  const s = BUILD_FROM + (1 - BUILD_FROM) * ((t - PRELUDE_SHARE) / (LIFT_AT - PRELUDE_SHARE));
  return (LIFT_BUILD * (s ** BUILD_CURVE - FROM)) / (1 - FROM);
}

/** When the build reaches `f` (0 to 1) of the way to the lift, as a part of its length: the time each harp note is played (#790). */
export function buildTimeOf(f: number): number {
  const s = (FROM + (1 - FROM) * Math.min(1, Math.max(0, f))) ** (1 / BUILD_CURVE);
  return PRELUDE_SHARE + (LIFT_AT - PRELUDE_SHARE) * ((s - BUILD_FROM) / (1 - BUILD_FROM));
}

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
  return { reveal: length * LIFT_AT, end: length };
}
