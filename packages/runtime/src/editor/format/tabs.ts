// The tabs across the top of the Format pane: one row of words with icons, the open one marked,
// the same look for a layer, a group, data and an analysis. Arrow keys move between them.

import { el } from '../../controller/controls.ts';
import { icon } from '../icons.ts';

export function tabBar<T extends string>(tabs: readonly (readonly [T, string, string])[], open: T, pick: (tab: T) => void, count?: (tab: T) => number | undefined, off?: (tab: T) => string | undefined): HTMLElement {
  const bar = el('div', 'fp-tabs');
  bar.setAttribute('role', 'tablist');
  const buttons = tabs.map(([tab, label, iconName]) => {
    const b = el('button', 'fp-tab');
    b.type = 'button';
    b.dataset.tab = tab;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(tab === open));
    b.tabIndex = tab === open ? 0 : -1;
    b.append(icon(iconName, 14), el('span', undefined, label));
    const n = count?.(tab);
    if (n) b.append(el('span', 'fp-tab-count', String(n)));
    b.title = n ? `${label}: ${n} setting${n === 1 ? '' : 's'}` : label;
    // A tab with nothing to do for this item is greyed, with the reason as its tooltip.
    const why = off?.(tab);
    if (why) {
      b.disabled = true;
      b.title = why;
    }
    b.addEventListener('click', () => tab !== open && pick(tab));
    return b;
  });
  bar.addEventListener('keydown', (event) => {
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0 || (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft')) return;
    event.preventDefault();
    const next = buttons[(at + (event.key === 'ArrowRight' ? 1 : buttons.length - 1)) % buttons.length]!;
    next.focus();
    next.click();
  });
  bar.append(...buttons);
  return bar;
}
