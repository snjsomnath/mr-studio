// The editor's canvas (#540): the map preview in the middle, what opens on it, click to select on
// the map, and the controller and phone previews beside it. Moved from editor.ts as functions of
// the one editor state; no change in behaviour.
import type { LayerManifest, LayerState } from '@mrstudio/sdk';
import { el, layerButton } from '../controller/controls.ts';
import { tableModel } from './left-panel.ts';
import { holds, kindWord } from './tree/model.ts';
import { returnCorners } from './place/drawing-frame.ts';
import { icon } from './icons.ts';
import type { RailFit } from '../controller/rail-fit.ts';
import type { PanelFit } from '../controller/dashboard.ts';
import { AT_REST } from './setup/wizard.ts';
import { dataName } from './format/data.ts';
import type { Editor, LegendFit } from './editor.ts';
import { checkRails } from './chrome.ts';

/**
 * The phone frame: shown when View › Phone is on, or while the Phones row is selected. A preview,
 * never a second place to edit: phone settings are in the Phones row's Format pane.
 */
export function drawPhone(ed: Editor): void {
  const on = ed.phoneShown || ed.context.kind === 'phone';
  ed.surfaces.classList.toggle('has-phone', on);
  const box = ed.phoneBox;
  if (!on) {
    box.replaceChildren();
    return;
  }
  if (box.childElementCount > 0) return;
  const caption = el('h3', 'ed-surface-caption');
  caption.append(el('strong', undefined, 'Phone'), el('span', undefined, 'What a visitor’s phone shows'));
  const { code, join_url } = ed.store.state.session;
  if (!join_url && !code) {
    box.append(caption, el('p', 'ed-empty', 'Phones cannot join this table yet.'));
    return;
  }
  const screen = el('div', 'ed-phone-screen');
  const frame = el('iframe');
  frame.title = 'A visitor’s phone';
  frame.src = `/phone?c=${encodeURIComponent(code)}`;
  screen.append(frame);
  // A phone is laid out for its own width; it is scaled down to fit its column, as in Rehearse.
  new ResizeObserver(() => {
    const scale = Math.max(0.1, Math.min(screen.clientWidth / 406, screen.clientHeight / 816));
    frame.style.transform = `translateX(-50%) scale(${scale})`;
    // Centred in its column, as the map and the controller are in theirs.
    frame.style.top = `${Math.max(0, (screen.clientHeight - 816 * scale) / 2)}px`;
  }).observe(screen);
  box.append(caption, screen);
}

/**
 * Shrink controller (#388): in Both, the controller docks as a small live picture in the corner
 * of the canvas and the map takes the rest. Its own header has the button; clicking the small
 * picture enlarges it again. Remembered on this computer, never saved in the table.
 */
export function shrinkControls(ed: Editor, box: HTMLElement): void {
  const key = 'mrs-controller-small';
  const toggle = el('button', 'ed-surface-shrink');
  toggle.type = 'button';
  const enlarge = el('button', 'ed-surface-enlarge');
  enlarge.type = 'button';
  enlarge.ariaLabel = 'Enlarge controller';
  enlarge.title = 'Enlarge controller';
  const set = (small: boolean, keep = true) => {
    ed.surfaces.classList.toggle('is-controller-small', small);
    toggle.replaceChildren(icon(small ? 'fullscreen' : 'minus', 14), el('span', undefined, small ? 'Enlarge controller' : 'Shrink controller'));
    toggle.title = small ? 'Give the controller its half of the canvas again' : 'Dock the controller as a small live picture, so the map gets the canvas';
    toggle.setAttribute('aria-pressed', String(small));
    if (keep) {
      try {
        if (small) localStorage.setItem(key, '1');
        else localStorage.removeItem(key);
      } catch {
        // No storage: the choice lasts until the editor closes.
      }
    }
  };
  let small = false;
  try {
    small = localStorage.getItem(key) === '1';
  } catch {
    // As above.
  }
  set(small, false);
  toggle.addEventListener('click', () => set(!ed.surfaces.classList.contains('is-controller-small')));
  enlarge.addEventListener('click', () => set(false));
  box.querySelector('.ed-surface-caption')!.append(toggle);
  box.append(enlarge);
}
/**
 * Opens what was picked on the map, as its button on the controller does, and closes the rest. A
 * layer or group inside a group opens the button it is under; inside a slideshow the slideshow
 * goes to it. Something in Base or At rest, or null, leaves the map at rest.
 */
