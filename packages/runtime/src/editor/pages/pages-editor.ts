/**
 * Design › Controller pages… (#155): the controller's hand-made pages, made in the editor rather
 * than in site.json. A page list on the left, the page's 12 by 6 grid in the middle with what it
 * spends of the screen's budget, and the selected panel's widget, size, layer and props on the
 * right. Without pages the controller lays out the open layers' panels by itself.
 *
 * Nothing is dragged (docs/editor-ui.md, rule 7): a panel goes in the first free place, moves a
 * cell at a time with the arrow buttons or keys, or goes where a highlighted empty cell is clicked.
 * Every change is saved at once (`site.tv`), and the dashboard's own rules say what is wrong.
 */
import { artworkLimit, DATA_SLOTS, GRID, ROTATE_S, SCREEN, SIZES, TEXT, validatePage } from '@mrstudio/dashboard';
import type { PropSpec, WidgetDefinition } from '@mrstudio/dashboard';
import type { PageFollow, PanelSize, PanelSpec } from '@mrstudio/sdk';

import { el, layerButton } from '../../controller/controls.ts';
import { widgets } from '../../shared/registry.ts';
import { panelRules } from './pages-panel-rules.ts';
import { freeId, moved, newPanel, pageBudget, resized } from './pages-model.ts';
import type { Page } from './pages-model.ts';
import { setting } from '../settings-list.ts';
import { siteMedia } from '../data/media-files.ts';
import { addDrawingButton } from '../builder/drawing-add.ts';
import { mediaItems } from '../../shared/media.ts';
import type { TableSettingsHost } from '../table-settings.ts';

/** What each size is called in the editor. */
const SIZE_NAMES: Record<PanelSize, string> = {
  chip: 'Chip, 2 by 1',
  tile: 'Tile, 3 by 2',
  wide: 'Wide, 6 by 2',
  tall: 'Tall, 3 by 4',
  block: 'Block, 6 by 4',
  hero: 'Hero, 9 by 4',
  band: 'Band, 12 by 1',
  strip: 'Strip, 12 by 2',
};

/**
 * Widgets an author places by hand: `custom` belongs to a layer's own code. Control (a layer's own
 * slider, switch or button) is offered too (#1087: a page could show no buttons at all).
 */
const placeable = (): WidgetDefinition[] => widgets.list().filter((w) => w.type !== 'custom');

function field(label: string, input: HTMLElement, hint?: string): HTMLElement {
  const row = el('label', 'ed-field');
  row.append(el('span', undefined, label), input);
  if (!hint) return row;
  const wrap = el('div', 'ed-field-wrap');
  wrap.append(row, el('p', 'ed-hint', hint));
  return wrap;
}

function button(text: string, onClick: () => void, title?: string): HTMLButtonElement {
  const b = el('button', 'ed-button', text);
  b.type = 'button';
  if (title) b.title = title;
  b.addEventListener('click', onClick);
  return b;
}

/** What the pages editor's parts share: the pages as edited, and which page and panel are picked. */
interface PagesEditorState {
  host: TableSettingsHost;
  store: TableSettingsHost['store'];
  send: TableSettingsHost['send'];
  root: HTMLDivElement;
  pages: Page[];
  current: number;
  selected: string | null;
  note: string;
  sent: string[];
}

/** The Controller pages dialog's body. */
export function pagesEditor(host: TableSettingsHost): HTMLElement {
  const my = { host } as PagesEditorState;
  ({ store: my.store, send: my.send } = my.host);
  my.root = el('div', 'pe');
  my.pages = structuredClone((my.store.state.site.tv?.pages ?? []) as Page[]);
  my.current = 0;
  my.selected = null;
  my.note = '';
  /** What this dialog sent and the host has not echoed yet, oldest first (#572). */
  my.sent = [];
  // Another author or the MCP server changed the pages: start from theirs.
  my.store.onTv((tv) => {
    if (!my.root.isConnected) return;
    const theirs = JSON.stringify(tv?.pages ?? []);
    // The echo of one of our own saves, maybe older than what is on screen now: not another
    // author's change, so it must not take the dialog back or redraw it under the typing.
    const ours = my.sent.indexOf(theirs);
    if (ours >= 0) {
      my.sent.splice(0, ours + 1);
      return;
    }
    if (theirs === JSON.stringify(my.pages)) return;
    my.pages = structuredClone((tv?.pages ?? []) as Page[]);
    draw(my);
  });
  draw(my);
  return my.root;
}

