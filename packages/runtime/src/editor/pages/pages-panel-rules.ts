/**
 * The selected panel's own rules in Design › Controller pages… (#788), under its props: Colour
 * (none, a theme tone, or by rule), Show only when, Hide when empty and Linked with the table.
 * These sit on the panel, not in the widget's props, so `propField` never made fields for them.
 * The data model is pages-rules.ts; this file only draws it.
 */
import { PANEL_TONES } from '@mrstudio/dashboard';
import type { WidgetDefinition } from '@mrstudio/dashboard';
import type { EntitySet, PanelSpec } from '@mrstudio/sdk';

import { el } from '../../controller/controls.ts';
import { COMPARE, newSteps, readShow, readTone, setField, TONE_NAMES, writeShow, writeTone } from './pages-rules.ts';
import type { Compare, ShowRule, Tone, ToneRule } from './pages-rules.ts';
import { setting } from '../settings-list.ts';

/** A rule chosen but not saved yet, because the panel's layer offers no value to follow. */
const pending = new WeakMap<PanelSpec, { tone?: ToneRule; show?: ShowRule }>();

interface Needs {
  spec: PanelSpec;
  widget: WidgetDefinition | undefined;
  /** What the panel's layer offers: `shared.*` and `params.*`. */
  paths: readonly string[];
  /** The panel's layer's entity sets. */
  sets: readonly EntitySet[];
  save: () => void;
  /** Redraws the inspector without saving, when only the fields shown change. */
  redraw: () => void;
  field: (label: string, input: HTMLElement, hint?: string) => HTMLElement;
}

function toneSelect(now: Tone, onPick: (tone: Tone) => void, label: string): HTMLSelectElement {
  const pick = el('select');
  pick.ariaLabel = label;
  for (const t of PANEL_TONES) pick.append(new Option(TONE_NAMES[t], t, false, t === now));
  pick.addEventListener('change', () => onPick(pick.value as Tone));
  return pick;
}

function valueInput(id: string, now: string, paths: readonly string[], onChange: (path: string) => void): HTMLElement {
  const wrap = el('span', 'pe-rule-value');
  const input = el('input');
  Object.assign(input, { type: 'text', value: now, placeholder: 'shared.total' });
  input.ariaLabel = 'Value';
  const list = el('datalist');
  list.id = id;
  for (const p of paths) list.append(new Option(p));
  input.setAttribute('list', list.id);
  input.addEventListener('change', () => onChange(input.value.trim()));
  wrap.append(input, list);
  return wrap;
}

function numberInput(now: number, label: string, onChange: (n: number) => void): HTMLInputElement {
  const n = el('input');
  Object.assign(n, { type: 'number', step: 'any', value: String(now) });
  n.ariaLabel = label;
  n.addEventListener('change', () => {
    const v = Number(n.value);
    if (n.value !== '' && Number.isFinite(v)) onChange(v);
  });
  return n;
}

/** A rule the fields can't show (written by Claude or by hand): kept, and edited as JSON. */
function customRule(raw: unknown, onChange: (next: unknown) => void): HTMLTextAreaElement {
  const area = el('textarea');
  area.rows = 3;
  area.value = JSON.stringify(raw);
  area.addEventListener('change', () => {
    if (!area.value.trim()) return onChange(undefined);
    try {
      onChange(JSON.parse(area.value));
    } catch {
      area.setCustomValidity('This is not JSON');
      area.reportValidity();
    }
  });
  return area;
}

