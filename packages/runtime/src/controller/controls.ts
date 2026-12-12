import { KIND_LAYERS } from '@mrstudio/sdk';
import type { LayerManifest, LayerState } from '@mrstudio/sdk';
import { t } from '../shared/i18n.ts';
import { isAtRest } from '../shared/layer-manager.ts';
import type { Store } from '../shared/store.ts';
export { isAtRest };
// The controls and the controller live in their own files (#542); these names stay importable from here.
export { clock, el, isShare, parseValue, visibleControls, widget } from './control-widgets.ts';
export type { Widget } from './control-widgets.ts';
export { languageSwitch } from './controller-zones.ts';
export { Controller } from './controller.ts';

/** The words and icon a layer goes by on the controller and phones: the site's own, else the layer package's. */
export function layerButton(
  id: string,
  manifest: LayerManifest,
  state?: LayerState,
  defaultSide: 'left' | 'right' = 'left',
): { name: string; description: string; icon: string | undefined; side: 'left' | 'right' } {
  const button = state?.button ?? {};
  return {
    // The site's own words are written in English and said in the visitors' language (#80).
    // Visitors never see an instance's id (#586); the editor's list keeps it, to tell two apart.
    name: button.name ? t(button.name) : manifest.name,
    description: button.description ? t(button.description) : KIND_LAYERS.has(manifest.id) ? '' : (manifest.description ?? ''),
    icon: button.icon ?? manifest.icon,
    side: button.side ?? defaultSide,
  };
}

/** Layers of these categories are the map at rest. They have no button on the controller. */
export function isAmbient(manifest: LayerManifest): boolean {
  return manifest.category === 'base' || manifest.category === 'ambient';
}

/** The side a site's layer buttons default to: `tv.rail`, unless that hides them. */
export function defaultSide(store: Store): 'left' | 'right' {
  return store.state.site.tv?.rail === 'right' ? 'right' : 'left';
}

/** One button on a rail of the controller screen. */
export interface RailButton {
  id: string;
  side: 'left' | 'right';
  /** The group it sits in, such as "Simulations", or undefined for none. */
  group: string | undefined;
}

/**
 * The layer buttons of the controller screen, in the order they sit down their rails.
 *
 * Order: by `button.order` (lowest first; buttons without one follow), then top of the scene
 * first. Buttons of the same group are kept together, where the group's first button is.
 *
 * Side: a button the author placed stays there. When the site names a rail (`tv.rail`), the
 * others go to it. Otherwise they are shared out so both sides are used: a group at a time,
 * the left side fills to half of all the buttons, then the right.
 */
export function railButtons(store: Store, withHidden = false): RailButton[] {
  const { state } = store;
  // The controller's list (`top`): layers and groups. A hidden button stays in the table, off the
  // rails (#58); the editor's list still shows it where it would be.
  // A tool kept alongside (the phones' sketch) has its button too, after them, wherever it sits.
  const top = (state.top ?? []).map((entry) => entry.ref);
  const tools = (state.at_rest ?? []).map((m) => m.ref).filter((id) => !top.includes(id) && Boolean(store.manifest(state.layers[id]?.layer ?? '')?.alongside));
  const listed = [...top, ...tools];
  const button = (id: string) => store.item(id)?.button;
  const ids = listed.filter((id) => {
    const item = store.item(id);
    return item !== undefined && store.manifest(item.layer) !== undefined && (withHidden || !item.button?.hidden);
  });
  const order = (id: string) => button(id)?.order ?? Number.POSITIVE_INFINITY;
  const sorted = [...ids].sort((a, b) => order(a) - order(b) || listed.indexOf(a) - listed.indexOf(b));
  const groupOf = (id: string) => button(id)?.group?.trim() || undefined;
  // Runs of buttons that move together: one per named group, and one per ungrouped button.
  const runs: string[][] = [];
  const named = new Map<string, string[]>();
  for (const id of sorted) {
    const group = groupOf(id);
    if (group === undefined) runs.push([id]);
    else if (named.has(group)) named.get(group)!.push(id);
    else {
      const run = [id];
      named.set(group, run);
      runs.push(run);
    }
  }
  const rail = state.site.tv?.rail;
  const half = Math.ceil(ids.length / 2);
  let left = ids.filter((id) => button(id)?.side === 'left').length;
  const out: RailButton[] = [];
  for (const run of runs) {
    const free = run.filter((id) => !button(id)?.side);
    let side: 'left' | 'right';
    if (rail === 'left' || rail === 'right') side = rail;
    else side = left < half ? 'left' : 'right';
    if (side === 'left') left += free.length;
    for (const id of run) out.push({ id, side: button(id)?.side ?? side, group: groupOf(id) });
  }
  return out;
}

/** The side each layer button sits on, keyed by instance id (see `railButtons`). */
export function buttonSides(store: Store): Map<string, 'left' | 'right'> {
  return new Map(railButtons(store).map((b) => [b.id, b.side]));
}

/** The side a layer's button defaults to when its author has not placed it. */
export function defaultSideOf(store: Store, id: string): 'left' | 'right' {
  return buttonSides(store).get(id) ?? defaultSide(store);
}

/** Phones get a control the layer says they may use, and by default its primary controls (#335). */
export function phoneControl(control: { phone?: boolean; tier?: string }): boolean {
  return control.phone ?? control.tier === 'primary';
}

/**
 * Whether a phone may turn this layer on or off now (#335): the table allows it
 * (`tv.phone_switch`), the layer does (`phone_switch` in layer.json), and no slideshow is
 * running. The host checks the same.
 */
export function phoneMaySwitch(store: Store, manifest: LayerManifest): boolean {
  if (store.state.site?.tv?.phone_switch === false || manifest.phone_switch === false) return false;
  const resting = new Set((store.state.at_rest ?? []).map((m) => m.ref));
  return !Object.entries(store.state.groups ?? {}).some(([id, g]) => g.kind === 'slideshow' && g.active && !resting.has(id));
}
