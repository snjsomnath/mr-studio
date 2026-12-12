import { controlProblems, DashboardView, validateArtwork, LOOK_ATTRIBUTES, panelIsEmpty, panelLink, resolveProps, stylePanel, themeVariables, validateLayerPanels, validatePage, validatePanel } from '@mrstudio/dashboard';
import type { PanelInput, PanelOverflow, WidgetDefinition, WidgetHandle } from '@mrstudio/dashboard';
import type { Connection, LayerManifest, PanelContext, PanelControls, PanelLayer, PanelSpec, PanelTable, StageLayout } from '@mrstudio/sdk';

import { say, t } from '../shared/i18n.ts';
import { baseContext, isAtRest, paramSender } from '../shared/layer-manager.ts';
import { layerModule, widgets, withTeamWidgets } from '../shared/registry.ts';
import type { Store } from '../shared/store.ts';
import { followProblem, PageChooser } from './page-follow.ts';
import { onPanelRows, panelRows } from './panel-data.ts';

/** The controller's word to the editor that panels spill out of their boxes (#681). */
export interface PanelFit {
  type: 'mrs-panel-fit';
  /** Which canvas: `dashboard`, or `stage:<layer>` for a layer's stage of panels. */
  from: string;
  panels: PanelOverflow[];
}

/** Tells the page that embeds this one (the editor) which panels on a canvas do not fit. */
function tellPanelFit(from: string): (panels: PanelOverflow[]) => void {
  return (panels) => {
    if (window.parent === window) return;
    const report: PanelFit = { type: 'mrs-panel-fit', from, panels };
    window.parent.postMessage(report, location.origin);
  };
}

/**
 * The TV's dashboard canvas. Panels come from two places: each layer's manifest
 * (laid out automatically while the layer is on) or, if the site has hand-made
 * pages in `tv.pages`, from those. Either way they pass the same rules.
 */
export function mountDashboard(root: HTMLElement, store: Store, connection: Connection, dev: boolean): DashboardView {
  const registry = widgets;
  const tv = store.state.site.tv ?? {};
  const view = new DashboardView(root, { registry, dev, rotateS: tv.rotate_s, empty: t('Turn a layer on to see it here'), onOverflow: tellPanelFit('dashboard') });
  view.setTheme(tv.theme);
  store.onTv((next) => view.setTheme(next?.theme));
  if (tv.artwork !== undefined) for (const issue of validateArtwork(tv.artwork, 'tv.artwork', tv.theme)) console.warn(`[tv] ${issue.path} ${issue.message}`);

  const report = (owner: string, issues: { path: string; message: string }[]) => {
    for (const issue of issues) console.warn(`[${owner}] ${issue.path} ${issue.message}`);
  };

  const input = (layer: string | undefined, spec: PanelSpec, key: string, page?: number) => panelInput(store, connection, layer, spec, key, page);

  if (tv.pages?.length) {
    const inputs: PanelInput[] = [];
    tv.pages.forEach((page, index) => {
      report(`site page ${page.id}`, validatePage(page, registry));
      for (const spec of page.panels ?? []) inputs.push(input(spec.layer, spec, `${page.id}/${spec.id}`, index));
    });
    view.setPanels(inputs);
    // Artwork behind the pages (#679).
    view.setArtwork(tv.pages.map((page) => page.artwork), tv.artwork);
    // Pages that follow the table (#677), and the page a guide pinned.
    const pages = tv.pages;
    for (const page of pages) {
      const problem = page.follows && followProblem(page.follows, store.states());
      if (problem) console.warn(`[site page ${page.id}] ${problem}`);
    }
    const chooser = new PageChooser();
    const follow = () => view.focus(chooser.choose(pages, store.states(), store.state.session?.page));
    follow();
    store.onLayer(follow);
    store.onGroup(follow);
    store.onScene(follow);
    connection.on('session.changed', follow);
  } else {
    // One set of panels per layer in the scene, kept across scene edits so mounted panels stay as they are.
    const made = new Map<string, PanelInput>();
    const checked = new Set<string>();
    const fromScene = () => {
      const inputs: PanelInput[] = [];
      for (const id of store.state.scene) {
        const manifest = store.manifest(store.state.layers[id]?.layer ?? '');
        if (!manifest) continue;
        const panels = layerPanels(manifest);
        if (!checked.has(manifest.id)) {
          report(manifest.id, validateLayerPanels(panels, registry));
          for (const problem of controlProblems(panels, controlIds(manifest))) console.warn(`[${manifest.id}] ${problem}`);
          for (const spec of panels) {
            if (spec.link !== undefined && !manifest.entities?.some((set) => set.id === spec.link)) console.warn(`[${manifest.id}] panels.${spec.id}.link: '${spec.link}' is not one of the layer's entity sets`);
          }
        }
        checked.add(manifest.id);
        for (const spec of panels) {
          const key = `${id}/${spec.id}`;
          if (!made.has(key)) made.set(key, input(id, spec, key));
          inputs.push(made.get(key)!);
        }
      }
      for (const key of made.keys()) if (!inputs.some((i) => i.key === key)) made.delete(key);
      view.setPanels(inputs);
    };
    fromScene();
    store.onScene(fromScene);
    view.setArtwork([], tv.artwork);
  }

  // "Turn a layer on" only while none is open: an open layer without panels (a layer drawn by blocks, #342)
  // leaves the canvas quiet instead of asking for a layer.
  const anyOpen = () =>
    store.state.scene.some((id) => {
      const state = store.state.layers[id];
      const manifest = state && store.manifest(state.layer);
      return Boolean(state?.active && manifest && !isAtRest(manifest, state));
    });
  const empty = () => view.setEmpty(anyOpen() ? '' : t('Turn a layer on to see it here'));
  empty();
  store.onLayer(empty);
  store.onScene(empty);

  // Many changes can land in one frame (a slider being dragged); one sync covers them. A running
  // play head (#373) moves panels bound to the layer's time between the table's updates.
  let queued = false;
  store.onClock(() => queue());
  const queue = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      view.sync();
    });
  };
  store.onLayer(queue);
  // A dataset a panel reduces has been read (#670).
  onPanelRows(queue);
  return view;
}

