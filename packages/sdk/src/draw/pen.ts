// A pen's pressure as line weight (#1016): an Apple Pencil or a stylus draws thinner when pressed
// lightly and thicker when pressed hard. The phone's preview and the table use the same numbers.

/** A line's weight (a share of the usual width) for a pen pressure from 0 to 1: 0.4 to 2. */
export function penWeight(pressure: number): number {
  const p = Number.isFinite(pressure) ? Math.min(1, Math.max(0, pressure)) : 0.5;
  return Math.round((0.4 + 1.6 * p) * 100) / 100;
}

/** One part of a pressed stroke: its positions and the weight they are drawn at. */
export interface PenRun<P> {
  positions: P[];
  weight: number;
}

/**
 * A pressed stroke as parts of nearly the same weight, each starting where the last ended so the
 * line stays whole. A part ends when the weight moves more than `step` from where it began.
 */
export function penRuns<P>(positions: P[], pressure: number[], step = 0.15): PenRun<P>[] {
  const runs: PenRun<P>[] = [];
  if (positions.length < 2) return runs;
  let start = 0;
  let weights = [penWeight(pressure[0] ?? 0.5)];
  for (let i = 1; i < positions.length; i++) {
    const weight = penWeight(pressure[i] ?? 0.5);
    weights.push(weight);
    const last = i === positions.length - 1;
    if (last || Math.abs(weight - weights[0]!) > step) {
      const mean = weights.reduce((sum, w) => sum + w, 0) / weights.length;
      runs.push({ positions: positions.slice(start, i + 1), weight: Math.round(mean * 100) / 100 });
      start = i;
      weights = [weight];
    }
  }
  return runs;
}
