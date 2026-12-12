// Two layers at once (#473): a second layer joins the open one, such as Wind over Sunlight. At
// most two; a third replaces the older. Every surface works out the same order from the state as
// it changes, so the controller, the phones and the ribbons agree which one is newest.

import type { Connection } from '@mrstudio/sdk';

import { isAtRest } from '../shared/layer-manager.ts';
import type { Store } from '../shared/store.ts';

const orders = new WeakMap<Store, string[]>();

/** The order the open layers were turned on in, oldest first, kept as the state changes. */
function opened(store: Store): string[] {
  let order = orders.get(store);
  if (!order) {
    const list: string[] = (store.state.top ?? []).map((t) => t.ref).filter((id) => store.item(id)?.active);
    order = list;
    orders.set(store, list);
    const follow = (id: string, state: { active: boolean }, previous: { active: boolean } | undefined) => {
      const i = list.indexOf(id);
      if (state.active && !previous?.active) {
        if (i >= 0) list.splice(i, 1);
        list.push(id);
      } else if (!state.active && i >= 0) list.splice(i, 1);
    };
    store.onLayer(follow);
    store.onGroup(follow);
  }
  return order;
}

/** The layers and groups a visitor chose that are open now, oldest first: on, in the controller's list, not shown by a group, not a tool kept alongside. */
export function chosenLayers(store: Store): string[] {
  const order = opened(store);
  const open = (store.state.top ?? []).map((t) => t.ref).filter((id) => {
    const state = store.item(id);
    const manifest = state && store.manifest(state.layer);
    return Boolean(state?.active && !state.by && manifest && !isAtRest(manifest, state) && !manifest.alongside);
  });
  // A layer that was on before this screen loaded counts as older than one opened since.
  const rank = (id: string) => order.indexOf(id);
  return open.sort((a, b) => rank(a) - rank(b));
}

/** Whether `id` may join the open layer rather than replace it: the table allows two, and neither fills the table on its own. */
export function canJoin(store: Store, id: string): boolean {
  const state = store.item(id);
  const manifest = state && store.manifest(state.layer);
  if (!manifest || state.active || manifest.alongside || manifest.combine === false || store.state.site.tv?.two_layers === false) return false;
  // A slideshow fills the table: nothing joins it, and it joins nothing.
  if (store.group(id)?.kind === 'slideshow' || Object.values(store.state.groups ?? {}).some((g) => g.kind === 'slideshow' && g.active)) return false;
  const others = chosenLayers(store).filter((other) => other !== id);
  return others.length > 0 && others.every((other) => store.manifest(store.item(other)!.layer)?.combine !== false);
}

/**
 * Turns `id` on next to the open layer (#473). The open layer stays; with two open already, the
 * older goes. A layer that can't share the table opens alone, as its button does.
 */
export function joinLayer(store: Store, connection: Connection, id: string): Promise<void> {
  const join = canJoin(store, id);
  const others = chosenLayers(store).filter((other) => other !== id);
  return store.activate(connection, id, true).then(() => {
    const going = join ? others.slice(0, -1) : others;
    for (const other of going) void store.activate(connection, other, false).catch(() => {});
  });
}
