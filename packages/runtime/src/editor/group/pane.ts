// The Format pane at the level picked (docs/authoring-model.md, "Selection decides the inspector"):
// a set, a reveal or a slideshow shows its own settings, its members and its card; anything inside
// a group, Base or At rest shows the settings of its place in a strip at the top. Nothing here
// shows a layer's look: that is the layer's own pane.

import type { Control } from '@mrstudio/sdk';
import { el } from '../../controller/controls.ts';
import { widget } from '../../controller/control-widgets.ts';
import { icon } from '../icons.ts';
import { setting } from '../settings-list.ts';
import type { GroupDef, Place, TableModel } from '../tree/model.ts';
import { kindWord, nameOf } from '../tree/model.ts';
import { cardTab, cardUse } from '../format/card.ts';
import { tabBar } from '../format/tabs.ts';
import type { Editor } from '../editor.ts';

export interface GroupPaneHost {
  model(): TableModel;
  name(ref: string): string;
  send(method: string, params: Record<string, unknown>): Promise<unknown>;
  /** Picks a member in the tree. */
  pick(ref: string, where: string): void;
  /** The controls of a reveal's shape (the glass or the line), from its package. */
  shapeControls(shape: 'lens' | 'line'): Control[];
}

type Choice = [value: string, label: string];

/** A select or a number field for one setting, sending a patch when changed. */
function field(id: string, label: string, value: unknown, choices: Choice[] | 'number' | 'bool', send: (value: unknown) => void, extra: { min?: number; max?: number; step?: number; hint?: string } = {}): HTMLElement {
  const row = el('label', 'ed-field');
  row.dataset.field = id;
  let input: HTMLInputElement | HTMLSelectElement;
  if (choices === 'number') {
    input = el('input');
    Object.assign(input, { type: 'number', value: value === undefined ? '' : String(value), min: String(extra.min ?? 0), max: String(extra.max ?? 999), step: String(extra.step ?? 1) });
    if (extra.hint) input.placeholder = extra.hint;
    input.addEventListener('change', () => send(input.value === '' ? null : Number(input.value)));
  } else if (choices === 'bool') {
    input = el('input');
    Object.assign(input, { type: 'checkbox', className: 'switch', checked: Boolean(value) });
    input.addEventListener('change', () => send((input as HTMLInputElement).checked ? true : null));
  } else {
    input = el('select');
    for (const [v, text] of choices) input.append(Object.assign(el('option', undefined, text), { value: v }));
    input.value = value === undefined || value === null ? choices[0]![0] : String(value);
    input.addEventListener('change', () => send(input.value));
  }
  row.append(el('span', undefined, label), input);
  return row;
}

const TRANSITIONS: Choice[] = [
  ['fade', 'Cross-fade'],
  ['dip', 'Fade through the map'],
  ['cut', 'Cut'],
];

/** The group's own settings: a slideshow's timing, a reveal's shape and which member is on top. A set has none. */
export function groupSettings(host: GroupPaneHost, id: string, group: GroupDef): HTMLElement {
  const section = setting('group.settings', 'format:group', el('section', 'ed-section'));
  section.dataset.group = id;
  const s = group.settings ?? {};
  const set = (key: string) => (value: unknown) => void host.send('group.update', { group: id, settings: { [key]: value } });
  if (group.kind === 'slideshow') {
    section.append(
      el('h3', undefined, 'Slideshow'),
      field('advance', 'Next slide', s.advance, [['tap', 'When the guide or a visitor presses Next'], ['timer', 'On a timer']], set('advance')),
      field('loop', 'Starts again after the last slide', s.loop, 'bool', set('loop')),
      field('transition', 'Slides come in with', s.transition, TRANSITIONS, set('transition')),
      field('transition_s', 'Transition, seconds', s.transition_s, 'number', set('transition_s'), { min: 0, max: 5, step: 0.1, hint: '0.6' }),
      field('then', 'After a slide’s own steps, Next', s.then, [['then-next', 'Goes to the next slide'], ['stop', 'Waits for another press']], set('then')),
    );
  } else if (group.kind === 'reveal') {
    const shape = (s.shape === 'line' ? 'line' : 'lens') as 'lens' | 'line';
    const members = group.members.map((m): Choice => [m.ref, host.name(m.ref)]);
    section.append(
      el('h3', undefined, 'Reveal'),
      field('shape', 'Shape', shape, [['lens', 'Glass: a circle that follows the mouse'], ['line', 'Line: dragged across the table']], set('shape')),
    );
    if (members.length === 2) section.append(field('top', 'On top', s.top ?? members[0]![0], members, set('top')));
    // The glass's or the line's own settings, as its package names them; where it is now is live, not saved.
    for (const control of host.shapeControls(shape).filter((c) => c.tier !== 'state')) {
      const w = widget(control, (value) => set(control.id)(value), () => {}, { exact: true });
      w.sync(s[control.id] ?? ('default' in control ? control.default : undefined));
      section.append(w.row);
    }
  } else {
    section.append(el('h3', undefined, 'Layer set'), el('p', 'ed-hint', `The first member, ${host.name(group.members[0]?.ref ?? '')}, is the main layer; the others are drawn under it. Pick one to set whether it starts on, how opaque it is and whether visitors may switch it.`));
  }
  return section;
}

