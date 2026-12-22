/**
 * The parts of the controller screen around a layer (#542, from controls.ts): the About page,
 * the step strip, the legend, busy, entity, sound and guest zones, full screen and the play head.
 */
import { entityOverrides, entityValues, isVisible } from '@mrstudio/sdk';
import type { Connection, Control, EntityComparison, EntityFeature, EntitySet, LayerManifest, LegendRow, LayerState, PanelContext, PanelHandlers, TvAbout } from '@mrstudio/sdk';
import { numberScale } from './legend-scale.ts';
import type { NumberScale } from './legend-scale.ts';
import { icon } from '../editor/icons.ts';
import { LANGUAGE_NAMES, say, t } from '../shared/i18n.ts';
import type { Language } from '../shared/i18n.ts';
import { entitySender, baseContext, paramSender } from '../shared/layer-manager.ts';
import { loadEntities } from '../shared/entities.ts';
import { entityLog } from './entity-log.ts';
import { layerModule } from '../shared/registry.ts';
import { recipeHero, hasRecipeHero } from './recipe-hero.ts';
import type { Store } from '../shared/store.ts';
import { el, visibleControls, widget } from './control-widgets.ts';
import type { Widget } from './control-widgets.ts';

export interface Card {
  /** On the controller screen: the open layer's part of the centre. */
  body?: HTMLElement;
  element: HTMLElement;
  sync(state: LayerState): void;
  dispose(): void;
}

/**
 * The controller. On a phone and on the developer page it is one card per layer with
 * an on/off switch and the controls generated from its manifest. On the controller
 * screen beside the table (`right` is given) each layer is a button on the left or the
 * right side; pressing one opens that layer and closes the others, and the open layer's
 * words and controls are in the centre. The map's ambient layers have no button.
 * The layer's panels are on the dashboard canvas.
 */
/**
 * Full screen from the controller (#198). In the app the table's window goes in or out of
 * full screen; in a browser, as on the Chalmers demo, the controller's own page does.
 */
export function fullScreen(): void {
  if ((window as { __MRS_SHELL__?: boolean }).__MRS_SHELL__) {
    // The app's shell takes the address and stays on this page.
    window.location.href = '/__shell/fullscreen';
    return;
  }
  // Safari before 16.4 and WKWebView spell it with a prefix, or have none at all (#420).
  const page = document as Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };
  const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  if (document.fullscreenElement ?? page.webkitFullscreenElement) {
    if (document.exitFullscreen) void document.exitFullscreen().catch(() => {});
    else page.webkitExitFullscreen?.();
  } else if (root.requestFullscreen) void root.requestFullscreen().catch(() => {});
  else root.webkitRequestFullscreen?.();
}

/** Whether this page can go full screen: in the app's shell, or a browser that offers it (#420). */
export function canFullScreen(): boolean {
  if ((window as { __MRS_SHELL__?: boolean }).__MRS_SHELL__) return true;
  const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  return typeof root.requestFullscreen === 'function' || typeof root.webkitRequestFullscreen === 'function';
}

/**
 * The language switch (#80): the languages' codes side by side, flag-free, the current one pressed.
 * Each says its own name to a screen reader.
 */
export function languageSwitch(languages: Language[], now: Language, pick: (language: Language) => void): HTMLElement {
  const group = el('div', 'language-switch');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', t('Language'));
  for (const code of languages) {
    const press = el('button', 'language-option', code.toUpperCase());
    press.type = 'button';
    press.lang = code;
    press.title = LANGUAGE_NAMES[code];
    press.setAttribute('aria-label', LANGUAGE_NAMES[code]);
    press.setAttribute('aria-pressed', String(code === now));
    press.addEventListener('click', () => code !== now && pick(code));
    group.append(press);
  }
  return group;
}

/** The About page on the controller screen: the site's words and its credits. */
export function aboutPage(about: TvAbout, fallback: string, siteLogo: string | null): HTMLElement {
  const page = el('section', 'layer-card layer-open about-page');
  page.hidden = true;
  // The logos of the people behind the table, as the Chalmers demo has them (#198).
  const logos = (about.logos ?? (siteLogo ? [{ path: siteLogo }] : [])).filter((l) => l && typeof l.path === 'string' && l.path);
  if (logos.length > 0) {
    const row = el('div', 'about-logos');
    for (const logo of logos) {
      const image = el('img', 'about-logo');
      image.src = `/site/${logo.path.replace(/^\/+/, '')}`;
      image.alt = logo.name ?? '';
      image.addEventListener('error', () => image.remove());
      row.append(image);
    }
    page.append(row);
  }
  page.append(el('h2', 'layer-open-name', about.title ? t(about.title) : fallback));
  if (about.text) page.append(el('p', 'layer-about', t(about.text)));
  const credits = (about.credits ?? []).filter((c) => c && typeof c.name === 'string');
  if (credits.length > 0) {
    const list = el('dl', 'about-credits');
    for (const credit of credits) {
      const item = el('div', 'about-credit');
      item.append(el('dt', undefined, credit.role ? t(credit.role) : ''), el('dd', undefined, credit.name));
      if (credit.note) item.append(el('dd', 'about-note', t(credit.note)));
      list.append(item);
    }
    page.append(list);
  }
  // The maps and data on the table now, in the words their services ask for (#37).
  page.append(el('p', 'about-map'));
  return page;
}

