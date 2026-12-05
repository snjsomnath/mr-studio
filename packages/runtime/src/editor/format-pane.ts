// The editor's Format pane (#540, part 3; #1029): the right-hand inspector of what is picked in the
// Table tree. A layer shows its card, its settings generated from the manifest and its trouble; a
// set, reveal or slideshow shows its own level (group/pane.ts); anything inside a group, Base or
// At rest shows the settings of its place at the top.
import { isVisible } from '@mrstudio/sdk';
import type { Control, LayerManifest, LayerState } from '@mrstudio/sdk';
import { clock, defaultSideOf, el, isAmbient, isAtRest, layerButton, visibleControls, widget } from '../controls.ts';
import type { Widget } from '../controls.ts';
import { builderSection } from './builder.ts';
import { LAYER_ICONS, icon } from './icons.ts';
import { setting } from './settings-list.ts';
import { AT_REST } from './wizard.ts';
import type { Editor } from './editor.ts';
import { renderCanvas } from './canvas.ts';
import { button, openHelp, troubleText } from './editor.ts';
import { groupCard, groupSettings, membersList, placeStrip } from './group/pane.ts';
import type { GroupPaneHost } from './group/pane.ts';
import { tableModel, placeWords } from './left-panel.ts';
import { kindWord } from './tree/model.ts';
import { infoSection } from './info-boxes.ts';

/**
 * How a layer is offered on the controller: its name, a line of description, an icon
 * and the side its button sits on. Empty fields fall back to the layer package's own.
 */