/** The members in order, each a link into the tree. Order is changed in the tree (Move up, Move down, drag). */
export function membersList(host: GroupPaneHost, id: string, group: GroupDef): HTMLElement {
  const section = el('section', 'ed-section');
  const words = group.kind === 'slideshow' ? 'Slides, in order' : group.kind === 'reveal' ? 'On top, then underneath' : 'Main layer, then under it';
  section.append(el('h3', undefined, words));
  const list = el('ol', 'gp-members');
  group.members.forEach((member) => {
    const item = el('li');
    const link = el('button', 'ed-link', host.name(member.ref));
    link.type = 'button';
    link.addEventListener('click', () => host.pick(member.ref, id));
    item.append(link);
    if (member.place?.on === false) item.append(el('span', 'ed-hint', ' · off'));
    list.append(item);
  });
  section.append(list);
  return section;
}

type GroupTab = 'settings' | 'members' | 'card';
const GROUP_TABS: readonly [GroupTab, string, string][] = [
  ['settings', 'Settings', 'settings'],
  ['members', 'Members', 'layers'],
  ['card', 'Card', 'tv'],
];
let openTab: GroupTab = 'settings';

/** A set, reveal or slideshow's pane: its Settings, its Members and its Card, as tabs. */
export function groupPane(ed: Editor, host: GroupPaneHost, id: string, group: GroupDef): HTMLElement[] {
  // A set has no settings of its own: it opens on its members.
  const tab = group.kind === 'set' && openTab === 'settings' ? 'members' : openTab;
  const bar = tabBar(GROUP_TABS, tab, (next) => {
    openTab = next;
    ed.renderPane();
  });
  bar.dataset.for = 'group';
  const body = el('div', 'fp-body');
  body.dataset.tab = tab;
  if (tab === 'settings') body.append(groupSettings(host, id, group));
  else if (tab === 'members') body.append(membersList(host, id, group));
  else {
    const fallback = { name: host.name(id), description: '', icon: { set: 'layers', reveal: 'contrast', slideshow: 'play' }[group.kind] };
    body.append(...cardTab(ed, { kind: 'group', id, card: group.card ?? {}, fallback, use: cardUse(ed, ed.context.kind === 'group' ? ed.context.at : undefined) }));
  }
  return [bar, body];
}

/** The fields of one place, by the list it is in. */
function placeFields(kind: 'slideshow' | 'reveal' | 'set' | 'base' | 'at_rest', place: Place & Record<string, unknown>, sounds: boolean, send: (patch: Record<string, unknown>) => void): HTMLElement[] {
  const one = (key: string) => (value: unknown) => send({ [key]: value });
  const out: HTMLElement[] = [];
  if (kind === 'slideshow') {
    out.push(
      field('seconds', 'Stays up, seconds (on a timer)', place.seconds, 'number', one('seconds'), { min: 1, max: 600, hint: 'As the slideshow' }),
      field('transition', 'Comes in with', place.transition ?? '', [['', 'As the slideshow'], ...TRANSITIONS], (v) => one('transition')(v || null)),
    );
  }
  if (kind === 'set' || kind === 'base' || kind === 'at_rest') {
    out.push(field('on', 'Starts on', place.on !== false, 'bool', (v) => one('on')(v ? null : false)));
    out.push(field('opacity', 'Opacity, 0 to 1', place.opacity, 'number', one('opacity'), { min: 0, max: 1, step: 0.05, hint: '1' }));
  }
  if (kind === 'set') out.push(field('switchable', 'Visitors may switch it from their phones', place.switchable, 'bool', one('switchable')));
  if (sounds) out.push(field('volume', 'Volume here, 0 to 1', place.volume, 'number', one('volume'), { min: 0, max: 1, step: 0.05, hint: '1' }));
  return out;
}