export function show(ed: Editor, ref: string | null, at?: { in: string; index: number }): void {
  const { store, connection } = ed;
  const model = tableModel(ed);
  const root = ref === null ? null : (model.top.find((t) => t.ref === ref || holds(model, t.ref, ref))?.ref ?? null);
  const manifestOf = (id: string) => store.manifest(store.state.layers[id]?.layer ?? '');
  const alongside = root !== null && Boolean(manifestOf(root)?.alongside);
  for (const { ref: other } of model.top) {
    const group = store.state.groups?.[other];
    const active = group ? group.active : Boolean(store.state.layers[other]?.active);
    const wanted = other === root || (active && root !== null && Boolean(alongside || manifestOf(other)?.alongside));
    if (active === wanted) continue;
    if (group) void connection.request('group.activate', { group: other, active: wanted }).catch(() => {});
    else void connection.request('layer.activate', { layer: other, active: wanted }).catch(() => {});
  }
  if (ref && at && model.groups[at.in]?.kind === 'slideshow') void connection.request('group.step', { group: at.in, to: at.index }).catch(() => {});
}

/** The layers an item draws: itself, or every layer inside a group. */
function drawnBy(ed: Editor, ref: string, out = new Set<string>()): Set<string> {
  const group = ed.store.state.library?.groups?.[ref];
  if (!group) out.add(ref);
  else if (!out.has(`group:${ref}`)) {
    out.add(`group:${ref}`);
    for (const member of group.members) drawnBy(ed, member.ref, out);
  }
  return out;
}

/** The map shows the soloed item alone (Alt-click its eye), or the group being worked inside with the rest dimmed. */
export function soloOnCanvas(ed: Editor): void {
  const inside = ed.panel.tree.insideGroup;
  const ref = ed.soloRef;
  if (!ref) return void ed.picker?.solo(null);
  const ids = drawnBy(ed, ref);
  // A reveal's drawing (the glass or the line) belongs to its group.
  for (const [id, state] of Object.entries(ed.store.state.layers)) if (state.shape_of && ids.has(`group:${state.shape_of}`)) ids.add(id);
  ed.picker?.solo(ids, inside === ref ? 0.2 : 0);
}

/** Swaps the map for the live controller in the middle of the window. */
export function showController(ed: Editor, only: boolean): void {
  if (!ed.preview.firstChild) {
    const frame = el('iframe');
    frame.src = '/tv';
    frame.title = 'The controller, live';
    ed.preview.append(frame);
    // The controller says how its rails fit (#614); a reload of the frame asks again.
    window.addEventListener('message', (event) => {
      const data = event.data as RailFit | LegendFit | PanelFit | null;
      if (event.source !== frame.contentWindow || event.origin !== location.origin) return;
      if (data?.type === 'mrs-panel-fit') {
        if (data.panels.length) ed.panelSpills.set(data.from, data.panels);
        else ed.panelSpills.delete(data.from);
        checkRails(ed);
        return;
      }
      if (data?.type === 'mrs-legend-fit') {
        if (data.scrolls) ed.legendScrolls.set(data.layer, data.mode);
        else ed.legendScrolls.delete(data.layer);
        checkRails(ed);
        return;
      }
      if (data?.type !== 'mrs-rail-fit') return;
      ed.railFits[data.side] = data;
      checkRails(ed);
    });
    frame.addEventListener('load', () => {
      ed.railFits = {};
      ed.legendScrolls.clear();
      ed.panelSpills.clear();
      frame.contentWindow?.postMessage({ type: 'mrs-rail-fit?' }, location.origin);
    });
    // The controller is laid out for a full screen; it is scaled down to fit.
    const fit = (): void => {
      const scale = Math.min((ed.preview.clientWidth - 32) / 1600, (ed.preview.clientHeight - 32) / 900);
      frame.style.transform = `translate(-50%, -50%) scale(${Math.max(0.1, scale)})`;
    };
    new ResizeObserver(fit).observe(ed.preview);
  }
  // The map and the controller are on show together; `only` gives the controller the whole space.
  ed.surfaces.classList.toggle('is-controller-only', only);
}

