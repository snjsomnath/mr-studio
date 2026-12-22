// A layer's Format pane (docs/authoring-model.md, "Format pane"): the same six tabs for every
// layer, whether its look is made by a package's code or by blocks: Data, Look, Motion, Sound,
// Interaction and Card. A package's controls sit in the tab their layer.json names (`tab`); the
// settings of an analysis it draws are the computed data's, edited in that data's pane.

import { isVisible } from '@mrstudio/sdk';
import type { Control, LayerManifest } from '@mrstudio/sdk';
import { clock, el, isAmbient, layerButton, visibleControls, widget } from '../../controller/controls.ts';
import type { Widget } from '../../controller/controls.ts';
import { builderTabs } from '../builder/builder.ts';
import { icon } from '../icons.ts';
import { setting } from '../settings-list.ts';
import { button, openHelp } from '../editor.ts';
import type { Editor } from '../editor.ts';
import type { LayerDef } from '../tree/model.ts';
import { cardTab, cardUse } from './card.ts';
import { soundTab } from './sound.ts';
import { dataName, isAnalysis, settingsWords } from './data.ts';
import { tabBar } from './tabs.ts';

export type LayerTab = 'data' | 'look' | 'motion' | 'sound' | 'interaction' | 'card';

export const LAYER_TABS: readonly [LayerTab, string, string][] = [
  ['data', 'Data', 'layers'],
  ['look', 'Look', 'brush'],
  ['motion', 'Motion', 'sparkle'],
  ['sound', 'Sound', 'sound'],
  ['interaction', 'Interaction', 'pointer'],
  ['card', 'Card', 'tv'],
];

/** The tab open in the layer pane. It stays as layers are picked, as a Format pane does. */
let open: LayerTab = 'look';

/** The tab a control sits in. A setting of an analysis goes with its data, not into any tab. */
export function tabOf(control: Control): Exclude<LayerTab, 'card'> {
  return control.tab ?? 'look';
}