export function buttonSection(ed: Editor, id: string, manifest: LayerManifest): HTMLElement {
  const section = el('section', 'ed-section');
  // The card's words go to the layer; its side and label belong to its place on the controller.
  const set = (button: Record<string, unknown>) => {
    const { side, group, ...card } = button;
    if (Object.keys(card).length) void ed.send('layer.update', { layer: id, patch: { card } });
    const at = topPlace(ed, id);
    if (at && 'side' in button) void ed.send('place.set', { at, patch: { side } });
    if (at && 'group' in button) void ed.send('place.set', { at, patch: { labels: group ? [group] : [] } });
  };
  const field = (label: string, input: HTMLElement) => {
    const row = el('label', 'ed-field');
    row.append(el('span', undefined, label), input);
    return row;
  };

  const name = setting('button.words', 'format:button', el('input'));
  Object.assign(name, { type: 'text', maxLength: 40, placeholder: manifest.name });
  name.addEventListener('change', () => set({ name: name.value.trim() || null }));
  const description = setting('button.words', 'format:button', el('textarea'));
  Object.assign(description, { rows: 3, maxLength: 200, placeholder: manifest.description ?? 'One line about what this layer shows' });
  description.addEventListener('change', () => set({ description: description.value.trim() || null }));

  // The group of buttons it sits in on its rail. The groups already in use are offered.
  // Its label on the controller's rail. The labels already in use are offered.
  const group = setting('button.words', 'format:button', el('input'));
  const known = el('datalist');
  known.id = `ed-groups-${id}`;
  Object.assign(group, { type: 'text', maxLength: 40, placeholder: 'None, for example Simulations' });
  group.setAttribute('list', known.id);
  group.addEventListener('focus', () => {
    known.replaceChildren(...(ed.store.state.labels ?? []).map((l) => Object.assign(el('option'), { value: l.name })));
  });
  group.addEventListener('change', () => set({ group: group.value.trim() || null }));

  // Who made what the layer shows (#659), under its words on the controller.
  const credit = setting('button.credit', 'format:button', el('input'));
  Object.assign(credit, { type: 'text', maxLength: 200, placeholder: 'None, for example Artwork by …' });
  credit.addEventListener('change', () => set({ credit: credit.value.trim() || null }));

  // How much of the legend the controller shows (#660).
  const legend = setting('button.legend', 'format:button', el('select'));
  for (const [value, label] of [
    ['auto', 'Fit the screen (smaller when long)'],
    ['full', 'Full size, one under the other'],
    ['compact', 'Small, in columns'],
    ['off', 'No legend'],
  ] as const) legend.append(Object.assign(el('option', undefined, label), { value }));
  legend.addEventListener('change', () => set({ legend: legend.value === 'auto' ? null : legend.value }));

  const side = setting('button.side', 'format:button', el('div', 'segmented'));
  side.setAttribute('role', 'radiogroup');
  side.setAttribute('aria-label', 'Side of the controller');
  const sides = (['left', 'right'] as const).map((value) => {
    const option = el('button', undefined, value === 'left' ? 'Left' : 'Right');
    option.type = 'button';
    option.setAttribute('role', 'radio');
    option.addEventListener('click', () => set({ side: value }));
    side.append(option);
    return [value, option] as const;
  });

  const icons = setting('button.icon', 'format:button', el('div', 'ed-icons'));
  icons.setAttribute('role', 'radiogroup');
  icons.setAttribute('aria-label', 'Icon');
  const names = LAYER_ICONS.includes(manifest.icon ?? '') || !manifest.icon ? LAYER_ICONS : [manifest.icon, ...LAYER_ICONS];
  const choices = names.map((value) => {
    const option = el('button', 'ed-icon-choice');
    option.type = 'button';
    option.setAttribute('role', 'radio');
    option.ariaLabel = value;
    option.title = value;
    option.append(icon(value));
    option.addEventListener('click', () => set({ icon: value === manifest.icon ? null : value }));
    icons.append(option);
    return [value, option] as const;
  });

  const row = el('div', 'ed-field');
  row.append(el('span', undefined, 'Side'), side);
  const iconRow = el('div', 'ed-field is-tall');
  iconRow.append(el('span', undefined, 'Icon'), icons);
  // The button as visitors will see it, as the fields change (#64).
  const preview = el('div', 'ed-button-preview');
  preview.setAttribute('aria-hidden', 'true');
  const previewIcon = el('span', 'ed-button-preview-icon');
  const previewText = el('span', 'ed-button-preview-text');
  const previewName = el('strong');
  const previewWords = el('span');
  previewText.append(previewName, previewWords);
  preview.append(previewIcon, previewText);
  // The section folds away, and stays as it was left (#64).
  const fold = el('details', 'ed-fold');
  fold.open = opened(ed, 'button');
  fold.addEventListener('toggle', () => opened(ed, 'button', fold.open));
  // The card is the button at the top level, the slide's title and caption in a slideshow, and the switch's name in a set or reveal.
  const where = ed.context.kind === 'layer' && ed.context.at && ed.context.at.in !== 'top' ? ed.context.at.in : 'top';
  const groupKind = ed.store.state.library?.groups?.[where]?.kind;
  const summary = el('summary', undefined, where === 'top' ? 'Button on the controller' : groupKind === 'slideshow' ? 'Card: the slide’s title and caption' : 'Card: its name and description');
  fold.append(summary, preview, field('Name', name), field('Description', description), field('Credit line', credit));
  if (where === 'top') fold.append(field('Label', group), known);
  fold.append(field('Legend', legend));
  if (where === 'top') fold.append(row);
  fold.append(iconRow);
  // How this works (#1024): the boxes visitors read, under the button.
  section.append(fold, infoSection(ed, id, manifest));

  const previous = ed.sync.get(id);
  const seen: Record<'name' | 'description' | 'group' | 'credit', string> = { name: '', description: '', group: '', credit: '' };
  ed.sync.set(id, (state) => {
    previous?.(state);
    const button = layerButton(id, manifest, state, defaultSideOf(ed.store, id));
    // A field being typed in is never overwritten (#396): a change from elsewhere is offered instead.
    for (const [input, key, label] of [
      [name, 'name', 'name'],
      [description, 'description', 'description'],
      [group, 'group', 'group'],
      [credit, 'credit', 'credit line'],
    ] as const) {
      const theirs = state.button?.[key] ?? '';
      if (document.activeElement !== input) {
        input.value = theirs;
        input.dataset.synced = theirs;
      }
      else if (theirs !== seen[key] && theirs !== input.value) {
        ed.history.offer(`The button’s ${label} was changed elsewhere to “${theirs || 'nothing'}” while you were typing.`, 'Yours is kept when you finish.', 'Use theirs', () => {
          input.value = theirs;
          input.dispatchEvent(new Event('change'));
        });
      }
      seen[key] = theirs;
      input.dataset.synced = theirs;
    }
    legend.value = state.button?.legend ?? 'auto';
    for (const [value, option] of sides) option.setAttribute('aria-checked', String(value === button.side));
    for (const [value, option] of choices) option.setAttribute('aria-checked', String(value === button.icon));
    previewIcon.replaceChildren(icon(button.icon, 18));
    previewName.textContent = button.name;
    previewWords.textContent = button.description;
    preview.dataset.side = button.side;
    preview.classList.toggle('is-hidden', Boolean(state.button?.hidden));
    // The headings that show the layer's name follow it.
    ed.inspector.querySelector('.ed-inspector-head strong')!.textContent = button.name;
    ed.inspector.querySelector('.ed-inspector-head svg')!.replaceWith(icon(button.icon));
    if (ed.context.kind === 'layer' && ed.context.id === id) renderCanvas(ed, ed.instances());
  });
  return section;
}