/**
 * ◀ ▶, play and the info strip for a layer with steps (docs/contracts/present.md, Steps):
 * a slideshow's current slide (counter, and the title, caption and source of its card) and the
 * own steps of the layer on show, which Next reveals one at a time. Hidden for a layer without steps.
 */
export function stepStrip(id: string, store: Store, connection: Connection): { element: HTMLElement; sync(state: LayerState): void } {
  const strip = el('div', 'step-strip');
  strip.hidden = true;
  const nav = el('div', 'step-nav');
  const button = (label: string, name: string, run: () => void) => {
    const press = el('button', 'step-button');
    press.type = 'button';
    press.title = label;
    press.setAttribute('aria-label', label);
    press.append(icon(name, 26));
    press.addEventListener('click', run);
    nav.append(press);
    return press;
  };
  const step = (to: string) => void store.step(connection, id, to).catch(() => {});
  const previous = button(t('Previous step'), 'previous', () => step('previous'));
  const play = button(t('Play the steps'), 'play', () => {
    const playing = store.item(id)?.step?.playing ?? false;
    void store.play(connection, id, !playing).catch(() => {});
  });
  const next = button(t('Next step'), 'next', () => step('next'));
  play.classList.add('is-play');
  const words = el('div', 'step-words');
  const count = el('div', 'step-count');
  const title = el('h3', 'step-title');
  const line = el('p', 'step-line');
  const source = el('p', 'step-source');
  words.append(count, title, line, source);
  const subs = el('ol', 'step-subs');
  strip.append(nav, words, subs);
  let playing: boolean | undefined;
  return {
    element: strip,
    sync(state) {
      const at = state.step;
      strip.hidden = !at || at.count === 0;
      if (!at || at.count === 0) return;
      const sequence = isShow(state);
      // The member the slideshow shows now: its card is the slide's title, caption and source.
      const shown = sequence ? shownBy(store, id) : undefined;
      const shownState = shown ? store.item(shown) : undefined;
      const card = shown ? (store.state.library?.layers[shown]?.card ?? store.state.library?.groups[shown]?.card) : undefined;
      const shownName = shownState ? (shownState.button?.name ? t(shownState.button.name) : (store.manifest(shownState.layer)?.name ?? '')) : '';
      const words = store.manifest((sequence ? shownState?.layer : state.layer) ?? state.layer);
      count.textContent = sequence ? t('{n} of {count}', { n: Math.min(at.index + 1, at.count), count: at.count }) : t('{n} of {count} shown', { n: at.index, count: at.count });
      title.textContent = card?.name ? say(card.name, words) : shownName;
      title.hidden = !title.textContent;
      line.textContent = say(card?.description ?? '', words);
      line.hidden = !line.textContent;
      source.textContent = card?.source ? t('Source: {source}', { source: card.source }) : '';
      source.hidden = !card?.source;
      // Its own steps: the slideshow mirrors the shown layer's; any other layer has its own.
      const sub = sequence ? store.group(id)?.step?.own : { index: at.index, count: at.count };
      const names = (sequence ? shownState?.step?.titles : at.titles) ?? [];
      subs.hidden = !sub || sub.count === 0 || (sequence === false && names.length === 0);
      if (sub && sub.count > 0) {
        const items = Array.from({ length: sub.count }, (_, i) => {
          const item = el('li', 'step-sub', names[i] ? say(names[i]!, store.manifest((shownState ?? state).layer)) : String(i + 1));
          item.classList.toggle('is-shown', i < sub.index);
          item.classList.toggle('is-current', i === sub.index - 1);
          return item;
        });
        subs.replaceChildren(...items);
      }
      previous.disabled = sequence ? at.index === 0 && (sub?.index ?? 0) === 0 && store.group(id)?.settings?.loop === false : at.index === 0;
      next.disabled = !sequence && at.index >= at.count;
      // A layer may leave Play out, for phases a guide shows one at a time (#1129).
      play.style.display = !sequence && (state.shared as { steps_play?: unknown } | undefined)?.steps_play === false ? 'none' : '';
      if (playing !== at.playing) {
        playing = at.playing;
        play.replaceChildren(icon(at.playing ? 'pause' : 'play', 26));
        play.title = at.playing ? t('Pause the steps') : t('Play the steps');
        play.setAttribute('aria-label', play.title);
        play.setAttribute('aria-pressed', String(at.playing));
      }
    },
  };
}

