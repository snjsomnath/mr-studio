/**
 * The panel rules in Design › Controller pages… (#788), as plain data the dialog edits: a panel's
 * colour (none, a theme tone, or a threshold rule that writes a `step` expression) and when it is
 * shown (always, or while a value compares to a number). A rule the dialog cannot show as fields,
 * such as one Claude wrote with `case`, stays as it is and is edited as JSON.
 */
import { PANEL_TONES } from '@mrstudio/dashboard';
import type { ExpressionValue, PanelSpec } from '@mrstudio/sdk';

export type Tone = (typeof PANEL_TONES)[number];

/** What each tone is called in the editor. */
export const TONE_NAMES: Record<Tone, string> = {
  accent: 'Accent',
  good: 'Good (green)',
  warn: 'Warning (amber)',
  bad: 'Bad (red)',
  muted: 'Muted (grey)',
  'data-1': 'Colour 1',
  'data-2': 'Colour 2',
  'data-3': 'Colour 3',
  'data-4': 'Colour 4',
  'data-5': 'Colour 5',
  'data-6': 'Colour 6',
};

const isTone = (v: unknown): v is Tone => typeof v === 'string' && (PANEL_TONES as readonly string[]).includes(v);
const isExpr = (v: unknown): v is ExpressionValue => typeof v === 'object' && v !== null && !Array.isArray(v) && 'expr' in v;
const bindPath = (v: unknown): string | undefined =>
  Array.isArray(v) && v.length === 2 && v[0] === 'bind' && typeof v[1] === 'string' ? v[1] : undefined;

/** A threshold rule: `below` up to the first stop, then each stop's tone from that stop up. */
export interface ToneSteps {
  value: string;
  below: Tone;
  stops: { at: number; tone: Tone }[];
}

export type ToneRule = { kind: 'none' } | { kind: 'fixed'; tone: Tone } | ({ kind: 'steps' } & ToneSteps) | { kind: 'custom'; raw: unknown };

/** Reads a panel's `tone` as the dialog shows it. */
export function readTone(tone: PanelSpec['tone']): ToneRule {
  if (tone === undefined) return { kind: 'none' };
  if (isTone(tone)) return { kind: 'fixed', tone };
  if (isExpr(tone)) {
    const e = tone.expr;
    const value = Array.isArray(e) && e[0] === 'step' ? bindPath(e[1]) : undefined;
    if (Array.isArray(e) && value !== undefined && e.length >= 3 && e.length % 2 === 1 && isTone(e[2])) {
      const stops: { at: number; tone: Tone }[] = [];
      for (let i = 3; i < e.length; i += 2) {
        const at = e[i];
        const t = e[i + 1];
        if (typeof at !== 'number' || !isTone(t)) return { kind: 'custom', raw: tone };
        stops.push({ at, tone: t });
      }
      return { kind: 'steps', value, below: e[2], stops };
    }
  }
  return { kind: 'custom', raw: tone };
}

/** The `tone` a rule writes; undefined leaves the panel without one. */
export function writeTone(rule: ToneRule): PanelSpec['tone'] {
  switch (rule.kind) {
    case 'none':
      return undefined;
    case 'fixed':
      return rule.tone;
    case 'custom':
      return rule.raw as PanelSpec['tone'];
    case 'steps': {
      const stops = [...rule.stops].filter((s) => Number.isFinite(s.at)).sort((a, b) => a.at - b.at);
      if (!rule.value || !stops.length) return rule.value ? { expr: ['step', ['bind', rule.value], rule.below] } : undefined;
      return { expr: ['step', ['bind', rule.value], rule.below, ...stops.flatMap((s) => [s.at, s.tone])] };
    }
  }
}

/** A new threshold rule: good below 0.8, warning from 0.8, bad from 1 (the guide's example). */
export const newSteps = (value: string): ToneSteps => ({
  value,
  below: 'good',
  stops: [
    { at: 0.8, tone: 'warn' },
    { at: 1, tone: 'bad' },
  ],
});

/** How "Show only when" compares, in words. */
export const COMPARE = {
  '>': 'is more than',
  '>=': 'is at least',
  '<': 'is less than',
  '<=': 'is at most',
  '==': 'is',
  '!=': 'is not',
} as const;
export type Compare = keyof typeof COMPARE;
const isCompare = (v: unknown): v is Compare => typeof v === 'string' && v in COMPARE;

export type ShowRule = { kind: 'always' } | { kind: 'compare'; value: string; op: Compare; than: number } | { kind: 'custom'; raw: unknown };

/** Reads a panel's `showIf`. */
export function readShow(showIf: PanelSpec['showIf']): ShowRule {
  if (showIf === undefined) return { kind: 'always' };
  const e = isExpr(showIf) ? showIf.expr : undefined;
  if (Array.isArray(e) && e.length === 3 && isCompare(e[0]) && typeof e[2] === 'number') {
    const value = bindPath(e[1]);
    if (value !== undefined) return { kind: 'compare', value, op: e[0], than: e[2] };
  }
  return { kind: 'custom', raw: showIf };
}

/** The `showIf` a rule writes; undefined shows the panel always. */
export function writeShow(rule: ShowRule): PanelSpec['showIf'] {
  if (rule.kind === 'always') return undefined;
  if (rule.kind === 'custom') return rule.raw as PanelSpec['showIf'];
  if (!rule.value || !Number.isFinite(rule.than)) return undefined;
  return { expr: [rule.op, ['bind', rule.value], rule.than] };
}

/** Sets or clears one of a panel's own fields, so an unset rule leaves no trace in site.json. */
export function setField<K extends 'tone' | 'showIf' | 'hideWhenEmpty' | 'link'>(spec: PanelSpec, key: K, value: PanelSpec[K] | undefined): void {
  if (value === undefined || value === false || value === '') delete spec[key];
  else spec[key] = value;
}