/**
 * The strip of settings that belong to where something sits (docs/authoring-model.md, "Settings
 * of the place"): "In this slideshow", "In this set", "In this reveal", "In At rest". Null at the
 * top level, where the place is the controller's button.
 */
export function placeStrip(host: GroupPaneHost, at: { in: string; index: number }, sounds: boolean): HTMLElement | null {
  const model = host.model();
  let kind: 'slideshow' | 'reveal' | 'set' | 'base' | 'at_rest';
  let place: Place | undefined;
  let title: string;
  if (at.in === 'top') return topStrip(host, at);
  if (at.in === 'base' || at.in === 'at_rest') {
    kind = at.in;
    place = model[at.in][at.index]?.place;
    title = at.in === 'base' ? 'In Base' : 'In At rest';
  } else {
    const group = model.groups[at.in];
    if (!group) return null;
    kind = group.kind;
    place = group.members[at.index]?.place;
    const name = nameOf(model, { fallback: (r) => ({ name: host.name(r) }) }, at.in);
    // "In Tour (slideshow)", but not "In Slideshow (slideshow)".
    title = name.toLowerCase().includes(kindWord(group.kind).toLowerCase()) ? `In ${name}` : `In ${name} (${kindWord(group.kind).toLowerCase()})`;
  }
  const strip = setting('place.settings', 'format:place', el('section', 'ed-section gp-place'));
  strip.dataset.place = `${at.in}:${at.index}`;
  const head = el('h3');
  head.append(icon('layers', 14), el('span', undefined, title));
  strip.append(head);
  const fields = placeFields(kind, (place ?? {}) as Place & Record<string, unknown>, sounds, (patch) => void host.send('place.set', { at, patch }));
  if (!fields.length) strip.append(el('p', 'ed-hint', kind === 'reveal' ? 'Which member is on top is set on the reveal. The eye turns this one off.' : 'Nothing to set here.'));
  strip.append(...fields);
  return strip;
}

/**
 * "On the controller": the place of a top-level item is its button. Its label groups it on a
 * rail; an item without a label says its side itself; and it can be kept off the controller and
 * phones without leaving the table (#58).
 */
function topStrip(host: GroupPaneHost, at: { in: string; index: number }): HTMLElement {
  const model = host.model();
  const item = model.top[at.index];
  const strip = setting('place.top', 'format:place', el('section', 'ed-section gp-place'));
  strip.dataset.place = `top:${at.index}`;
  const head = el('h3');
  head.append(icon('tv', 14), el('span', undefined, 'On the controller'));
  strip.append(head);
  if (!item) return strip;
  const send = (patch: Record<string, unknown>) => void host.send('place.set', { at, patch });
  const label = item.labels?.[0] ?? '';
  const NEW = '\u0000new';
  const labels: Choice[] = [['', 'None'], ...model.labels.map((l): Choice => [l.name, l.name])];
  if (label && !model.labels.some((l) => l.name === label)) labels.push([label, label]);
  labels.push([NEW, 'New label…']);
  // A new label is typed in place of the list, and the list comes back once it is named.
  const fresh = el('input');
  Object.assign(fresh, { type: 'text', maxLength: 40, placeholder: 'Name it, such as Simulations', hidden: true });
  fresh.addEventListener('change', () => fresh.value.trim() && send({ labels: [fresh.value.trim()] }));
  const pick = field('labels', 'Label', label, labels, (value) => {
    if (value !== NEW) return send({ labels: value ? [value] : [] });
    fresh.hidden = false;
    fresh.focus();
  });
  strip.append(pick, fresh);
  const own = model.labels.find((l) => l.name === label);
  if (label) strip.append(el('p', 'ed-hint', own?.side ? `On the ${own.side} rail with its label. Click the label in the list to move them all.` : 'The controller shares its label’s buttons between the rails.'));
  else strip.append(field('side', 'Side', item.side ?? 'left', [['left', 'Left rail'], ['right', 'Right rail']], (value) => send({ side: value })));
  strip.append(field('shown', 'Shown to visitors', !item.hidden, 'bool', (value) => send({ hidden: value ? null : true })));
  return strip;
}
