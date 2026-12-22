// New layer (#1031): the one way to make a layer (docs/authoring-model.md, "The verbs"). A layer
// starts from what the library has ("Show this dataset…") or from a question ("Where does the sun
// fall?"), which makes the analysis and its layer together. Map life and the tools for visitors
// are here too. Data comes in through the Data tab, never here: this dialog only reads the library.

import { FEED_PRESETS, TEST_DATA, WEB_MAPS, type WebMap, WEB_MAP_THEMES, knownNeeds, webMapCovers } from '@mrstudio/sdk';
import type { AnalysisReadiness, KnownKind, LayerManifest, Shapes, SiteFeed, TestDataDef } from '@mrstudio/sdk';

import { el, isAmbient } from '../../controller/controls.ts';
import { MEDIA_KINDS, SOURCE_KINDS, fileTitle, mediaItems, onMediaChanged, onlineSources, titleOf, valueOf } from '../../shared/media.ts';
import type { MediaItem, SourceItem } from '../../shared/media.ts';
import type { Store } from '../../shared/store.ts';
import { icon } from '../icons.ts';
import { targetFor } from '../data/importer.ts';

export type NewLayerSection = 'data' | 'maps' | 'question' | 'life' | 'visitors';

export const SECTIONS: { id: NewLayerSection; title: string; about: string }[] = [
  { id: 'data', title: 'Show your data', about: 'A layer that draws something in the library: places and shapes, a raster, a drawing, a picture, a video, a data feed or a web map.' },
  { id: 'maps', title: 'Web maps', about: 'Open maps that come with MR Studio, no key needed: picked for what they tell about a place and how they read on a table. Credited on the table.' },
  { id: 'question', title: 'Ask a question', about: 'The table works the answer out from its known data and shows it. Greyed out until the data it needs is in.' },
  { id: 'life', title: 'Map life', about: 'Always on, with no button: it goes onto the map at rest.' },
  { id: 'visitors', title: 'For visitors', about: 'Tools visitors use at the table and on their phones, and test data to try a look on.' },
];

/**
 * Core layers this dialog does not offer as cards of their own. Lens and swipe are a reveal's
 * drawing (Home › Make reveal); Map data, Picture or video, Masterplan and Video walk start from
 * an item of the library, under Show your data.
 */
const FROM_LIBRARY = new Set(['lens', 'swipe', 'media', 'plan', 'walkthrough']);

/** The question a layer that is not an analysis answers, in New layer's words. */
const QUESTIONS: Record<string, string> = {
  mobility: 'How do people move through the day?',
};

/** Where a core layer sits in the dialog, or null when it starts from the library. */
export function sectionOf(manifest: LayerManifest): NewLayerSection | null {
  if (FROM_LIBRARY.has(manifest.id) || manifest.recipe) return null;
  if (manifest.analysis || QUESTIONS[manifest.id]) return 'question';
  if (manifest.category === 'base' || isAmbient(manifest)) return 'life';
  if (manifest.id === 'wms') return 'data';
  return 'visitors';
}

/** The known data a layer needs that this table does not have yet. */
export function missingData(store: Store, manifest: LayerManifest): KnownKind[] {
  const data = store.state.site.data ?? {};
  return knownNeeds(manifest).filter((name) => !(name in data));
}