/** Whether a button is a slideshow (see `groupItem`). */
const isShow = (state: LayerState) => state.layer === 'group:slideshow';

/** The member a slideshow shows now, or undefined. */
function shownBy(store: Store, show: string): string | undefined {
  const group = store.group(show);
  return group?.step ? group.members[group.step.index] : undefined;
}

/**
 * A reveal's drawing a visitor steers, such as a Magnifier's glass or a Reveal line, inside an
 * open set (#658): its hero and controls show under the set's, as the Lindholmen artwork had its glass.
 */
function steeredItem(store: Store, parent: string): string | undefined {
  return store.state.scene.find((other) => {
    const item = store.state.layers[other];
    return other !== parent && item?.by === parent && item.active && Boolean(item.shape_of);
  });
}

/** A layer's legend rows: what it published (`ctx.legend`), otherwise its layer.json's. */
function legendRows(store: Store, id: string): LegendRow[] {
  const state = store.state.layers[id];
  if (!state) return [];
  const published = (state.shared as { legend?: unknown } | undefined)?.legend;
  const rows = Array.isArray(published) && published.length > 0 ? (published as LegendRow[]) : (store.manifest(state.layer)?.legend ?? []);
  return rows.filter((row) => row && typeof row.label === 'string');
}

/** What an item is called on the controller: its button's name, else its layer's. */
function itemName(store: Store, id: string): string {
  const state = store.state.layers[id];
  return String(state?.button?.name || (state ? store.manifest(state.layer)?.name : '') || '');
}

/**
 * The legend zone of the stage (#76): big swatches for what is on the table. The rows come
 * from what the layer published (`ctx.legend`, or a `legend` list in `shared`), otherwise from
 * layer.json. A slideshow shows the legend of the layer on show. Rows named by the sub-steps
 * follow the reveal: those still to come are faint, and the one just revealed is marked.
 */