/** Where a layer or group sits in the controller's list, if it does. */
export function topPlace(ed: Editor, ref: string): { in: 'top'; index: number } | null {
  const index = (ed.store.state.top ?? []).findIndex((t) => t.ref === ref);
  return index >= 0 ? { in: 'top', index } : null;
}

/** Sends a layer's settings to keep, a frame's changes as one request. */
function settingsSender(ed: Editor, id: string): (patch: Record<string, unknown>) => void {
  let pending: Record<string, unknown> | null = null;
  return (patch) => {
    if (pending) {
      Object.assign(pending, patch);
      return;
    }
    pending = { ...patch };
    const flush = () => {
      if (!pending) return;
      const settings = pending;
      pending = null;
      void ed.send('layer.update', { layer: id, patch: { settings } });
    };
    requestAnimationFrame(flush);
    setTimeout(flush, 50);
  };
}

/** The settings form of one layer, generated from its manifest. */
export function settings(ed: Editor, id: string, manifest: LayerManifest, title = 'Settings'): HTMLElement {
  const section = el('section', 'ed-section');
  const send = settingsSender(ed, id);
  const widgets: Widget[] = visibleControls(manifest.controls).map((control) =>
    widget(
      control,
      (value) => send({ [control.id]: value }),
      () => void ed.connection.request('layer.action', { layer: id, action: control.id }).catch(() => {}),
      { exact: true },
    ),
  );
  // A drawing's corners are placed with its frame on the map (#301), not typed (#710).
  for (const w of widgets) if (manifest.id === 'plan' && w.control.id === 'corners') placedOnMap(w, (value) => send({ corners: value }));
  // Each control has a screen: switched off, the controller and phones leave the control out. It stays here.
  const offered = !isAmbient(manifest) && ed.store.state.layers[id]?.rest === undefined;
  const defaults = new Map(visibleControls(manifest.controls).flatMap((c) => ('default' in c ? [[c.id, c.default as unknown]] : [])));
  const rows = widgets.map((w) => {
    const row = setting('layer.settings', 'format:layer', el('div', 'ed-setting'));
    row.dataset.control = w.control.id;
    // Back to the layer's own value (#64): on hover, or Alt-click (Option-click) the control's name.
    const reset = el('button', 'ed-reset');
    reset.type = 'button';
    reset.append(icon('reset', 12));
    const fallback = defaults.get(w.control.id);
    reset.title = `Back to ${describe(ed, w.control, fallback)}`;
    reset.ariaLabel = `Reset ${w.control.label}`;
    reset.addEventListener('click', () => send({ [w.control.id]: fallback }));
    w.row.querySelector('.control-label')?.addEventListener('click', (event) => {
      if (!(event as MouseEvent).altKey || fallback === undefined) return;
      event.preventDefault();
      send({ [w.control.id]: fallback });
    });
    const eye = el('button', 'ed-eye');
    eye.type = 'button';
    eye.setAttribute('role', 'switch');
    eye.ariaLabel = `Show ${w.control.label} on the controller`;
    eye.addEventListener('click', () => {
      const hide = new Set(ed.store.state.layers[id]?.hide ?? []);
      if (hide.has(w.control.id)) hide.delete(w.control.id);
      else hide.add(w.control.id);
      void ed.send('layer.update', { layer: id, patch: { hide_controls: [...hide] } });
    });
    row.append(w.row);
    if (fallback !== undefined) row.append(reset);
    if (offered) row.append(eye);
    return { row, eye, reset, w, fallback };
  });
  // Long lists are split as the controller splits them: the main settings, then "More settings" (#64).
  // Settings that need room live in a dialog of their own (#644), opened from one button here.
  const dialogs = manifest.dialogs ?? [];
  const inDialog = new Set(dialogs.flatMap((d) => d.controls));
  const main = rows.filter((r) => !inDialog.has(r.w.control.id) && r.w.control.tier !== 'more' && r.w.control.tier !== 'state');
  const more = rows.filter((r) => !inDialog.has(r.w.control.id) && r.w.control.tier === 'more');
  const controls = el('div', 'controls');
  controls.append(...main.map((r) => r.row));
  const previews: (() => void)[] = [];
  for (const spec of dialogs) {
    const open = button('ed-dialog-open', `${spec.label}\u2026`, spec.preview === 'phone-spot' ? 'phone' : 'settings');
    open.dataset.dialog = spec.id;
    const box = el('dialog', `ed-dialog is-layer-dialog is-${spec.id}`);
    box.ariaLabel = spec.label;
    const head = el('header', 'ed-dialog-head');
    const close = el('button', 'ed-icon-button', '\u00d7');
    close.type = 'button';
    close.ariaLabel = 'Close';
    close.addEventListener('click', () => box.close());
    const words = el('div');
    words.append(el('h2', undefined, spec.label));
    if (spec.lead) words.append(el('p', 'wz-lead', spec.lead));
    head.append(words, close);
    const body = el('div', 'ed-dialog-body ed-layer-dialog');
    body.dataset.home = `dialog:${id}:${spec.id}`;
    const list = el('div', 'controls');
    for (const cid of spec.controls) {
      const r = rows.find((x) => x.w.control.id === cid);
      if (r) list.append(r.row);
    }
    const side = el('div', 'ed-layer-dialog-main');
    side.append(list);
    const labels = new Map((manifest.actions ?? []).map((a) => [a.id, a.label ?? a.id]));
    if (spec.actions?.length) {
      const bar = el('div', 'ed-layer-dialog-actions');
      const said = el('p', 'ed-layer-dialog-said');
      said.setAttribute('role', 'status');
      for (const aid of spec.actions) {
        const act = button('ed-button', labels.get(aid) ?? aid, aid === 'save' ? 'save' : undefined);
        act.dataset.action = aid;
        act.addEventListener('click', async () => {
          act.disabled = true;
          said.textContent = 'Working\u2026';
          try {
            const answer = await ed.connection.request<{ saved?: string; summary?: string } | null>('layer.action', { layer: id, action: aid });
            said.textContent = answer?.saved ? `Saved as ${answer.saved}${answer.summary ? `: ${answer.summary}` : ''}.` : 'Done.';
          } catch (error) {
            said.textContent = (error as Error).message;
          } finally {
            act.disabled = false;
          }
        });
        bar.append(act);
      }
      bar.append(said);
      side.append(bar);
    }
    body.append(side);
    if (spec.preview === 'phone-spot') {
      const frame = el('figure', 'ed-phone-preview');
      // Its own class (#960): View › Phone's column has .ed-phone-screen.
      const screen = el('div', 'ed-spot-screen');
      frame.append(screen, el('figcaption', undefined, 'What a visitor\u2019s phone shows'));
      body.append(frame);
      let last = '';
      const draw = () => {
        const site = ed.store.state.site;
        const params = ed.store.state.layers[id]?.params;
        const key = JSON.stringify(params ?? {});
        if (!box.open || !site || key === last) return;
        last = key;
        void import('../field-phone.ts').then(({ spotPreview }) => screen.replaceChildren(spotPreview(site, params)));
      };
      previews.push(draw);
      box.addEventListener('close', () => (last = ''));
    }
    box.addEventListener('cancel', (event) => {
      event.preventDefault();
      box.close();
    });
    box.append(head, body);
    open.addEventListener('click', () => {
      box.showModal();
      for (const draw of previews) draw();
    });
    controls.append(open, box);
  }
  const heading = el('h3', 'ed-settings-head', title);
  const tools = el('span', 'ed-settings-tools');
  if (rows.some((r) => r.fallback !== undefined)) {
    const resetAll = button('ed-help-link', 'Reset', 'reset', 14);
    resetAll.title = `Put every setting of ${manifest.name} back to its own value. Undo brings yours back.`;
    resetAll.addEventListener('click', () => void resetLayer(ed, id));
    tools.append(resetAll);
  }
  // A core layer has a page of its own in the Help window (#291).
  if (!manifest.custom && manifest.id) {
    const help = button('ed-help-link', 'How to use it', 'info', 14);
    help.title = `How to use ${manifest.name ?? 'this layer'}: what it needs, each setting and tips`;
    help.ariaLabel = help.title;
    help.addEventListener('click', () => openHelp(`layer-${manifest.id}`));
    tools.append(help);
  }
  heading.append(tools);
  section.append(heading);
  // The screen column says once what it is, rather than an unexplained icon on every row (#64).
  if (offered && rows.length > 0) {
    const columns = el('div', 'ed-settings-cols');
    columns.append(el('span', undefined, 'On the controller'), icon('tv', 12));
    columns.title = 'Switch a setting off here and visitors do not get it on the controller or their phones. It stays here for you.';
    section.append(columns);
  }
  section.append(controls);
  if (more.length > 0) {
    const extra = el('details', 'ed-more');
    extra.open = opened(ed, 'more');
    extra.addEventListener('toggle', () => opened(ed, 'more', extra.open));
    const summary = el('summary', undefined, 'More settings');
    summary.title = 'On the controller these wait behind "More settings" too';
    const list = el('div', 'controls');
    list.append(...more.map((r) => r.row));
    extra.append(summary, list);
    section.append(extra);
  }

  const previous = ed.sync.get(id);
  ed.sync.set(id, (state) => {
    previous?.(state);
    power.checked = item ? comesOn(ed, id) : state.active;
    for (const draw of previews) draw();
    for (const { row, eye, reset, w, fallback } of rows) {
      row.hidden = !isVisible(w.control, state.params);
      const value = state.params[w.control.id];
      w.sync(value, state.params, state.shared);
      reset.hidden = fallback === undefined || JSON.stringify(value ?? fallback) === JSON.stringify(fallback);
      const hidden = Boolean(state.hide?.includes(w.control.id));
      eye.setAttribute('aria-checked', String(!hidden));
      eye.title = hidden ? 'Not on the controller or phones. Click to give it to visitors.' : 'On the controller and phones. Click to keep it for yourself.';
      eye.replaceChildren(icon(hidden ? 'tv-off' : 'tv', 14));
      row.classList.toggle('is-hidden', hidden);
    }
  });
  return section;
}