/**
 * A click on the map selects what drew there (#425), as in a drawing program: the topmost
 * layer with a mark, shape, feature or field under the pointer. An item selects its layer with
 * the item open; map life at rest selects its row under At rest. A layer that reads clicks
 * itself (CoolPaths' ends, Sunlight's spot) keeps them while it is open, and a drag, a pan or a
 * click on the drawing frame or the ribbons is not a pick.
 */
export function clickToSelect(ed: Editor): void {
  let down: { x: number; y: number; time: number } | null = null;
  ed.canvas.addEventListener('pointerdown', (event) => {
    const target = event.target as HTMLElement;
    const onMap = target.closest('.table-surface') && !target.closest('.ed-drawing-frame, .ed-canvas-empty, button, input');
    down = event.button === 0 && !ed.canvas.classList.contains('is-panning') && onMap ? { x: event.clientX, y: event.clientY, time: event.timeStamp } : null;
  });
  ed.canvas.addEventListener('pointerup', (event) => {
    const start = down;
    down = null;
    if (!start || !ed.picker || ed.wizard || ed.dialog) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4 || event.timeStamp - start.time > 600) return;
    const open = ed.context.kind === 'layer' ? ed.context.id : null;
    if (open && ed.picker.listens(open)) return;
    // The same inside an open group: a reveal's glass is pinned by a click, which picked the layer
    // under it and left the reveal (#1088). A member or the drawing of what is open keeps its clicks.
    const group = ed.context.kind === 'group' ? ed.context.id : open ? (ed.store.state.layers[open]?.by ?? null) : null;
    if (group && Object.entries(ed.store.state.layers).some(([id, s]) => s.active && (s.by === group || s.shape_of === group) && ed.picker!.listens(id))) return;
    // A locked layer lets the click through to what is under it.
    const hit = ed.picker.hits(event.clientX, event.clientY).find((id) => ed.store.state.layers[id] && !ed.locked.has(id));
    if (!hit) return;
    pickOnMap(ed, hit);
  });
}

/** Picks in the tree the layer the map was clicked on, where it sits in what is open. */
export function pickOnMap(ed: Editor, id: string): void {
  if (ed.context.kind === 'layer' && ed.context.id === id) return;
  const state = ed.store.state.layers[id];
  ed.panel.tree.pick(id, state?.by ?? undefined);
}