function colour(n: Needs): HTMLElement {
  const { spec, paths, save, redraw } = n;
  let rule: ToneRule = spec.tone === undefined ? (pending.get(spec)?.tone ?? { kind: 'none' }) : readTone(spec.tone);
  const commit = (next: ToneRule): void => {
    rule = next;
    pending.set(spec, { ...pending.get(spec), tone: undefined });
    setField(spec, 'tone', writeTone(rule));
    save();
  };
  const wrap = el('div', 'pe-prop pe-rules');
  wrap.dataset.rule = 'tone';
  const kind = setting('controller.panel.tone', 'dialog:pages', el('select'));
  kind.append(new Option('None', 'none', false, rule.kind === 'none'));
  for (const t of PANEL_TONES) kind.append(new Option(TONE_NAMES[t], `tone:${t}`, false, rule.kind === 'fixed' && rule.tone === t));
  kind.append(new Option('By rule', 'steps', false, rule.kind === 'steps'));
  if (rule.kind === 'custom') kind.append(new Option('Written rule (JSON)', 'custom', false, true));
  kind.addEventListener('change', () => {
    if (kind.value === 'none') commit({ kind: 'none' });
    else if (kind.value === 'steps') {
      // A new rule needs a value to follow; it is saved once there is one.
      const value = paths.find((p) => p.startsWith('shared.')) ?? paths[0] ?? '';
      rule = { kind: 'steps', ...newSteps(value) };
      if (value) return commit(rule);
      pending.set(spec, { ...pending.get(spec), tone: rule });
      redraw();
    } else if (kind.value.startsWith('tone:')) commit({ kind: 'fixed', tone: kind.value.slice(5) as Tone });
  });
  wrap.append(n.field('Colour', kind, 'A colour from the controller’s theme. By rule changes it with a value, such as green, amber, red.'));
  if (rule.kind === 'steps') {
    const r = rule;
    const box = el('div', 'pe-steps');
    const head = el('div', 'pe-rule-row pe-rule-head');
    head.append(
      el('span', undefined, 'Value'),
      valueInput(`pe-tone-${spec.id}`, r.value, paths, (value) => commit({ ...r, value })),
    );
    const first = el('div', 'pe-rule-row pe-rule-head');
    first.append(el('span', undefined, r.stops.length ? 'Below' : 'Always'), toneSelect(r.below, (below) => commit({ ...r, below }), 'Colour below the first step'));
    box.append(head, first);
    r.stops.forEach((stop, index) => {
      const row = el('div', 'pe-rule-row');
      row.dataset.step = String(index);
      const stops = (next: { at: number; tone: Tone }): ToneRule => ({ ...r, stops: r.stops.map((s, i) => (i === index ? next : s)) });
      const remove = el('button', 'ed-button pe-rule-remove', '×');
      remove.type = 'button';
      remove.title = 'Remove this step';
      remove.addEventListener('click', () => commit({ ...r, stops: r.stops.filter((_, i) => i !== index) }));
      row.append(
        el('span', undefined, 'From'),
        numberInput(stop.at, `Step ${index + 1}`, (at) => commit(stops({ ...stop, at }))),
        toneSelect(stop.tone, (tone) => commit(stops({ ...stop, tone })), `Colour from step ${index + 1}`),
        remove,
      );
      box.append(row);
    });
    const add = el('button', 'ed-button', 'Add step');
    add.type = 'button';
    add.dataset.command = 'pages.tone.step';
    add.addEventListener('click', () => {
      const last = r.stops.at(-1)?.at ?? 0;
      commit({ ...r, stops: [...r.stops, { at: last + 1, tone: 'bad' }] });
    });
    box.append(add);
    if (!r.value) box.append(el('p', 'ed-hint', 'Choose the value the colour follows. The panel’s layer lists what it publishes.'));
    wrap.append(box);
  } else if (rule.kind === 'custom') {
    wrap.append(customRule(rule.raw, (raw) => commit(raw === undefined ? { kind: 'none' } : { kind: 'custom', raw })));
  }
  return wrap;
}