/**
 * A layer's controller centre made of panels (#357): the dashboard's grid inside the layer's card,
 * with the layer's own widgets, controls and map. Panels with `at` stay put; the rest are laid out.
 */
export function mountStage(el: HTMLElement, store: Store, connection: Connection, id: string, layout: StageLayout): { sync(): void; dispose(): void } {
  if (layout.map) return mountMapStage(el, store, connection, id, layout);
  const manifest = store.manifest(store.state.layers[id]?.layer ?? '');
  const view = new DashboardView(el, { registry: widgets, rotateS: 60, empty: '', onOverflow: tellPanelFit(`stage:${id}`) });
  view.setTheme(store.state.site.tv?.theme);
  const panels = withTeamWidgets(manifest?.id ?? '', layout.panels ?? []);
  const placed = panels.every((spec) => spec.at);
  if (placed) for (const issue of validatePage({ id: 'stage', panels }, widgets)) console.warn(`[${id}] stage ${issue.path} ${issue.message}`);
  else for (const issue of validateLayerPanels(panels, widgets)) console.warn(`[${id}] stage ${issue.path} ${issue.message}`);
  for (const problem of controlProblems(panels, controlIds(manifest))) console.warn(`[${id}] stage ${problem}`);
  view.setPanels(panels.map((spec) => panelInput(store, connection, id, spec, `${id}/stage/${spec.id}`, placed ? 0 : undefined)));
  const stopTheme = store.onTv((tv) => view.setTheme(tv?.theme));
  const stopRows = onPanelRows(() => view.sync());
  return {
    sync: () => view.sync(),
    dispose: () => {
      stopTheme();
      stopRows();
      tellPanelFit(`stage:${id}`)([]);
      view.destroy();
    },
  };
}

/** Sizes a panel beside a stage's map may take, and how many (#374). */
export const STAGE_MAP_PANELS = { sizes: ['chip', 'tile'], max: 4 } as const;

/**
 * A stage that is a map (#374): the map widget fills the centre, and up to four small panels
 * sit in a strip along its bottom edge, so the numbers stay beside the map without covering it.
 */
