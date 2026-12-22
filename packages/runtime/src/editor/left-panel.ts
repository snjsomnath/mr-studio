// The editor's left panel (docs/authoring-model.md, "Left panel"): the Table tab (what plays) and
// the Library tab (what it is made of). It connects the tree and the library to the editor: the
// session's places and library, what each layer package is called, and what a pick opens.

import { el, layerButton } from '../controller/controls.ts';
import { addData, bringIn, showOnTable, takeMedia, takesDrops } from './data/adding.ts';
import { mediaChanged, mediaItems, onMediaChanged } from '../shared/media.ts';
import type { MediaItem } from '../shared/media.ts';
import { layerFromDataset, vectorDatasets } from './builder/builder.ts';
import { ask } from './dialogs.ts';
import type { Editor } from './editor.ts';
import { button, troubleText } from './editor.ts';
import { analysisPackage, dataName } from './format/data.ts';
import { targetFor, TARGETS } from './data/importer.ts';
import { LibraryList } from './library/panel.ts';
import type { Row, TableModel } from './tree/model.ts';
import { TableTree } from './tree/panel.ts';

type Tab = 'table' | 'library';

/** The session's places and library, as the tree reads them. */
export function tableModel(ed: Editor): TableModel {
  const s = ed.store.state;
  return {
    top: s.top ?? [],
    base: s.base ?? [],
    at_rest: s.at_rest ?? [],
    labels: s.labels ?? [],
    layers: s.library?.layers ?? {},
    groups: s.library?.groups ?? {},
  };
}

export class LeftPanel {
  readonly element = el('div', 'ed-left-panel');
  readonly tree: TableTree;
  readonly library: LibraryList;
  private tab: Tab = 'table';
  private readonly tabs = el('div', 'ed-left-tabs');
  /** What each analysis lacks on this table (GET /api/analyses), asked again when the data changes. */
  private readiness = new Map<string, { name: string; missing?: string }>();
  private readinessFor: string | null = null;
  /** The table's pictures, video and sounds, for the Library (#1202). */
  private media: MediaItem[] = [];

  private readonly ed: Editor;

