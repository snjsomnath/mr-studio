// The Card tab of the Format pane (docs/authoring-model.md, "The card"): what people read about a
// layer or a group. Where the item sits decides how the card is used, so the tab says so: at the
// top level it is the controller's button, in a slideshow the slide's title and caption, in a set
// or reveal the name on the visitor's switch. The same tab serves layers and groups.

import type { LayerManifest } from '@mrstudio/sdk';
import { el } from '../../controller/controls.ts';
import { LAYER_ICONS, icon } from '../icons.ts';
import { setting } from '../settings-list.ts';
import type { Card } from '../tree/model.ts';
import { infoSection } from '../info-boxes.ts';
import type { Editor } from '../editor.ts';

/** Where the item sits, which decides what its card is for. */
export type CardUse = 'button' | 'slide' | 'switch' | 'map';

/** What the Card tab edits. */
export interface CardTarget {
  /** `layer.update` or `group.update` is sent. */
  kind: 'layer' | 'group';
  id: string;
  card: Card;
  /** What shows when a field is empty: the package's own words, or the group's kind. */
  fallback: { name: string; description: string; icon?: string };
  use: CardUse;
  /** A layer's package, for How this works. */
  manifest?: LayerManifest;
}

const LEADS: Record<CardUse, string> = {
  button: 'Its button on the controller and its icon on the phones.',
  slide: 'The slide’s title, caption and source while the slideshow shows it.',
  switch: 'The name on the switch visitors see for it in its set or reveal.',
  map: 'In Base or At rest it has no button; the card names it in the editor and the guide’s phone.',
};

/** Where an item's card is used, from where it is picked. */
export function cardUse(ed: Editor, at: { in: string } | undefined): CardUse {
  if (!at || at.in === 'top') return 'button';
  if (at.in === 'base' || at.in === 'at_rest') return 'map';
  return ed.store.state.library?.groups?.[at.in]?.kind === 'slideshow' ? 'slide' : 'switch';
}

function field(label: string, input: HTMLElement): HTMLElement {
  const row = el('label', 'ed-field');
  row.append(el('span', undefined, label), input);
  return row;
}

export function cardTab(ed: Editor, target: CardTarget): HTMLElement[] {
  const { id, card, fallback, use } = target;
  const send = (patch: Partial<Record<keyof Card, unknown>>) =>
    void ed.send(target.kind === 'layer' ? 'layer.update' : 'group.update', target.kind === 'layer' ? { layer: id, patch: { card: patch } } : { group: id, card: patch });
  const text = (key: 'name' | 'description' | 'credit' | 'source' | 'notes', input: HTMLInputElement | HTMLTextAreaElement, max: number, placeholder: string) => {
    Object.assign(input, { value: card[key] ?? '', maxLength: max, placeholder });
    if (input instanceof HTMLTextAreaElement) input.rows = 3;
    else input.type = 'text';
    input.dataset.card = key;
    input.dataset.synced = card[key] ?? '';
    input.addEventListener('change', () => send({ [key]: input.value.trim() || null }));
    return input;
  };

  // The button as visitors will see it.
  const preview = el('div', 'ed-button-preview');
  preview.setAttribute('aria-hidden', 'true');
  const shownIcon = card.icon ?? fallback.icon;
  const words = el('span', 'ed-button-preview-text');
  words.append(el('strong', undefined, card.name || fallback.name), el('span', undefined, card.description ?? fallback.description));
  const previewIcon = el('span', 'ed-button-preview-icon');
  previewIcon.append(icon(shownIcon, 18));
  preview.append(previewIcon, words);

  const icons = setting('card.icon', 'format:card', el('div', 'ed-icons'));
  icons.setAttribute('role', 'radiogroup');
  icons.setAttribute('aria-label', 'Icon');
  const own = target.manifest?.icon;
  const names = own && !LAYER_ICONS.includes(own) ? [own, ...LAYER_ICONS] : LAYER_ICONS;
  for (const value of names) {
    const option = el('button', 'ed-icon-choice');
    option.type = 'button';
    option.setAttribute('role', 'radio');
    option.setAttribute('aria-checked', String(value === shownIcon));
    option.ariaLabel = option.title = value;
    option.append(icon(value));
    option.addEventListener('click', () => send({ icon: value === own ? null : value }));
    icons.append(option);
  }
  const iconRow = el('div', 'ed-field is-tall');
  iconRow.append(el('span', undefined, 'Icon'), icons);

  const section = el('section', 'ed-section fp-card');
  section.dataset.use = use;
  section.append(
    el('p', 'ed-hint', LEADS[use]),
    preview,
    field(use === 'slide' ? 'Title' : 'Name', text('name', setting('card.words', 'format:card', el('input')), 80, fallback.name)),
    field(use === 'slide' ? 'Caption' : 'Description', text('description', setting('card.words', 'format:card', el('textarea')), 200, fallback.description || 'One line about what it shows')),
    field('Credit line', text('credit', setting('card.credit', 'format:card', el('input')), 200, 'None, for example Artwork by …')),
  );
  // A slide names where what it shows comes from under its caption.
  if (use === 'slide' || card.source) section.append(field('Source', text('source', setting('card.credit', 'format:card', el('input')), 200, 'None, for example Lantmäteriet 2024')));
  section.append(iconRow, field('Notes for the guide', text('notes', setting('card.notes', 'format:card', el('textarea')), 2000, 'What the guide says about it. Only the guide’s phone shows these.')));
  const nodes: HTMLElement[] = [section];
  // How this works (#1024): what visitors read about a layer.
  if (target.kind === 'layer' && target.manifest) nodes.push(infoSection(ed, id, target.manifest));
  return nodes;
}