function page(my: PagesEditorState): Page | undefined {
  return my.pages[my.current];
}

function panel(my: PagesEditorState): PanelSpec | undefined {
  return page(my)?.panels.find((p) => p.id === my.selected);
}

function save(my: PagesEditorState): void {
  my.sent.push(JSON.stringify(my.pages));
  if (my.sent.length > 50) my.sent.shift();
  void my.send('site.tv', { tv: { pages: my.pages.length ? my.pages : null } });
  draw(my);
}

function say(my: PagesEditorState, text: string): void {
  my.note = text;
  draw(my);
}

/** A layer's or group's name as its button says it, else its id. */
function layerName(my: PagesEditorState, id: string): string {
  const group = my.store.state.groups[id];
  if (group) return group.button?.name || id;
  const state = my.store.state.layers[id];
  const manifest = state && my.store.manifest(state.layer);
  return state && manifest ? layerButton(id, manifest, state).name : id;
}

/** What a page follows on the table (#677), in words; undefined when it takes turns. */
function ruleText(my: PagesEditorState, rule: PageFollow | undefined): string | undefined {
  if (!rule) return undefined;
  if (rule.step === undefined) return `While ${layerName(my, rule.layer)} is on`;
  const slide = my.store.state.groups[rule.layer]?.members[rule.step - 1];
  return `${layerName(my, rule.layer)}, slide ${rule.step}${slide ? `: ${layerName(my, slide)}` : ''}`;
}

/** The choices for when a page comes up: each button on the controller, and each slide of a slideshow. */
function ruleChoices(my: PagesEditorState): { value: string; label: string; rule?: PageFollow }[] {
  const choices: { value: string; label: string; rule?: PageFollow }[] = [{ value: '', label: 'Takes turns with the other pages' }];
  for (const { ref: id } of my.store.state.top) {
    choices.push({ value: `layer:${id}`, label: ruleText(my, { layer: id })!, rule: { layer: id } });
    const group = my.store.state.groups[id];
    if (group?.kind !== 'slideshow') continue;
    group.members.forEach((_, index) => {
      const rule = { layer: id, step: index + 1 };
      choices.push({ value: `step:${id}:${index + 1}`, label: ruleText(my, rule)!, rule });
    });
  }
  return choices;
}