  constructor(ed: Editor) {
    this.ed = ed;
    const fallback = (ref: string): { name: string; icon?: string } => {
      // A group's button, as the controller shows it.
      const group = ed.store.state.groups[ref];
      if (group) return { name: group.button?.name || ref };
      const state = ed.store.state.layers[ref];
      const manifest = state && ed.store.manifest(state.layer);
      if (state && manifest) {
        const as = layerButton(ref, manifest, state);
        return { name: as.name, icon: as.icon };
      }
      const pkg = ed.store.state.library?.layers?.[ref]?.package;
      const named = pkg ? ed.store.manifest(pkg.replace(/^\.\/layers\//, '')) : undefined;
      return { name: named?.name ?? ref, icon: named?.icon };
    };
    this.tree = new TableTree(
      {
        model: () => tableModel(ed),
        facts: {
          fallback,
          side: (ref) => (ed.store.state.groups?.[ref]?.button?.side ?? ed.store.state.layers[ref]?.button?.side ?? 'left') as 'left' | 'right',
          problem: (ref) => {
            const health = ed.store.state.layers[ref]?.health;
            return health ? troubleText(health) : undefined;
          },
        },
        send: async (method, params) => {
          try {
            return ((await ed.send(method, params)) as Record<string, unknown> | undefined) ?? {};
          } catch (error) {
            await ask(ed, 'That did not work', `${(error as Error).message.replace(/^./, (c) => c.toUpperCase())}.`, [{ id: 'ok', label: 'OK', primary: true }]);
            return null;
          }
        },
        picked: (rows) => ed.picked(rows),
        view: (kind) => ed.go({ kind }),
        table: () => ed.openTable(),
        tableRow: () => ({ name: ed.store.state.site.name, open: ed.context.kind === 'table' }),
        pickLabel: (name) => ed.go({ kind: 'label', name }),
        labelOpen: () => (ed.context.kind === 'label' ? ed.context.name : null),
        viewOpen: () => (ed.context.kind === 'controller' || ed.context.kind === 'phone' ? ed.context.kind : null),
        ask: (title, text, choices) => ask(ed, title, text, choices),
        solo: (ref) => ed.solo(ref),
        locked: (refs) => (ed.locked = refs),
        root: ed.shell,
      },
      `mrs-locked-${ed.store.state.site.id}`,
    );
    this.library = new LibraryList({
      model: () => tableModel(ed),
      data: () => ({ files: ed.store.state.site.data ?? {}, feeds: Object.keys(ed.store.state.site.feeds ?? {}) }),
      known: (id) => {
        const target = targetFor(id);
        return target && !target.target.startsWith('data:') ? { name: target.name, icon: target.icon, order: TARGETS.indexOf(target) } : undefined;
      },
      fallback,
      dataMenu: (anchor, id, rename) => dataMenu(ed, anchor, id, rename),
      dataLabel: (id) => dataName(ed, id, ed.store.state.library?.data?.[id]),
      media: () => this.media,
      mediaMenu: (anchor, item, rename) => mediaMenu(ed, anchor, item, rename),
      rename: (kind, id, name) => {
        const request = kind === 'data' ? ed.send('data.update', { data: id, patch: { name } }) : ed.connection.request('media.name', { path: id, name });
        void request.then(
          () => kind === 'media' && mediaChanged(),
          (error: Error) => ask(ed, 'It could not be renamed', `${error.message.replace(/^./, (c) => c.toUpperCase())}.`, [{ id: 'ok', label: 'OK', primary: true }]),
        );
      },
      analyses: () =>
        Object.entries(ed.store.state.library?.data ?? {})
          .filter(([, d]) => d.source === 'analysis' && d.analysis)
          .map(([id, d]) => {
            const manifest = analysisPackage(ed, d.analysis!.kind);
            const missing = this.readiness.get(d.analysis!.kind)?.missing;
            return { id, name: dataName(ed, id, d), detail: `Worked out from known data${manifest ? ` · ${manifest.name}` : ''}`, icon: manifest?.icon, ...(missing ? { missing } : {}) };
          })
          .sort((a, b) => a.name.localeCompare(b.name)),
      notYet: () => {
        const made = new Set(Object.values(ed.store.state.library?.data ?? {}).map((d) => d.analysis?.kind));
        return [...this.readiness.entries()]
          .filter(([kind]) => !made.has(kind))
          .map(([kind, r]) => ({ kind, name: r.name, icon: analysisPackage(ed, kind)?.icon, ...(r.missing ? { missing: r.missing } : {}) }));
      },
      pick: (id) => ed.go({ kind: 'data', id }),
      picked: () => (ed.context.kind === 'data' ? ed.context.id : null),
      addData: () => addData(ed),
      offer: (ref) => this.tree.offer(ref),
      place: (ref) => void ed.send('group.move', { ref, to: { in: 'top' } }).then(() => this.show('table')),
    });
    this.tabs.setAttribute('role', 'tablist');
    this.tabs.ariaLabel = 'Left panel';
    this.element.append(this.tabs, this.tree.element, this.library.element);
    // Files dropped on the Library come into it: map data through Add data, pictures and sounds as they are (#1074).
    takesDrops(this.library.element, (files) => void takeMedia(ed, files).catch((error: Error) => ed.setSaved(error.message)));
    this.drawTabs();
    const fetchMedia = (): void =>
      void mediaItems().then((items) => {
        this.media = items.filter((i) => i.kind === 'picture' || i.kind === 'video' || i.kind === 'sound');
        if (this.tab === 'library') this.library.draw();
      });
    onMediaChanged(fetchMedia);
    fetchMedia();
  }

  show(tab: Tab): void {
    this.tab = tab;
    this.drawTabs();
    this.draw();
  }

  draw(): void {
    this.tree.element.hidden = this.tab !== 'table';
    this.library.element.hidden = this.tab !== 'library';
    if (this.tab === 'table') this.tree.draw();
    else {
      this.library.draw();
      this.askReadiness();
    }
  }

  /** Asks the host which analyses this table can work out, once per change of its data. */
  private askReadiness(): void {
    const key = JSON.stringify(Object.entries(this.ed.store.state.library?.data ?? {}).map(([id, d]) => [id, d.known ?? null]));
    if (key === this.readinessFor) return;
    this.readinessFor = key;
    void fetch('/api/analyses', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((answer: { analyses?: { kind: string; name?: string; unmet?: { words: string }[] }[] } | null) => {
        this.readiness = new Map(
          (answer?.analyses ?? []).map((a) => {
            // The host words each as "Needs building footprints"; the row says "Needs" once.
            const missing = (a.unmet ?? []).map((u) => u.words.replace(/^needs\s+/i, '')).join(' and ');
            return [a.kind, { name: a.name ?? a.kind, ...(missing ? { missing } : {}) }];
          }),
        );
        if (this.tab === 'library') this.library.draw();
      })
      .catch(() => {});
  }

  private drawTabs(): void {
    this.tabs.replaceChildren(
      ...(
        [
          ['table', 'Table', 'What plays: Base, At rest and the controller’s buttons, with their sets, reveals and slideshows'],
          ['library', 'Library', 'What the table is made of: its data, and layers placed nowhere yet'],
        ] as const
      ).map(([id, label, tip]) => {
        const tab = el('button', 'ed-left-tab', label);
        tab.type = 'button';
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', String(this.tab === id));
        tab.dataset.tab = id;
        tab.title = tip;
        tab.addEventListener('click', () => this.show(id));
        return tab;
      }),
    );
  }
}

/** A menu under a Library row: `item` adds a command, `show` puts it on screen. */
function menuUnder(ed: Editor, anchor: HTMLElement, name: string): { item: (label: string, iconName: string, run: () => void, disabled?: boolean, tip?: string) => void; show: () => void } {
  document.querySelector('.ed-data-menu')?.remove();
  const menu = el('div', 'ed-file-menu ed-data-menu');
  menu.setAttribute('role', 'menu');
  menu.ariaLabel = name;
  const close = (): void => {
    menu.remove();
    document.removeEventListener('pointerdown', outside, true);
  };
  const outside = (event: PointerEvent): void => {
    if (!menu.contains(event.target as Node) && !anchor.contains(event.target as Node)) close();
  };
  const item = (label: string, iconName: string, run: () => void, disabled = false, tip = ''): void => {
    const node = button('ed-file-item', label, iconName);
    node.setAttribute('role', 'menuitem');
    node.disabled = disabled;
    node.title = tip;
    node.addEventListener('click', () => {
      close();
      run();
    });
    menu.append(node);
  };
  const show = (): void => {
    const box = anchor.getBoundingClientRect();
    menu.style.position = 'fixed';
    menu.style.left = `${box.left + 24}px`;
    menu.style.top = `${box.bottom + 2}px`;
    ed.shell.append(menu);
    if (box.bottom + 2 + menu.offsetHeight > window.innerHeight - 8) menu.style.top = `${Math.max(8, box.top - menu.offsetHeight - 2)}px`;
    document.addEventListener('pointerdown', outside, true);
    menu.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        close();
        anchor.focus();
      }
    });
    menu.querySelector<HTMLButtonElement>('.ed-file-item:not(:disabled)')?.focus();
  };
  return { item, show };
}

