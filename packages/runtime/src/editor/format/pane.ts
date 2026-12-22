// The editor's Format pane (#540, part 3; docs/authoring-model.md, "Format pane"): the right-hand
// inspector of what is picked. What is picked decides what it shows, and each setting has one home:
// the table itself its Place, Room, Opening and Sound tabs (table.ts), a layer its six tabs
// (layer.ts), a set, reveal or slideshow its Settings, Members and Card (group/pane.ts), data or an
// analysis from the Library (data.ts), a label from a rail (label.ts).
// Anything placed shows the settings of its place in a strip at the top.
import type { LayerManifest, LayerState } from '@mrstudio/sdk';
import { el, layerButton, visibleControls } from '../../controller/controls.ts';
import { icon } from '../icons.ts';
import { AT_REST } from '../setup/wizard.ts';
import type { Editor } from '../editor.ts';
import { button, troubleText } from '../editor.ts';
import { groupPane, placeStrip } from '../group/pane.ts';
import type { GroupPaneHost } from '../group/pane.ts';
import { tableModel, placeWords } from '../left-panel.ts';
import { kindWord } from '../tree/model.ts';
import { layerPane } from './layer.ts';
import { dataPane } from './data.ts';
import { labelPane } from './label.ts';
import { tablePane } from './table.ts';
import { manyPane } from './many.ts';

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

/** A redraw put off while a slider is held: it runs once the slider is let go. */
let waiting: (() => void) | null = null;

export function renderInspector(ed: Editor, instances: { id: string; manifest: LayerManifest; state: LayerState }[]): void {
  // While a slider of the pane is dragged, every step comes back as a change and redrew the
  // pane. Moving the held slider into the new pane cost it the pointer: the drag stopped
  // after a step in Chromium and stuttered in Safari (#1082, Street glow's sliders). The
  // slider shows its own value as it moves; the pane is redrawn once it is let go.
  const held = ed.inspector.querySelector<HTMLInputElement>('input[type=range]:active');
  if (held) {
    // The whole pane again, as any change draws it, so the controls get their values back.
    const later = () => ed.renderPane();
    if (!waiting) {
      const done = () => {
        window.removeEventListener('pointerup', done, true);
        window.removeEventListener('pointercancel', done, true);
        const run = waiting;
        waiting = null;
        // After the slider's own last input and change have been sent.
        window.setTimeout(() => run?.(), 0);
      };
      window.addEventListener('pointerup', done, true);
      window.addEventListener('pointercancel', done, true);
    }
    waiting = later;
    return;
  }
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
    section.append(el('p', 'ed-hint', 'Group them in one step: a slideshow shows them one after another, a set together, a reveal one through the other.'));
    // The same three, in the same order, as the right-click menu: no "Arrange" that guesses.
    for (const [key, iconName] of [['slideshow', 'play'], ['set', 'layers'], ['reveal', 'contrast']] as const) {
      const verb = verbs[key]!;
      const go = button(key === 'slideshow' ? 'ed-button is-primary' : 'ed-button', verb.label, iconName);
      go.disabled = Boolean(verb.why);
      go.title = verb.why || verb.hint || '';
      go.addEventListener('click', () => void ed.panel.tree.group(verb));
      section.append(go);
    }
    nodes.push(section);
    // Layers picked together: the settings they share, changed for all at once.
    nodes.push(...(manyPane(ed, picked) ?? []));
  } else if (context.kind === 'table') {
    nodes.push(...tablePane(ed, context.tab));
  } else if (context.kind === 'home') {
    nodes.push(head('moon', AT_REST, 'When nothing is open'), ...restPane(ed));
  } else if (context.kind === 'data') {
    nodes.push(...dataPane(ed, context.id));
  } else if (context.kind === 'label') {
    nodes.push(...labelPane(ed, context.name));
  } else if (context.kind === 'group') {
    const group = ed.store.state.library?.groups?.[context.id];
    if (group) {
      nodes.push(head({ set: 'layers', reveal: 'contrast', slideshow: 'play' }[group.kind], ed.panel.tree.nameOf(context.id), kindWord(group.kind)));
      const strip = context.at ? placeStrip(host, context.at, false) : null;
      if (strip) nodes.push(strip);
      nodes.push(...groupPane(ed, host, context.id, group));
    }
  } else if (context.kind === 'layer') {
    const layer = instances.find((i) => i.id === context.id);
    if (layer) {
      const as = layerButton(layer.id, layer.manifest, layer.state);
      const row = picked[0];
      nodes.push(head(as.icon, as.name, row ? (placeWords(ed, row) ?? 'Layer') : 'Layer'));
      const strip = context.at ? placeStrip(host, context.at, Boolean(ed.store.state.library?.layers?.[layer.id]?.sound)) : null;
      if (strip) nodes.push(strip);
      nodes.push(troubleBox(ed, layer.id), ...layerPane(ed, layer.id, layer.manifest));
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

/** Base and At rest when nothing is picked: what each holds, a link to each member. */
function restPane(ed: Editor): HTMLElement[] {
  const nodes: HTMLElement[] = [];
  for (const [slot, title, empty] of [
    ['at_rest', 'At rest: plays while nobody uses the table, and stands aside when anything opens', 'Nothing plays at rest. Insert › New layer › Map life adds street life, lights and trees.'],
    ['base', 'Base: stays under everything', 'Nothing is under the layers. A base map goes here.'],
  ] as const) {
    const section = el('section', 'ed-section');
    section.append(el('h3', undefined, title));
    const members = ed.store.state[slot] ?? [];
    if (!members.length) section.append(el('p', 'ed-hint', empty));
    const list = el('ul', 'fp-data-list');
    members.forEach((m) => {
      const li = el('li', 'fp-data');
      const link = el('button', 'ed-link', ed.panel.tree.nameOf(m.ref));
      link.type = 'button';
      link.addEventListener('click', () => ed.panel.tree.pick(m.ref, slot));
      li.append(icon('layers', 14), link);
      if (m.place?.on === false) li.append(el('span', 'ed-hint', ' · off'));
      list.append(li);
    });
    section.append(list);
    nodes.push(section);
  }
  return nodes;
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
