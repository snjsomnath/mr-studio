// The Library tab of the editor's left panel: known data, what the table works out from it
// (analyses), the rest of the data, and the layers and groups placed nowhere yet. Its rows come
// from model.ts. Clicking a dataset or an analysis picks it, and the Format pane shows it;
// right-clicking opens what can be done with it. A loose layer or group is dragged into the Table
// tab to place it.

import { el } from '../../controller/controls.ts';
import { icon } from '../icons.ts';
import { MEDIA_KINDS, titleOf } from '../../shared/media.ts';
import type { MediaItem } from '../../shared/media.ts';
import { renameInline } from '../tree/tree-tools.ts';
import type { TableModel } from '../tree/model.ts';
import { kindWord } from '../tree/model.ts';
import type { DataRow } from './model.ts';
import { dataRows, dataUsers, loose, usedWords } from './model.ts';

export interface LibraryHost {
  model(): TableModel;
  /** The table's files and web feeds, by id. */
  data(): { files: Readonly<Record<string, string>>; feeds: string[] };
  known(id: string): { name: string; icon?: string; order: number } | undefined;
  fallback(ref: string): { name: string; icon?: string };
  /** What can be done with a dataset, in a menu under its row. */
  dataMenu(anchor: HTMLElement, id: string, rename: () => void): void;
  /** A dataset's own name, else its id (#1202). */
  dataLabel(id: string): string;
  /** The table's pictures, video and sounds (#1202), as `/api/media` lists them. */
  media(): MediaItem[];
  /** What can be done with a picture, video or sound, in a menu under its row. */
  mediaMenu(anchor: HTMLElement, item: MediaItem, rename: () => void): void;
  /** Gives a dataset (by id) or a picture, video or sound (by path) a name; null takes it back to its own. */
  rename(kind: 'data' | 'media', id: string, name: string | null): void;
  /** The analyses: data the table works out, by id, with its name, what it is and, when the
   * table lacks known data it needs, what is missing. */
  analyses(): { id: string; name: string; detail: string; icon?: string; missing?: string }[];
  /** The analyses the table works out nowhere yet: greyed while known data they need is missing. */
  notYet(): { kind: string; name: string; icon?: string; missing?: string }[];
  /** Picks a dataset or an analysis; the Format pane shows it. */
  pick(id: string): void;
  /** The dataset or analysis picked now, if any. */
  picked(): string | null;
  addData(): void;
  /** A loose layer or group is being dragged to the Table tab, or the drag ended. */
  offer(ref: string | null): void;
  /** Places a loose layer or group at the end of the controller's list. */
  place(ref: string): void;
}

export class LibraryList {
  readonly element = el('div', 'lib');

  private readonly host: LibraryHost;

  constructor(host: LibraryHost) {
    this.host = host;
    this.element.setAttribute('role', 'tabpanel');
  }

  draw(): void {
    const model = this.host.model();
    const { files, feeds } = this.host.data();
    const { known, other } = dataRows(model, files, feeds, (id) => this.host.known(id));
    const nodes: HTMLElement[] = [];
    nodes.push(el('div', 'tt-section', 'Known data'));
    if (!known.length) nodes.push(el('p', 'tt-empty', 'No buildings, terrain, trees or streets yet. Data › Open data fetches them for this place.'));
    for (const row of known) nodes.push(this.dataRow(row));
    const analyses = this.host.analyses();
    const notYet = this.host.notYet();
    if (analyses.length || notYet.length) {
      nodes.push(el('div', 'tt-section', 'Worked out by the table'));
      for (const a of analyses) {
        const users = dataUsers(model, a.id);
        const row = this.dataRow({ id: a.id, label: a.name, detail: a.missing ? `Waiting for ${a.missing}` : a.detail, icon: a.icon ?? 'sparkle', users, feed: false }, false);
        if (a.missing) row.classList.add('is-waiting');
        nodes.push(row);
      }
      // What the table could work out: greyed until the known data it needs is in (docs/authoring-model.md).
      for (const a of notYet) {
        const row = el('div', `ed-row lib-analysis${a.missing ? ' is-waiting' : ''}`);
        row.dataset.analysis = a.kind;
        const iconBox = el('span', 'ed-row-icon');
        iconBox.append(icon(a.icon ?? 'sparkle'));
        const text = el('span', 'ed-row-text');
        text.append(el('span', 'ed-row-label', a.name), el('span', 'ed-row-detail', a.missing ? `Needs ${a.missing}` : 'Ready: New layer can draw it'));
        row.append(iconBox, text);
        row.title = a.missing ? `${a.name} can be worked out once the table has ${a.missing}.` : `${a.name} can be worked out for this table: add a layer of it with New layer.`;
        nodes.push(row);
      }
    }
    const head = el('div', 'tt-section', 'Data');
    const plus = el('button', 'ed-icon-button');
    plus.type = 'button';
    plus.ariaLabel = 'Add data';
    plus.title = 'Add data: files, a web feed, a web map, pictures, video or sound. It goes in the library; no layer is made.';
    plus.append(icon('plus', 14));
    plus.addEventListener('click', () => this.host.addData());
    head.append(plus);
    nodes.push(head);
    if (!other.length) nodes.push(el('p', 'tt-empty', 'No other data yet.'));
    for (const row of other) nodes.push(this.dataRow({ ...row, label: this.host.dataLabel(row.id) }));
    // Pictures, video and sounds brought in with Add data (#1202): in the library too, with what uses them.
    const media = this.host.media();
    if (media.length) {
      nodes.push(el('div', 'tt-section', 'Pictures, video and sound'));
      for (const item of media) nodes.push(this.mediaRow(item, dataUsers(model, item.path)));
    }
    const rest = loose(model, (ref) => this.host.fallback(ref));
    if (rest.length) {
      nodes.push(el('div', 'tt-section', 'Not on the table'));
      for (const item of rest) {
        const row = el('div', 'ed-row tt-row lib-loose');
        row.tabIndex = 0;
        row.draggable = true;
        row.dataset.ref = item.ref;
        row.title = `${item.name}: in the library, placed nowhere. Drag it into the Table tab, or double-click to put it on the controller.`;
        const text = el('span', 'ed-row-text');
        text.append(el('span', 'ed-row-label', item.name), el('span', 'ed-row-detail', item.kind === 'layer' ? 'Layer' : kindWord(item.kind)));
        const iconBox = el('span', 'ed-row-icon');
        iconBox.append(icon(item.kind === 'layer' ? (this.host.fallback(item.ref).icon ?? 'layers') : { set: 'layers', reveal: 'contrast', slideshow: 'play' }[item.kind]));
        row.append(iconBox, text);
        row.addEventListener('dragstart', (event) => {
          event.dataTransfer?.setData('text/x-mrs-ref', item.ref);
          this.host.offer(item.ref);
        });
        row.addEventListener('dragend', () => this.host.offer(null));
        row.addEventListener('dblclick', () => this.host.place(item.ref));
        nodes.push(row);
      }
    }
    this.element.replaceChildren(...nodes);
  }

