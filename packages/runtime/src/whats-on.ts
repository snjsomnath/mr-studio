/**
 * What's on (#832): a list of the things on at the play head, for any layer that publishes
 * `whats_on` (a custom layer whose Time motion reads a start and an end). Phones and the
 * controller show it under the layer's controls. It follows the shared time, so when the guide
 * scrubs the controller, every phone's list moves with it. Filters by kind and Free stay on
 * this screen. A tap opens the details: time, place, kind, link and the source's credit. Never
 * photos.
 */
import type { WhatsOn, WhatsOnItem } from '@mrstudio/sdk';
import { el } from './controls.ts';
import { t } from './i18n.ts';

export interface WhatsOnSection {
  element: HTMLElement;
  sync(shared: Record<string, unknown> | undefined): void;
}

/** "410 m off the table" for an event shown at the table's edge (#834). */
function away(item: WhatsOnItem): string | null {
  if (item.away_m === null || item.away_m === undefined) return null;
  const d = item.away_m >= 1000 ? `${(item.away_m / 1000).toFixed(1)} km` : `${Math.round(item.away_m / 10) * 10} m`;
  return t('{d} off the table', { d });
}

export function whatsOnSection(): WhatsOnSection {
  const element = el('section', 'whats-on');
  element.hidden = true;
  const head = el('div', 'whats-on-head');
  const title = el('h3', undefined, t('What’s on'));
  const count = el('span', 'whats-on-count');
  head.append(title, count);
  const filters = el('div', 'whats-on-filters');
  filters.setAttribute('role', 'group');
  filters.setAttribute('aria-label', t('Show'));
  const list = el('ul', 'whats-on-list');
  const empty = el('p', 'whats-on-empty', t('Nothing on at this time.'));
  element.append(head, filters, list, empty);

  let group: string | null = null;
  let freeOnly = false;
  let open: string | null = null;
  let last: WhatsOn | null = null;
  let credit = '';
  let filterKey = '';
  let listKey = '';

  const chip = (label: string, on: boolean, act: () => void, colour?: string | null) => {
    const b = el('button', 'whats-on-chip');
    b.type = 'button';
    b.setAttribute('aria-pressed', String(on));
    if (colour) {
      const dot = el('i');
      dot.style.background = colour;
      b.append(dot);
    }
    b.append(label);
    b.addEventListener('click', () => {
      act();
      draw();
    });
    return b;
  };

  const details = (item: WhatsOnItem): HTMLElement => {
    const box = el('dl', 'whats-on-details');
    const add = (term: string, value: string | HTMLElement | null) => {
      if (!value) return;
      const dd = el('dd');
      dd.append(value);
      box.append(el('dt', undefined, term), dd);
    };
    add(t('When'), item.when);
    add(t('Where'), [item.place, away(item)].filter(Boolean).join(', ') || null);
    add(t('Kind'), item.group);
    if (item.free) add(t('Price'), t('Free'));
    if (item.link && /^https?:\/\//i.test(item.link)) {
      const a = el('a', undefined, t('Read more'));
      Object.assign(a, { href: item.link, target: '_blank', rel: 'noopener noreferrer' });
      add(t('More'), a);
    }
    if (credit) box.append(el('p', 'whats-on-credit', credit));
    return box;
  };

  const draw = () => {
    const on = last;
    element.hidden = !on;
    if (!on) return;
    const words = on.total === 1 ? t('{time} · 1 on', { time: on.label }) : t('{time} · {n} on', { time: on.label, n: String(on.total) });
    if (count.textContent !== words) count.textContent = words;
    // The chips change only when the kinds do, so a tap is never lost to a redraw.
    const key = JSON.stringify([on.groups.map((g) => g.name), group, freeOnly, on.items.some((i) => i.free)]);
    if (key !== filterKey) {
      filterKey = key;
      if (group && !on.groups.some((g) => g.name === group) && !on.items.some((i) => i.group === group)) group = null;
      filters.replaceChildren(
        chip(t('All'), group === null, () => (group = null)),
        ...on.groups.map((g) => chip(`${g.name} ${g.count}`, group === g.name, () => (group = group === g.name ? null : g.name), g.colour)),
        ...(on.items.some((i) => i.free) ? [chip(t('Free'), freeOnly, () => (freeOnly = !freeOnly))] : []),
      );
    }
    const shown = on.items.filter((i) => (group === null || i.group === group) && (!freeOnly || i.free));
    // The list is built again only when what it lists changes, not each time the clock moves (#919).
    const listed = JSON.stringify([open, shown.map((i) => [i.id, i.state, i.colour])]);
    if (listed === listKey) return;
    listKey = listed;
    empty.hidden = shown.length > 0;
    list.replaceChildren(
      ...shown.map((item) => {
        const row = el('li', `whats-on-item is-${item.state}`);
        const button = el('button', 'whats-on-row');
        button.type = 'button';
        button.setAttribute('aria-expanded', String(open === item.id));
        const dot = el('i', 'whats-on-dot');
        if (item.colour) dot.style.background = item.colour;
        const text = el('span', 'whats-on-text');
        text.append(el('strong', undefined, item.title || t('Untitled')), el('small', undefined, [item.when, item.place, away(item)].filter(Boolean).join(' · ')));
        button.append(dot, text);
        if (item.state === 'coming') button.append(el('span', 'whats-on-soon', t('Soon')));
        else if (item.free) button.append(el('span', 'whats-on-free', t('Free')));
        button.addEventListener('click', () => {
          open = open === item.id ? null : item.id;
          draw();
        });
        row.append(button);
        if (open === item.id) row.append(details(item));
        return row;
      }),
    );
  };

  return {
    element,
    sync(shared) {
      const on = shared?.whats_on as WhatsOn | null | undefined;
      const source = typeof shared?.source === 'string' ? shared.source : '';
      if (on === last && source === credit) return;
      last = on && typeof on === 'object' && Array.isArray(on.items) ? on : null;
      credit = source;
      draw();
    },
  };
}
