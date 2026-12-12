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

/** The Controller pages dialog's body. */
export function pagesEditor(host: TableSettingsHost): HTMLElement {
  const { store, send } = host;
  const root = el('div', 'pe');
  let pages: Page[] = structuredClone((store.state.site.tv?.pages ?? []) as Page[]);
  let current = 0;
  let selected: string | null = null;
  let note = '';
  /** What this dialog sent and the host has not echoed yet, oldest first (#572). */
  const sent: string[] = [];

  const page = (): Page | undefined => pages[current];
  const panel = (): PanelSpec | undefined => page()?.panels.find((p) => p.id === selected);
  const save = (): void => {
    sent.push(JSON.stringify(pages));
    if (sent.length > 50) sent.shift();
    void send('site.tv', { tv: { pages: pages.length ? pages : null } });
    draw();
  };
  const say = (text: string): void => {
    note = text;
    draw();
  };

  /** A layer's or group's name as its button says it, else its id. */
  const layerName = (id: string): string => {
    const group = store.state.groups[id];
    if (group) return group.button?.name || id;
    const state = store.state.layers[id];
    const manifest = state && store.manifest(state.layer);
    return state && manifest ? layerButton(id, manifest, state).name : id;
  };
  /** What a page follows on the table (#677), in words; undefined when it takes turns. */
  const ruleText = (rule: PageFollow | undefined): string | undefined => {
    if (!rule) return undefined;
    if (rule.step === undefined) return `While ${layerName(rule.layer)} is on`;
    const slide = store.state.groups[rule.layer]?.members[rule.step - 1];
    return `${layerName(rule.layer)}, slide ${rule.step}${slide ? `: ${layerName(slide)}` : ''}`;
  };
  /** The choices for when a page comes up: each button on the controller, and each slide of a slideshow. */
  const ruleChoices = (): { value: string; label: string; rule?: PageFollow }[] => {
    const choices: { value: string; label: string; rule?: PageFollow }[] = [{ value: '', label: 'Takes turns with the other pages' }];
    for (const { ref: id } of store.state.top) {
      choices.push({ value: `layer:${id}`, label: ruleText({ layer: id })!, rule: { layer: id } });
      const group = store.state.groups[id];
      if (group?.kind !== 'slideshow') continue;
      group.members.forEach((_, index) => {
        const rule = { layer: id, step: index + 1 };
        choices.push({ value: `step:${id}:${index + 1}`, label: ruleText(rule)!, rule });
      });
    }
    return choices;
  };

  /** The page list, its title and the time each page shows. */
  const pageList = (): HTMLElement => {
    const side = el('section', 'pe-pages');
    side.append(el('h3', undefined, 'Pages'));
    const list = setting('controller.pages', 'dialog:pages', el('ol', 'pe-page-list'));
    pages.forEach((p, index) => {
      const item = el('li');
      const pick = el('button', `pe-page${index === current ? ' is-current' : ''}`, p.title || `Page ${index + 1}`);
      pick.type = 'button';
      const rule = ruleText(p.follows);
      if (rule) pick.append(el('small', 'pe-page-rule', rule));
      pick.dataset.page = p.id;
      pick.addEventListener('click', () => {
        current = index;
        selected = null;
        note = '';
        draw();
      });
      item.append(pick);
      list.append(item);
    });
    if (!pages.length) list.append(el('li', 'pe-empty', 'No pages. The controller shows the open layers’ panels by itself.'));
    const add = button('Add page', () => {
      pages.push({ id: freeId(pages, 'page'), title: `Page ${pages.length + 1}`, panels: [] });
      current = pages.length - 1;
      selected = null;
      note = '';
      save();
    });
    add.dataset.command = 'pages.add';
    side.append(list, add);
    const p = page();
    if (p) {
      const title = el('input');
      Object.assign(title, { type: 'text', value: p.title ?? '', maxLength: TEXT.title, placeholder: `Page ${current + 1}` });
      title.addEventListener('change', () => {
        p.title = title.value.trim() || undefined;
        save();
      });
      const tools = el('div', 'pe-row');
      const up = button('Move up', () => {
        [pages[current - 1], pages[current]] = [pages[current]!, pages[current - 1]!];
        current--;
        save();
      });
      up.disabled = current === 0;
      const down = button('Move down', () => {
        [pages[current + 1], pages[current]] = [pages[current]!, pages[current + 1]!];
        current++;
        save();
      });
      down.disabled = current === pages.length - 1;
      const remove = button('Remove page', () => {
        pages.splice(current, 1);
        current = Math.max(0, current - 1);
        selected = null;
        save();
      });
      remove.dataset.command = 'pages.remove';
      tools.append(up, down, remove);
      // When the page comes up (#677): with a layer or a slideshow's step, or in turn.
      const follows = setting('controller.follows', 'dialog:pages', el('select'));
      const choices = ruleChoices();
      const now = p.follows ? (p.follows.step === undefined ? `layer:${p.follows.layer}` : `step:${p.follows.layer}:${p.follows.step}`) : '';
      if (!choices.some((c) => c.value === now)) choices.push({ value: now, label: `${ruleText(p.follows)} (not on this table)`, rule: p.follows });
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
        save();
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
        save();
      });
      const artwork = field('Artwork behind', art, `Shown at most ${Math.round(artworkLimit(store.state.site.tv?.theme) * 100)} % strong with this theme, so the numbers still read over it. Add pictures in the Media tab.`);
      artwork.classList.add('pe-follows');
      side.append(field('Page title', title), comes, artwork, tools);
    }
    const rotate = setting('controller.rotate', 'dialog:pages', el('div', 'ed-number'));
    const seconds = el('input');
    Object.assign(seconds, { type: 'number', min: String(ROTATE_S.min), max: String(ROTATE_S.max), value: String(store.state.site.tv?.rotate_s ?? ROTATE_S.default) });
    seconds.addEventListener('change', () => {
      const n = Number(seconds.value);
      if (!Number.isFinite(n)) return;
      const s = Math.min(ROTATE_S.max, Math.max(ROTATE_S.min, Math.round(n)));
      void send('site.tv', { tv: { rotate_s: s === ROTATE_S.default ? null : s } });
    });
    rotate.append(seconds, el('span', undefined, 's'));
    side.append(field('Each page shows for', rotate, 'With more than one page, they take turns.'));
    return side;
  };

  /** The page's grid: its panels, the empty cells, the budget and what the rules say. */
  const grid = (): HTMLElement => {
    const middle = el('section', 'pe-middle');
    const p = page();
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
    const chosen = panel();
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
            save();
          });
        } else {
          cell.tabIndex = -1;
          cell.addEventListener('click', () => {
            selected = null;
            draw();
          });
        }
        board.append(cell);
      }
    }
    for (const spec of p.panels) {
      const size = SIZES[spec.size];
      const widget = widgets.get(spec.widget);
      const box = el('button', `pe-panel${spec.id === selected ? ' is-selected' : ''}`);
      box.type = 'button';
      box.dataset.panel = spec.id;
      if (spec.at && size) box.style.gridArea = `${spec.at.row} / ${spec.at.col} / span ${size.rows} / span ${size.cols}`;
      box.append(el('b', undefined, spec.title || widget?.name || spec.widget), el('span', undefined, widget?.name ?? spec.widget));
      box.addEventListener('click', () => {
        selected = spec.id;
        note = '';
        draw();
        root.querySelector<HTMLElement>(`.pe-panel[data-panel="${spec.id}"]`)?.focus();
      });
      box.addEventListener('keydown', (event) => {
        const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
        if (!step || spec.id !== selected) return;
        event.preventDefault();
        const to = moved(p.panels, spec, step[0]!, step[1]!);
        if (!to) return;
        spec.at = to;
        save();
        root.querySelector<HTMLElement>(`.pe-panel[data-panel="${spec.id}"]`)?.focus();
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
      const made = newPanel(pages, p, widget, widgets);
      if (typeof made === 'string') return say(made);
      p.panels.push(made);
      selected = made.id;
      note = '';
      save();
    });
    add.dataset.command = 'pages.panel';
    adder.append(pick, add);
    const problems = el('ul', 'pe-problems');
    for (const issue of validatePage(p, widgets)) problems.append(el('li', undefined, `${issue.path.split('.').slice(2).join(' › ') || 'Page'}: ${issue.message}`));
    middle.append(meter, board, adder);
    if (note) middle.append(el('p', 'pe-note', note));
    if (problems.childElementCount) middle.append(problems);
    return middle;
  };

  /** The selected panel's settings. */
  const inspector = (): HTMLElement => {
    const right = el('section', 'pe-inspector');
    const p = page();
    const spec = panel();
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
      save();
    });
    // No card (#679): the widget straight on the page, for an artistic page.
    const card = el('input');
    Object.assign(card, { type: 'checkbox', checked: spec.frame === 'none' });
    card.addEventListener('change', () => {
      if (card.checked) spec.frame = 'none';
      else delete spec.frame;
      save();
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
        save();
      });
      right.append(field('Size', size, `${SIZES[spec.size].use}. Holds ${SIZES[spec.size].reads} reads.`));
    }
    const layer = el('select');
    layer.append(new Option('None', ''));
    for (const { ref: id } of store.state.top) layer.append(new Option(layerName(id), id, false, spec.layer === id));
    layer.addEventListener('change', () => {
      spec.layer = layer.value || undefined;
      save();
    });
    right.append(field('Layer', layer, 'Its values fill what the panel shows, and the panel is up while the layer is on.'));
    // What the panel's layer offers to bind to: what it publishes, then its settings.
    const state = spec.layer ? store.state.layers[spec.layer] : undefined;
    const paths = state ? [...Object.keys(state.shared ?? {}).map((k) => `shared.${k}`), ...Object.keys(state.params ?? {}).filter((k) => k !== 'entities').map((k) => `params.${k}`)] : [];
    // A Control panel picks one of its layer's controls by name, not by a typed id (#1087).
    const manifest = state ? store.manifest(state.layer) : undefined;
    const controlChoices = [...(manifest?.controls ?? []).map((c) => ({ value: c.id, label: c.label ?? c.id })), ...(manifest?.actions ?? []).map((a) => ({ value: a.id, label: a.label ?? a.id }))];
    // Layer buttons pick from every layer and group of the table, by name.
    const tableChoices = [...new Set([...store.state.top.map((t) => t.ref), ...Object.keys(store.state.library?.layers ?? {}), ...Object.keys(store.state.library?.groups ?? {})])].map((id) => ({ value: id, label: layerName(id) }));
    if (widget)
      for (const [key, prop] of Object.entries(widget.props)) {
        if (spec.widget === 'control' && key === 'control') right.append(choiceField(spec, key, prop.label, controlChoices, spec.layer ? 'Pick the panel’s layer first' : 'Pick a layer above first', save));
        else if (spec.widget === 'buttons' && key === 'items') right.append(buttonRows(spec, tableChoices, save));
        else right.append(propField(spec, key, prop, paths, save));
      }
    // The panel's own rules (#788): colour, show only when, hide when empty, linked with the table.
    const sets = (state && store.manifest(state.layer)?.entities) ?? [];
    right.append(panelRules({ spec, widget, paths, sets, save, redraw: draw, field }));
    const nudge = el('div', 'pe-row pe-nudge');
    for (const [label, dx, dy] of [['←', -1, 0], ['↑', 0, -1], ['↓', 0, 1], ['→', 1, 0]] as const) {
      const b = button(label, () => {
        const to = moved(p.panels, spec, dx, dy);
        if (to) {
          spec.at = to;
          save();
        }
      }, 'Move the panel a cell');
      b.disabled = !moved(p.panels, spec, dx, dy);
      nudge.append(b);
    }
    const remove = button('Remove panel', () => {
      p.panels = p.panels.filter((x) => x.id !== spec.id);
      selected = null;
      save();
    });
    remove.dataset.command = 'pages.panel.remove';
    right.append(field('Move', nudge, 'Or click a highlighted cell, or use the arrow keys.'), remove);
    return right;
  };

  const draw = (): void => {
    current = Math.min(current, Math.max(0, pages.length - 1));
    root.replaceChildren(pageList(), grid(), inspector());
  };
  // Another author or the MCP server changed the pages: start from theirs.
  store.onTv((tv) => {
    if (!root.isConnected) return;
    const theirs = JSON.stringify(tv?.pages ?? []);
    // The echo of one of our own saves, maybe older than what is on screen now: not another
    // author's change, so it must not take the dialog back or redraw it under the typing.
    const ours = sent.indexOf(theirs);
    if (ours >= 0) {
      sent.splice(0, ours + 1);
      return;
    }
    if (theirs === JSON.stringify(pages)) return;
    pages = structuredClone((tv?.pages ?? []) as Page[]);
    draw();
  });
  draw();
  return root;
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
