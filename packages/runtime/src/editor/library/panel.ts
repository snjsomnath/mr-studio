// The Library tab of the editor's left panel: known data, the rest of the data, and the layers and
// groups placed nowhere yet. Its rows come from model.ts. A dataset opens what can be done with
// it; a loose layer or group is dragged into the Table tab to place it.

import { el } from '../../controls.ts';
import { icon } from '../icons.ts';
import type { TableModel } from '../tree/model.ts';
import { kindWord } from '../tree/model.ts';
import type { DataRow } from './model.ts';
import { dataRows, loose, usedWords } from './model.ts';

export interface LibraryHost {
  model(): TableModel;
  /** The table's files and web feeds, by id. */
  data(): { files: Readonly<Record<string, string>>; feeds: string[] };
  known(id: string): { name: string; icon?: string; order: number } | undefined;
  fallback(ref: string): { name: string; icon?: string };
  /** What can be done with a dataset, in a menu under its row. */
  dataMenu(anchor: HTMLElement, id: string): void;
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
    for (const row of other) nodes.push(this.dataRow(row));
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

  private dataRow(data: DataRow): HTMLElement {
    const row = el('button', 'ed-row lib-data');
    row.type = 'button';
    row.dataset.dataset = data.id;
    row.setAttribute('aria-haspopup', 'menu');
    const iconBox = el('span', 'ed-row-icon');
    iconBox.append(icon(data.icon));
    const text = el('span', 'ed-row-text');
    text.append(el('span', 'ed-row-label', data.label), el('span', 'ed-row-detail', data.detail));
    const uses = el('span', `tt-badge lib-uses${data.users.length ? '' : ' is-unused'}`, String(data.users.length));
    uses.title = `${usedWords(data.users)}${data.users.length ? `: ${data.users.join(', ')}` : ''}`;
    row.append(iconBox, text, uses);
    row.title = `${data.label}: ${usedWords(data.users).toLowerCase()}`;
    row.addEventListener('click', () => this.host.dataMenu(row, data.id));
    return row;
  }
}