function mountMapStage(el: HTMLElement, store: Store, connection: Connection, id: string, layout: StageLayout): { sync(): void; dispose(): void } {
  const manifest = store.manifest(store.state.layers[id]?.layer ?? '');
  el.classList.add('stage-map-layout');
  const root = document.createElement('div');
  root.className = 'stage-map mrs-dash';
  const body = document.createElement('div');
  body.className = 'stage-map-body';
  const strip = document.createElement('div');
  strip.className = 'stage-map-strip';
  root.append(body, strip);
  el.append(root);
  const applyTheme = (theme: Record<string, unknown> | null | undefined) => {
    for (const [name, value] of Object.entries(themeVariables(theme).variables)) {
      if (LOOK_ATTRIBUTES[name]) root.dataset[LOOK_ATTRIBUTES[name]!] = value;
      else root.style.setProperty(name, value);
    }
  };
  applyTheme(store.state.site.tv?.theme);
  const stopTheme = store.onTv((tv) => applyTheme(tv?.theme));

  const mounted: { input: PanelInput; widget: WidgetDefinition; handle: WidgetHandle; el: HTMLElement }[] = [];
  const place = (spec: PanelSpec, into: HTMLElement, className: string) => {
    const issues = validatePanel(spec, widgets, `stage.${spec.id}`);
    for (const issue of issues) console.warn(`[${id}] ${issue.path} ${issue.message}`);
    if (issues.length) return;
    const input = panelInput(store, connection, id, spec, `${id}/stage/${spec.id}`);
    const widget = widgets.get(spec.widget)!;
    const panel = document.createElement('section');
    panel.className = `mrs-panel mrs-size-${spec.size} ${className}`;
    panel.dataset.widget = widget.type;
    // The map sits under the layer's name, so it shows no title of its own.
    if (spec.title && into !== body) {
      const title = document.createElement('h2');
      title.className = 'mrs-panel-title';
      title.textContent = spec.title;
      panel.append(title);
    }
    const inner = document.createElement('div');
    inner.className = 'mrs-panel-body';
    panel.append(inner);
    into.append(panel);
    try {
      mounted.push({ input, widget, el: panel, handle: widget.mount(inner, { size: spec.size, drawPanel: input.drawPanel, controls: input.controls, layer: input.layer, table: input.table, source: () => input.source(), link: panelLink(spec, input.layer), say: input.say }) });
    } catch (error) {
      console.error(`[${input.key}] stage panel failed to mount`, error);
      panel.remove();
    }
  };
  place({ id: 'map', widget: 'map', size: 'hero', title: manifest?.name ?? 'Map', props: { zoom: true, ...layout.map } }, body, 'stage-map-panel');
  const floating = withTeamWidgets(manifest?.id ?? '', layout.panels ?? []);
  floating.forEach((spec, index) => {
    if (index >= STAGE_MAP_PANELS.max) return console.warn(`[${id}] stage.${spec.id} a map stage holds ${STAGE_MAP_PANELS.max} panels, this is one more`);
    if (!(STAGE_MAP_PANELS.sizes as readonly string[]).includes(spec.size)) return console.warn(`[${id}] stage.${spec.id} a panel beside the map is chip or tile, never ${spec.size}`);
    place(spec, strip, 'stage-map-float');
  });
  for (const problem of controlProblems(floating, controlIds(manifest))) console.warn(`[${id}] stage ${problem}`);
  const sync = () => {
    for (const { input, widget, handle, el: panel } of mounted) {
      const source = input.source();
      const when = input.spec.visibleWhen;
      panel.hidden = (when ? !Object.entries(when).every(([k, v]) => (Array.isArray(v) ? v.includes(source.params[k]) : source.params[k] === v)) : false) || panelIsEmpty(widget, input.spec, source);
      if (panel.hidden) continue;
      stylePanel(panel, input.spec, source);
      try {
        handle.update(resolveProps(widget, input.spec.props, input.spec.size, source));
      } catch (error) {
        console.error(`[${input.key}] stage panel failed`, error);
      }
    }
    strip.hidden = !mounted.some((m) => m.el.parentElement === strip && !m.el.hidden);
  };
  sync();
  const stopRows = onPanelRows(sync);
  return {
    sync,
    dispose: () => {
      stopTheme();
      stopRows();
      for (const { input, handle } of mounted.splice(0)) {
        try {
          handle.destroy?.();
          input.onRemove?.();
        } catch (error) {
          console.error(`[${input.key}] stage panel failed to clean up`, error);
        }
      }
      root.remove();
      el.classList.remove('stage-map-layout');
    },
  };
}