export function legendZone(id: string, store: Store): { element: HTMLElement; sync(state: LayerState): boolean } {
  const zone = el('ul', 'stage-legend');
  zone.setAttribute('aria-label', t('Legend'));
  zone.hidden = true;
  let drawn = '';
  // In `auto` a legend that would make the centre scroll gets small swatches in columns (#660),
  // so a 46" controller shows the whole layer at once.
  // Once small it stays small until the rows or the screen change, so it does not flicker.
  const fit = (again: boolean) => {
    if (zone.dataset.mode !== 'auto') {
      zone.classList.toggle('is-compact', zone.dataset.mode === 'compact');
      return;
    }
    if (again) zone.classList.remove('is-compact');
    const box = zone.closest<HTMLElement>('.open-layers');
    if (!box || zone.hidden || zone.classList.contains('is-compact')) return;
    if (box.scrollHeight > box.clientHeight + 1) zone.classList.add('is-compact');
  };
  // Tells the editor when the open layer's controls still scroll (#660), so the author can pick a
  // smaller legend or fewer rows. The controller in the editor is laid out like the TV.
  let told = '';
  const tell = () => {
    const box = zone.closest<HTMLElement>('.open-layers');
    if (!box || box.clientHeight === 0 || window.parent === window) return;
    // Only when the legend is what makes it scroll: without it the centre would fit. A few pixels
    // are not worth a warning, and a card shown alongside is not the legend's doing (#1079, #1082).
    const over = box.scrollHeight - box.clientHeight;
    const report = { type: 'mrs-legend-fit', layer: id, scrolls: !zone.hidden && over > 12 && over <= zone.offsetHeight, mode: zone.dataset.mode ?? 'auto' };
    const key = JSON.stringify(report);
    if (key === told) return;
    told = key;
    window.parent.postMessage(report, location.origin);
  };
  let fitting = 0;
  let again = false;
  // The centre also changes without this layer changing: a card at rest shows alongside, a hero
  // draws (#1082: Sketch alongside pushed the centre into scrolling, the legend stayed large and the
  // editor blamed it). Any child of the centre changing size checks the fit again.
  let watched: Element | null = null;
  const watch = () => {
    const box = zone.closest('.open-layers');
    if (!box || box === watched || typeof ResizeObserver === 'undefined') return;
    watched = box;
    const sized = new ResizeObserver(() => {
      if (!zone.hidden) queueFit(false);
    });
    for (const child of box.children) sized.observe(child);
    new MutationObserver((changes) => {
      for (const change of changes) for (const node of change.addedNodes) if (node instanceof Element) sized.observe(node);
    }).observe(box, { childList: true });
  };
  const queueFit = (fresh = false) => {
    again ||= fresh;
    clearTimeout(fitting);
    fitting = window.setTimeout(() => {
      watch();
      fit(again);
      again = false;
      tell();
    }, 0);
  };
  window.addEventListener('resize', () => queueFit(true));
  return {
    element: zone,
    sync(state) {
      const source = (isShow(state) ? shownBy(store, id) : undefined) ?? id;
      const from = source ? store.state.layers[source] : undefined;
      const shared = (from?.shared ?? {}) as { legend?: unknown; legend_highlight?: unknown; legend_shown?: unknown };
      const own = source ? legendRows(store, source) : [];
      // A reveal's drawing with no legend of its own (an X-ray glass, a Reveal line, #637) shows its
      // items' legends, each under the item's name when more than one has rows.
      const items = own.length > 0 || !source ? [] : store.state.scene.filter((other) => other !== source && store.state.layers[other]?.by === source);
      // Each item's own "Legend on the controller" counts here too: No legend leaves its rows out.
      const parts = items
        .filter((item) => store.state.layers[item]?.button?.legend !== 'off')
        .map((item) => ({ name: itemName(store, item), rows: legendRows(store, item), mode: store.state.layers[item]?.button?.legend }))
        .filter((part) => part.rows.length > 0);
      const rows =
        own.length > 0 || parts.length === 0
          ? own
          : parts.flatMap(({ name, rows }) => rows.map((row) => (parts.length > 1 && name ? { ...row, id: `${name}/${row.id ?? row.label}`, group: row.group ? `${name}: ${row.group}` : name } : row)));
      const key = (row: LegendRow) => row.id ?? row.label;
      // The reveal: sub-steps named like the rows say which rows are on the table yet.
      const titles = from?.step?.titles ?? [];
      const revealed = from?.step && titles.length > 0 ? Math.min(from.step.index, titles.length) : 0;
      const partial = revealed > 0 && revealed < titles.length;
      const listed = Array.isArray(shared.legend_shown) ? new Set((shared.legend_shown as string[]).map(String)) : undefined;
      const current = typeof shared.legend_highlight === 'string' ? shared.legend_highlight : revealed > 0 ? titles[revealed - 1] : undefined;
      const look = rows.map((row) => {
        const index = titles.indexOf(row.label);
        const waiting = listed ? !listed.has(key(row)) : partial && index >= revealed;
        return { row, waiting, current: current !== undefined && (key(row) === current || row.label === current) };
      });
      // The table's choice for this layer (#660): the shown layer's own, else the open one's.
      // A reveal's legend made of its items' takes their size when they agree on one.
      const theirs = own.length === 0 && parts.length > 0 && parts.every((part) => part.mode && part.mode === parts[0]!.mode) ? parts[0]!.mode : undefined;
      const mode = from?.button?.legend ?? theirs ?? state.button?.legend ?? 'auto';
      zone.hidden = rows.length === 0 || mode === 'off';
      zone.dataset.mode = mode;
      // When the rows name the sub-steps, the legend shows the reveal and the strip's row of names steps aside.
      const follows = rows.some((row) => titles.includes(row.label));
      const next = JSON.stringify([look, mode]);
      // The centre may have grown since (a hero drew, a panel opened): check again, without starting over.
      queueFit(next !== drawn);
      if (next === drawn) return follows;
      drawn = next;
      // Rows of one scale sit under its heading (#622), each scale in a box of its own (#1019), so
      // soil depth and rock height read as two legends, not one list.
      const manifest = from ? store.manifest(from.layer) : undefined;
      const rowItem = ({ row, waiting, current: now }: (typeof look)[number]) => {
        const item = el('li', 'legend-row');
        item.classList.toggle('is-waiting', waiting);
        item.classList.toggle('is-current', now);
        const swatch = el('i', 'legend-swatch');
        swatch.dataset.shape = row.shape ?? 'fill';
        if (row.color) swatch.style.setProperty('--swatch', row.color);
        item.append(swatch, el('span', 'legend-label', say(row.label, manifest)));
        return item;
      };
      // A run of number classes or a ramp reads as one bar of joined colours, low to high, with its
      // ranges under it and the unit once in the heading (#1223), as noise and flood maps print theirs.
      const scaleItem = (run: typeof look, scale: NumberScale) => {
        const item = el('li', 'legend-scale');
        item.classList.toggle('is-smooth', scale.smooth);
        item.style.setProperty('--cells', String(run.length));
        // A smooth ramp is one gradient through its colours, its values spread from end to end.
        if (scale.smooth) item.style.setProperty('--ramp', `linear-gradient(to right, ${run.map(({ row }) => row.color).join(', ')})`);
        const bar = el('div', 'legend-scale-bar');
        const labels = el('div', 'legend-scale-labels');
        run.forEach(({ row, waiting, current: now }, i) => {
          const cell = el('i', 'legend-cell');
          cell.style.setProperty('--swatch', row.color ?? 'var(--accent)');
          cell.classList.toggle('is-waiting', waiting);
          cell.classList.toggle('is-current', now);
          bar.append(cell);
          const label = el('span', 'legend-scale-label', scale.labels[i]!);
          label.classList.toggle('is-waiting', waiting);
          label.classList.toggle('is-current', now);
          labels.append(label);
        });
        item.append(bar, labels);
        return item;
      };
      const children: HTMLElement[] = [];
      // Rows in runs of one group (or none), in their order.
      const runs: (typeof look)[] = [];
      for (const entry of look) {
        const last = runs[runs.length - 1];
        if (last && (last[0]!.row.group ?? '') === (entry.row.group ?? '')) last.push(entry);
        else runs.push([entry]);
      }
      for (const run of runs) {
        const group = run[0]!.row.group;
        const scale = numberScale(run.map((entry) => entry.row));
        const heading = group ? say(group, manifest) : '';
        const title = scale?.unit ? (heading ? `${heading} (${scale.unit})` : scale.unit) : heading;
        if (!title) {
          children.push(...(scale ? [scaleItem(run, scale)] : run.map(rowItem)));
          continue;
        }
        const outer = el('li', 'legend-box');
        const rows = el('ul', 'legend-box-rows');
        rows.append(...(scale ? [scaleItem(run, scale)] : run.map(rowItem)));
        outer.append(el('div', 'legend-group', title), rows);
        children.push(outer);
      }
      zone.replaceChildren(...children);
      return follows;
    },
  };
}