/**
 * The Masterplan's "Place by its corners" (#710): what the placing is in words, a button that
 * fits the drawing back in the table, and the longitude/latitude numbers folded away behind
 * "Coordinates". The drawing is placed by dragging its frame on the map.
 */
function placedOnMap(w: Widget, send: (value: string) => void): void {
  const input = w.row.querySelector<HTMLInputElement>('input');
  const label = w.row.querySelector('.control-label');
  if (!input || !label) return;
  w.row.classList.add('control-placed');
  const said = el('span', 'ed-placed-said');
  const fit = button('ed-help-link', 'Fit to table', 'reset', 14);
  fit.title = 'Put the drawing back inside the table at its own proportions';
  fit.addEventListener('click', () => send(''));
  const numbers = el('details', 'ed-placed-numbers');
  numbers.append(el('summary', undefined, 'Coordinates'), input);
  input.placeholder = 'lon,lat; lon,lat; lon,lat';
  input.title = 'Longitude,latitude of the drawing’s top left; top right; bottom left';
  const box = el('div', 'ed-placed');
  const line = el('div', 'ed-placed-line');
  line.append(said, fit);
  box.append(line, el('p', 'ed-hint', 'Drag its frame on the map to move, scale or turn it.'), numbers);
  w.row.replaceChildren(label, box);
  const sync = w.sync;
  w.sync = (value, params) => {
    sync(value, params);
    const placed = typeof value === 'string' && value.trim() !== '';
    said.textContent = placed ? 'Placed by hand' : 'Fitted to the table';
    fit.hidden = !placed;
  };
}