/** Whether a control's value is kept on the analysis data the layer draws, not on the layer. */
export function onData(manifest: LayerManifest, control: Control): boolean {
  return Boolean(manifest.analysis) && control.tab === 'data';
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

/** A control's value in words, for a tooltip: "12:00", "5 m/s", "Ribbons", "on". */
export function describe(control: Control, value: unknown): string {
  if (value === undefined) return 'its own value';
  if (control.type === 'range' && typeof value === 'number') return control.unit === 'h' && control.max <= 24 ? clock(value) : `${value}${control.unit ? ` ${control.unit}` : ''}`;
  if (control.type === 'select') return control.options.find((o) => o.value === value)?.label ?? String(value);
  if (control.type === 'toggle') return value ? 'on' : 'off';
  return String(value) || 'empty';
}

/**
 * A form of some of a package's controls, the ones of one tab. Each row has its reset and, for a
 * layer with a button, an eye that keeps the control off the controller and phones. A dialog the
 * package declares (#644) opens from the tab its first control is in.
 */
export function controlsForm(ed: Editor, id: string, manifest: LayerManifest, controls: Control[], send: (patch: Record<string, unknown>) => void): HTMLElement | null {
  const offered = !isAmbient(manifest) && ed.store.state.layers[id]?.rest === undefined;
  const ids = new Set(controls.map((c) => c.id));
  const dialogs = (manifest.dialogs ?? []).filter((d) => ids.has(d.controls[0] ?? ''));
  if (!controls.length) return null;
  const rows = controls.map((control) => {
    const w: Widget = widget(
      control,
      (value) => send({ [control.id]: value }),
      () => void ed.connection.request('layer.action', { layer: id, action: control.id }).catch(() => {}),
      { exact: true },
    );
    if (manifest.id === 'plan' && control.id === 'corners') placedOnMap(w, (value) => send({ corners: value }));
    const row = setting('layer.settings', 'format:layer', el('div', 'ed-setting'));
    row.dataset.control = control.id;
    const fallback = 'default' in control ? (control.default as unknown) : undefined;
    const reset = el('button', 'ed-reset');
    reset.type = 'button';
    reset.append(icon('reset', 12));
    reset.title = `Back to ${describe(control, fallback)}`;
    reset.ariaLabel = `Reset ${control.label}`;
    reset.addEventListener('click', () => send({ [control.id]: fallback }));
    w.row.querySelector('.control-label')?.addEventListener('click', (event) => {
      if (!(event as MouseEvent).altKey || fallback === undefined) return;
      event.preventDefault();
      send({ [control.id]: fallback });
    });
    const eye = el('button', 'ed-eye');
    eye.type = 'button';
    eye.setAttribute('role', 'switch');
    eye.ariaLabel = `Show ${control.label} on the controller`;
    eye.addEventListener('click', () => {
      const hide = new Set(ed.store.state.layers[id]?.hide ?? []);
      if (hide.has(control.id)) hide.delete(control.id);
      else hide.add(control.id);
      void ed.send('layer.update', { layer: id, patch: { hide_controls: [...hide] } });
    });
    row.append(w.row);
    if (fallback !== undefined) row.append(reset);
    if (offered) row.append(eye);
    return { row, eye, reset, w, fallback };
  });
  const inDialog = new Set(dialogs.flatMap((d) => d.controls));
  const section = el('section', 'ed-section fp-controls');
  if (offered) {
    // The screen column says once what it is, rather than an unexplained icon on every row (#64).
    const columns = el('div', 'ed-settings-cols');
    columns.append(el('span', undefined, 'On the controller'), icon('tv', 12));
    columns.title = 'Switch a setting off here and visitors do not get it on the controller or their phones. It stays here for you.';
    section.append(columns);
  }
  const list = el('div', 'controls');
  list.append(...rows.filter((r) => !inDialog.has(r.w.control.id)).map((r) => r.row));
  for (const spec of dialogs) list.append(...layerDialog(ed, id, manifest, spec, rows));
  section.append(list);
  const previous = ed.sync.get(id);
  ed.sync.set(id, (state) => {
    previous?.(state);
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

type Row = { row: HTMLElement; w: Widget };

/** A dialog of settings that need room (#644), opened from one button in its tab. */
function layerDialog(ed: Editor, id: string, manifest: LayerManifest, spec: NonNullable<LayerManifest['dialogs']>[number], rows: Row[]): HTMLElement[] {
  const open = button('ed-dialog-open', `${spec.label}…`, spec.preview === 'phone-spot' ? 'phone' : 'settings');
  open.dataset.dialog = spec.id;
  const box = el('dialog', `ed-dialog is-layer-dialog is-${spec.id}`);
  box.ariaLabel = spec.label;
  const head = el('header', 'ed-dialog-head');
  const close = el('button', 'ed-icon-button', '×');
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
        said.textContent = 'Working…';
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
  const previews: (() => void)[] = [];
  if (spec.preview === 'phone-spot') {
    const frame = el('figure', 'ed-phone-preview');
    // Its own class (#960): View › Phone's column has .ed-phone-screen.
    const screen = el('div', 'ed-spot-screen');
    frame.append(screen, el('figcaption', undefined, 'What a visitor’s phone shows'));
    body.append(frame);
    let last = '';
    const draw = () => {
      const site = ed.store.state.site;
      const params = ed.store.state.layers[id]?.params;
      const key = JSON.stringify(params ?? {});
      if (!box.open || !site || key === last) return;
      last = key;
      void import('../../phone/field-phone.ts').then(({ spotPreview }) => screen.replaceChildren(spotPreview(site, params)));
    };
    previews.push(draw);
    box.addEventListener('close', () => (last = ''));
    const previous = ed.sync.get(id);
    ed.sync.set(id, (state) => {
      previous?.(state);
      draw();
    });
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
  return [open, box];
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

/** Every setting of a layer back to the layer's own, as one change (#64). */
export async function resetLayer(ed: Editor, id: string): Promise<void> {
  const state = ed.store.state.layers[id];
  const manifest = state && ed.store.manifest(state.layer);
  if (!state || !manifest) return;
  const done = await ed.send('layer.update', { layer: id, patch: { settings: null } });
  if (done) ed.history.undoable(`Reset ${layerButton(id, manifest, state).name}`, 'Every setting is back to its own value.');
}

/** What the layer draws and reads: its datasets, each with a way to its own pane. */
function drawsSection(ed: Editor, def: LayerDef, manifest: LayerManifest): HTMLElement {
  const section = el('section', 'ed-section fp-draws');
  const library = ed.store.state.library?.data ?? {};
  const list = el('ul', 'fp-data-list');
  const item = (dataId: string, role: string) => {
    const data = library[dataId];
    const li = el('li', 'fp-data');
    li.dataset.data = dataId;
    const words = el('span', 'fp-data-words');
    const detail = !data ? 'Not in the library' : isAnalysis(data) ? `Worked out by the table${settingsWords(ed, data) ? ` · ${settingsWords(ed, data)}` : ''}` : role;
    words.append(el('strong', undefined, data ? dataName(ed, dataId, data) : dataId), el('span', 'ed-hint', detail));
    const go = button('ed-button', data && isAnalysis(data) ? 'Settings' : 'Open', data && isAnalysis(data) ? 'settings' : 'layers');
    go.title = data && isAnalysis(data) ? 'Its settings are the data’s: every layer that draws it follows them' : 'Its source, columns, credit and the layers that use it';
    go.disabled = !data;
    go.addEventListener('click', () => ed.pickData(dataId));
    li.append(icon(data && isAnalysis(data) ? 'sparkle' : 'layers', 16), words, go);
    list.append(li);
  };
  for (const id of def.draws ?? []) item(id, 'Drawn');
  for (const id of def.inputs ?? []) item(id, 'Read for lookups, not drawn');
  const needs = Object.keys((manifest as { needs?: Record<string, unknown> }).needs ?? {});
  section.append(el('h3', undefined, 'Draws'));
  if (list.children.length) section.append(list);
  else if (manifest.analysis) section.append(el('p', 'ed-hint', `It draws no ${manifest.name} data yet. New layer › ${manifest.name} makes the data and a layer that draws it.`));
  else if (!needs.length && !manifest.recipe) section.append(el('p', 'ed-hint', 'It draws what its settings below name.'));
  if (needs.length) section.append(el('p', 'ed-hint', `Reads the table’s own ${needs.join(', ')}.`));
  return section;
}

/** The layer pane: the place strip and trouble box come first (pane.ts), then these tabs. */
export function layerPane(ed: Editor, id: string, manifest: LayerManifest): HTMLElement[] {
  const def: LayerDef = ed.store.state.library?.layers?.[id] ?? {};
  const body = el('div', 'fp-body');
  body.setAttribute('role', 'tabpanel');
  const send = settingsSender(ed, id);
  const controls = visibleControls(manifest.controls).filter((c) => !onData(manifest, c));
  const of = (tab: LayerTab) => controls.filter((c) => tabOf(c) === tab);
  const form = (tab: LayerTab) => controlsForm(ed, id, manifest, of(tab), send);
  const counts: Partial<Record<LayerTab, number>> = {};
  for (const c of controls) counts[tabOf(c)] = (counts[tabOf(c)] ?? 0) + 1;
  const nodes: (HTMLElement | null)[] = [];
  // In Base or At rest a layer has no button, so no card: its name is the tree's.
  const noCard = cardUse(ed, ed.context.kind === 'layer' ? ed.context.at : undefined) === 'map';
  const tab = noCard && open === 'card' ? 'look' : open;
  body.dataset.tab = tab;
  if (tab === 'card') {
    const fallback = layerButton(id, manifest, undefined);
    nodes.push(...cardTab(ed, { kind: 'layer', id, card: def.card ?? {}, fallback, use: cardUse(ed, ed.context.kind === 'layer' ? ed.context.at : undefined), manifest }));
  } else if (tab === 'sound') {
    nodes.push(form('sound'), soundTab(ed, id, def.sound, of('sound').length > 0));
  } else if (manifest.recipe) {
    // A layer drawn by blocks: its blocks are the tab, drawn in a box of their own so they can redraw.
    if (tab === 'data') nodes.push(drawsSection(ed, def, manifest));
    const blocks = el('div', 'fp-blocks');
    builderTabs(ed.builderHost(), manifest, blocks).draw(tab);
    nodes.push(blocks);
    if (tab === 'look') nodes.push(lookExtras(ed, id, def, manifest));
  } else {
    if (tab === 'data') nodes.push(drawsSection(ed, def, manifest));
    nodes.push(form(tab));
    if (tab === 'look') nodes.push(lookExtras(ed, id, def, manifest), toolsLine(ed, id, manifest, controls));
    if (tab === 'motion') nodes.push(enterField(ed, id, def));
    if (!nodes.some(Boolean)) nodes.push(el('p', 'ed-empty', emptyWords(tab, manifest)));
  }
  body.replaceChildren(...nodes.filter((n): n is HTMLElement => Boolean(n)));
  const bar = tabBar(LAYER_TABS, tab, (next) => {
    open = next;
    ed.renderPane();
  }, (t) => (manifest.recipe || t === 'card' || t === 'sound' ? undefined : counts[t]), (t) =>
    t === 'card' && noCard ? 'In Base or At rest a layer has no button, so it has no card. Rename it in the list.' : undefined);
  bar.dataset.for = 'layer';
  return [bar, body];
}

/** Why a tab has nothing, in the author's words. */
function emptyWords(tab: LayerTab, manifest: LayerManifest): string {
  if (tab === 'data') return `${manifest.name} draws the table’s own data; there is nothing to pick.`;
  if (tab === 'motion') return 'Nothing about it moves on its own.';
  if (tab === 'interaction') return 'Visitors change it with its controls; it takes no taps of its own.';
  return 'Nothing to set here.';
}

/** The parts of Look every layer has: its legend on the controller, and whether it covers the map. */
function lookExtras(ed: Editor, id: string, def: LayerDef, manifest: LayerManifest): HTMLElement {
  const section = el('section', 'ed-section fp-look');
  const legend = setting('layer.legend', 'format:layer', el('select'));
  for (const [value, label] of [
    ['auto', 'Fit the screen (smaller when long)'],
    ['full', 'Full size, one under the other'],
    ['compact', 'Small, in columns'],
    ['off', 'No legend'],
  ] as const) legend.append(Object.assign(el('option', undefined, label), { value }));
  legend.value = def.card?.legend ?? 'auto';
  legend.addEventListener('change', () => void ed.send('layer.update', { layer: id, patch: { card: { legend: legend.value === 'auto' ? null : legend.value } } }));
  const covers = setting('layer.covers_map', 'format:layer', el('input'));
  Object.assign(covers, { type: 'checkbox', className: 'switch', checked: Boolean(def.covers_map) });
  covers.addEventListener('change', () => void ed.send('layer.update', { layer: id, patch: { covers_map: covers.checked ? true : null } }));
  const row = (label: string, input: HTMLElement, hint?: string) => {
    const node = el('label', 'ed-field');
    node.append(el('span', undefined, label), input);
    if (hint) node.title = hint;
    return node;
  };
  section.append(row('Legend on the controller', legend));
  // A picture, a video or a web map already hides Base while it shows, so the switch did nothing there (#1219).
  if (manifest.id !== 'media' && manifest.id !== 'wms') {
    section.append(row('Hide Base while open', covers), el('p', 'ed-hint', 'Base is what stays on the table under an open layer (Table › Base). Turn this on when this layer fills the table, so Base doesn’t show through it.'));
  }
  return section;
}

/** Reset and the layer's help page, at the foot of Look. */
function toolsLine(ed: Editor, id: string, manifest: LayerManifest, controls: Control[]): HTMLElement | null {
  const tools = el('div', 'ed-settings-tools fp-tools');
  if (controls.some((c) => 'default' in c)) {
    const resetAll = button('ed-help-link', 'Reset all settings', 'reset', 14);
    resetAll.title = `Put every setting of ${manifest.name} back to its own value. Undo brings yours back.`;
    resetAll.addEventListener('click', () => void resetLayer(ed, id));
    tools.append(resetAll);
  }
  // A core layer has a page of its own in the Help window (#291).
  const help = button('ed-help-link', 'How to use it', 'info', 14);
  help.title = `How to use ${manifest.name ?? 'this layer'}: what it needs, each setting and tips`;
  help.addEventListener('click', () => openHelp(`layer-${manifest.id}`));
  tools.append(help);
  return tools;
}

/** How a layer drawn by its package comes onto the table (Motion). */
function enterField(ed: Editor, id: string, def: LayerDef): HTMLElement {
  const enter = setting('layer.enter', 'format:layer', el('select'));
  for (const [value, label] of [
    ['fade', 'Fades in'],
    ['cut', 'Appears at once'],
  ] as const) enter.append(Object.assign(el('option', undefined, label), { value }));
  enter.value = def.enter ?? 'fade';
  enter.addEventListener('change', () => void ed.send('layer.update', { layer: id, patch: { enter: enter.value === 'fade' ? null : enter.value } }));
  const node = el('label', 'ed-field');
  node.append(el('span', undefined, 'Comes on'), enter);
  const section = el('section', 'ed-section');
  section.append(node);
  return section;
}
