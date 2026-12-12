// The table's own Format pane (docs/authoring-model.md, "The table row"): the top row of the
// Table tree is the table itself, and picking it shows its settings here, as four tabs. Place is
// where it is and how big (the new-table guide's own form, rule 9) with its time zone; Room is how
// it stands in the room (visitors' side, ribbons, glow); Opening is how it comes in (style, music,
// length); Sound is the table's mix. Each is the one home of its settings: the Design commands
// only pick this row at a tab, and there is no dialog for them.

import type { TableSound } from '@mrstudio/sdk';
import { el } from '../../controller/controls.ts';
import { icon } from '../icons.ts';
import { setting } from '../settings-list.ts';
import { field, group } from '../table-settings.ts';
import { WHERE, Wizard } from '../setup/wizard.ts';
import { add } from '../ribbon/file-keys.ts';
import { bringIn } from '../data/adding.ts';
import type { Editor } from '../editor.ts';
import { tabBar } from './tabs.ts';

export type TableTab = 'place' | 'room' | 'opening' | 'sound';

export const TABLE_TABS: readonly [TableTab, string, string][] = [
  ['place', 'Place', 'route'],
  ['room', 'Room', 'ribbon'],
  ['opening', 'Opening', 'sparkle'],
  ['sound', 'Sound', 'sound'],
];

/** The tab open in the table's pane, kept while other rows are picked. */
let open: TableTab = 'place';

/** The tab the table's pane opens on, or `tab` when one is asked for. */
export function tableTab(tab?: TableTab): TableTab {
  if (tab) open = tab;
  return open;
}

/**
 * The guide's Name and place step on its own (rule 9), made once, so a half-typed place survives
 * picking something else and coming back. It has its own map; the table's map stays as it is.
 */
export function placeForm(ed: Editor): Wizard {
  ed.placePanel ??= new Wizard(
    {
      store: ed.store,
      send: (method, params) => ed.send(method, params),
      add: (manifest) => add(ed, manifest),
      show: () => {},
      controller: () => {},
      present: () => ed.presentButton.click(),
      close: () => {},
      resumeAt: () => {},
      hold: (on) => ed.hold(on),
      bringIn: (target) => bringIn(ed, target),
    },
    { step: WHERE, panel: true },
  );
  return ed.placePanel;
}

/** The table's pane: its head, its four tabs and the open one's settings. */
export function tablePane(ed: Editor, tab?: TableTab): HTMLElement[] {
  const now = tableTab(tab);
  const site = ed.store.state.site;
  const head = el('header', 'ed-inspector-head');
  head.append(icon('table'), el('strong', undefined, site.name), el('span', undefined, 'Table'));
  const bar = tabBar(TABLE_TABS, now, (next) => ed.openTable(next));
  bar.dataset.for = 'table';
  const send = (patch: object) => void ed.send('site.table', patch);
  const body = el('div', 'fp-body fp-table');
  body.dataset.tab = now;
  const place = placeForm(ed);
  place.setShown(now === 'place');
  if (now === 'place') {
    // A table from a repository (#1048): its name here is the published one, everyone's.
    if (ed.autosave.status.repository) {
      body.append(el('p', 'ed-hint fp-published-name', 'This table follows a repository: the name here is everyone’s, and changing it is a change to publish. To call it something else on this computer only, use Rename on its card on Home.'));
    }
    body.append(place.element, timeSection(ed, send));
  }
  else if (now === 'room') body.append(...roomSection(ed, send));
  else if (now === 'opening') body.append(openingSection(ed, send));
  else body.append(soundSection(ed, send));
  return [head, bar, body];
}

/** Every time zone the browser knows, the table's own first if it is not among them. */
function zones(current: string | null): string[] {
  let list: string[] = [];
  try {
    list = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
  } catch {
    // An older browser: the current zone and UTC are offered.
  }
  if (!list.includes('UTC')) list = ['UTC', ...list];
  if (current && !list.includes(current)) list = [current, ...list];
  return list;
}

/** Place › Time: the place's time zone, which the sun and the clocks follow. */
function timeSection(ed: Editor, send: (patch: object) => void): HTMLElement {
  const site = ed.store.state.site;
  const section = el('section', 'ed-section');
  const zone = setting('table.timezone', 'format:table', el('select'));
  zone.ariaLabel = 'Time zone';
  for (const z of zones(site.timezone)) zone.append(Object.assign(el('option'), { value: z, textContent: z.replaceAll('_', ' ') }));
  zone.prepend(Object.assign(el('option'), { value: '', textContent: 'This computer’s time zone' }));
  zone.value = site.timezone ?? '';
  zone.addEventListener('change', () => send({ timezone: zone.value || null }));
  section.append(el('h3', undefined, 'Time'), field('Time zone', zone, 'The sun study and clocks use it. It is the place’s zone, not this computer’s.'));
  return section;
}