/** A control's value in words, for a tooltip: "12:00", "5 m/s", "Ribbons", "on". */
export function describe(ed: Editor, control: Control, value: unknown): string {
  if (value === undefined) return 'its own value';
  if (control.type === 'range' && typeof value === 'number') return control.unit === 'h' && control.max <= 24 ? clock(value) : `${value}${control.unit ? ` ${control.unit}` : ''}`;
  if (control.type === 'select') return control.options.find((o) => o.value === value)?.label ?? String(value);
  if (control.type === 'toggle') return value ? 'on' : 'off';
  return String(value) || 'empty';
}

/** Every setting of a layer back to the layer's own, as one change (#64). */
export async function resetLayer(ed: Editor, id: string): Promise<void> {
  const state = ed.store.state.layers[id];
  const manifest = state && ed.store.manifest(state.layer);
  if (!state || !manifest) return;
  const done = await ed.send('layer.update', { layer: id, patch: { settings: null } });
  if (done) ed.history.undoable(`Reset ${layerButton(id, manifest, state).name}`, 'Every setting is back to its own value.');
}

/** Whether a part of the inspector that folds is open, remembered on this computer (#64). */
export function opened(ed: Editor, key: string, open?: boolean): boolean {
  const name = `mrs-inspector-${key}`;
  try {
    if (open === undefined) return localStorage.getItem(name) !== 'closed';
    localStorage.setItem(name, open ? 'open' : 'closed');
  } catch {
    // Storage off: everything starts open.
  }
  return open ?? true;
}