function shownWhen(n: Needs): HTMLElement {
  const { spec, paths, save, redraw } = n;
  let rule: ShowRule = spec.showIf === undefined ? (pending.get(spec)?.show ?? { kind: 'always' }) : readShow(spec.showIf);
  const commit = (next: ShowRule): void => {
    rule = next;
    pending.set(spec, { ...pending.get(spec), show: undefined });
    setField(spec, 'showIf', writeShow(rule));
    save();
  };
  const wrap = el('div', 'pe-prop pe-rules');
  wrap.dataset.rule = 'showIf';
  const kind = setting('controller.panel.show', 'dialog:pages', el('select'));
  kind.append(new Option('Always', 'always', false, rule.kind === 'always'));
  kind.append(new Option('While a value…', 'compare', false, rule.kind === 'compare'));
  if (rule.kind === 'custom') kind.append(new Option('Written rule (JSON)', 'custom', false, true));
  kind.addEventListener('change', () => {
    if (kind.value === 'always') commit({ kind: 'always' });
    else if (kind.value === 'compare') {
      const value = paths.find((p) => p.startsWith('shared.')) ?? paths[0] ?? '';
      rule = { kind: 'compare', value, op: '>', than: 0 };
      if (value) return commit(rule);
      pending.set(spec, { ...pending.get(spec), show: rule });
      redraw();
    }
  });
  wrap.append(n.field('Show only when', kind, 'While the rule is false the panel is held back, and keeps its place.'));
  if (rule.kind === 'compare') {
    const r = rule;
    const row = el('div', 'pe-show');
    const op = el('select');
    op.ariaLabel = 'Compare';
    for (const [k, words] of Object.entries(COMPARE)) op.append(new Option(words, k, false, k === r.op));
    op.addEventListener('change', () => commit({ ...r, op: op.value as Compare }));
    row.append(valueInput(`pe-show-${spec.id}`, r.value, paths, (value) => commit({ ...r, value })), op, numberInput(r.than, 'Than', (than) => commit({ ...r, than })));
    wrap.append(row);
  } else if (rule.kind === 'custom') {
    wrap.append(customRule(rule.raw, (raw) => commit(raw === undefined ? { kind: 'always' } : { kind: 'custom', raw })));
  }
  return wrap;
}

function hideWhenEmpty(n: Needs): HTMLElement {
  const { spec, save } = n;
  const box = setting('controller.panel.empty', 'dialog:pages', el('input'));
  Object.assign(box, { type: 'checkbox', checked: spec.hideWhenEmpty === true });
  box.addEventListener('change', () => {
    setField(spec, 'hideWhenEmpty', box.checked);
    save();
  });
  const row = el('label', 'pe-bind');
  row.dataset.rule = 'hideWhenEmpty';
  row.title = 'While its main value is empty, missing or zero, the panel is left out and the others close the gap.';
  row.append(box, el('span', undefined, 'Hide when empty'));
  return row;
}

function linked(n: Needs): HTMLElement | undefined {
  const { spec, widget, sets, save } = n;
  // Only widgets that list things link, and only when the layer has sets (or one is set already).
  if (!widget?.links || (!sets.length && !spec.link)) return undefined;
  const pick = setting('controller.panel.link', 'dialog:pages', el('select'));
  pick.append(new Option('Not linked', '', false, !spec.link));
  for (const s of sets) pick.append(new Option(s.name ? `${s.name}s (${s.id})` : s.id, s.id, false, s.id === spec.link));
  if (spec.link && !sets.some((s) => s.id === spec.link)) pick.append(new Option(`${spec.link} (not in this layer)`, spec.link, false, true));
  pick.addEventListener('change', () => {
    setField(spec, 'link', pick.value || undefined);
    save();
  });
  const wrap = el('div', 'pe-prop pe-rules');
  wrap.dataset.rule = 'link';
  wrap.append(n.field('Linked with the table', pick, 'Tapping a bar or row picks that one on the table, and a pick on the table lights it up here.'));
  return wrap;
}

/** The panel's rules, in the order the guide gives them. */
export function panelRules(n: Needs): HTMLElement {
  const section = el('div', 'pe-rule-group');
  section.append(el('h4', undefined, 'Rules'), colour(n), shownWhen(n), hideWhenEmpty(n));
  const link = linked(n);
  if (link) section.append(link);
  return section;
}