  /** Renames a row in place, found again by `selector`: picking it may have drawn the list again. */
  private renameRow(selector: string, current: string, commit: (name: string | null) => void): void {
    const row = this.element.querySelector<HTMLElement>(selector);
    if (row) renameInline(row, current, commit, undefined, 120);
  }

  private mediaRow(item: MediaItem, users: string[]): HTMLElement {
    const kind = MEDIA_KINDS[item.kind];
    const file = item.path.split('/').pop() ?? item.path;
    const row = el('button', 'ed-row lib-data lib-media');
    row.type = 'button';
    row.dataset.media = item.path;
    row.setAttribute('aria-haspopup', 'menu');
    const iconBox = el('span', 'ed-row-icon');
    iconBox.append(icon(kind?.icon ?? 'file'));
    const text = el('span', 'ed-row-text');
    text.append(el('span', 'ed-row-label', titleOf(item)), el('span', 'ed-row-detail', `${kind?.label ?? 'File'} · ${file}`));
    const uses = el('span', `tt-badge lib-uses${users.length ? '' : ' is-unused'}`, String(users.length));
    uses.title = usedWords(users);
    row.append(iconBox, text, uses);
    row.title = `${titleOf(item)}: ${usedWords(users).toLowerCase()}. Double-click or F2 to rename.`;
    const rename = (): void => this.renameRow(`[data-media="${CSS.escape(item.path)}"]`, titleOf(item), (name) => this.host.rename('media', item.path, name));
    const menu = (event: Event): void => {
      event.preventDefault();
      this.host.mediaMenu(row, item, rename);
    };
    row.addEventListener('click', menu);
    row.addEventListener('contextmenu', menu);
    row.addEventListener('dblclick', rename);
    row.addEventListener('keydown', (event) => event.key === 'F2' && rename());
    return row;
  }

  private dataRow(data: DataRow, menu = true): HTMLElement {
    const row = el('button', 'ed-row lib-data');
    row.type = 'button';
    row.dataset.dataset = data.id;
    row.setAttribute('aria-selected', String(this.host.picked() === data.id));
    if (menu) row.setAttribute('aria-haspopup', 'menu');
    const iconBox = el('span', 'ed-row-icon');
    iconBox.append(icon(data.icon));
    const text = el('span', 'ed-row-text');
    text.append(el('span', 'ed-row-label', data.label), el('span', 'ed-row-detail', data.detail));
    const uses = el('span', `tt-badge lib-uses${data.users.length ? '' : ' is-unused'}`, String(data.users.length));
    uses.title = `${usedWords(data.users)}${data.users.length ? `: ${data.users.join(', ')}` : ''}`;
    row.append(iconBox, text, uses);
    row.title = `${data.label}: ${usedWords(data.users).toLowerCase()}`;
    row.addEventListener('click', () => this.host.pick(data.id));
    if (menu) {
      // A dataset is renamed in place (#1202): its id, which layers know it by, stays.
      const rename = (): void => this.renameRow(`[data-dataset="${CSS.escape(data.id)}"]`, data.label, (name) => this.host.rename('data', data.id, name));
      row.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        // The menu is placed first: picking draws the list again.
        this.host.dataMenu(row, data.id, rename);
        this.host.pick(data.id);
      });
      if (!data.known) {
        row.addEventListener('dblclick', rename);
        row.addEventListener('keydown', (event) => event.key === 'F2' && rename());
      }
    }
    return row;
  }
}