/**
 * Why a layer is not running and a Retry button (#259), shown at the top of its settings while
 * it is in trouble. Hidden otherwise; it follows the layer as the table reports.
 */
export function troubleBox(ed: Editor, id: string): HTMLElement {
  const box = el('section', 'ed-trouble');
  box.setAttribute('role', 'status');
  const text = el('p', 'ed-trouble-text');
  const retry = button('ed-button', 'Retry', 'reset');
  retry.title = 'Start the layer again now';
  retry.addEventListener('click', () => void ed.connection.request('layer.retry', { layer: id }).catch(() => {}));
  const words = el('div', 'ed-trouble-words');
  words.append(el('strong', undefined, 'This layer is not running'), text);
  box.append(icon('alert', 16), words, retry);
  const show = (state: LayerState | undefined) => {
    const health = state?.health;
    box.hidden = !health;
    if (health) text.textContent = troubleText(health).replace(/^Not running: /, '').replace(/^./, (c) => c.toUpperCase());
  };
  show(ed.store.state.layers[id]);
  const previous = ed.sync.get(id);
  ed.sync.set(id, (next) => {
    previous?.(next);
    show(next);
  });
  return box;
}

/** What the group pane and the place strip need from the editor. */
export function groupHost(ed: Editor): GroupPaneHost {
  return {
    model: () => tableModel(ed),
    name: (ref) => ed.panel.tree.nameOf(ref),
    send: (method, params) => ed.send(method, params),
    pick: (ref, where) => ed.panel.tree.pick(ref, where),
    shapeControls: (shape) => visibleControls(ed.store.manifest(shape === 'line' ? 'swipe' : 'lens')?.controls),
  };
}

