// A legend of number classes or a ramp, drawn as one bar (#1223). No DOM here, so it is tested in node.
import type { LegendRow } from '@mrstudio/sdk';

/** Number classes or a ramp, read from the legend's own words: each label without the unit they share. */
export interface NumberScale {
  labels: string[];
  unit: string;
  /** Plain values, no ranges: a smooth ramp, drawn as one gradient with the values along it. */
  smooth: boolean;
}

const NUMBER = String.raw`-?\d(?:[\d\s.,]*\d)?`;
const RANGE = new RegExp(String.raw`^\s*(?:(<|>|≤|≥|<=|>=)\s*)?(${NUMBER})(?:\s*[–—-]\s*(${NUMBER}))?\s*(.*?)\s*$`);

/**
 * Whether legend rows are a number scale (#1223): three or more filled colours, every label a
 * number or a range ("< 35", "35 – 40", "≥ 80"), with one unit after them all, or none.
 */
export function numberScale(rows: readonly LegendRow[]): NumberScale | null {
  if (rows.length < 3 || rows.some((row) => !row.color || (row.shape && row.shape !== 'fill'))) return null;
  const parts = rows.map((row) => RANGE.exec(row.label));
  if (parts.some((part) => !part)) return null;
  const unit = parts[0]![4]!;
  if (unit.length > 12 || parts.some((part) => part![4] !== unit)) return null;
  const labels = parts.map((part) => {
    const [, sign, from, to] = part!;
    const words = to ? `${from!.trim()}–${to.trim()}` : from!.trim();
    return sign ? `${sign.replace('<=', '≤').replace('>=', '≥')} ${words}` : words;
  });
  const smooth = parts.every((part) => !part![1] && !part![3]);
  return { labels, unit, smooth };
}