/**
 * What a layer is waiting for (#278): `busy: { label, progress }` published while a service
 * works, shown under the layer's name with a bar, so no layer draws its own spinner.
 */
export function busyZone(store: Store): { element: HTMLElement; sync(state: LayerState): void } {
  const zone = el('div', 'stage-busy');
  zone.setAttribute('role', 'status');
  zone.hidden = true;
  const label = el('span', 'stage-busy-label');
  const bar = el('span', 'stage-busy-bar');
  const fill = el('i');
  bar.append(fill);
  zone.append(label, bar);
  return {
    element: zone,
    sync(state) {
      const busy = state.shared?.busy as { label?: unknown; progress?: unknown } | null | undefined;
      const on = Boolean(busy && typeof busy.label === 'string');
      zone.hidden = !on;
      if (!on) return;
      label.textContent = say(String(busy!.label), store.manifest(state.layer));
      const progress = typeof busy!.progress === 'number' ? Math.max(0, Math.min(1, busy!.progress)) : undefined;
      bar.classList.toggle('is-open', progress === undefined);
      fill.style.width = progress === undefined ? '' : `${Math.round(progress * 100)}%`;
    },
  };
}

/**
 * The entity inspector (#279): for each of a layer's entity sets, the picked entity's name and
 * its own controls, a list to pick one without the table, Back to default, and "Apply to all
 * of <group>" when the set has a group. Picks and values go through the host, so the table, the
 * editor and every controller agree. No layer code takes part.
 */
export function entityZone(id: string, manifest: LayerManifest, store: Store, connection: Connection): { element: HTMLElement; sync(state: LayerState): void } {
  const zone = el('div', 'stage-entities');
  const sets = manifest.entities ?? [];
  zone.hidden = sets.length === 0;
  const setEntity = entitySender(connection, id);
  const parts = sets.map((set) => entitySetPart(id, set, manifest, store, connection, setEntity));
  zone.append(...parts.map((part) => part.element));
  return {
    element: zone,
    sync(state) {
      for (const part of parts) part.sync(state);
    },
  };
}

