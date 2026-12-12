// Several layers picked (docs/editor-ui.md, "Select many, change once"): the Format pane shows
// the settings they share. A field whose value differs between them says "Mixed"; changing it
// sets every one of them, in one request and one undo (`layer.update` with `layers`). Their names
// stay their own. Copy look and Paste look carry a layer's look onto others, the parts that apply.

import { isVisible } from '@mrstudio/sdk';
import type { Control, LayerManifest, SiteModel } from '@mrstudio/sdk';
import { el, visibleControls, widget } from '../../controller/controls.ts';
import type { Editor } from '../editor.ts';
import type { Row } from '../tree/model.ts';
import { onData, tabOf } from './layer.ts';

type LayerDef = SiteModel.Layer;
type Block = SiteModel.RecipeBlock;

/** The same value on every one, or `mixed`. */
export function common(values: readonly unknown[]): { mixed: boolean; value: unknown } {
  const first = JSON.stringify(values[0] ?? null);
  return values.every((v) => JSON.stringify(v ?? null) === first) ? { mixed: false, value: values[0] } : { mixed: true, value: undefined };
}

/** The controls every one of `manifests` has, the same id and type, in the first one's order. */
export function sharedControls(manifests: readonly LayerManifest[]): Control[] {
  const [first, ...rest] = manifests;
  if (!first) return [];
  return visibleControls(first.controls).filter(
    (c) => !onData(first, c) && c.type !== 'action' && rest.every((m) => visibleControls(m.controls).some((o) => o.id === c.id && o.type === c.type && !onData(m, o))),
  );
}

/** The Card fields that make sense to set for several at once: who made it and where it comes from. */
const CARD_FIELDS: [keyof SiteModel.Card, string, string][] = [
  ['credit', 'Credit', 'Who made what they show, one line under each name'],
  ['source', 'Source', 'Where what they show comes from, as a slide’s source line'],
  ['description', 'Description', 'Words under each name on the controller'],
];

/** The Format pane for several picked layers: their shared settings and card fields. Null when not every one is a layer. */
export function manyPane(ed: Editor, rows: readonly Row[]): HTMLElement[] | null {
  if (!rows.every((r) => r.kind === 'layer')) return null;
  const ids = [...new Set(rows.map((r) => r.ref))];
  const library = ed.store.state.library?.layers ?? {};
  const defs = ids.map((id) => library[id] ?? {});
  const manifests = ids.map((id) => ed.store.manifest(ed.store.state.layers[id]?.layer ?? defs[ids.indexOf(id)]?.package ?? '')).filter((m): m is LayerManifest => Boolean(m));
  const send = (patch: Record<string, unknown>) => void ed.send('layer.update', { layers: ids, patch });
  const nodes: HTMLElement[] = [];

  // ---- Settings their packages share (all pictures: Fit, Turn, Opacity).
  const controls = manifests.length === ids.length ? sharedControls(manifests) : [];
  if (controls.length) {
    const section = el('section', 'ed-section fp-many');
    section.append(el('h3', undefined, 'Settings they share'));
    const list = el('div', 'controls');
    for (const control of controls) {
      const values = ids.map((id) => ed.store.state.layers[id]?.params[control.id] ?? (defs[ids.indexOf(id)]?.settings ?? {})[control.id]);
      const { mixed, value } = common(values);
      const w = widget(control, (next) => send({ settings: { [control.id]: next } }), () => {}, { exact: true });
      const params = ed.store.state.layers[ids[0]!]?.params ?? {};
      w.sync(mixed ? ('default' in control ? control.default : undefined) : value, params, {});
      const row = el('div', mixed ? 'ed-setting is-mixed' : 'ed-setting');
      row.dataset.control = control.id;
      row.hidden = !isVisible(control, params);
      row.append(w.row);
      if (mixed) row.append(el('span', 'fp-mixed', 'Mixed'));
      row.title = `${tabOf(control) === 'look' ? 'Look' : 'Setting'}: a change here sets all ${ids.length}.`;
      list.append(row);
    }
    section.append(list);
    nodes.push(section);
  }

  // ---- Card fields set once for all (a credit for every slide of a slideshow).
  const card = el('section', 'ed-section fp-many-card');
  card.append(el('h3', undefined, 'Card'));
  for (const [key, label, hint] of CARD_FIELDS) {
    const { mixed, value } = common(defs.map((d) => d.card?.[key] ?? ''));
    const input = el(key === 'description' ? 'textarea' : 'input') as HTMLInputElement;
    input.value = mixed ? '' : String(value ?? '');
    input.placeholder = mixed ? 'Mixed' : '';
    input.title = hint;
    input.dataset.field = `card.${key}`;
    input.addEventListener('change', () => send({ card: { [key]: input.value.trim() || null } }));
    const row = el('label', 'ed-field');
    row.append(el('span', undefined, label), input);
    card.append(row);
  }
  card.append(el('p', 'ed-hint', `A change here sets all ${ids.length}. Their names stay their own.`));
  nodes.push(card);
  return nodes;
}

