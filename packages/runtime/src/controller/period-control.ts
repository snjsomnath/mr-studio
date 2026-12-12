// A period on the controller and the phones (#678): ‹ March 2024 ›. The steps stop at `min` and
// `max`; the host keeps the value a real period of its unit, so every surface shows the same.

import { clampPeriod, isPeriod, periodLabel, stepPeriod } from '@mrstudio/sdk';
import type { PeriodControl } from '@mrstudio/sdk';

import { el } from './controls.ts';
import { language, t } from '../shared/i18n.ts';

/** Fills a control's row with the period stepper and returns how it follows the host's value. */
export function periodWidget(row: HTMLElement, id: string, control: PeriodControl, send: (value: unknown) => void): (value: unknown) => void {
  const { unit, min, max } = control;
  let now = control.default;
  const shown = el('output', 'control-period-value');
  shown.id = id;
  const stepper = (by: number, glyph: string, words: string) => {
    const button = el('button', 'control-period-step', glyph);
    button.type = 'button';
    button.setAttribute('aria-label', words);
    button.addEventListener('click', () => {
      const next = clampPeriod(stepPeriod(now, unit, by), min, max);
      if (next === now) return;
      now = next;
      show();
      send(next);
    });
    return button;
  };
  const back = stepper(-1, '‹', t('Earlier'));
  const on = stepper(1, '›', t('Later'));
  const show = () => {
    shown.textContent = periodLabel(now, unit, language() === 'sv' ? 'sv-SE' : 'en-GB');
    back.disabled = min !== undefined && now <= min;
    on.disabled = max !== undefined && now >= max;
  };
  show();
  const line = el('div', 'control-period');
  line.append(back, shown, on);
  row.append(el('div', 'control-label', control.label), line);
  return (value) => {
    if (!isPeriod(value, unit) || value === now) return;
    now = value;
    show();
  };
}