function entitySetPart(
  id: string,
  set: EntitySet,
  manifest: LayerManifest,
  store: Store,
  connection: Connection,
  setEntity: (set: string, ids: string | string[], values: Record<string, unknown> | null) => void,
): { element: HTMLElement; sync(state: LayerState): void } {
  const part = el('section', 'entity-set');
  part.dataset.set = set.id;
  const kind = say(set.name ?? 'Item', manifest);
  const head = el('header', 'entity-head');
  const words = el('div', 'entity-words');
  const kicker = el('span', 'entity-kicker', kind);
  const name = el('h3', 'entity-name');
  // A set only read (Tap to read, #1045) is picked on the table alone: no list beside the card.
  const readOnly = (set.controls ?? []).length === 0;
  const hint = el('p', 'entity-hint', readOnly ? t('Tap one on the table.') : t('Tap one on the table, or choose it from the list.'));
  words.append(kicker, name, hint);
  const list = el('select', 'entity-list');
  list.setAttribute('aria-label', t('Choose a {thing}', { thing: kind.toLowerCase() }));
  // The headline (#1045): one fact read big, a badge in the picked one's colour on the table.
  const badge = el('div', 'entity-badge');
  badge.hidden = true;
  const badgeValue = el('strong', 'entity-badge-value');
  const badgeLabel = el('span', 'entity-badge-label');
  badge.append(badgeValue, badgeLabel);
  head.append(badge, words, ...(readOnly ? [] : [list]));
  const controls = el('div', 'controls entity-controls');
  const actions = el('div', 'entity-actions');
  const reset = el('button', 'entity-button', t('Back to default'));
  reset.type = 'button';
  const all = el('button', 'entity-button');
  all.type = 'button';
  const count = el('span', 'entity-count');
  actions.append(reset, all, count);
  // Tap to read (#38): the picked one's facts, read only.
  const facts = el('dl', 'entity-facts');
  facts.hidden = true;
  // A log of layers under the picked one (#602): a well's soil and rock, from the top down.
  const log = set.log ? entityLog(store.state.site, set.log) : null;
  // Numbers against the rest of the set (#1045): a strip from the lowest to the highest.
  const compared = el('div', 'entity-compared');
  compared.hidden = true;
  part.append(head, compared, facts, ...(log ? [log.element] : []), controls, actions);
  if ((set.controls ?? []).length === 0) actions.hidden = true;

  let features: EntityFeature[] = [];
  let picked: string | null = null;
  const widgets = (set.controls ?? []).map((control) =>
    widget(
      { ...control, label: say(control.label, manifest) } as Control,
      (value) => picked !== null && setEntity(set.id, picked, { [control.id]: value }),
      () => {},
    ),
  );
  controls.append(...widgets.map((w) => w.row));
  list.addEventListener('change', () => {
    void connection.request('layer.select', { layer: id, set: set.id, id: list.value || null }).catch(() => {});
  });
  reset.addEventListener('click', () => picked !== null && setEntity(set.id, picked, null));
  all.addEventListener('click', () => {
    const feature = features.find((f) => f.id === picked);
    if (!feature?.group) return;
    const ids = features.filter((f) => f.group === feature.group).map((f) => f.id);
    setEntity(set.id, ids, entityValues(set, store.layer(id).params, feature.id));
  });

  let listed = '';
  let opened: string | null = null;
  const sync = (state: LayerState) => {
    const selection = state.selection?.set === set.id ? state.selection.id : null;
    picked = selection;
    const feature = features.find((f) => f.id === selection);
    const changed = Object.keys(entityOverrides(state.params, set.id));
    const key = JSON.stringify([features.length, changed]);
    if (key !== listed) {
      listed = key;
      const marked = new Set(changed);
      const choose = el('option', undefined, t('Choose…'));
      choose.value = '';
      const options = [...features]
        .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))
        .map((f) => {
          const option = el('option', undefined, marked.has(f.id) ? `${f.label} •` : f.label);
          option.value = f.id;
          return option;
        });
      list.replaceChildren(choose, ...options);
    }
    list.value = selection ?? '';
    part.classList.toggle('is-picked', selection !== null);
    name.textContent = feature?.label ?? selection ?? '';
    name.hidden = selection === null;
    hint.hidden = selection !== null;
    const head = feature?.headline;
    badge.hidden = !head;
    if (head) {
      badgeValue.textContent = head.value;
      badgeLabel.textContent = say(head.label, manifest);
      part.style.setProperty('--badge', head.colour ?? 'var(--accent, #ffb84d)');
      badge.classList.toggle('is-dark', head.colour ? darkColour(head.colour) : false);
      badge.classList.toggle('is-long', head.value.length > 3);
    }
    compared.hidden = !feature?.compared?.length;
    compared.replaceChildren(...(feature?.compared ?? []).map((c) => comparisonRow(c, manifest)));
    // A new pick opens the card again, so the eye sees it change (#1045).
    if (selection !== opened) {
      opened = selection;
      part.classList.remove('is-opening');
      if (selection !== null) {
        void part.offsetWidth;
        part.classList.add('is-opening');
      }
    }
    const rows = feature?.facts ?? [];
    facts.hidden = rows.length === 0;
    facts.replaceChildren(...rows.flatMap(([term, value]) => [el('dt', undefined, say(term, manifest)), el('dd', undefined, value)]));
    log?.show(selection);
    controls.hidden = selection === null;
    const values = selection !== null ? entityValues(set, state.params, selection) : {};
    for (const w of widgets) {
      w.row.hidden = !isVisible(w.control, values);
      w.sync(values[w.control.id], values);
    }
    reset.hidden = selection === null || !changed.includes(selection);
    all.hidden = selection === null || !feature?.group;
    if (feature?.group) all.textContent = t('Apply to all of {group}', { group: feature.group });
    count.textContent = changed.length > 0 ? t('{count} changed', { count: changed.length }) : '';
  };
  void loadEntities(store.state.site, set).then((list) => {
    features = list;
    sync(store.layer(id));
  });
  return { element: part, sync };
}

