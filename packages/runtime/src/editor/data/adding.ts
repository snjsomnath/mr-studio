// Bringing things into the table from the editor (#540, #1031): Add data fills the library, and
// New layer is the one way to make a layer from it (docs/authoring-model.md, "The verbs").
import { takesDrops } from './drops.ts';
export { takesDrops };
import type { MediaKind, TestDataDef } from '@mrstudio/sdk';
import { el } from '../../controller/controls.ts';
import { addTestData, layerFromDataset, layerFromFeed, layerFromPreset, datasetShapes, describeShapes, rasterDatasets, vectorDatasets } from '../builder/builder.ts';
import { missingData, openNewLayer, sectionOf } from '../builder/new-layer.ts';
import { dataName } from '../format/data.ts';
import type { MenuItem } from '../tree/tree-tools.ts';
import { oneTrip, placeWords } from '../placing.ts';
import type { NewLayerSection } from '../builder/new-layer.ts';
import { ACCEPT, fileTitle, kindOf, mediaChanged, mediaItems, routeOf } from '../../shared/media.ts';
import type { MediaItem } from '../../shared/media.ts';
import { Importer } from './importer.ts';
import { MODEL_ROW } from '../place/model-import.ts';
import { feedEditor } from './feed-dialog.ts';
import { icon } from '../icons.ts';
import { ask, openDialog } from '../dialogs.ts';
import { add, addChecked } from '../ribbon/file-keys.ts';
import type { Editor } from '../editor.ts';
import { sideFile } from '../editor.ts';

/**
 * A picker's "Add to the library…" (#306): files of these kinds go into the library, and the
 * picker is filled with the one added. Map data, tables, rasters and drawings go through Add
 * data's importer; pictures, video and sounds are kept as they came. Nothing here makes a layer.
 * Answers what was added, when it was one file of a kind the picker takes, else null.
 */
export function addMedia(ed: Editor, kinds?: readonly MediaKind[]): Promise<MediaItem | null> {
  return new Promise((resolve) => {
    const routes = new Set((kinds?.length ? kinds : (['map', 'table', 'raster', 'drawing', 'picture', 'video', 'sound'] as MediaKind[])).map((k) => (k === 'picture' || k === 'video' ? 'media' : k === 'sound' ? 'sound' : 'dataset')));
    const accept = [...routes].flatMap((r) => ACCEPT[r as keyof typeof ACCEPT]);
    const input = el('input');
    Object.assign(input, { type: 'file', accept: accept.join(','), multiple: true });
    input.addEventListener('cancel', () => resolve(null));
    input.addEventListener('change', () => {
      const files = [...(input.files ?? [])];
      if (files.length === 0) return resolve(null);
      void takeMedia(ed, files).then(
        // Several files fill the library; the picker is left for the author to choose from (P5).
        (added) => resolve(added.length === 1 ? added[0]! : null),
        (error: Error) => {
          ed.setSaved(error.message);
          resolve(null);
        },
      );
    });
    input.click();
  });
}

/**
 * Brings files into the library, one after another, and answers the pictures, video and sounds
 * added. Map data goes through Add data, all of it in one go; a 3D model opens its dialog.
 */