/** What can be done with one dataset, in a menu under its row: make a layer of it, rename, replace it, or take it out. */
function dataMenu(ed: Editor, anchor: HTMLElement, name: string, rename?: () => void): void {
  const { item, show } = menuUnder(ed, anchor, name);
  const known = targetFor(name);
  const path = ed.store.state.site.data?.[name] ?? '';
  const vector = vectorDatasets(ed.store).some((d) => d.name === name);
  item('Show on the table', 'brush', () => void layerFromDataset(ed.builderHost(), name), !vector, vector ? 'A layer of this data, opened to style it' : 'Only places, shapes and tables with places can be drawn');
  // Known data is replaced where it was brought in.
  const yourPlace = known && !known.target.startsWith('data:');
  // Known data is called by its kind; any other dataset can be given a name (#1202).
  if (rename) item('Rename…', 'pencil', rename, Boolean(yourPlace), yourPlace ? 'Known data is called by its kind' : 'The name it is listed by; layers keep finding it by its id');
  item('Replace with another file…', 'reset', () => (yourPlace ? bringIn(ed, known.target) : addData(ed, { replace: name })));
  item(
    'Take out of the table',
    'trash',
    () =>
      void ed.connection.request('data.remove', { name }).catch((error: Error) =>
        ask(ed, `${known?.name ?? name} is still in use`, `${error.message.replace(/^./, (c) => c.toUpperCase())}.`, [{ id: 'ok', label: 'OK', primary: true }]),
      ),
    Boolean(yourPlace),
    yourPlace ? 'Known data: replace it instead' : `The file ${path} stays in the table folder`,
  );
  show();
}

/** What can be done with a picture, video or sound (#1202): show it on the table, or rename it. */
function mediaMenu(ed: Editor, anchor: HTMLElement, media: MediaItem, rename: () => void): void {
  const { item, show } = menuUnder(ed, anchor, media.title ?? media.path);
  const shows = media.kind === 'picture' || media.kind === 'video';
  item('Show on the table', 'brush', () => void showOnTable(ed, [media.path]), !shows, shows ? `A layer that shows the ${media.kind} over the whole table` : 'Layers that play sound find it in their Sound settings');
  item('Rename…', 'pencil', rename, false, 'The name it is listed by everywhere. The file keeps its own, so every layer that shows it keeps working.');
  if (media.title) item('Use the file’s own name', 'reset', () => void ed.connection.request('media.name', { path: media.path, name: null }).then(() => mediaChanged()));
  show();
}

/** The place a picked row is in, in words, for the Format pane's strip: "In this slideshow". */
export function placeWords(ed: Editor, row: Row): string | null {
  const slot = row.at.in;
  if (slot === 'top') return null;
  if (slot === 'base') return 'In Base';
  if (slot === 'at_rest') return 'In At rest';
  const kind = ed.store.state.library?.groups?.[slot]?.kind;
  return kind === 'slideshow' ? 'In this slideshow' : kind === 'reveal' ? 'In this reveal' : 'In this set';
}
