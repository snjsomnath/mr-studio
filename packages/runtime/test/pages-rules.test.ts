import assert from 'node:assert/strict';
import { test } from 'node:test';

import { coreWidgets, validatePage } from '@mrstudio/dashboard';
import type { ExpressionValue, PanelSpec } from '@mrstudio/sdk';

const x = (expr: unknown[]): ExpressionValue => ({ expr: expr as unknown as ExpressionValue['expr'] });

import { readShow, readTone, setField, writeShow, writeTone } from '../src/editor/pages/pages-rules.ts';

test('a colour by rule reads back as steps and writes the step expression (#788)', () => {
  const tone = x(['step', ['bind', 'shared.load'], 'good', 0.8, 'warn', 1, 'bad']);
  const rule = readTone(tone);
  assert.deepEqual(rule, { kind: 'steps', value: 'shared.load', below: 'good', stops: [{ at: 0.8, tone: 'warn' }, { at: 1, tone: 'bad' }] });
  assert.deepEqual(writeTone(rule), tone);
  // Steps typed out of order are written lowest first, as `step` needs.
  assert.deepEqual(writeTone({ kind: 'steps', value: 'shared.load', below: 'good', stops: [{ at: 1, tone: 'bad' }, { at: 0.5, tone: 'warn' }] }), x(['step', ['bind', 'shared.load'], 'good', 0.5, 'warn', 1, 'bad']));
  assert.deepEqual(readTone('warn'), { kind: 'fixed', tone: 'warn' });
  assert.equal(writeTone({ kind: 'fixed', tone: 'warn' }), 'warn');
  assert.deepEqual(readTone(undefined), { kind: 'none' });
  assert.equal(writeTone({ kind: 'none' }), undefined);
});

test('a rule the fields cannot show is kept as it is (#788)', () => {
  const tone = x(['case', ['>', ['bind', 'shared.kw'], 0], 'good', 'muted']);
  assert.deepEqual(readTone(tone), { kind: 'custom', raw: tone });
  assert.equal(writeTone(readTone(tone)), tone);
  const show = x(['all', ['>', ['bind', 'shared.kw'], 0], ['bind', 'params.on']]);
  assert.equal(writeShow(readShow(show)), show);
});

test('show only when reads and writes a comparison (#788)', () => {
  const show = x(['>', ['bind', 'shared.export_kw'], 0]);
  assert.deepEqual(readShow(show), { kind: 'compare', value: 'shared.export_kw', op: '>', than: 0 });
  assert.deepEqual(writeShow({ kind: 'compare', value: 'shared.export_kw', op: '>', than: 0 }), show);
  assert.equal(writeShow({ kind: 'always' }), undefined);
  assert.equal(writeShow({ kind: 'compare', value: '', op: '>', than: 0 }), undefined, 'no value, no rule');
});

test('what the dialog writes passes the dashboard rules (#788)', () => {
  const spec: PanelSpec = { id: 'a', widget: 'bars', size: 'wide', title: 'Load', at: { col: 1, row: 1 }, props: { items: [{ label: 'A', value: 1 }] } };
  setField(spec, 'tone', writeTone({ kind: 'steps', value: 'shared.load', below: 'good', stops: [{ at: 0.8, tone: 'warn' }] }));
  setField(spec, 'showIf', writeShow({ kind: 'compare', value: 'shared.load', op: '>=', than: 0.1 }));
  setField(spec, 'hideWhenEmpty', true);
  setField(spec, 'link', 'buildings');
  assert.deepEqual(validatePage({ id: 'p', panels: [spec] }, coreWidgets()), []);
  setField(spec, 'hideWhenEmpty', false);
  setField(spec, 'link', undefined);
  setField(spec, 'tone', undefined);
  assert.ok(!('hideWhenEmpty' in spec) && !('link' in spec) && !('tone' in spec), 'an unset rule leaves no trace');
});