/** The page list, its title and the time each page shows. */
function pageList(my: PagesEditorState): HTMLElement {
  const side = el('section', 'pe-pages');
  side.append(el('h3', undefined, 'Pages'));
  const list = setting('controller.pages', 'dialog:pages', el('ol', 'pe-page-list'));
  my.pages.forEach((p, index) => {
    const item = el('li');
    const pick = el('button', `pe-page${index === my.current ? ' is-current' : ''}`, p.title || `Page ${index + 1}`);
    pick.type = 'button';
    const rule = ruleText(my, p.follows);
    if (rule) pick.append(el('small', 'pe-page-rule', rule));
    pick.dataset.page = p.id;
    pick.addEventListener('click', () => {
      my.current = index;
      my.selected = null;
      my.note = '';
      draw(my);
    });
    item.append(pick);
    list.append(item);
  });
  if (!my.pages.length) list.append(el('li', 'pe-empty', 'No pages. The controller shows the open layers’ panels by itself.'));
  const add = button('Add page', () => {
    my.pages.push({ id: freeId(my.pages, 'page'), title: `Page ${my.pages.length + 1}`, panels: [] });
    my.current = my.pages.length - 1;
    my.selected = null;
    my.note = '';
    save(my);
  });
  add.dataset.command = 'pages.add';
  side.append(list, add);
  const p = page(my);
  if (p) {
    const title = el('input');
    Object.assign(title, { type: 'text', value: p.title ?? '', maxLength: TEXT.title, placeholder: `Page ${my.current + 1}` });
    title.addEventListener('change', () => {
      p.title = title.value.trim() || undefined;
      save(my);
    });
    const tools = el('div', 'pe-row');
    const up = button('Move up', () => {
      [my.pages[my.current - 1], my.pages[my.current]] = [my.pages[my.current]!, my.pages[my.current - 1]!];
      my.current--;
      save(my);
    });
    up.disabled = my.current === 0;
    const down = button('Move down', () => {
      [my.pages[my.current + 1], my.pages[my.current]] = [my.pages[my.current]!, my.pages[my.current + 1]!];
      my.current++;
      save(my);
    });
    down.disabled = my.current === my.pages.length - 1;
    const remove = button('Remove page', () => {
      my.pages.splice(my.current, 1);
      my.current = Math.max(0, my.current - 1);
      my.selected = null;
      save(my);
    });
    remove.dataset.command = 'pages.remove';
    tools.append(up, down, remove);
    // When the page comes up (#677): with a layer or a slideshow's step, or in turn.
    const follows = setting('controller.follows', 'dialog:pages', el('select'));
    const choices = ruleChoices(my);
    const now = p.follows ? (p.follows.step === undefined ? `layer:${p.follows.layer}` : `step:${p.follows.layer}:${p.follows.step}`) : '';
    if (!choices.some((c) => c.value === now)) choices.push({ value: now, label: `${ruleText(my, p.follows)} (not on this table)`, rule: p.follows });
    for (const choice of choices) {
      const option = el('option', undefined, choice.label);
      option.value = choice.value;
      option.selected = choice.value === now;
      follows.append(option);
    }
    follows.addEventListener('change', () => {
      const rule = choices.find((c) => c.value === follows.value)?.rule;
      if (rule) p.follows = { ...rule };
      else delete p.follows;
      save(my);
    });
    const comes = field('Comes up', follows, 'With a layer or a step, the page comes up when the table gets there and stays while it is there. The guide’s phone can pin any page.');
    comes.classList.add('pe-follows');
    // Artwork behind the page (#679): one of the table's pictures, held soft enough to read over.
    const art = setting('controller.artwork', 'dialog:pages', el('select'));
    const none = el('option', undefined, 'None');
    none.value = '';
    art.append(none);
    const known = p.artwork?.picture;
    void siteMedia().then((files) => {
      const pictures = files.filter((f) => /\.(png|jpe?g|webp|gif|svg)$/i.test(f));
      if (known && !pictures.includes(known)) pictures.unshift(known);
      for (const file of pictures) {
        const option = el('option', undefined, file.replace(/^data\/media\//, ''));
        option.value = file;
        option.selected = file === known;
        art.append(option);
      }
    });
    art.addEventListener('change', () => {
      if (art.value) p.artwork = { ...p.artwork, picture: art.value };
      else delete p.artwork;
      save(my);
    });
    const artwork = field('Artwork behind', art, `Shown at most ${Math.round(artworkLimit(my.store.state.site.tv?.theme) * 100)} % strong with this theme, so the numbers still read over it. Add pictures in the Media tab.`);
    artwork.classList.add('pe-follows');
    side.append(field('Page title', title), comes, artwork, tools);
  }
  const rotate = setting('controller.rotate', 'dialog:pages', el('div', 'ed-number'));
  const seconds = el('input');
  Object.assign(seconds, { type: 'number', min: String(ROTATE_S.min), max: String(ROTATE_S.max), value: String(my.store.state.site.tv?.rotate_s ?? ROTATE_S.default) });
  seconds.addEventListener('change', () => {
    const n = Number(seconds.value);
    if (!Number.isFinite(n)) return;
    const s = Math.min(ROTATE_S.max, Math.max(ROTATE_S.min, Math.round(n)));
    void my.send('site.tv', { tv: { rotate_s: s === ROTATE_S.default ? null : s } });
  });
  rotate.append(seconds, el('span', undefined, 's'));
  side.append(field('Each page shows for', rotate, 'With more than one page, they take turns.'));
  return side;
}

/** The page's grid: its panels, the empty cells, the budget and what the rules say. */
function grid(my: PagesEditorState): HTMLElement {
  const middle = el('section', 'pe-middle');
  const p = page(my);
  if (!p) {
    middle.append(el('p', 'pe-start', 'Add a page to place panels on the controller by hand: numbers, charts, keys, maps and words, each bound to what a layer publishes.'));
    return middle;
  }
  const budget = pageBudget(p, widgets);
  const meter = el('div', 'pe-budget');
  const bar = el('span', 'pe-bar');
  bar.style.setProperty('--used', String(Math.min(1, budget.reads / SCREEN.reads)));
  meter.append(el('b', undefined, `${budget.reads} of ${SCREEN.reads} reads`), bar, el('span', undefined, `${budget.panels} of ${SCREEN.panels} panels`));
  meter.classList.toggle('is-over', budget.reads > SCREEN.reads);
  const board = el('div', 'pe-grid');
  board.style.setProperty('--cols', String(GRID.columns));
  board.style.setProperty('--rows', String(GRID.rows));
  const chosen = panel(my);
  for (let row = 1; row <= GRID.rows; row++) {
    for (let col = 1; col <= GRID.columns; col++) {
      const cell = el('button', 'pe-cell');
      cell.type = 'button';
      cell.style.gridArea = `${row} / ${col}`;
      cell.dataset.cell = `${col},${row}`;
      // With a panel selected, the cells it fits at take it there.
      const to = chosen && moved(p.panels, chosen, col - (chosen.at?.col ?? col), row - (chosen.at?.row ?? row));
      if (to) {
        cell.classList.add('can-take');
        cell.title = `Put ${chosen.title || 'the panel'} here`;
        cell.addEventListener('click', () => {
          chosen.at = to;
          save(my);
        });
      } else {
        cell.tabIndex = -1;
        cell.addEventListener('click', () => {
          my.selected = null;
          draw(my);
        });
      }
      board.append(cell);
    }
  }
  for (const spec of p.panels) {
    const size = SIZES[spec.size];
    const widget = widgets.get(spec.widget);
    const box = el('button', `pe-panel${spec.id === my.selected ? ' is-selected' : ''}`);
    box.type = 'button';
    box.dataset.panel = spec.id;
    if (spec.at && size) box.style.gridArea = `${spec.at.row} / ${spec.at.col} / span ${size.rows} / span ${size.cols}`;
    box.append(el('b', undefined, spec.title || widget?.name || spec.widget), el('span', undefined, widget?.name ?? spec.widget));
    box.addEventListener('click', () => {
      my.selected = spec.id;
      my.note = '';
      draw(my);
      my.root.querySelector<HTMLElement>(`.pe-panel[data-panel="${spec.id}"]`)?.focus();
    });
    box.addEventListener('keydown', (event) => {
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
      if (!step || spec.id !== my.selected) return;
      event.preventDefault();
      const to = moved(p.panels, spec, step[0]!, step[1]!);
      if (!to) return;
      spec.at = to;
      save(my);
      my.root.querySelector<HTMLElement>(`.pe-panel[data-panel="${spec.id}"]`)?.focus();
    });
    board.append(box);
  }
  const adder = el('div', 'pe-add');
  const pick = el('select');
  pick.ariaLabel = 'Widget';
  for (const w of placeable()) pick.append(new Option(w.name, w.type));
  const add = button('Add panel', () => {
    const widget = widgets.get(pick.value);
    if (!widget) return;
    const made = newPanel(my.pages, p, widget, widgets);
    if (typeof made === 'string') return say(my, made);
    p.panels.push(made);
    my.selected = made.id;
    my.note = '';
    save(my);
  });
  add.dataset.command = 'pages.panel';
  adder.append(pick, add);
  const problems = el('ul', 'pe-problems');
  for (const issue of validatePage(p, widgets)) problems.append(el('li', undefined, `${issue.path.split('.').slice(2).join(' › ') || 'Page'}: ${issue.message}`));
  middle.append(meter, board, adder);
  if (my.note) middle.append(el('p', 'pe-note', my.note));
  if (problems.childElementCount) middle.append(problems);
  return middle;
}

/** The selected panel's settings. */
function inspector(my: PagesEditorState): HTMLElement {
  const right = el('section', 'pe-inspector');
  const p = page(my);
  const spec = panel(my);
  if (!p || !spec) {
    right.append(el('p', 'pe-start', p ? 'Select a panel to set its widget, size, layer and what it shows. Add one under the grid.' : ''));
    return right;
  }
  const widget = widgets.get(spec.widget);
  right.append(el('h3', undefined, widget?.name ?? spec.widget));
  if (widget) right.append(el('p', 'ed-hint', widget.description));
  const title = el('input');
  Object.assign(title, { type: 'text', value: spec.title ?? '', maxLength: TEXT.title });
  title.addEventListener('change', () => {
    spec.title = title.value.trim();
    save(my);
  });
  // No card (#679): the widget straight on the page, for an artistic page.
  const card = el('input');
  Object.assign(card, { type: 'checkbox', checked: spec.frame === 'none' });
  card.addEventListener('change', () => {
    if (card.checked) spec.frame = 'none';
    else delete spec.frame;
    save(my);
  });
  const bare = el('label', 'pe-bind');
  bare.title = 'No box and no title: the panel sits straight on the page, over its artwork.';
  bare.append(card, el('span', undefined, 'No card, straight on the page'));
  right.append(field('Title', title), bare);
  if (widget) {
    const size = el('select');
    for (const s of widget.sizes) {
      const option = new Option(SIZE_NAMES[s], s, false, s === spec.size);
      option.disabled = s !== spec.size && !resized(p.panels, spec, s);
      size.append(option);
    }
    size.addEventListener('change', () => {
      const to = resized(p.panels, spec, size.value as PanelSize);
      if (!to) return;
      spec.size = size.value as PanelSize;
      spec.at = to;
      save(my);
    });
    right.append(field('Size', size, `${SIZES[spec.size].use}. Holds ${SIZES[spec.size].reads} reads.`));
  }
  const layer = el('select');
  layer.append(new Option('None', ''));
  for (const { ref: id } of my.store.state.top) layer.append(new Option(layerName(my, id), id, false, spec.layer === id));
  layer.addEventListener('change', () => {
    spec.layer = layer.value || undefined;
    save(my);
  });
  right.append(field('Layer', layer, 'Its values fill what the panel shows, and the panel is up while the layer is on.'));
  // What the panel's layer offers to bind to: what it publishes, then its settings.
  const state = spec.layer ? my.store.state.layers[spec.layer] : undefined;
  const paths = state ? [...Object.keys(state.shared ?? {}).map((k) => `shared.${k}`), ...Object.keys(state.params ?? {}).filter((k) => k !== 'entities').map((k) => `params.${k}`)] : [];
  // A Control panel picks one of its layer's controls by name, not by a typed id (#1087).
  const manifest = state ? my.store.manifest(state.layer) : undefined;
  const controlChoices = [...(manifest?.controls ?? []).map((c) => ({ value: c.id, label: c.label ?? c.id })), ...(manifest?.actions ?? []).map((a) => ({ value: a.id, label: a.label ?? a.id }))];
  // Layer buttons pick from every layer and group of the table, by name.
  const tableChoices = [...new Set([...my.store.state.top.map((t) => t.ref), ...Object.keys(my.store.state.library?.layers ?? {}), ...Object.keys(my.store.state.library?.groups ?? {})])].map((id) => ({ value: id, label: layerName(my, id) }));
  if (widget)
    for (const [key, prop] of Object.entries(widget.props)) {
      if (spec.widget === 'control' && key === 'control') right.append(choiceField(spec, key, prop.label, controlChoices, spec.layer ? 'Pick the panel’s layer first' : 'Pick a layer above first', save.bind(null, my)));
      else if (spec.widget === 'buttons' && key === 'items') right.append(buttonRows(spec, tableChoices, save.bind(null, my)));
      else right.append(propField(spec, key, prop, paths, save.bind(null, my)));
    }
  // The panel's own rules (#788): colour, show only when, hide when empty, linked with the table.
  const sets = (state && my.store.manifest(state.layer)?.entities) ?? [];
  right.append(panelRules({ spec, widget, paths, sets, save: save.bind(null, my), redraw: draw.bind(null, my), field }));
  const nudge = el('div', 'pe-row pe-nudge');
  for (const [label, dx, dy] of [['←', -1, 0], ['↑', 0, -1], ['↓', 0, 1], ['→', 1, 0]] as const) {
    const b = button(label, () => {
      const to = moved(p.panels, spec, dx, dy);
      if (to) {
        spec.at = to;
        save(my);
      }
    }, 'Move the panel a cell');
    b.disabled = !moved(p.panels, spec, dx, dy);
    nudge.append(b);
  }
  const remove = button('Remove panel', () => {
    p.panels = p.panels.filter((x) => x.id !== spec.id);
    my.selected = null;
    save(my);
  });
  remove.dataset.command = 'pages.panel.remove';
  right.append(field('Move', nudge, 'Or click a highlighted cell, or use the arrow keys.'), remove);
  return right;
}

function draw(my: PagesEditorState): void {
  my.current = Math.min(my.current, Math.max(0, my.pages.length - 1));
  my.root.replaceChildren(pageList(my), grid(my), inspector(my));
}

/** One prop of a panel's widget: a fixed value, or (where the widget allows it) a value from the layer. */
function propField(spec: PanelSpec, key: string, prop: PropSpec, paths: readonly string[], save: () => void): HTMLElement {
  const props = (spec.props ??= {});
  const value = props[key];
  const bound = typeof value === 'object' && value !== null && !Array.isArray(value) && typeof (value as { bind?: unknown }).bind === 'string';
  const wrap = el('div', 'pe-prop');
  wrap.dataset.prop = key;
  const set = (next: unknown): void => {
    if (next === undefined || next === '') delete props[key];
    else props[key] = next;
    save();
  };
  let input: HTMLElement;
  if (bound) {
    const path = el('input');
    Object.assign(path, { type: 'text', value: (value as { bind: string }).bind, placeholder: 'shared.total' });
    const list = el('datalist');
    list.id = `pe-paths-${spec.id}-${key}`;
    for (const p of paths) list.append(new Option(p));
    path.setAttribute('list', list.id);
    wrap.append(list);
    path.addEventListener('change', () => set(path.value.trim() ? { bind: path.value.trim() } : undefined));
    input = path;
  } else if (prop.kind === 'boolean') {
    const box = el('input');
    Object.assign(box, { type: 'checkbox', checked: value === true });
    box.addEventListener('change', () => set(box.checked));
    input = box;
  } else if (prop.kind === 'enum' || prop.kind === 'slot') {
    const options = prop.kind === 'enum' ? prop.options : Array.from({ length: DATA_SLOTS }, (_, i) => String(i + 1));
    const pick = el('select');
    pick.append(new Option('—', ''));
    for (const o of options) pick.append(new Option(prop.kind === 'slot' ? `Colour ${o}` : o, o, false, String(value ?? '') === o));
    pick.addEventListener('change', () => set(pick.value === '' ? undefined : prop.kind === 'slot' ? Number(pick.value) : pick.value));
    input = pick;
  } else if (prop.kind === 'number') {
    const n = el('input');
    Object.assign(n, { type: 'number', value: typeof value === 'number' ? String(value) : '' });
    if (prop.min !== undefined) n.min = String(prop.min);
    if (prop.max !== undefined) n.max = String(prop.max);
    n.addEventListener('change', () => set(n.value === '' ? undefined : Number(n.value)));
    input = n;
  } else if (spec.widget === 'svg' && key === 'path') {
    // The Drawing panel's file (#763): the table's drawings, and a "+" that adds one, checked.
    const row = el('div', 'pe-drawing');
    const pick = el('select');
    const refused = el('p', 'lb-hint lb-refused');
    refused.hidden = true;
    let filling = 0;
    const fill = (chosen: string) => {
      const mine = ++filling;
      // Until the library answers, the chosen file is the one option, so the list shows it at once.
      pick.replaceChildren(new Option('Choose a drawing', ''), ...(chosen ? [new Option(chosen.replace(/^data\/media\//, ''), chosen, false, true)] : []));
      void mediaItems().then((items) => {
        if (mine !== filling) return;
        pick.replaceChildren(new Option('Choose a drawing', ''));
        const files = items.filter((i) => i.kind === 'drawing' && /^data\/media\/[^/]+\.svg$/i.test(i.path)).map((i) => i.path);
        if (chosen && !files.includes(chosen)) files.unshift(chosen);
        for (const f of files) pick.append(new Option(f.replace(/^data\/media\//, ''), f, false, f === chosen));
      });
    };
    fill(typeof value === 'string' ? value : '');
    pick.addEventListener('change', () => set(pick.value || undefined));
    const plus = addDrawingButton(false, 'Add a drawing from an SVG file', refused, (path) => {
      set(path);
      fill(path);
    });
    row.append(pick, plus);
    wrap.append(refused);
    input = row;
  } else if (prop.kind === 'text' || prop.kind === 'value' || prop.kind === 'colormap') {
    const t = el('input');
    Object.assign(t, { type: 'text', value: value === undefined || typeof value === 'object' ? '' : String(value) });
    if (prop.kind === 'text') t.maxLength = prop.max;
    t.addEventListener('change', () => {
      const v = t.value.trim();
      set(prop.kind === 'value' && v !== '' && Number.isFinite(Number(v)) ? Number(v) : v);
    });
    input = t;
  } else {
    // Lists, series, GeoJSON and colouring rules are written out as JSON.
    const area = el('textarea');
    area.rows = 4;
    area.value = value === undefined ? '' : JSON.stringify(value);
    area.addEventListener('change', () => {
      if (!area.value.trim()) return set(undefined);
      try {
        set(JSON.parse(area.value));
      } catch {
        area.setCustomValidity('This is not JSON');
        area.reportValidity();
      }
    });
    input = area;
  }
  wrap.append(field(prop.label + (prop.required ? '' : ' (optional)'), input));
  if (prop.bindable || prop.kind === 'list') {
    const from = el('label', 'pe-bind');
    const box = el('input');
    Object.assign(box, { type: 'checkbox', checked: bound });
    box.addEventListener('change', () => set(box.checked ? { bind: paths[0] ?? 'shared.' } : undefined));
    from.append(box, el('span', undefined, 'From the layer'));
    wrap.append(from);
  }
  return wrap;
}

/** A prop chosen from a list by name (#1087): a Control panel's control. */
function choiceField(spec: PanelSpec, key: string, label: string, choices: { value: string; label: string }[], none: string, save: () => void): HTMLElement {
  const props = (spec.props ??= {});
  const wrap = el('div', 'pe-prop');
  wrap.dataset.prop = key;
  const pick = el('select');
  pick.append(new Option(choices.length ? 'Choose…' : none, ''));
  for (const c of choices) pick.append(new Option(c.label, c.value, false, props[key] === c.value));
  pick.addEventListener('change', () => {
    if (pick.value) props[key] = pick.value;
    else delete props[key];
    save();
  });
  wrap.append(field(label, pick));
  return wrap;
}

/** Layer buttons' rows (#1087): up to four, each a layer or group of the table and its words. */
function buttonRows(spec: PanelSpec, choices: { value: string; label: string }[], save: () => void): HTMLElement {
  const props = (spec.props ??= {});
  const items = (Array.isArray(props.items) ? props.items : []) as { layer?: string; label?: string }[];
  const wrap = el('div', 'pe-prop pe-buttons');
  wrap.dataset.prop = 'items';
  wrap.append(el('span', 'pe-buttons-head', 'Buttons: each opens a layer or group on the table'));
  const put = () => {
    props.items = items.filter((i) => i.layer);
    save();
  };
  // A new panel's example rows name no layer yet: each starts on one of the table's, to change.
  if (items.some((i) => !i.layer) && choices.length) {
    items.forEach((item, i) => (item.layer ||= choices[i % choices.length]!.value));
    queueMicrotask(put);
  }
  items.forEach((item, index) => {
    const row = el('div', 'pe-row pe-button-row');
    const pick = el('select');
    pick.ariaLabel = `Button ${index + 1}: layer or group`;
    pick.append(new Option('Choose a layer…', ''));
    for (const c of choices) pick.append(new Option(c.label, c.value, false, item.layer === c.value));
    pick.addEventListener('change', () => {
      item.layer = pick.value || undefined;
      put();
    });
    const words = el('input');
    Object.assign(words, { type: 'text', value: item.label ?? '', placeholder: 'Its name', maxLength: 20 });
    words.ariaLabel = `Button ${index + 1}: words`;
    words.addEventListener('change', () => {
      item.label = words.value.trim() || undefined;
      put();
    });
    const remove = el('button', 'ed-button', '×');
    remove.type = 'button';
    remove.title = 'Remove this button';
    remove.addEventListener('click', () => {
      items.splice(index, 1);
      put();
    });
    row.append(pick, words, remove);
    wrap.append(row);
  });
  if (items.length < 4) {
    const add = el('button', 'ed-button', 'Add a button');
    add.type = 'button';
    add.dataset.command = 'pages.button.add';
    add.addEventListener('click', () => {
      // A new row is kept on screen until its layer is chosen.
      items.push({ layer: choices[0]?.value });
      put();
    });
    wrap.append(add);
  }
  return wrap;
}