// `layer` is the id of a layer in the scene (an instance), which may come and go while the TV is up.
/** A panel of a layer in the scene, for the TV or the table's ribbon (#78). */
export function panelInput(store: Store, connection: Connection, layer: string | undefined, spec: PanelSpec, key: string, page?: number, touch = true): PanelInput {
  const id = layer ?? '';
  const state = () => store.state.layers[id];
  let cleanups: (() => void)[] = [];
  return {
    controls: layer === undefined ? undefined : panelControls(store, connection, id, touch),
    layer: layer === undefined ? undefined : panelLayer(store, connection, id, touch),
    table: panelTable(store, connection, touch),
    key,
    spec,
    page,
    // A team widget's own words (#373), from the layer's locales first.
    say: (text, vars) => say(text, store.manifest(state()?.layer ?? ''), vars),
    source: () => ({
      // The time control reads the play head while it runs (#373).
      params: store.paramsNow(id),
      // The words a layer publishes (a caption, a status) in the visitors' language (#80).
      shared: sayShared(state()?.shared ?? {}, store.manifest(state()?.layer ?? '')),
      site: store.state.site as unknown as Record<string, unknown>,
      // A table dataset, for panels that reduce one (#670).
      rows: (name) => panelRows(name, store.state.site.data as Record<string, unknown> | undefined),
      // The entity picked now, on the table or a linked panel (#676): `pick.id` in bindings.
      pick: state()?.selection ?? null,
    }),
    // A panel that reads a layer is only up while that layer is on.
    active: () => layer === undefined || state()?.active === true,
    drawPanel: (el) => {
      const module = state() ? layerModule(state()!.layer) : undefined;
      if (!module?.panel) return;
      const ctx: PanelContext = Object.assign(Object.create(baseContext(store, connection, id)), {
        panel: spec.id,
        onCleanup: (cleanup: () => void) => cleanups.push(cleanup),
      });
      return module.panel(ctx, el);
    },
    onRemove: () => {
      for (const cleanup of cleanups) cleanup();
      cleanups = [];
    },
  };
}

/** The table's layers and groups as a widget reaches them (#1087): Layer buttons open one. */
function panelTable(store: Store, connection: Connection, touch: boolean): PanelTable {
  return {
    touch,
    isOpen: (id) => (store.isGroup(id) ? store.item(id)?.active === true : store.state.layers[id]?.active === true),
    name: (id) => store.item(id)?.button?.name ?? store.state.library?.groups?.[id]?.card?.name ?? undefined,
    open: (id, active) => {
      if (touch) void store.activate(connection, id, active).catch((error: Error) => console.warn(`[${id}] ${error.message}`));
    },
  };
}

/** A panel's layer as a widget reaches it (#355). */
function panelLayer(store: Store, connection: Connection, layer: string, touch: boolean): PanelLayer {
  const base = baseContext(store, connection, layer);
  return {
    touch,
    get manifest() {
      return store.manifest(store.state.layers[layer]?.layer ?? '');
    },
    get site() {
      return base.site;
    },
    get selection() {
      return base.selection;
    },
    get params() {
      return store.state.layers[layer]?.params;
    },
    get shared() {
      return store.state.layers[layer]?.shared;
    },
    select: (set, id) => touch && base.select(set, id),
    sendTool: (tool, geometry) => (touch ? base.sendTool(tool, geometry) : Promise.resolve()),
    action: (id) => (touch ? base.action(id) : Promise.resolve()),
  };
}

/** The ids a control panel may name: the layer's controls and named actions. */
function controlIds(manifest: LayerManifest | undefined): string[] {
  return [...(manifest?.controls ?? []).map((c) => c.id), ...(manifest?.actions ?? []).map((a) => a.id)];
}

/** A layer's controls and named actions as an input widget reaches them (#354). */
function panelControls(store: Store, connection: Connection, layer: string, touch: boolean): PanelControls {
  const manifest = () => store.manifest(store.state.layers[layer]?.layer ?? '');
  const send = paramSender(connection, layer, { store });
  return {
    touch,
    find(id) {
      const m = manifest();
      const named = m?.actions?.find((a) => a.id === id);
      return m?.controls?.find((c) => c.id === id) ?? (named ? { type: 'action' as const, id: named.id, label: named.label } : undefined);
    },
    value: (id) => store.state.layers[layer]?.params?.[id],
    set: (id, value) => send({ [id]: value }),
    press: (id) => void connection.request('layer.action', { layer, action: id }).catch((error: Error) => console.warn(`[${layer}] ${error.message}`)),
  };
}

/** A layer's published values with its words said in the visitors' language: only whole texts it has a translation for. */
function sayShared(shared: Record<string, unknown>, manifest: LayerManifest | undefined): Record<string, unknown> {
  if (!manifest?.locales) return shared;
  let out: Record<string, unknown> | undefined;
  for (const [key, value] of Object.entries(shared)) {
    if (typeof value !== 'string') continue;
    const said = say(value, manifest);
    if (said !== value) (out ??= { ...shared })[key] = said;
  }
  return out ?? shared;
}

/** A layer's TV panels: everything but its ribbon panels. A layer with only a `panel` function gets one tile for it. */
function layerPanels(manifest: LayerManifest): PanelSpec[] {
  if (manifest.panels) return withTeamWidgets(manifest.id, manifest.panels.filter((spec) => !spec.ribbon));
  if (!layerModule(manifest.id)?.panel) return [];
  return [{ id: 'panel', widget: 'custom', size: 'tile', title: manifest.name, props: { reads: 3 } }];
}