/** One number of the picked entity against the rest of its set (#1045): the value, a strip and a line of words. */
function comparisonRow(c: EntityComparison, manifest: LayerManifest): HTMLElement {
  const row = el('div', 'entity-compare');
  const top = el('div', 'entity-compare-top');
  top.append(el('span', 'entity-compare-label', say(c.label, manifest)), el('strong', 'entity-compare-value', c.value));
  const strip = el('div', 'entity-strip');
  strip.setAttribute('aria-hidden', 'true');
  const middle = el('span', 'entity-strip-middle');
  middle.style.left = `${(c.middle * 100).toFixed(1)}%`;
  const dot = el('span', 'entity-strip-dot');
  dot.style.setProperty('--at', `${(c.at * 100).toFixed(1)}%`);
  strip.append(middle, dot);
  const ends = el('div', 'entity-strip-ends');
  ends.append(el('span', undefined, c.lowest), el('span', undefined, t('middle {value}', { value: c.middleValue })), el('span', undefined, c.highest));
  const share = Math.round(c.lower * 100);
  const said =
    c.lower === 0 ? t('The lowest of the {count} on the table', { count: c.others + 1 })
    : c.lower === 1 ? t('The highest of the {count} on the table', { count: c.others + 1 })
    : t('Higher than {share} % of the {count} others on the table', { share, count: c.others });
  const words = el('p', 'entity-compare-words', said);
  row.append(top, strip, ends, words);
  return row;
}