/** A press on the live controller picks that button here, so the two stay in step. */
export function follow(ed: Editor, id: string, state: LayerState): void {
  if (ed.wizard || (ed.context.kind !== 'home' && ed.context.kind !== 'layer')) return;
  // Only a button of the controller: a layer a group shows is not someone opening it.
  if (!state.top || state.by) return;
  const manifest = ed.store.manifest(state.layer);
  const mine = ed.context.kind === 'layer' && ed.context.id === id;
  if (state.active && !mine && !manifest?.alongside) ed.panel.tree.pick(id, 'top');
  else if (!state.active && mine) ed.go({ kind: 'home' }, false);
}
export function renderCanvas(ed: Editor, instances: { id: string; manifest: LayerManifest; state: LayerState }[]): void {
  const { context } = ed;
  frameDrawing(ed, instances);
  let iconName: string | undefined = 'moon';
  let title = AT_REST;
  let detail = 'What the map shows when no layer is open';
  let notice: string | null = null;
  if (context.kind === 'layer' || context.kind === 'group') {
    const layer = context.kind === 'layer' ? instances.find((i) => i.id === context.id) : undefined;
    const as = layer ? layerButton(layer.id, layer.manifest, layer.state) : null;
    const group = context.kind === 'group' ? ed.store.state.library?.groups?.[context.id] : undefined;
    iconName = as?.icon ?? (group ? { set: 'layers', reveal: 'contrast', slideshow: 'play' }[group.kind] : 'layers');
    title = ed.panel.tree.nameOf(context.id);
    detail = as?.description || (group ? kindWord(group.kind) : 'Layer');
  } else if (context.kind === 'data' || context.kind === 'label') {
    // Data and labels draw nothing of their own: the map stays as it is, under its name.
    const data = context.kind === 'data' ? ed.store.state.library?.data?.[context.id] : undefined;
    iconName = context.kind === 'label' ? 'bookmark' : data?.analysis ? 'sun' : 'table';
    title = context.kind === 'label' ? context.name : data ? dataName(ed, context.id, data) : context.id;
    detail = context.kind === 'label' ? 'A label on the controller' : data?.analysis ? 'Worked out by the table' : 'Data';
  } else if (context.kind === 'table') {
    // The table itself: the map stays as it is, under the table's name.
    iconName = 'table';
    title = ed.store.state.site.name;
    detail = 'The table: where it is, how it stands in the room, how it opens and its sound';
  } else if (context.kind === 'phone') {
    iconName = 'phone';
    title = 'Phones';
    detail = 'Personal controllers for visitors';
    notice = `Visitors join with the code ${ed.store.state.session.code}. Choosing which layers a phone may control comes with a later step of the editor.`;
  } else if (context.kind === 'controller') {
    iconName = 'tv';
    title = 'Controller';
    detail = 'The screen beside the table: layer buttons, controls, legend and dashboard';
    notice = 'The map stays visual. Words, buttons and numbers live on the controller. Arranging it here comes with a later step of the editor. ';
  }
  if (ed.wizard) return;
  const showsController = context.kind === 'controller';
  showController(ed, false);
  ed.canvasTools.force(showsController);
  if (showsController) notice = null;
  const badge = el('span', 'ed-row-icon');
  badge.append(icon(iconName));
  const words = el('span', 'ed-canvas-detail', detail);
  ed.canvasHead.replaceChildren(badge, el('strong', undefined, title), words, ed.canvasTools.element, ed.drawerToggle);
  ed.notice.hidden = notice === null;
  ed.notice.textContent = notice ?? '';
}

/** Shows the open Masterplan's frame on the map, with handles to place its drawing by hand (#301). */
export function frameDrawing(ed: Editor, instances: { id: string; manifest: LayerManifest; state: LayerState }[]): void {
  const open = ed.context.kind === 'layer' ? ed.context.id : null;
  const plan = instances.find((i) => i.id === open && i.manifest.id === 'plan');
  const surface = ed.canvas.querySelector<HTMLElement>('.table-surface');
  if (!plan || !surface || ed.wizard) {
    ed.framedDrawing = null;
    ed.drawingFrame.hide();
    return;
  }
  ed.framedDrawing = plan.id;
  const corners = String(plan.state.params.corners ?? '');
  // A new turn keeps the drawing's own shape: the frame's sides swap about its middle.
  const turn = Number(plan.state.params.turn ?? 0) / 90 || 0;
  const before = ed.drawingTurns.get(plan.id);
  ed.drawingTurns.set(plan.id, turn);
  if (before !== undefined && before !== turn && corners) {
    const turned = returnCorners(ed.store.state.site, corners, turn - before);
    if (turned !== corners) void ed.send('layer.update', { layer: plan.id, patch: { settings: { corners: turned } } });
  }
  ed.drawingFrame.show(surface, corners);
}