/** Words for a list of known kinds: "streets", "buildings and trees". */
function needWords(names: readonly string[]): string {
  const words = names.map((name) => targetFor(name)?.name.toLowerCase() ?? name);
  return words.length <= 1 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

/** What New layer needs from the editor. */
export interface NewLayerHost {
  store: Store;
  shell: HTMLElement;
  /** Adds a core layer, set to these settings and named, selects it and opens it. Without settings it asks first when the table has one already. */
  add(manifest: LayerManifest, into?: string, settings?: Record<string, unknown>, name?: string): Promise<void>;
  /** Where map life goes: the group being worked inside, or the map at rest (undefined). */
  lifeInto(): { id?: string; name: string };
  /** Opens Add data, for one kind of known data when given. */
  addData(known?: string): void;
  /** A layer drawn from one of the table's datasets, started with the look that fits it. */
  fromDataset(name: string, raster?: boolean): Promise<void>;
  /** A layer of one of the table's data feeds. */
  fromFeed(name: string, feed: SiteFeed): Promise<void>;
  /** A picture over the table, placed by the edges its side file gives (overlay.png and overlay.json, #52). */
  placeBySideFile(path: string): Promise<void>;
  /** A ready-made feed and its layer in one step. */
  fromPreset(id: string): Promise<void>;
  /** Makes test data and a layer showing it, and says so when it cannot. */
  testData(def: TestDataDef): Promise<void>;
  /** The table's vector and raster datasets. */
  datasets(): { vector: { name: string; path: string }[]; raster: { name: string; path: string }[] };
  /** A dataset's shapes in table metres, to draw its card; null when it has none. */
  shapes(name: string): Promise<Shapes | null>;
  describe(shapes: Shapes): string;
  /** The table's size in metres. */
  extent(): { width: number; height: number };
  /** Where a new layer goes, in words: "After Wind, under Simulations." */
  placeWords(many?: boolean): string;
  /** Makes several in one trip, in the order given, each right after the one before. */
  trip(runs: (() => Promise<unknown> | unknown)[]): Promise<void>;
}

const SVG = 'http://www.w3.org/2000/svg';

/**
 * A dataset drawn small, as it lies on the table: areas filled, lines stroked, points as dots.
 * At most a few thousand vertices, so a big file still draws at once.
 */
export function shapesThumbnail(shapes: Shapes, extent: { width: number; height: number }): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${extent.width} ${extent.height}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
  svg.setAttribute('class', 'lg-shapes');
  svg.setAttribute('aria-hidden', 'true');
  const unit = Math.max(extent.width, extent.height) / 240;
  const path = (d: string, cls: string) => {
    const node = document.createElementNS(SVG, 'path');
    node.setAttribute('d', d);
    node.setAttribute('class', cls);
    svg.append(node);
  };
  let budget = 6000;
  const ring = (points: readonly (readonly number[])[]) => {
    const step = Math.max(1, Math.ceil(points.length / 60));
    let d = '';
    for (let i = 0; i < points.length; i += step) {
      const p = points[i]!;
      d += `${i === 0 ? 'M' : 'L'}${p[0]!.toFixed(1)} ${p[1]!.toFixed(1)}`;
      budget--;
    }
    return d;
  };
  let areas = '';
  for (const area of shapes.areas) {
    if (budget <= 0) break;
    for (const polygon of area.polygons) areas += `${ring(polygon[0] ?? [])}Z`;
  }
  if (areas) path(areas, 'is-area');
  let lines = '';
  for (const line of shapes.paths) {
    if (budget <= 0) break;
    lines += ring(line.points);
  }
  if (lines) {
    path(lines, 'is-line');
    svg.lastElementChild!.setAttribute('stroke-width', String(unit * 1.2));
  }
  let dots = '';
  const r = unit * 2.2;
  for (const spot of shapes.spots.slice(0, 1500)) {
    const [x, y] = spot.point;
    dots += `M${(x - r).toFixed(1)} ${y.toFixed(1)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
  }
  if (dots) path(dots, 'is-dot');
  return svg;
}

/** The picture on a card: a drawing of the data, a picture of the file, the layer's preview, or its icon on a soft tile. */
/** True when a map picture is (almost) all see-through: the map has nothing at this place. */
function drawsNothing(img: HTMLImageElement): boolean {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 48;
    canvas.height = 48;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    if (!g) return false;
    g.drawImage(img, 0, 0, 48, 48);
    const { data } = g.getImageData(0, 0, 48, 48);
    let drawn = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]! > 24) drawn++;
    return drawn < 6;
  } catch {
    return false;
  }
}

function picture(options: { preview?: string | null; image?: string; iconName?: string; tone: NewLayerSection; drawing?: Promise<SVGSVGElement | null> }): HTMLElement {
  const box = el('span', `lg-picture is-${options.tone}`);
  void options.drawing?.then((svg) => {
    if (!svg) return;
    box.append(svg);
    box.classList.add('has-picture');
  });
  const fallback = el('span', 'lg-picture-icon');
  fallback.append(icon(options.iconName, 30));
  box.append(fallback);
  const src = options.image ?? (options.preview ? `/previews/${options.preview}.webp` : null);
  if (src) {
    const img = el('img');
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.addEventListener('load', () => box.classList.add('has-picture'));
    img.addEventListener('error', () => img.remove());
    img.src = src;
    box.append(img);
  }
  return box;
}

interface Card {
  section: NewLayerSection;
  element: HTMLElement;
  words: string;
}

interface CardOptions {
  section: NewLayerSection;
  title: string;
  about: string;
  preview?: string | null;
  image?: string;
  drawing?: Promise<SVGSVGElement | null>;
  small?: boolean;
  iconName?: string;
  tag?: string;
  /** What is missing, with the one click that brings it in. */
  need?: { text: string; action?: { label: string; run(): void } };
  /** A second way to show the same thing ("as a video walk"). */
  also?: { label: string; run(): void | Promise<void> };
  onPick?: () => void | Promise<void>;
  /** Map life stays open after a pick, so several go in one visit. */
  keepOpen?: boolean;
  layer?: string;
  data?: string;
}

/** What New layer's parts share: the dialog's pieces and what is ticked in it. */
interface NewLayerState {
  host: NewLayerHost;
  start?: NewLayerSection;
  /** Data just added (#1203): dataset names and media paths, marked and shown first. */
  fresh?: readonly string[];
  store: Store;
  dialog: HTMLDialogElement;
  head: HTMLElement;
  title: HTMLHeadingElement;
  search: HTMLInputElement;
  nav: HTMLElement;
  body: HTMLDivElement;
  cards: Card[];
  sectionNodes: Map<NewLayerSection, HTMLElement>;
  navButtons: Map<NewLayerSection, HTMLButtonElement>;
  lists: Map<NewLayerSection, HTMLElement>;
  ticked: { node: HTMLElement; run: () => void | Promise<void> }[];
  foot: HTMLElement;
  where: HTMLParagraphElement;
  addTicked: HTMLButtonElement;
  data: HTMLElement;
  vector: { name: string; path: string; }[];
  raster: { name: string; path: string; }[];
  later: HTMLDivElement;
  shownKey: string;
  site: Store['state']['site'];
  offered: LayerManifest[];
  life: { id?: string; name: string; };
  empty: HTMLParagraphElement;
  frame: HTMLDivElement;
  first: NewLayerSection;
}

/** Opens New layer. `start` picks the section it opens at; by default the first. */
export function openNewLayer(host: NewLayerHost, start?: NewLayerSection, fresh?: readonly string[]): void {
  const my = { host, start, fresh } as NewLayerState;
  document.querySelector('.lg-gallery')?.remove();
  ({ store: my.store } = my.host);
  dialogFrame(my);
  dataSection(my);
  coreSection(my);
  openDialog(my);
}

function done(my: NewLayerState) {
  return my.dialog.close();
}

function showTicked(my: NewLayerState) {
  my.addTicked.hidden = my.ticked.length === 0;
  my.addTicked.textContent = my.ticked.length === 1 ? 'Add 1 layer' : `Add ${my.ticked.length} layers`;
  my.where.textContent = my.host.placeWords(my.ticked.length > 1);
}

function card(my: NewLayerState, options: CardOptions): HTMLElement {
  const node = el('article', options.small ? 'lg-card is-small' : 'lg-card');
  if (options.layer) node.dataset.layer = options.layer;
  if (options.data) node.dataset.data = options.data;
  // Just brought in with Add data (#1203): marked, and the first one is scrolled to when the dialog opens.
  const fresh = Boolean(options.data && my.fresh?.includes(options.data));
  if (fresh) node.classList.add('is-fresh');
  const pick = el('button', 'lg-pick');
  pick.type = 'button';
  pick.append(picture({ preview: options.preview, image: options.image, iconName: options.iconName, tone: options.section, drawing: options.drawing }));
  const words = el('span', 'lg-words');
  const name = el('strong', 'lg-name', options.title);
  if (options.tag) name.append(el('span', 'lg-tag', options.tag));
  if (fresh) name.append(el('span', 'lg-tag is-fresh', 'Just added'));
  words.append(name, el('span', 'lg-about', options.about));
  pick.append(words);
  node.append(pick);
  if (options.onPick && !options.keepOpen) {
    // A tick takes it into this trip: Add N layers makes them all, in the order ticked.
    const run = options.onPick;
    const tick = el('input', 'lg-tick');
    tick.type = 'checkbox';
    tick.ariaLabel = `Add ${options.title} with the others ticked`;
    tick.title = 'Tick several, then Add them in one go';
    tick.addEventListener('change', () => {
      const at = my.ticked.findIndex((t) => t.node === node);
      if (tick.checked && at < 0) my.ticked.push({ node, run });
      if (!tick.checked && at >= 0) my.ticked.splice(at, 1);
      node.classList.toggle('is-ticked', tick.checked);
      showTicked(my);
    });
    node.append(tick);
  }
  if (options.onPick) {
    const run = options.onPick;
    pick.addEventListener('click', async () => {
      if (!options.keepOpen) {
        done(my);
        await run();
        return;
      }
      pick.disabled = true;
      await run();
      node.classList.add('is-added');
      name.append(el('span', 'lg-tag is-added', 'Added'));
    });
  } else pick.disabled = true;
  if (options.also) {
    const also = options.also;
    const go = el('button', 'lg-also', also.label);
    go.type = 'button';
    go.addEventListener('click', async () => {
      done(my);
      await also.run();
    });
    node.append(go);
  }
  if (options.need) {
    const need = el('p', 'lg-need');
    need.append(icon('alert', 13), el('span', undefined, options.need.text));
    if (options.need.action) {
      const action = options.need.action;
      const go = el('button', 'lg-need-action', `${action.label} →`);
      go.type = 'button';
      go.addEventListener('click', () => {
        done(my);
        action.run();
      });
      need.append(go);
    }
    node.classList.add('is-needs');
    node.append(need);
  }
  my.cards.push({ section: options.section, element: node, words: `${options.title} ${options.about} ${options.tag ?? ''}`.toLowerCase() });
  return node;
}

function mark(my: NewLayerState, id: NewLayerSection) {
  for (const [key, b] of my.navButtons) b.setAttribute('aria-current', String(key === id));
}

function fillLater(my: NewLayerState) {
  return void Promise.all([mediaItems().catch(() => [] as MediaItem[]), onlineSources().catch(() => [] as SourceItem[])]).then(([items, sources]) => {
  const key = JSON.stringify([items.map((i) => i.path), sources.map((x) => x.id)]);
  if (key === my.shownKey) return;
  my.shownKey = key;
  for (const node of [...my.later.children]) {
    const at = my.cards.findIndex((c) => c.element === node);
    if (at >= 0) my.cards.splice(at, 1);
    const tick = my.ticked.findIndex((t) => t.node === node);
    if (tick >= 0) my.ticked.splice(tick, 1);
  }
  my.later.replaceChildren();
  showTicked(my);
  const manifest = (id: string) => my.store.manifests.find((m) => m.id === id);
  const add = (id: string, settings: Record<string, unknown>, name?: string) => {
    const m = manifest(id);
    return m ? my.host.add(m, undefined, settings, name) : undefined;
  };
  for (const item of items) {
    const kind = MEDIA_KINDS[item.kind];
    if (item.kind === 'drawing' && item.name && manifest('plan')) {
      my.later.append(card(my, { section: 'data', small: true, data: item.name, title: titleOf(item), about: 'A plan drawing over the table, revealed one phase at a time', iconName: kind.icon, onPick: () => add('plan', { dataset: item.name }) }));
    }
    if ((item.kind === 'picture' || item.kind === 'video') && manifest('media')) {
      const video = item.kind === 'video';
      my.later.append(
        card(my, {
          section: 'data',
          small: true,
          data: item.path,
          title: titleOf(item),
          about: video ? 'A video over the whole table' : 'A picture over the whole table',
          image: video ? undefined : `/site/${item.path}`,
          iconName: kind.icon,
          onPick: () => add('media', { file: item.path }, item.title ?? fileTitle(item.path)),
          also: video
            ? manifest('walkthrough')
              ? { label: 'Play it as a video walk instead', run: () => add('walkthrough', { video: valueOf(item) }, item.title ?? fileTitle(item.path)) }
              : undefined
            : { label: 'Place it by its side file (.json)…', run: () => my.host.placeBySideFile(item.path) },
        }),
      );
    }
  }
  for (const source of sources.filter((s) => s.kind === 'wms' || s.kind === 'arcgis')) {
    if (!manifest('wms')) break;
    my.later.append(
      card(my, {
        section: 'data',
        small: true,
        data: `source:${source.id}`,
        title: source.name,
        about: `${SOURCE_KINDS[source.kind] ?? source.kind} from Sources and keys; pick its layers on the right`,
        iconName: 'globe',
        onPick: () => add('wms', { map: 'custom', service: source.kind === 'arcgis' ? 'arcgis' : 'wms', signin: source.id }),
      }),
    );
  }
  filter(my);
});
}

// A small picture of the map over this very table, through the host (which keeps it), so a card
// shows how the map reads here; loaded only as the card scrolls into view.
function thumbnail(my: NewLayerState, map: WebMap): string | undefined {
  if (!my.site.corners?.length) return undefined;
  const lons = my.site.corners.map((c) => c[0]);
  const lats = my.site.corners.map((c) => c[1]);
  const [west, south, east, north] = [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
  const bbox = [west, south, east, north];
  const wide = (east - west) * Math.cos(((south + north) / 2) * (Math.PI / 180));
  const tall = north - south;
  const width = wide >= tall ? 400 : Math.max(1, Math.round((400 * wide) / tall));
  const height = wide >= tall ? Math.max(1, Math.round((400 * tall) / wide)) : 400;
  const query = new URLSearchParams({ url: map.url, layers: map.layers, styles: map.styles ?? '', bbox: bbox.join(','), width: String(width), height: String(height) });
  if (map.format) query.set('format', map.format);
  return `/api/wms?${query}`;
}

function filter(my: NewLayerState) {
  const words = my.search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  let shown = 0;
  for (const c of my.cards) {
    const on = words.every((w) => c.words.includes(w));
    c.element.hidden = !on;
    if (on) shown++;
  }
  for (const [id, part] of my.sectionNodes) part.hidden = id !== 'data' && my.cards.every((c) => c.section !== id || c.element.hidden);
  my.empty.hidden = shown > 0;
}

/** The dialog's frame: its head with the search box, the sections and their nav, and the foot that adds what was ticked. */
function dialogFrame(my: NewLayerState): void {
  my.dialog = el('dialog', 'im-dialog lg-gallery');
  my.dialog.ariaLabel = 'New layer';
  my.head = el('header', 'im-dialog-head lg-head');
  my.title = el('h2', undefined, 'New layer');
  my.search = el('input', 'lg-search');
  my.search.type = 'search';
  my.search.placeholder = 'Find data or a question';
  my.search.ariaLabel = 'Find data or a question';
  const close = el('button', 'ed-icon-button', '×');
  close.type = 'button';
  close.ariaLabel = 'Close';
  close.addEventListener('click', () => my.dialog.close());
  my.head.append(my.title, my.search, close);

  my.nav = el('nav', 'lg-nav');
  my.nav.ariaLabel = 'Sections';
  my.body = el('div', 'lg-body');
  my.cards = [];
  my.sectionNodes = new Map<NewLayerSection, HTMLElement>();
  my.navButtons = new Map<NewLayerSection, HTMLButtonElement>();
  my.lists = new Map<NewLayerSection, HTMLElement>();
  my.ticked = [];
  my.foot = el('footer', 'lg-foot');
  my.where = el('p', 'lg-where', my.host.placeWords());
  my.addTicked = el('button', 'ed-button is-primary lg-add-ticked');
  my.addTicked.type = 'button';
  my.addTicked.addEventListener('click', () => {
    const runs = my.ticked.map((t) => t.run);
    done(my);
    void my.host.trip(runs);
  });
  my.foot.append(my.where, my.addTicked);
  showTicked(my);

  for (const section of SECTIONS) {
    const part = el('section', 'lg-section');
    part.dataset.section = section.id;
    part.append(el('h3', 'lg-section-title', section.title), el('p', 'lg-section-about', section.about));
    const list = el('div', 'lg-cards');
    part.append(list);
    my.lists.set(section.id, list);
    my.sectionNodes.set(section.id, part);
    my.body.append(part);
    const to = el('button', 'lg-nav-item', section.title);
    to.type = 'button';
    to.addEventListener('click', () => {
      my.search.value = '';
      filter(my);
      part.scrollIntoView({ block: 'start', behavior: 'smooth' });
      mark(my, section.id);
    });
    my.navButtons.set(section.id, to);
    my.nav.append(to);
  }
}

/** Show your data: every item of the library that a layer can draw, the feeds, the media and the web maps. */
function dataSection(my: NewLayerState): void {
  // ---- Show your data: every item of the library that a layer can draw, drawn as it lies.
  my.data = my.lists.get('data')!;
  const addData = el('button', 'ed-button lg-add-data', 'Add data…');
  addData.type = 'button';
  addData.title = 'Data › Add data: bring files into the library first, then show them here';
  addData.addEventListener('click', () => {
    done(my);
    my.host.addData();
  });
  my.sectionNodes.get('data')!.querySelector('.lg-section-about')!.append(' ', addData);
  ({ vector: my.vector, raster: my.raster } = my.host.datasets());
  for (const { name } of my.vector) {
    const target = targetFor(name);
    const shapes = my.host.shapes(name);
    const node = card(my, {
      section: 'data',
      small: true,
      data: name,
      title: target?.name ?? name.replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase()),
      about: 'Reading…',
      drawing: shapes.then((s) => (s ? shapesThumbnail(s, my.host.extent()) : null)),
      iconName: target?.icon ?? 'layers',
      onPick: () => my.host.fromDataset(name),
    });
    my.data.append(node);
    void shapes.then((s) => {
      const entry = my.cards.find((c) => c.element === node);
      if (!s) {
        // Not a map dataset (a table without positions, a list for place motions): no layer of its own.
        node.remove();
        if (entry) my.cards.splice(my.cards.indexOf(entry), 1);
        return;
      }
      const about = node.querySelector('.lg-about')!;
      about.textContent = my.host.describe(s);
      if (entry) entry.words += ` ${about.textContent.toLowerCase()}`;
    });
  }
  for (const { name } of my.raster) {
    my.data.append(card(my, { section: 'data', small: true, data: name, title: name.replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase()), about: 'A raster of values, coloured by value', iconName: 'grid', onPick: () => my.host.fromDataset(name, true) }));
  }
  const feeds = my.store.state.site.feeds ?? {};
  for (const [name, feed] of Object.entries(feeds)) {
    my.data.append(card(my, { section: 'data', small: true, data: name, title: feed.name ?? name, about: 'Data from a web address, fetched on a timer', iconName: 'globe', onPick: () => my.host.fromFeed(name, feed) }));
  }
  for (const preset of FEED_PRESETS.filter((p) => !Object.values(feeds).some((f) => f.preset === p.id))) {
    my.data.append(card(my, { section: 'data', small: true, title: preset.name, about: `Ready-made: adds the feed and a layer of what is on. ${preset.purpose}`, iconName: 'globe', tag: 'Ready-made', onPick: () => my.host.fromPreset(preset.id) }));
  }
  // Drawings, pictures, video and the web maps of Sources come from the host's list of the library.
  my.later = el('div', 'lg-cards is-small');
  my.data.after(my.later);
  // Filled again when the library changes while the dialog is open (#1074: a picture added
  // showed only after closing and opening New layer). Only a real change redraws, so ticks stay.
  my.shownKey = '';
  // The web maps catalogue (#1097): one card per map that covers this table, by theme. City maps
  // show only for a table in that city; a pick makes the Web map layer, named for its map.
  const mapsList = my.lists.get('maps');
  my.site = my.store.state.site;
  const origin = my.site.origin;
  if (mapsList && my.store.manifests.some((m) => m.id === 'wms')) {
    const wms = my.store.manifests.find((m) => m.id === 'wms')!;
    const themes = Object.keys(WEB_MAP_THEMES);
    const maps = WEB_MAPS.filter((m) => m.kind === 'wms' && (!origin || webMapCovers(m, origin.lon, origin.lat))).sort((a, b) => themes.indexOf(a.theme) - themes.indexOf(b.theme));
    for (const map of maps) {
      const node = card(my, {
          section: 'maps',
          small: true,
          data: `map:${map.id}`,
          title: map.title,
          about: `${map.why}. ${map.provider}.`,
          iconName: 'globe',
          image: thumbnail(my, map),
          tag: WEB_MAP_THEMES[map.theme].title,
          onPick: () => my.host.add(wms, undefined, { map: map.id }, map.title),
        });
      mapsList!.append(node);
      node.querySelector('.lg-picture img')?.addEventListener('load', (event) => {
        if (!drawsNothing(event.target as HTMLImageElement)) return;
        // A map with nothing at this table (a nature reserve far off): said so, and listed last.
        node.classList.add('is-empty-map');
        node.querySelector('.lg-picture')?.append(el('span', 'lg-empty', 'Nothing here on this table'));
        mapsList!.append(node);
      });
    }
  }
  fillLater(my);
  const stopMedia = onMediaChanged(fillLater.bind(null, my));
  my.dialog.addEventListener('close', stopMedia);
}

/** The core layers, each in its section, the test data, and the questions that wait for their data. */
function coreSection(my: NewLayerState): void {
  // ---- Core layers, each in its section.
  my.offered = [...my.store.manifests].filter((m) => sectionOf(m) !== null).sort((a, b) => a.name.localeCompare(b.name));
  my.life = my.host.lifeInto();
  for (const manifest of my.offered) {
    const section = sectionOf(manifest)!;
    // A base map is offered only to a table without one: it is where a removed one comes back (#382).
    if (manifest.category === 'base' && Object.values(my.store.state.library?.layers ?? {}).some((l) => l.package === manifest.id)) continue;
    const missing = missingData(my.store, manifest);
    const into = section === 'life' ? my.life.id : undefined;
    const question = section === 'question';
    my.lists.get(section)!.append(
      card(my, {
        section,
        layer: manifest.id,
        title: question ? (QUESTIONS[manifest.id] ?? manifest.name) : manifest.name,
        about: question ? `${manifest.name}: ${manifest.description ?? ''}` : (manifest.description ?? ''),
        preview: manifest.id,
        iconName: manifest.icon,
        keepOpen: section === 'life',
        need: missing.length
          ? { text: `Needs ${needWords(missing)}.`, action: { label: `Add ${needWords(missing.slice(0, 1))}`, run: () => my.host.addData(missing[0]) } }
          : undefined,
        onPick: missing.length ? undefined : () => my.host.add(manifest, into),
      }),
    );
  }
  for (const def of TEST_DATA) {
    my.lists.get('visitors')!.append(
      card(my, {
        section: 'visitors',
        small: true,
        title: def.label,
        about: `Test data: ${def.about}`,
        tag: 'Test data',
        iconName: 'grid',
        onPick: () => my.host.testData(def),
      }),
    );
  }
  // A question names its analysis, and is greyed out until the table has the known data it needs,
  // columns included (building heights): the host reads the files and says (GET /api/analyses).
  void fetch('/api/analyses', { cache: 'no-store' })
    .then((answer) => (answer.ok ? (answer.json() as Promise<{ analyses: AnalysisReadiness[] }>) : null))
    .then((answer) => {
      for (const analysis of answer?.analyses ?? []) {
        for (const manifest of my.offered.filter((m) => m.analysis === analysis.kind)) {
          const node = my.body.querySelector<HTMLElement>(`.lg-card[data-layer="${manifest.id}"]`);
          if (!node) continue;
          node.querySelector('.lg-name')!.firstChild!.textContent = analysis.question;
          node.querySelector('.lg-about')!.textContent = `${analysis.name}: ${manifest.description ?? ''}`;
          if (analysis.ready || node.classList.contains('is-needs')) continue;
          const first = analysis.unmet[0];
          const need = el('p', 'lg-need');
          need.append(icon('alert', 13), el('span', undefined, `${analysis.unmet.map((u) => u.words).join('. ')}.`));
          if (first) {
            const go = el('button', 'lg-need-action', `Add ${(targetFor(first.known)?.name ?? first.known).toLowerCase()} →`);
            go.type = 'button';
            go.addEventListener('click', () => {
              done(my);
              my.host.addData(first.known);
            });
            need.append(go);
          }
          node.classList.add('is-needs');
          node.append(need);
          const pick = node.querySelector<HTMLButtonElement>('.lg-pick');
          if (pick) pick.disabled = true;
        }
      }
      filter(my);
    })
    .catch(() => undefined);
  my.sectionNodes.get('life')!.querySelector('.lg-section-about')!.textContent = `Always on, with no button. These go into ${my.life.name}; pick as many as you like.`;
}

/** Puts the dialog on screen, at the section asked for, with the search ready. */
function openDialog(my: NewLayerState): void {
  my.empty = el('p', 'ed-empty lg-none', 'Nothing matches. Try another word, or bring the data in first with Add data.');
  my.empty.hidden = true;
  my.body.append(my.empty);
  my.search.addEventListener('input', filter.bind(null, my));
  filter(my);
  // The nav follows the scroll, so it always says where the author is.
  my.body.addEventListener('scroll', () => {
    const top = my.body.getBoundingClientRect().top;
    let current: NewLayerSection = 'data';
    for (const [id, part] of my.sectionNodes) if (!part.hidden && part.getBoundingClientRect().top - top < 80) current = id;
    mark(my, current);
  });

  my.frame = el('div', 'lg-frame');
  my.frame.append(my.nav, my.body);
  my.dialog.append(my.head, my.frame, my.foot);
  my.dialog.addEventListener('close', () => my.dialog.remove());
  my.host.shell.append(my.dialog);
  my.dialog.showModal();
  my.first = my.start ?? 'data';
  mark(my, my.first);
  if (my.start) my.sectionNodes.get(my.start)?.scrollIntoView({ block: 'start' });
  showFresh(my);
  my.search.focus();
}

/** Scrolls to the first card of data just added, once it is drawn (pictures come a moment later). */
function showFresh(my: NewLayerState, tries = 20): void {
  if (!my.fresh?.length) return;
  const first = my.dialog.querySelector<HTMLElement>('.lg-card.is-fresh');
  if (first) first.scrollIntoView({ block: 'center' });
  else if (my.dialog.isConnected && tries > 0) setTimeout(() => showFresh(my, tries - 1), 150);
}