// ---- Copy look / Paste look --------------------------------------------------------

/** What Copy look took: a package's look settings, or the look blocks of a layer drawn by blocks. */
interface Clip {
  from: string;
  package?: string;
  settings?: Record<string, unknown>;
  look?: Block[];
}

let clip: Clip | null = null;

export function hasLook(): boolean {
  return clip !== null;
}

/** Copies the look of a layer: its Look tab's settings, or its look blocks. */
export function copyLook(ed: Editor, id: string): string {
  const def: LayerDef = ed.store.state.library?.layers?.[id] ?? {};
  const manifest = ed.store.manifest(ed.store.state.layers[id]?.layer ?? def.package ?? '');
  const name = ed.panel.tree.nameOf(id);
  if (def.look?.length) {
    clip = { from: name, look: structuredClone(def.look) };
    return `Copied the look of ${name}`;
  }
  const params = ed.store.state.layers[id]?.params ?? def.settings ?? {};
  const look = visibleControls(manifest?.controls).filter((c) => tabOf(c) === 'look' && !onData(manifest!, c) && c.type !== 'action' && c.id in params);
  clip = { from: name, package: manifest?.id, settings: Object.fromEntries(look.map((c) => [c.id, params[c.id]])) };
  return `Copied the look of ${name}`;
}

/**
 * The look `clip` gives a layer `def`: blocks of the same kind take the copied block's props,
 * except a colour or size driven by a column the layer's data does not have; a package's layer
 * takes the copied settings its own controls have. Null when nothing applies.
 */
export function pastedLook(source: Clip, def: LayerDef, manifest: LayerManifest | undefined, columns: (data: string) => readonly string[]): { patch: Record<string, unknown>; left: string[] } | null {
  const left: string[] = [];
  if (source.look && def.look?.length) {
    const look = def.look.map((block) => {
      const from = source.look!.find((b) => b.block === block.block);
      if (!from) return block;
      const props: Record<string, unknown> = { ...(block.props ?? {}) };
      const have = block.data ? columns(block.data) : [];
      for (const [key, value] of Object.entries(from.props ?? {})) {
        const by = value && typeof value === 'object' && 'by' in value ? String((value as { by: unknown }).by) : null;
        if (by && !have.includes(by)) {
          left.push(`${key} by ${by}`);
          continue;
        }
        props[key] = value;
      }
      return { ...block, props };
    });
    return { patch: { look }, left };
  }
  if (source.settings && manifest) {
    const own = new Set(visibleControls(manifest.controls).map((c) => c.id));
    const settings = Object.fromEntries(Object.entries(source.settings).filter(([k]) => own.has(k)));
    for (const k of Object.keys(source.settings)) if (!own.has(k)) left.push(k);
    return Object.keys(settings).length ? { patch: { settings }, left } : null;
  }
  return null;
}

/** Pastes the copied look onto layers, each the parts that apply, and says what was left out. */
export async function pasteLook(ed: Editor, ids: readonly string[], read: (data: string) => Promise<readonly string[]>): Promise<string> {
  if (!clip) return 'Copy a layer’s look first';
  const library = ed.store.state.library?.layers ?? {};
  // The columns of every dataset the picked layers draw, read once.
  const known = new Map<string, readonly string[]>();
  for (const data of new Set(ids.flatMap((id) => (library[id]?.look ?? []).map((b) => b.data).filter((d): d is string => Boolean(d))))) known.set(data, await read(data).catch(() => []));
  const columns = (data: string) => known.get(data) ?? [];
  const patches: { id: string; patch: Record<string, unknown> }[] = [];
  const left = new Set<string>();
  for (const id of ids) {
    const def = library[id] ?? {};
    const done = pastedLook(clip, def, ed.store.manifest(ed.store.state.layers[id]?.layer ?? def.package ?? ''), columns);
    if (!done) continue;
    patches.push({ id, patch: done.patch });
    for (const l of done.left) left.add(l);
  }
  if (!patches.length) return `The look of ${clip.from} does not fit what is picked`;
  // The same change for all goes as one request, one undo; looks of blocks differ by layer.
  const same = patches.every((p) => JSON.stringify(p.patch) === JSON.stringify(patches[0]!.patch));
  if (same) await ed.send('layer.update', { layers: patches.map((p) => p.id), patch: patches[0]!.patch });
  else for (const p of patches) await ed.send('layer.update', { layer: p.id, patch: p.patch });
  const count = patches.length === 1 ? ed.panel.tree.nameOf(patches[0]!.id) : `${patches.length} layers`;
  return `Pasted the look of ${clip.from} onto ${count}${left.size ? `. Left out: ${[...left].join(', ')}, which they do not have` : ''}`;
}