/** Whether a CSS colour (#rrggbb or rgb()/rgba()) is dark enough to want white words on it. */
function darkColour(colour: string): boolean {
  const hex = /^#([0-9a-f]{6})$/i.exec(colour);
  const parts = hex ? [0, 2, 4].map((i) => parseInt(hex[1]!.slice(i, i + 2), 16)) : (colour.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
  if (parts.length < 3) return false;
  const [r, g, b] = parts.map((v) => {
    const c = v! / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! < 0.35;
}

/** A sound a layer published for the controller (#150). */
interface SoundRow {
  id: string;
  label: string;
  colour: string;
  at: [number, number];
  playing: boolean;
}

/**
 * Sound cards (#150): one card per sound a layer published (`shared.sounds`), in the point's
 * colour, lit while it plays. Tapping a card plays that sound on the table, through the layer's
 * `sound` tool at the point. A slideshow shows the cards of the layer on show.
 */
export function soundZone(id: string, store: Store, connection: Connection): { element: HTMLElement; sync(state: LayerState): void } {
  const zone = el('div', 'stage-sounds');
  zone.setAttribute('aria-label', t('Sounds'));
  zone.hidden = true;
  let drawn = '';
  return {
    element: zone,
    sync(state) {
      const source = (isShow(state) ? shownBy(store, id) : undefined) ?? id;
      const from = store.state.layers[source];
      const list = (from?.shared as { sounds?: unknown } | undefined)?.sounds;
      const rows = Array.isArray(list) ? (list as SoundRow[]).filter((row) => row && typeof row.label === 'string' && Array.isArray(row.at)) : [];
      zone.hidden = rows.length === 0;
      const next = JSON.stringify([source, rows]);
      if (next === drawn) return;
      drawn = next;
      zone.replaceChildren(
        ...rows.slice(0, 12).map((row) => {
          const card = el('button', 'sound-card') as HTMLButtonElement;
          card.type = 'button';
          card.classList.toggle('is-playing', Boolean(row.playing));
          card.style.setProperty('--sound', row.colour || 'var(--accent)');
          card.setAttribute('aria-pressed', String(Boolean(row.playing)));
          const dot = el('i', 'sound-dot');
          const words = el('span', 'sound-words');
          words.append(el('b', undefined, row.label), el('small', undefined, row.playing ? t('Playing') : t('Tap to play')));
          card.append(dot, words);
          card.addEventListener('click', () => {
            void connection.request('tool.input', { layer: source, tool: 'sound', geometry: { type: 'Point', coordinates: row.at } }).catch(() => {});
          });
          return card;
        }),
      );
    },
  };
}

/**
 * The layer a slideshow is showing, as the controller has it when opened from its own button (#552):
 * its hero (the Magnifier's navigator, the reveal line's pad, Sunlight's sky) and its primary and
 * secondary controls, under the step strip. Rebuilt when the step shows another layer.
 */
export function guestZone(id: string, store: Store, connection: Connection): { element: HTMLElement; sync(state: LayerState): void; dispose(): void } {
  const zone = el('div', 'stage-guest');
  zone.hidden = true;
  let guest: { id: string; sync(): void; dispose(): void } | undefined;
  const build = (shown: string): NonNullable<typeof guest> | undefined => {
    const state = store.state.layers[shown];
    const manifest = state ? store.manifest(state.layer) : undefined;
    if (!state || !manifest || manifest.hidesAtRest || manifest.category === 'media') return undefined;
    const cleanups: (() => void)[] = [];
    const parts: HTMLElement[] = [];
    let heroHandlers: PanelHandlers | void = undefined;
    const module = layerModule(manifest.id);
    const heroOf =
      module?.hero ??
      (!module && hasRecipeHero(manifest.recipe) ? (ctx: PanelContext, place: HTMLElement) => recipeHero(ctx, place, () => store.manifest(manifest.id)?.recipe, () => store.state.layers[manifest.id]?.step?.index ?? 0) : undefined);
    if (heroOf) {
      const hero = el('div', 'layer-hero');
      const ctx: PanelContext = Object.assign(Object.create(baseContext(store, connection, shown)), {
        panel: 'hero',
        onCleanup: (cleanup: () => void) => cleanups.push(cleanup),
      });
      try {
        heroHandlers = heroOf(ctx, hero);
        parts.push(hero);
      } catch (error) {
        console.error(`[${shown}] hero`, error);
      }
    }
    const send = paramSender(connection, shown, { store });
    const widgets = visibleControls(manifest.controls)
      .filter((control) => (control.tier ?? 'secondary') !== 'more')
      .map((control) =>
        widget(
          control,
          (value) => send({ [control.id]: value }),
          (words) => void connection.request('layer.action', { layer: shown, action: control.id, ...(words ? { words } : {}) }).catch(() => {}),
        ),
      );
    const primary = el('div', 'controls controls-primary');
    const rest = el('div', 'controls');
    primary.append(...widgets.filter((w) => w.control.tier === 'primary').map((w) => w.row));
    rest.append(...widgets.filter((w) => w.control.tier !== 'primary').map((w) => w.row));
    for (const group of [primary, rest]) if (group.childElementCount > 0) parts.push(group);
    if (parts.length === 0) return undefined;
    zone.replaceChildren(...parts);
    const update = () => {
      const now = store.state.layers[shown];
      if (!now) return;
      for (const w of widgets) {
        w.row.hidden = !isVisible(w.control, now.params) || Boolean(now.hide?.includes(w.control.id));
        w.sync(clockParam(store, shown, w.control, now.params), now.params, now.shared);
      }
      try {
        heroHandlers?.update?.();
      } catch (error) {
        console.error(`[${shown}] hero`, error);
      }
    };
    const stopClock = store.onClock((layer) => {
      if (layer !== shown) return;
      followClock(store, shown, widgets);
      try {
        heroHandlers?.update?.();
      } catch (error) {
        console.error(`[${shown}] hero`, error);
      }
    });
    return {
      id: shown,
      sync: update,
      dispose: () => {
        stopClock();
        for (const cleanup of cleanups) cleanup();
        zone.replaceChildren();
      },
    };
  };
  return {
    element: zone,
    sync(state) {
      const shown = !state.active ? undefined : isShow(state) ? shownBy(store, id) : steeredItem(store, id);
      if (guest?.id !== shown) {
        guest?.dispose();
        guest = shown ? build(shown) : undefined;
      }
      zone.hidden = !guest;
      // A steered item's glass stands in for the layer's own picture, so the glass gets the room (#658).
      zone.toggleAttribute('data-steered', Boolean(guest && !isShow(state)));
      guest?.sync();
    },
    dispose() {
      guest?.dispose();
      guest = undefined;
    },
  };
}

/** A control's value to show: for the layer's time control, the play head while it runs (#373). */
export function clockParam(store: Store, id: string, control: Control, params: Record<string, unknown>): unknown {
  return control.clock === 'hour' || control.clock === 'progress' ? store.paramsNow(id)[control.id] : params[control.id];
}

/** Moves a layer's time slider to the play head (#373). A slider under a finger stays where it is. */
export function followClock(store: Store, id: string, widgets: Widget[]): void {
  const state = store.state.layers[id];
  if (!state) return;
  for (const w of widgets) {
    if (w.control.clock === 'hour' || w.control.clock === 'progress') w.sync(clockParam(store, id, w.control, state.params), state.params, state.shared);
  }
}