export function renderInspector(ed: Editor, instances: { id: string; manifest: LayerManifest; state: LayerState }[]): void {
  const { context } = ed;
  const nodes: HTMLElement[] = [];
  const head = (iconName: string | undefined, title: string, detail: string) => {
    const header = el('header', 'ed-inspector-head');
    header.append(icon(iconName), el('strong', undefined, title), el('span', undefined, detail));
    return header;
  };
  const host = groupHost(ed);
  const picked = ed.panel.tree.picked;

  if (picked.length > 1) {
    // Several picked: what they are, and the Arrange commands that fit the count.
    nodes.push(head('layers', `${picked.length} picked`, picked.map((r) => r.name).join(', ')));
    const verbs = ed.panel.tree.verbs();
    const section = el('section', 'ed-section');
    section.append(el('p', 'ed-hint', picked.length === 2 ? 'Two picked make a reveal: one shown through the other by a line or a glass.' : 'Several picked make a slideshow, one after another.'));
    for (const key of ['arrange', 'set', 'reveal', 'slideshow'] as const) {
      const verb = verbs[key]!;
      if (key === 'reveal' && picked.length === 2) continue;
      const go = button(key === 'arrange' ? 'ed-button is-primary' : 'ed-button', verb.label, 'layers');
      go.disabled = Boolean(verb.why);
      go.title = verb.why || verb.hint || '';
      go.addEventListener('click', () => void ed.panel.tree.group(verb));
      section.append(go);
    }
    nodes.push(section);
  } else if (context.kind === 'home') {
    const rest = ed.store.state.at_rest ?? [];
    nodes.push(head('moon', AT_REST, 'When nothing is open'));
    nodes.push(
      el(
        'p',
        'ed-empty',
        rest.length === 0
          ? 'Nothing shows when nothing is open. Insert › New layer › Map life adds a base map and some life.'
          : 'What the map shows when nobody is using the table. Pick something in the Table tab on the left to change it.',
      ),
    );
  } else if (context.kind === 'group') {
    const group = ed.store.state.library?.groups?.[context.id];
    if (group) {
      nodes.push(head({ set: 'layers', reveal: 'contrast', slideshow: 'play' }[group.kind], ed.panel.tree.nameOf(context.id), kindWord(group.kind)));
      const strip = context.at ? placeStrip(host, context.at, false) : null;
      if (strip) nodes.push(strip);
      nodes.push(groupSettings(host, context.id, group), membersList(host, context.id, group), groupCard(host, context.id, group));
    }
  } else if (context.kind === 'layer') {
    const layer = instances.find((i) => i.id === context.id);
    if (layer) {
      const as = layerButton(layer.id, layer.manifest, layer.state);
      const row = picked[0];
      nodes.push(head(as.icon, as.name, row ? (placeWords(ed, row) ?? 'Layer') : 'Layer'));
      const strip = context.at ? placeStrip(host, context.at, Boolean(ed.store.state.library?.layers?.[layer.id]?.sound)) : null;
      if (strip) nodes.push(strip);
      nodes.push(troubleBox(ed, layer.id));
      // A layer drawn by blocks is styled here: data, look, motion and interaction, with its card as the last tab.
      if (layer.manifest.custom) nodes.push(builderSection(ed.builderHost(), layer.manifest, buttonSection(ed, layer.id, layer.manifest)));
      else nodes.push(buttonSection(ed, layer.id, layer.manifest));
      if ((layer.manifest.controls?.length ?? 0) > 0 && !layer.manifest.custom) nodes.push(settings(ed, layer.id, layer.manifest));
    } else nodes.push(head('layers', ed.panel.tree.nameOf(context.id), 'Layer'), el('p', 'ed-empty', 'This layer is not playing now. Turn it on with its eye to see its settings.'));
  } else {
    nodes.push(head(context.kind === 'controller' ? 'tv' : 'phone', context.kind === 'controller' ? 'Controller' : 'Phones', ''));
    nodes.push(
      el(
        'p',
        'ed-empty',
        context.kind === 'controller'
          ? 'This is the controller as visitors see it, live. Press a button to try it. To change a button, pick it in the Table tab.'
          : `Visitors join with the code ${ed.store.state.session.code}. Choosing what phones may control comes later.`,
      ),
    );
  }
  const kept = keepTyping(ed);
  ed.inspector.replaceChildren(...nodes);
  kept();
}

/**
 * The field being typed in survives a rebuild of the pane (#396): a change from elsewhere redraws
 * the Format pane, and the author's field is carried into the new one, with its text, focus and
 * caret. When the change was to that very field, the other value is offered instead.
 */
export function keepTyping(ed: Editor): () => void {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement) || !ed.inspector.contains(focused)) return () => {};
  const fields = () => [...ed.inspector.querySelectorAll<HTMLElement>('input, textarea, select')];
  const index = fields().indexOf(focused);
  const label = (node: Element) => node.closest('label')?.firstElementChild?.textContent ?? '';
  const name = label(focused);
  const [start, end] = [focused.selectionStart, focused.selectionEnd];
  // Taking a focused field out of the page blurs it, and a blur sends its change: not yet.
  let held = false;
  const hold = (event: Event) => {
    held ||= event.type === 'change';
    event.stopImmediatePropagation();
  };
  focused.addEventListener('change', hold, true);
  focused.addEventListener('blur', hold, true);
  return () => {
    queueMicrotask(() => {
      focused.removeEventListener('change', hold, true);
      focused.removeEventListener('blur', hold, true);
      // The browser counts the held change as sent: send it when the author really leaves the field.
      if (held) focused.addEventListener('blur', () => focused.dispatchEvent(new Event('change')), { once: true });
    });
    const fresh = fields()[index];
    if (!fresh || fresh.tagName !== focused.tagName || label(fresh) !== name) return;
    const before = focused.dataset.synced;
    fresh.replaceWith(focused);
    focused.focus();
    if (start !== null && end !== null) focused.setSelectionRange(start, end);
    // The new field is filled by the sync that follows the rebuild: compare after it.
    queueMicrotask(() => {
      const theirs = (fresh as HTMLInputElement).value;
      if (before !== undefined && theirs !== before && theirs !== focused.value) {
        ed.history.offer(`${name || 'This field'} was changed elsewhere to “${theirs || 'nothing'}” while you were typing.`, 'Yours is kept when you finish.', 'Use theirs', () => {
          focused.value = theirs;
          focused.dispatchEvent(new Event('change'));
        });
      }
      focused.dataset.synced = theirs;
    });
  };
}
