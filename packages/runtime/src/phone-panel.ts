// A layer's own part of the phone page (#947): a site layer or plugin with `"phone_panel": true`
// draws it with its module's `phone(ctx, el)`. It sits at the top of the layer's page, above
// the generated controls and map, while the layer is on. Phones load only these layers' code.
import type { Connection, LayerManifest, PanelHandlers, PhoneContext } from '@mrstudio/sdk';
import { el } from './controls.ts';
import { reportError } from './diagnostics.ts';
import { baseContext } from './layer-manager.ts';
import { layerModule } from './registry.ts';
import type { Store } from './store.ts';

export interface PhonePanel {
  element: HTMLElement;
  /** The layer's state changed: shows the panel while it is on, and lets it redraw. */
  sync(active: boolean): void;
  dispose(): void;
}

/** The phone panel of the layer instance `id`, or null when its code has none. */
export function phonePanel(store: Store, connection: Connection, id: string, manifest: LayerManifest): PhonePanel | null {
  const module = layerModule(manifest.id);
  if (!manifest.phone_panel || !module?.phone) return null;
  const element = el('div', 'phone-panel');
  element.hidden = true;
  const cleanups: (() => void)[] = [];
  let handlers: PanelHandlers | void = undefined;
  let mounted = false;
  let broken = false;
  const ctx: PhoneContext = Object.assign(Object.create(baseContext(store, connection, id)), {
    panel: 'phone',
    get me() {
      return store.me() ?? null;
    },
    action: (action: string, words?: string) => connection.request<void>('layer.action', { layer: id, action, ...(words ? { words } : {}) }),
    onCleanup: (cleanup: () => void) => cleanups.push(cleanup),
  });
  const fail = (error: unknown) => {
    broken = true;
    element.hidden = true;
    console.error(`[${id}] phone panel`, error);
    reportError(error, id);
  };
  const redraw = () => {
    if (!mounted || broken) return;
    try {
      handlers?.update?.();
    } catch (error) {
      fail(error);
    }
  };
  const stopMe = store.onParticipants(redraw);
  return {
    element,
    sync(active) {
      if (broken) return;
      if (active && !mounted) {
        mounted = true;
        try {
          handlers = module.phone!(ctx, element);
        } catch (error) {
          fail(error);
          return;
        }
      }
      element.hidden = !active;
      if (active) redraw();
    },
    dispose() {
      stopMe();
      for (const cleanup of cleanups.splice(0)) {
        try {
          cleanup();
        } catch (error) {
          console.error(`[${id}] phone panel cleanup`, error);
        }
      }
    },
  };
}