export async function takeMedia(ed: Editor, files: File[]): Promise<MediaItem[]> {
  const datasets = files.filter((f) => routeOf(f.name) === 'dataset');
  if (datasets.length) addData(ed, { files: datasets });
  const model = files.find((f) => routeOf(f.name) === 'model');
  if (model) {
    // A model is set on the ground and fitted to the buildings: Data › 3D model's dialog, with it open.
    openDialog(ed, 'model');
    ed.modelImporter?.take(model);
  }
  const added: MediaItem[] = [];
  for (const file of files) {
    const route = routeOf(file.name);
    if (route === 'dataset' || route === 'model') continue;
    if (!route) throw new Error(`${file.name} is not a kind of file MR Studio takes.`);
    const answer = await fetch(`/api/data/${route === 'sound' ? 'sounds' : 'media'}?name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file });
    const page = (await answer.json().catch(() => ({}))) as { path?: string; error?: string };
    if (!answer.ok || !page.path) throw new Error(page.error ?? `${file.name} could not be added.`);
    mediaChanged();
    added.push((await mediaItems()).find((i) => i.path === page.path) ?? { kind: kindOf(page.path), path: page.path });
  }
  if (added.length) ed.history.notify(added.length === 1 ? `Added ${files.find((f) => routeOf(f.name) === 'media' || routeOf(f.name) === 'sound')?.name} to the library` : `Added ${added.length} files to the library`, 'Every list of the editor offers them, and New layer shows them.');
  return added;
}

/** What Add data opens with. */
export interface AddDataOptions {
  /** Files already chosen (a drop, a picker), each one's kind worked out from its name. */
  files?: File[];
  /** A dataset to replace: a new file under the same name. */
  replace?: string;
  /** One kind of known data (Data › Known data): its row, with the table's file if it has one. */
  known?: string;
  tab?: 'file' | 'web';
  /** Opened from New layer: it comes back there when the data is in, at what was added (#1203). */
  back?: boolean;
}

/** What was just added, kept over the reload a dataset causes, and whether New layer comes back. */
const ADDED_KEY = 'mrs-added';
interface Added {
  /** Dataset names and the paths of pictures, video and sounds. */
  names: string[];
  back?: boolean;
}

/** A dataset's name, from an import's target (`data:aerial`, `buildings`), or a media path as it is. */
function addedName(target: string): string {
  return target.replace(/^data:/, '');
}

/**
 * The way on from data just brought in (#1203): back to New layer at it when Add data came from
 * there, else a notice with Show on the table. Bringing data in still never makes a layer by
 * itself (#1031).
 */
export function resumeAdded(ed: Editor, added?: Added): void {
  if (!added) {
    try {
      const kept = sessionStorage.getItem(ADDED_KEY);
      sessionStorage.removeItem(ADDED_KEY);
      added = kept ? (JSON.parse(kept) as Added) : undefined;
    } catch {
      added = undefined;
    }
  }
  if (!added?.names.length) return;
  const { names, back } = added;
  if (back) return newLayer(ed, 'data', names);
  const shown = names.filter((n) => !/^data\/sounds\//.test(n));
  const what = names.length === 1 ? (/^data\//.test(names[0]!) ? fileTitle(names[0]!) : dataName(ed, names[0]!, ed.store.state.library?.data?.[names[0]!])) : `${names.length} files`;
  if (!shown.length) {
    ed.history.notify(`Added ${what} to the library`, 'Layers that play sound find it in their Sound settings.');
    return;
  }
  ed.history.offer(
    `Added ${what} to the library`,
    shown.length === 1 ? 'Show it on the table as a layer, or make one later with New layer.' : `Show them on the table, one layer each. Then pick them and right-click › Make a slideshow.`,
    'Show on the table',
    () => void showOnTable(ed, shown),
  );
}

/** One layer for each item just added, as its first card in New layer makes it. */
export async function showOnTable(ed: Editor, names: readonly string[]): Promise<void> {
  const host = ed.builderHost();
  const media = ed.store.manifests.find((m) => m.id === 'media');
  const listed = await mediaItems();
  const runs = names.map((name) => async () => {
    if (/^data\//.test(name)) {
      const kind = kindOf(name);
      const title = listed.find((i) => i.path === name)?.title ?? fileTitle(name);
      if ((kind === 'picture' || kind === 'video') && media) await add(ed, media, undefined, { file: name }, title);
      return;
    }
    const raster = rasterDatasets(ed.store).some((d) => d.name === name);
    if (raster || vectorDatasets(ed.store).some((d) => d.name === name)) await layerFromDataset(host, name, raster ? 'raster' : undefined);
  });
  await oneTrip(runs);
}


/**
 * Add data (Data tab, #1027, #1031): files into the library, many at once, or data from a web
 * address. Bringing data in never makes a layer: New layer does, from the library.
 */
export function addData(ed: Editor, options: AddDataOptions = {}): void {
  const { files = [], replace, known, tab = 'file', back = false } = options;
  // A dataset reloads the page; held until the dialog closes, so what comes after it survives.
  ed.hold(true);
  let added: Added | null = null;
  const dialog = el('dialog', 'im-dialog is-add-data');
  dialog.ariaLabel = 'Add data';
  const head = el('header', 'im-dialog-head');
  const close = el('button', 'ed-icon-button', '×');
  close.type = 'button';
  close.ariaLabel = 'Close';
  close.addEventListener('click', () => dialog.close());
  head.append(el('h2', undefined, 'Add data'), close);
  const importer = new Importer(
    {
    site: () => ed.store.state.site,
    hold: (on) => ed.hold(on),
    cancel: () => dialog.close(),
      added: (names) => {
        added = { names: names.filter(Boolean).map(addedName), back };
        dialog.close();
      },
      // Pictures, video and sounds chosen with the data are checked and named in turn (#1200).
      media: true,
    },
    known,
  );
  // One way to bring data in (#841): a file, or a web address that changes (a data feed, #820).
  const fileBody = el('div', 'im-tab-body');
  fileBody.append(el('p', 'wz-lead', 'Bring files into the table’s library, or fetch them from OpenStreetMap. They are copied into the table. Make layers from them with New layer.'), importer.element);
  let webBody: HTMLElement | null = null;
  const tabs = el('div', 'lb-tabs im-tabs');
  tabs.setAttribute('role', 'tablist');
  const holder = el('div');
  const show = (next: 'file' | 'web') => {
    for (const b of tabs.children) b.setAttribute('aria-selected', String((b as HTMLElement).dataset.tab === next));
    dialog.classList.toggle('is-web', next === 'web');
    if (next === 'web' && !webBody) {
      webBody = el('div', 'im-tab-body');
      webBody.append(
        el('p', 'wz-lead', 'Data from a web address that changes, such as an events list or a calendar, fetched again on a timer. Match its fields to what the table shows.'),
        feedEditor({ store: ed.store, send: (method, params) => ed.send(method, params) }),
      );
    }
    holder.replaceChildren(next === 'web' ? webBody! : fileBody);
  };
  for (const [id, label, iconName] of [['file', 'A file', 'map'], ['web', 'From a web address', 'globe']] as const) {
    const b = el('button', 'lb-tab');
    b.type = 'button';
    b.dataset.tab = id;
    b.setAttribute('role', 'tab');
    b.append(icon(iconName, 16), el('span', undefined, label));
    b.addEventListener('click', () => show(id));
    tabs.append(b);
  }
  dialog.append(head, tabs, holder);
  show(files.length || replace || known ? 'file' : tab);
  // From a drop or a picker: the files are already chosen, each one's kind guessed from its name, and
  // they come in one after another.
  if (files.length) importer.takeFiles(files);
  // From the Data list (#52): a new file under the same name.
  if (replace) importer.replacing(replace);
  // Files dropped anywhere on the dialog come in as if chosen (#1074).
  takesDrops(dialog, (dropped) => {
    show('file');
    importer.takeFiles(dropped);
  });
  dialog.addEventListener('close', () => {
    dialog.remove();
    // A dataset came in: the page reloads, and the way on comes after it. Pictures and sounds don't reload.
    const reloading = ed.reloadPending;
    if (added && reloading) {
      try {
        sessionStorage.setItem(ADDED_KEY, JSON.stringify(added));
      } catch {
        // No session storage: the Library still shows what came in.
      }
    }
    ed.hold(false);
    if (added && !reloading) resumeAdded(ed, added);
    // Closed without adding, from New layer: back to it.
    else if (!added && back) newLayer(ed, 'data');
  });
  ed.shell.append(dialog);
  dialog.showModal();
}

/**
 * Brings in one kind of known data (buildings, ground…) or the 3D model: Add data at that kind,
 * which says whether the table has it and offers another version. In the wizard, its own row.
 */
export function bringIn(ed: Editor, target: string): void {
  if (ed.wizard) {
    ed.wizard.bringIn(target);
    return;
  }
  if (target === MODEL_ROW) return openDialog(ed, 'model');
  addData(ed, { known: target });
}

/** Data › Refresh feeds: every feed of the table fetched again now. */
export async function refreshFeeds(ed: Editor): Promise<void> {
  const names = Object.keys(ed.store.state.site.feeds ?? {});
  const answers = await Promise.all(names.map((name) => fetch(`/api/feeds/${encodeURIComponent(name)}/refresh`, { method: 'POST' }).then((a) => a.ok, () => false)));
  const failed = names.filter((_, i) => !answers[i]);
  if (failed.length) ed.history.notify(`${failed.join(', ')} could not be fetched`, 'The table keeps showing the last answer it had. Check the source in Sources and keys.');
  else ed.history.notify(names.length === 1 ? `Fetched ${names[0]} again` : `Fetched ${names.length} feeds again`);
}

/**
 * Data › Kept for offline… (#516): how much the table keeps so it runs without the internet,
 * and Clear. The table fetches what it needs again as it shows it.
 */
export async function keptDialog(ed: Editor): Promise<void> {
  const kept = await fetch('/api/kept', { cache: 'no-store' })
    .then((a) => (a.ok ? (a.json() as Promise<{ maps?: number; services?: number; feeds?: number; words?: string }>) : null))
    .catch(() => null);
  if (!kept?.words) {
    await ask(ed, 'Kept for offline use', 'Only the MR Studio app on this computer can say what it keeps.', [{ id: 'ok', label: 'OK', primary: true }]);
    return;
  }
  const bytes = (kept.maps ?? 0) + (kept.services ?? 0) + (kept.feeds ?? 0);
  const about = 'Map tiles, map pictures, service answers and data feeds are kept as the table shows them, so it also runs without the internet.';
  if (bytes === 0) {
    await ask(ed, 'Nothing kept for offline use yet', about, [{ id: 'ok', label: 'OK', primary: true }]);
    return;
  }
  const choice = await ask(ed, `Kept for offline use: ${kept.words}`, `${about} Clearing frees the space; the table fetches them again when it next shows them, so it needs the internet then.`, [
    // Opening it is mostly to look: keeping is the default, Clear is the choice made on purpose (#1082).
    { id: 'clear', label: `Clear ${kept.words}` },
    { id: 'keep', label: 'Keep', primary: true },
  ]);
  if (choice !== 'clear') return;
  const cleared = await fetch('/api/kept/clear', { method: 'POST' })
    .then((a) => (a.ok ? (a.json() as Promise<{ words?: string }>) : null))
    .catch(() => null);
  ed.history.notify(cleared ? `Cleared ${cleared.words ?? kept.words}` : 'The kept files could not be cleared');
}

/**
 * A picture placed on the map by its side file (`{"image": "overlay.png", "bounds": {...}}`,
 * #52): New layer's second way to show a picture, so placing it is a choice made with the layer.
 */
function placeBySideFile(ed: Editor, path: string): Promise<void> {
  return new Promise((resolve) => {
    const input = el('input');
    Object.assign(input, { type: 'file', accept: '.json' });
    input.addEventListener('cancel', () => resolve());
    input.addEventListener('change', () => {
      void (async () => {
        const parsed = sideFile((await input.files?.[0]?.text().catch(() => '')) ?? '');
        const b = parsed?.bounds;
        const edges = b ? [b.west, b.south, b.east, b.north].map(Number) : [];
        const media = ed.store.manifests.find((m) => m.id === 'media');
        if (edges.length !== 4 || !edges.every(Number.isFinite) || !media) {
          ed.history.notify('That side file gives no edges', 'It needs "bounds" with west, south, east and north.');
          return resolve();
        }
        await add(ed, media, undefined, { file: path, bounds: edges.join(', ') });
        ed.history.notify(`Placed ${path.split('/').pop()} on the map`, 'By the edges in its side file. Change them under the layer’s settings.');
        resolve();
      })();
    });
    input.click();
  });
}

/** New layer (#1031): the one way to make a layer, from the library or from a question. */
export function newLayer(ed: Editor, start?: NewLayerSection, fresh?: readonly string[]): void {
  const host = ed.builderHost();
  openNewLayer(
    {
      store: ed.store,
      shell: ed.shell,
      add: async (manifest, into, settings, name) => {
        if (settings) await add(ed, manifest, into, settings, name);
        else await addChecked(ed, manifest, into);
      },
      lifeInto: () => {
        const inside = ed.panel.tree.insideGroup;
        return inside ? { id: inside, name: ed.panel.tree.nameOf(inside) } : { name: 'the map at rest' };
      },
      addData: (known) => (known ? bringIn(ed, known) : addData(ed, { back: true })),
      fromDataset: (name, raster) => layerFromDataset(host, name, raster ? 'raster' : undefined),
      fromFeed: (name, feed) => layerFromFeed(host, name, feed),
      fromPreset: (id) => layerFromPreset(host, id),
      placeBySideFile: (path) => placeBySideFile(ed, path),
      testData: async (def: TestDataDef) => {
        const made = await addTestData(host, def).catch((error: Error) => error.message);
        if (made !== true) ed.history.notify('The test data could not be made', made);
      },
      datasets: () => ({ vector: vectorDatasets(ed.store), raster: rasterDatasets(ed.store) }),
      shapes: (name) => datasetShapes(ed.store, name),
      describe: describeShapes,
      extent: () => ({ width: ed.store.state.site.extent.width_m, height: ed.store.state.site.extent.height_m }),
      placeWords: (many) => placeWords(ed, many),
      trip: (runs) => oneTrip(runs),
    },
    start,
    fresh,
  );
}

/**
 * Insert's quick adds (#1084): one New layer section as a menu under its ribbon button, so a
 * common layer is one click away. Each item is the same as its card in New layer: a layer that
 * needs data the table lacks is greyed with what it needs, and the last item opens New layer at
 * that section for the rest.
 */
export function quickAdd(ed: Editor, section: NewLayerSection): MenuItem[] {
  const items: MenuItem[] = [];
  const more = { label: 'More in New layer…', icon: 'plus', run: () => newLayer(ed, section) };
  if (section === 'data') {
    const host = ed.builderHost();
    const vector = vectorDatasets(ed.store).slice(0, 12);
    const raster = rasterDatasets(ed.store).slice(0, 6);
    // Each by the name the Library shows it under, not its id.
    const named = (id: string) => dataName(ed, id, ed.store.state.library?.data?.[id]);
    for (const { name } of vector) items.push({ label: named(name), icon: 'layers', run: () => void layerFromDataset(host, name) });
    for (const { name } of raster) items.push({ label: named(name), icon: 'grid', run: () => void layerFromDataset(host, name, 'raster') });
    if (!items.length) items.push({ label: 'The library is empty: Add data first', icon: 'plus', run: () => void addData(ed) });
    items.push('line', { label: 'Picture, video or plan drawing…', icon: 'images', run: () => newLayer(ed, 'data') }, more);
    return items;
  }
  const inside = ed.panel.tree.insideGroup;
  const into = section === 'life' ? (inside ?? undefined) : undefined;
  const placed = new Set(Object.values(ed.store.state.library?.layers ?? {}).map((l) => l.package));
  const offered = [...ed.store.manifests].filter((m) => sectionOf(m) === section).sort((a, b) => a.name.localeCompare(b.name));
  for (const manifest of offered) {
    if (manifest.category === 'base' && placed.has(manifest.id)) continue;
    const missing = missingData(ed.store, manifest);
    items.push({
      label: missing.length ? `${manifest.name} (needs ${missing.join(', ')})` : manifest.name,
      icon: manifest.icon ?? 'layers',
      disabled: missing.length > 0,
      run: () => void addChecked(ed, manifest, into),
    });
  }
  items.push('line', more);
  return items;
}