const SIDES = [
  ['bottom', 'Bottom'],
  ['top', 'Top'],
  ['left', 'Left'],
  ['right', 'Right'],
] as const;

/** Room: where visitors stand, the ribbons beside the model and the glow around it (#62, #78, #476). */
function roomSection(ed: Editor, send: (patch: object) => void): HTMLElement[] {
  const t = ed.store.state.site.table;
  if (!t) return [el('p', 'ed-empty', 'This table has no physical size yet. Set it under Place.')];
  const table = (patch: object) => send({ table: patch });
  const section = el('section', 'ed-section');
  const front = setting('table.front', 'format:table', el('select'));
  front.ariaLabel = 'Visitors stand at';
  for (const [value, label] of SIDES) front.append(Object.assign(el('option'), { value, textContent: `${label} edge` }));
  front.value = t.front ?? 'bottom';
  front.addEventListener('change', () => table({ front: front.value === 'bottom' ? null : front.value }));

  const ribbons = setting('table.ribbons', 'format:table', el('div', 'ed-ribbon-sides'));
  const value = (ribbon: unknown): string => (ribbon === undefined || ribbon === null ? '' : typeof ribbon === 'string' ? ribbon : String((ribbon as { cm: number }).cm));
  for (const [side, label] of SIDES) {
    const pick = el('select');
    pick.ariaLabel = `${label} ribbon`;
    for (const [v, text] of [
      ['', 'Default'],
      ['off', 'Off'],
      ['auto', 'If room'],
      ['6', '6 cm'],
      ['9', '9 cm'],
      ['12', '12 cm'],
      ['15', '15 cm'],
    ]) pick.append(Object.assign(el('option'), { value: v, textContent: text }));
    const now = value((t.ribbons as Record<string, unknown> | undefined)?.[side]);
    if (now && ![...pick.options].some((o) => o.value === now)) pick.append(Object.assign(el('option'), { value: now, textContent: `${now} cm` }));
    pick.value = now;
    pick.addEventListener('change', () => {
      const v = pick.value;
      table({ ribbons: { [side]: v === '' ? null : v === 'off' || v === 'auto' ? v : { cm: Number(v) } } });
    });
    const row = el('div', 'ed-ribbon-side');
    row.append(el('span', undefined, label), pick);
    ribbons.append(row);
  }

  const glow = setting('table.glow', 'format:table', el('div', 'ed-glow'));
  const g = t.glow;
  const on = Object.assign(el('input'), { type: 'checkbox', checked: !!g && g.on !== false });
  on.ariaLabel = 'Ambient glow';
  const strength = Object.assign(el('input'), { type: 'range', min: '0.1', max: '1', step: '0.05', value: String(g?.strength ?? 0.5) });
  strength.ariaLabel = 'Glow strength';
  const colours = el('select');
  colours.ariaLabel = 'Glow colours';
  for (const [v, text] of [
    ['edges', 'Colours along each edge'],
    ['one', 'One dominant colour'],
  ]) colours.append(Object.assign(el('option'), { value: v, textContent: text }));
  colours.value = g?.colours ?? 'edges';
  const enable = () => {
    strength.disabled = colours.disabled = !on.checked;
  };
  enable();
  on.addEventListener('change', () => {
    enable();
    table({ glow: { on: on.checked } });
  });
  strength.addEventListener('change', () => table({ glow: { strength: Number(strength.value) } }));
  colours.addEventListener('change', () => table({ glow: { colours: colours.value } }));
  glow.append(on, strength, colours);

  section.append(
    field('Visitors stand at', front, 'The side of the projected picture nearest the visitors. Ribbons go there first, because the model hides what is behind it.'),
    group('Ribbons', ribbons, 'The strips of the projected picture beside the model that show the open layer at a glance. Default puts one at the visitors’ side when there is room; If room tries this side too.'),
    group('Ambient glow', glow, 'The blank space around the model glows softly in the model’s own colours, like the lights behind some televisions. The ribbons stay on top, and a layer can turn it off or give it a colour.'),
  );
  return [section];
}

/** Opening: how the projected table comes in when it starts and after Reset, its music and its length (#697, #784, #775). */
function openingSection(ed: Editor, send: (patch: object) => void): HTMLElement {
  const { store } = ed;
  const t = store.state.site.table;
  const section = el('section', 'ed-section');
  if (!t) {
    section.append(el('p', 'ed-empty', 'This table has no physical size yet. Set it under Place.'));
    return section;
  }
  const table = (patch: object) => send({ table: patch });
  const intro = el('select');
  intro.ariaLabel = 'How the table opens';
  for (const [v, text] of [
    ['build', 'The place builds itself'],
    ['fade', 'Layers fade in one by one'],
    ['zoom', 'Zoom in from the city around it'],
  ]) intro.append(Object.assign(el('option'), { value: v, textContent: text }));
  intro.value = t.intro ?? 'build';
  intro.addEventListener('change', () => table({ intro: intro.value === 'build' ? null : intro.value }));

  const length = el('select');
  length.ariaLabel = 'Opening length';
  for (const [v, text] of [
    ['short', 'Short (about 6 seconds)'],
    ['normal', 'Normal (about 10 seconds)'],
    ['long', 'Long (about 15 seconds)'],
  ]) length.append(Object.assign(el('option'), { value: v, textContent: text }));
  length.value = t.intro_length ?? 'normal';
  length.addEventListener('change', () => table({ intro_length: length.value === 'normal' ? null : length.value }));

  // The opening's music, with a button to hear it here at the chosen length.
  const music = el('div', 'ed-music');
  const sound = el('select');
  sound.ariaLabel = 'Opening music';
  for (const [v, text] of [
    ['reveal', 'Grand reveal'],
    ['bloom', 'Bloom'],
    ['sunrise', 'Sunrise'],
    ['none', 'No music'],
  ]) sound.append(Object.assign(el('option'), { value: v, textContent: text }));
  sound.value = t.sound?.intro ?? 'reveal';
  // The host merges the mix one key at a time, and null takes a key back to its default.
  sound.addEventListener('change', () => table({ sound: { intro: sound.value === 'reveal' ? null : sound.value } }));
  const listen = el('button', 'ed-button', 'Listen');
  listen.type = 'button';
  listen.title = 'Play the opening music on this computer';
  listen.addEventListener('click', () => {
    void Promise.all([import('../../present/ui-sounds.ts'), import('../../present/opening/opening-time.ts')]).then(([{ playOpening, openingSoundOf, uiVolume }, { openingLength }]) =>
      playOpening(openingSoundOf({ sound: { intro: sound.value } }), Math.max(0.35, uiVolume(store.state.site.display as { sounds?: number } | null)), openingLength({ intro_length: length.value })),
    );
  });
  music.append(setting('table.sound.intro', 'format:table', sound), listen);

  section.append(
    field('Opening', setting('table.intro', 'format:table', intro), 'How the table comes in when it starts and after Reset on the controller. A table without streets or buildings fades in.'),
    group('Music', music, 'Played by the table’s speakers as it opens, timed to the opening, while the controller’s sound is on. Listen plays it here.'),
    field('Length', setting('table.intro_length', 'format:table', length), 'From the dark table to the place at rest; the music keeps time. Short suits a table that restarts often.'),
  );
  return section;
}

/** Sound: the table's mix (docs/authoring-model.md, "Sound"): how loud every layer plays, and At rest's sounds. */
function soundSection(ed: Editor, send: (patch: object) => void): HTMLElement {
  const t = ed.store.state.site.table;
  const section = el('section', 'ed-section');
  if (!t) {
    section.append(el('p', 'ed-empty', 'This table has no physical size yet. Set it under Place.'));
    return section;
  }
  const mix: TableSound = t.sound ?? {};
  // The host merges the mix one key at a time; null takes a key back to its default.
  const save = (patch: { [K in keyof TableSound]: TableSound[K] | null }) => send({ table: { sound: patch } });
  const percent = (value: number, label: string, onChange: (value: number) => void) => {
    const box = el('div', 'ed-number fp-percent');
    const range = Object.assign(el('input'), { type: 'range', min: '0', max: '100', step: '5', value: String(Math.round(value * 100)) });
    range.ariaLabel = label;
    const out = el('span', undefined, `${range.value} %`);
    range.addEventListener('input', () => (out.textContent = `${range.value} %`));
    range.addEventListener('change', () => onChange(Number(range.value) / 100));
    box.append(range, out);
    return box;
  };
  const volume = setting('table.sound.mix', 'format:table', percent(mix.volume ?? 1, 'Volume', (v) => save({ volume: v === 1 ? null : v })));
  const duck = setting('table.sound.mix', 'format:table', percent(mix.duck ?? 0.25, 'At rest under an open layer', (v) => save({ duck: v === 0.25 ? null : v })));
  const quiet = setting('table.sound.mix', 'format:table', Object.assign(el('input'), { type: 'checkbox', checked: mix.quiet_when_idle === true }));
  quiet.ariaLabel = 'Quiet when nobody uses the table';
  quiet.addEventListener('change', () => save({ quiet_when_idle: quiet.checked ? true : null }));
  section.append(
    group('Volume', volume, 'How loud every layer’s sound plays from the table’s speakers. Each layer’s own volume is in its Sound tab; phones stay silent.'),
    group('At rest under a layer', duck, 'How loud the sounds of At rest stay while a layer is open, so the open layer is heard over them.'),
    field('Quiet when nobody uses it', quiet, 'At rest plays silently while the table waits at home, until someone opens something.'),
    el('p', 'ed-hint', 'The opening’s music is under Opening. The clicks the buttons make are this computer’s own setting, under Present › Set up.'),
  );
  return section;
}
