// The Table tab of the editor's left panel (docs/authoring-model.md, "Left panel"): the table
// itself on top, Base and At rest pinned, then the controller's rails, each group opening onto its members. Its rules are in
// model.ts (the rows), arrange.ts (the commands) and drag.ts (drops); this file draws them and
// turns clicks, keys and drags into those commands.

import { el } from '../../controller/controls.ts';
import { icon } from '../icons.ts';
import type { MenuItem } from './tree-tools.ts';
import { setting } from '../settings-list.ts';
import { contextMenu, renameInline, typing } from './tree-tools.ts';
import type { Request, Verb } from './arrange.ts';
import { arrange, changeTo, duplicate, eye, makeGroup, moveBy, moveTo, remove, separate, ungroup, useIn } from './arrange.ts';
import type { Dragged } from './drag.ts';
import { dropAt, dropRequest } from './drag.ts';
import type { GroupKind, Kind, Row, RowFacts, Section, TableModel, TreeFilter } from './model.ts';
import { filterOn, filterTree, findRow, flatRows, groupName, kindWord, labelNames, nameOf, tableTree } from './model.ts';

/** What the panel needs from the editor. */
export interface TreeHost {
  model(): TableModel;
  facts: RowFacts;
  /** Sends a host request; resolves to its answer, or null when it was refused (the editor says why). */
  send(method: string, params: Record<string, unknown>): Promise<Record<string, unknown> | null>;
  /** The picked rows changed: the first is the one whose settings show. */
  picked(rows: Row[]): void;
  /** A row that is not an item: the controller or the phones. */
  view(kind: 'controller' | 'phone'): void;
  /** The table's own row was picked: its settings show in the Format pane. */
  table(): void;
  /** The table's name, and whether its row is the one picked now. */
  tableRow(): { name: string; open: boolean };
  /** A label on a rail was picked: its name, side and order show in the Format pane. */
  pickLabel(name: string): void;
  /** The label picked now, if any. */
  labelOpen(): string | null;
  /** The view open in the inspector, when it is not a row. */
  viewOpen(): 'controller' | 'phone' | null;
  /** Asks a question with buttons; resolves to the id pressed, or null. */
  ask(title: string, text: string, choices: { id: string; label: string; primary?: boolean; danger?: boolean }[]): Promise<string | null>;
  /** Shows only this item on the map while it is held (Alt-click the eye), or everything again. */
  solo(ref: string | null): void;
  /** Lock: the canvas stops picking these. */
  locked(refs: ReadonlySet<string>): void;
  /** Where menus open. */
  root: HTMLElement;
}

const SECTION_ICON: Record<Section['id'], string> = { base: 'map', at_rest: 'moon', left: 'previous', right: 'next' };

/** The Table tree, drawn and kept in step with the model. */
export class TableTree {
  readonly element = el('div', 'tt');
  private readonly bar = el('div', 'tt-bar');
  private readonly search = el('input', 'tt-search');
  private readonly filterButton = el('button', 'ed-icon-button tt-filter-button');
  private readonly crumb = el('div', 'tt-crumb');
  private readonly list = el('div', 'tt-list');
  /** An item just made, to pick once it shows. */
  private pending: string | null = null;
  private sections: Section[] = [];
  /** Picked rows' keys, in the order they were picked: a set's main layer is the first. */
  private pickedKeys: string[] = [];
  private readonly collapsed = new Set<string>();
  private filter: TreeFilter = {};
  /** The group being edited inside (double-click), by its row key. */
  private insideKey: string | null = null;
  private readonly lockedRefs = new Set<string>();
  private soloRef: string | null = null;
  private dragged: Dragged | null = null;
  /** A rename under way: redraws wait for it. */
  private renaming = false;
  private waiting = false;

  private readonly host: TreeHost;
  private readonly storageKey: string;

  constructor(host: TreeHost, storageKey: string) {
    this.host = host;
    this.storageKey = storageKey;
    this.element.setAttribute('role', 'tabpanel');
    this.search.type = 'search';
    this.search.placeholder = 'Filter';
    this.search.ariaLabel = 'Filter the table';
    this.search.addEventListener('input', () => {
      this.filter = { ...this.filter, text: this.search.value };
      this.draw();
    });
    this.filterButton.type = 'button';
    this.filterButton.ariaLabel = 'Filter options';
    this.filterButton.title = 'Filter by kind, label, sound or what needs attention';
    this.filterButton.setAttribute('aria-haspopup', 'menu');
    this.filterButton.append(icon('bars', 14));
    this.filterButton.addEventListener('click', () => this.filterMenu());
    this.bar.append(icon('search', 14), this.search, this.filterButton);
    this.list.setAttribute('role', 'tree');
    this.list.ariaLabel = 'What plays on the table';
    this.list.ariaMultiSelectable = 'true';
    this.list.addEventListener('keydown', (event) => this.key(event));
    this.element.append(this.bar, this.crumb, this.list);
    try {
      for (const ref of JSON.parse(localStorage.getItem(this.storageKey) ?? '[]') as string[]) this.lockedRefs.add(ref);
    } catch {
      // No storage, or nothing saved: nothing is locked.
    }
    this.host.locked(this.lockedRefs);
  }

  /**
   * A rail picked by its heading (or its "No buttons" line) with no row picked: New layer puts
   * the next layer at the end of that rail, so an empty Right rail can be filled from the tree.
   */
  aim: 'left' | 'right' | null = null;

  /** The row of an item (its first place), as the tree shows it now. */
  rowOf(ref: string): Row | undefined {
    return flatRows(this.sections).find((r) => r.ref === ref);
  }

  /** The last button under a label on its rail, for a new layer to go after when the label is picked. */
  lastUnder(label: string): Row | undefined {
    return this.sections
      .filter((s) => s.id === 'left' || s.id === 'right')
      .flatMap((s) => s.rows)
      .filter((r) => r.labels[0] === label)
      .pop();
  }

  /** Picks a whole rail, for the next new layer to go at its end. */
  private aimAt(side: 'left' | 'right'): void {
    this.pickedKeys = [];
    // Nothing picked opens At rest in the Format pane, which drops the picking; the rail stays aimed.
    this.host.picked([]);
    this.aim = side;
    this.draw();
  }

  /** The picked rows, first picked first. */
  get picked(): Row[] {
    return this.pickedKeys.map((k) => findRow(this.sections, k)).filter((r): r is Row => Boolean(r));
  }

  /** An item's name as the tree shows it. */
  nameOf(ref: string): string {
    return nameOf(this.host.model(), this.host.facts, ref);
  }

  /** The controller's buttons in rail order, left then right, leaving out the hidden ones. */
  railRefs(): string[] {
    const sections = tableTree(this.host.model(), this.host.facts);
    return sections.filter((s) => s.id === 'left' || s.id === 'right').flatMap((s) => s.rows.filter((r) => !r.off).map((r) => r.ref));
  }

  /** Picks the row of `ref` (its first place, or the one at `in`), for the editor to select what it just made. */
  pick(ref: string, where?: string): void {
    const row = flatRows(this.sections).find((r) => r.ref === ref && (!where || r.at.in === where));
    if (!row) return;
    this.aim = null;
    this.pickedKeys = [row.key];
    this.reveal(row.key);
    this.draw();
    this.host.picked([row]);
  }

  /** Drops the picking, as when the controller or the phones open. */
  clear(): void {
    this.aim = null;
    this.pickedKeys = [];
    this.draw();
  }

  /** Draws the tree from the model as it is now. */
  draw(): void {
    if (this.renaming) {
      this.waiting = true;
      return;
    }
    this.waiting = false;
    const model = this.host.model();
    const before = this.picked.map((r) => ({ key: r.key, ref: r.ref, in: r.at.in }));
    this.sections = tableTree(model, this.host.facts);
    // A pick follows its item: moved, it is picked in its new place; gone, it drops out.
    const rows = flatRows(this.sections);
    this.pickedKeys = before
      .map((was) => {
        if (findRow(this.sections, was.key)?.ref === was.ref) return was.key;
        return (rows.find((r) => r.ref === was.ref && r.at.in === was.in) ?? rows.find((r) => r.ref === was.ref))?.key;
      })
      .filter((k): k is string => Boolean(k));
    // A pick that dropped out (deleted here or by someone else) leaves the rest of the editor too.
    const dropped = this.pickedKeys.length < before.length;
    if (this.insideKey && !findRow(this.sections, this.insideKey)) this.insideKey = null;
    this.filterButton.classList.toggle('is-on', Boolean(this.filter.kind || this.filter.label || this.filter.sound || this.filter.problems));
    const shown = filterTree(this.sections, this.filter);
    const nodes: HTMLElement[] = [];
    const inside = this.insideKey ? findRow(this.sections, this.insideKey) : null;
    this.crumb.hidden = !inside;
    if (inside) {
      // Editing inside a group: only its members, the rest of the table dimmed on the map.
      const back = el('button', 'ed-button tt-back');
      back.type = 'button';
      back.append(icon('back', 14), el('span', undefined, 'Whole table'));
      back.addEventListener('click', () => this.leave());
      this.crumb.replaceChildren(back, el('span', 'tt-crumb-name', `${kindWord(inside.kind)} · ${inside.name}`));
      const rows = filterTree([{ id: 'left', title: '', hint: '', rows: inside.children }], this.filter)[0]!.rows;
      for (const row of rows) this.rows(row, nodes);
      if (!rows.length) nodes.push(el('p', 'ed-empty', filterOn(this.filter) ? 'Nothing here matches the filter.' : 'This group is empty.'));
    } else {
      nodes.push(this.tableRow());
      for (const section of shown) {
        const head = el('div', 'tt-section');
        head.dataset.section = section.id;
        head.title = section.hint;
        head.append(icon(SECTION_ICON[section.id], 12), el('span', undefined, section.title));
        const side = section.id === 'left' || section.id === 'right' ? section.id : null;
        if (side) {
          // A rail's heading picks the rail: New layer then goes at its end, even when it is empty.
          head.classList.add('is-aim');
          head.setAttribute('role', 'button');
          head.tabIndex = 0;
          head.setAttribute('aria-pressed', String(this.aim === side && !this.pickedKeys.length));
          head.title = `${section.hint}. Click to put the next new layer at the end of this rail.`;
          head.addEventListener('click', () => this.aimAt(side));
          head.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), this.aimAt(side)));
        }
        nodes.push(head);
        const group = setting('place.order', 'list:move', el('div', 'tt-group'));
        group.setAttribute('role', 'group');
        group.dataset.section = section.id;
        group.ariaLabel = section.title;
        const at: HTMLElement[] = [];
        // On a rail, a label heads the buttons under it, as the controller shows them.
        let heading: string | undefined;
        for (const row of section.rows) {
          const label = row.labels[0];
          if (label && label !== heading) {
            const name = el('button', 'tt-label', label);
            name.type = 'button';
            name.dataset.label = label;
            name.setAttribute('aria-selected', String(this.host.labelOpen() === label));
            name.title = `Buttons under the label ${label}. Click to rename it, move it to the other rail or change its order.`;
            name.addEventListener('click', () => this.host.pickLabel(label));
            at.push(name);
          }
          heading = label;
          this.rows(row, at);
        }
        if (!section.rows.length) {
          const empty = el('p', 'tt-empty', filterOn(this.filter) ? 'Nothing here matches.' : emptyWords(section.id));
          // An empty section still takes a drop, so a layer can be moved into it.
          if (!filterOn(this.filter)) this.emptyDrop(empty, section.id);
          if (side) {
            empty.classList.add('is-aim');
            empty.setAttribute('aria-current', String(this.aim === side && !this.pickedKeys.length));
            empty.addEventListener('click', () => this.aimAt(side));
          }
          at.push(empty);
        }
        group.append(...at);
        nodes.push(group);
      }
      nodes.push(el('div', 'tt-section', 'Around the table'));
      const open = this.host.viewOpen();
      for (const [kind, label, detail, iconName] of [
        ['controller', 'Controller', 'Buttons, controls and dashboard', 'tv'],
        ['phone', 'Phones', 'Personal controllers', 'phone'],
      ] as const) {
        const row = el('button', 'ed-row tt-view');
        row.type = 'button';
        row.dataset.context = kind;
        row.setAttribute('aria-current', String(open === kind));
        const text = el('span', 'ed-row-text');
        text.append(el('span', 'ed-row-label', label), el('span', 'ed-row-detail', detail));
        row.append(wrapIcon(iconName), text);
        row.addEventListener('click', () => {
          this.pickedKeys = [];
          this.aim = null;
          this.host.view(kind);
          this.draw();
        });
        nodes.push(row);
      }
    }
    this.list.replaceChildren(...nodes);
    if (dropped) queueMicrotask(() => this.host.picked(this.picked));
    const pending = this.pending;
    if (pending && flatRows(this.sections).some((r) => r.ref === pending)) {
      this.pending = null;
      this.pick(pending);
    }
  }

  /**
   * The table itself, the first row (docs/authoring-model.md, "The table row"): picking it shows
   * its place, room, opening and sound in the Format pane, as picking a layer shows the layer's.
   */
  private tableRow(): HTMLElement {
    const { name, open } = this.host.tableRow();
    const row = el('button', 'ed-row tt-view tt-table');
    row.type = 'button';
    row.dataset.context = 'table';
    row.setAttribute('aria-current', String(open));
    row.title = `${name}: the table itself. Pick it for its place, how it stands in the room, how it opens and its sound.`;
    const text = el('span', 'ed-row-text');
    text.append(el('span', 'ed-row-label', name));
    const badges = el('span', 'tt-badges');
    badges.append(badge('tt-kind', 'Table', 'The table itself'));
    row.append(wrapIcon('table'), text, badges);
    row.addEventListener('click', () => {
      this.pickedKeys = [];
      this.aim = null;
      this.host.table();
      this.draw();
    });
    return row;
  }

  // ---- Rows -------------------------------------------------------------------

  private rows(row: Row, out: HTMLElement[]): void {
    out.push(this.row(row));
    if (row.children.length && !this.collapsed.has(row.key)) for (const child of row.children) this.rows(child, out);
  }

  private row(row: Row): HTMLElement {
    const node = el('div', 'ed-row tt-row');
    node.tabIndex = -1;
    node.setAttribute('role', 'treeitem');
    node.dataset.key = row.key;
    node.dataset.ref = row.ref;
    node.dataset.kind = row.kind;
    node.dataset.in = row.at.in;
    node.style.setProperty('--depth', String(this.insideKey ? row.depth - 1 - (findRow(this.sections, this.insideKey)?.depth ?? 0) : row.depth));
    const picked = this.pickedKeys.indexOf(row.key);
    node.setAttribute('aria-selected', String(picked >= 0));
    node.setAttribute('aria-current', String(picked === 0));
    if (picked === 0 || (picked < 0 && this.pickedKeys.length === 0 && row === this.firstRow())) node.tabIndex = 0;
    node.classList.toggle('is-off', row.off);
    node.classList.toggle('is-locked', this.lockedRefs.has(row.ref));
    node.classList.toggle('is-solo', this.soloRef === row.ref);
    node.classList.toggle('is-trouble', Boolean(row.problem));

    const chevron = el('button', 'tt-chevron');
    chevron.type = 'button';
    chevron.tabIndex = -1;
    if (row.kind !== 'layer') {
      const open = !this.collapsed.has(row.key);
      node.ariaExpanded = String(open);
      chevron.ariaLabel = open ? `Close ${row.name}` : `Open ${row.name}`;
      chevron.append(icon('chevron', 12));
      chevron.addEventListener('click', (event) => {
        event.stopPropagation();
        this.toggle(row);
      });
    } else chevron.disabled = true;

    const text = el('span', 'ed-row-text');
    text.append(el('span', 'ed-row-label', row.name));
    const badges = el('span', 'tt-badges');
    if (row.kind !== 'layer') badges.append(badge('tt-kind', kindWord(row.kind), `A ${kindWord(row.kind).toLowerCase()} of ${row.children.length}`));
    if (row.uses > 1) badges.append(badge('tt-uses', `used ${row.uses}×`, `The same ${row.kind === 'layer' ? 'layer' : 'group'} in ${row.uses} places: a change to it shows in all of them. Right-click, Make separate, for a copy of its own.`));
    if (row.sound) badges.append(badge('tt-sound', '♪', 'It plays a sound'));
    const lock = el('button', 'tt-lock');
    lock.type = 'button';
    const isLocked = this.lockedRefs.has(row.ref);
    lock.ariaLabel = isLocked ? `Unlock ${row.name}` : `Lock ${row.name}`;
    lock.title = isLocked ? 'Locked: clicks on the map pass through it. Click to unlock.' : 'Lock: clicks on the map pass through it';
    lock.ariaPressed = String(isLocked);
    lock.append(icon('lock', 13));
    lock.addEventListener('click', (event) => {
      event.stopPropagation();
      this.lock([row]);
    });
    const eyeButton = setting('place.on', 'list:eye', el('button', 'ed-row-eye tt-eye'));
    eyeButton.type = 'button';
    eyeButton.setAttribute('role', 'switch');
    eyeButton.ariaChecked = String(!row.off);
    eyeButton.ariaLabel = `${row.name} ${row.at.in === 'top' ? 'on the controller' : 'on'}`;
    eyeButton.title = `${row.off ? 'Off: it does not play. Click to turn it on.' : 'On. Click to turn it off: it does not play, and that is saved.'} Alt-click to see it alone on the map.`;
    eyeButton.append(icon(row.off ? 'eye-off' : 'eye', 14));
    eyeButton.addEventListener('click', (event) => {
      event.stopPropagation();
      if (event.altKey) this.solo(row);
      else void this.run(eye(row));
    });
    node.append(chevron, wrapIcon(row.icon), text, badges, lock, eyeButton);
    node.title = row.problem ? `${row.name}: ${row.problem}` : `${row.name}${row.kind === 'layer' ? '' : ` (${kindWord(row.kind).toLowerCase()})`}. Double-click to ${row.kind === 'layer' ? 'rename' : 'edit inside it'}, right-click for more.`;

    node.addEventListener('click', (event) => this.click(row, event));
    node.addEventListener('dblclick', (event) => {
      if ((event.target as HTMLElement).closest('button, .ed-rename')) return;
      if (row.kind === 'layer') this.rename(row);
      else this.enter(row);
    });
    node.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      if (!this.pickedKeys.includes(row.key)) this.only(row);
      this.menu({ x: event.clientX, y: event.clientY });
    });
    this.drag(node, row);
    return node;
  }

  private firstRow(): Row | undefined {
    return flatRows(this.sections, this.collapsed)[0];
  }

  private only(row: Row): void {
    this.aim = null;
    this.pickedKeys = [row.key];
    this.draw();
    this.host.picked([row]);
  }

  private click(row: Row, event: MouseEvent): void {
    if ((event.target as HTMLElement).closest('.ed-rename')) return;
    this.aim = null;
    const anchor = this.pickedKeys[this.pickedKeys.length - 1];
    if (event.shiftKey && anchor && anchor !== row.key) {
      // Shift picks every row from the last one picked to this one, as file lists do.
      const rows = flatRows(this.sections, this.collapsed);
      const from = rows.findIndex((r) => r.key === anchor);
      const to = rows.findIndex((r) => r.key === row.key);
      if (from >= 0 && to >= 0) {
        const range = rows.slice(Math.min(from, to), Math.max(from, to) + 1).map((r) => r.key);
        if (from > to) range.reverse();
        this.pickedKeys = [...this.pickedKeys.filter((k) => !range.includes(k)), ...range];
        this.draw();
        this.host.picked(this.picked);
        this.list.querySelector<HTMLElement>(`[data-key="${CSS.escape(row.key)}"]`)?.focus();
        return;
      }
    }
    if (event.shiftKey || event.metaKey || event.ctrlKey) {
      // Ctrl or ⌘ adds a row to the picking or takes it out, keeping the order picked.
      const at = this.pickedKeys.indexOf(row.key);
      if (at >= 0) this.pickedKeys.splice(at, 1);
      else this.pickedKeys.push(row.key);
      this.draw();
      this.host.picked(this.picked);
    } else this.only(row);
    this.list.querySelector<HTMLElement>(`[data-key="${CSS.escape(row.key)}"]`)?.focus();
  }

  private toggle(row: Row): void {
    if (this.collapsed.has(row.key)) this.collapsed.delete(row.key);
    else this.collapsed.add(row.key);
    this.draw();
  }

  /** Opens every group above a row, so it shows. */
  private reveal(key: string): void {
    const parts = key.split('/');
    for (let i = 1; i < parts.length; i++) this.collapsed.delete(parts.slice(0, i).join('/'));
  }

  /** Double-click a group: edit inside it, with the rest of the table dimmed. */
  enter(row: Row): void {
    if (row.kind === 'layer') return;
    this.insideKey = row.key;
    this.collapsed.delete(row.key);
    this.host.solo(row.ref);
    this.soloRef = null;
    this.draw();
  }

  /** Back to the whole table. */
  leave(): void {
    this.insideKey = null;
    this.host.solo(null);
    this.draw();
  }

  get insideGroup(): string | null {
    return this.insideKey ? (findRow(this.sections, this.insideKey)?.ref ?? null) : null;
  }

  private solo(row: Row): void {
    this.soloRef = this.soloRef === row.ref ? null : row.ref;
    this.host.solo(this.soloRef);
    this.draw();
  }

  lock(rows: Row[]): void {
    const lock = rows.some((r) => !this.lockedRefs.has(r.ref));
    for (const r of rows) {
      if (lock) this.lockedRefs.add(r.ref);
      else this.lockedRefs.delete(r.ref);
    }
    try {
      localStorage.setItem(this.storageKey, JSON.stringify([...this.lockedRefs]));
    } catch {
      // No storage: the lock lasts until the editor closes.
    }
    this.host.locked(this.lockedRefs);
    this.draw();
  }

  isLocked(ref: string): boolean {
    return this.lockedRefs.has(ref);
  }

  rename(row: Row): void {
    const node = this.list.querySelector<HTMLElement>(`[data-key="${CSS.escape(row.key)}"]`);
    if (!node) return;
    this.renaming = true;
    renameInline(
      node,
      row.name,
      (name) =>
        void this.run(
          row.kind === 'layer'
            ? { method: 'layer.update', params: { layer: row.ref, patch: { card: { name } } } }
            : { method: 'group.update', params: { group: row.ref, card: { name } } },
        ),
      () => {
        this.renaming = false;
        if (this.waiting) this.draw();
      },
      80,
    );
  }

  // ---- Commands ---------------------------------------------------------------

  /** The commands for what is picked, as the ribbon and the right-click menu show them. */
  verbs(): Record<string, Verb> {
    const model = this.host.model();
    const picked = this.picked;
    const side = (index: number) => this.host.facts.side(model.top[index]?.ref ?? '', index);
    const one = picked.length === 1 ? picked[0]! : null;
    const out: Record<string, Verb> = {
      arrange: arrange(model, picked),
      set: makeGroup(model, 'set', picked),
      reveal: makeGroup(model, 'reveal', picked),
      slideshow: makeGroup(model, 'slideshow', picked),
      ungroup: ungroup(model, picked),
      up: moveBy(model, picked, -1, side),
      down: moveBy(model, picked, 1, side),
      separate: one ? separate(one) : { id: 'group.separate', label: 'Make separate', why: 'Select one item' },
    };
    for (const v of changeTo(model, picked)) out[v.id] = v;
    return out;
  }

  /** Change to… and Use in…, for menus. */
  lists(): { change: Verb[]; use: Verb[] } {
    const model = this.host.model();
    return { change: changeTo(model, this.picked), use: useIn(model, this.picked) };
  }

  /** Runs a command; one that changes a reused group's members asks first (edge-case rule 3). */
  async run(request: Request | undefined, structural?: Row | null): Promise<Record<string, unknown> | null> {
    if (!request) return null;
    if (structural && structural.uses > 1) {
      const answer = await this.host.ask(
        `${structural.name} is used in ${structural.uses} places`,
        'Change it everywhere it is used, or only here? Only here makes this one a separate copy first.',
        [
          { id: 'here', label: 'Only here' },
          { id: 'all', label: 'Everywhere', primary: true },
        ],
      );
      if (!answer) return null;
      if (answer === 'here') {
        const copy = await this.host.send('group.separate', { ref: structural.ref, at: structural.at });
        const id = typeof copy?.id === 'string' ? copy.id : null;
        if (!id) return null;
        request = retarget(request, structural.ref, id);
      }
    }
    return this.host.send(request.method, request.params);
  }

  /** The group a row sits in, as a row, when there is one. */
  parentOf(row: Pick<Row, 'key'>): Row | null {
    const at = row.key.lastIndexOf('/');
    return at < 0 ? null : (findRow(this.sections, row.key.slice(0, at)) ?? null);
  }

  /** Make a group of what is picked, then pick it. */
  async group(verb: Verb): Promise<void> {
    if (!verb.request) return;
    const first = this.picked[0];
    // A new group is named after what it holds, so its button reads as something on the controller.
    const params = verb.request.params as { members?: string[]; kind?: GroupKind; card?: { name?: string } };
    const request = verb.request.method === 'group.make' && params.members && !params.card?.name ? { ...verb.request, params: { ...params, card: { ...params.card, name: groupName(this.host.model(), this.host.facts, params.members, params.kind) } } } : verb.request;
    const done = await this.run(request, first ? this.parentOf(first) : null);
    const id = typeof done?.id === 'string' ? done.id : null;
    if (id) this.pickSoon(id);
  }

  /** Picks `ref` now if the tree shows it, else as soon as the table's state brings it. */
  private pickSoon(ref: string): void {
    this.pending = ref;
    this.draw();
  }

  async deletePicked(): Promise<void> {
    for (const row of this.picked.reverse()) {
      let everywhere = row.uses <= 1;
      if (!everywhere) {
        const answer = await this.host.ask(`${row.name} is used in ${row.uses} places`, 'Take it out of this place only, or delete it everywhere it is used?', [
          { id: 'here', label: 'Only here', primary: true },
          { id: 'all', label: 'Delete everywhere', danger: true },
        ]);
        if (!answer) return;
        everywhere = answer === 'all';
      }
      await this.run(remove(row, everywhere), this.parentOf(row));
    }
  }

  async duplicatePicked(): Promise<void> {
    let copy: string | null = null;
    for (const row of this.picked) {
      const done = await this.run(duplicate(row), this.parentOf(row));
      if (typeof done?.id === 'string') copy = done.id;
    }
    if (copy) this.pickSoon(copy);
  }

  private menu(at: { x: number; y: number }): void {
    const picked = this.picked;
    if (!picked.length) return;
    const verbs = this.verbs();
    const { change, use } = this.lists();
    const item = (v: Verb, iconName: string, run?: () => void): MenuItem => ({ label: v.label, icon: iconName, disabled: Boolean(v.why), run: run ?? (() => void this.run(v.request)) });
    const one = picked.length === 1 ? picked[0]! : null;
    const parent = one ? this.parentOf(one) : null;
    const out: MenuItem[] = [];
    if (picked.length >= 2) {
      // Every kind of group by its own name, in one step (#1199): a slideshow, a set or a reveal of
      // what is picked, each greyed when it does not fit, rather than one "Arrange" that guesses.
      out.push(item(verbs.slideshow!, 'play', () => void this.group(verbs.slideshow!)));
      out.push(item(verbs.set!, 'layers', () => void this.group(verbs.set!)));
      out.push(item(verbs.reveal!, 'contrast', () => void this.group(verbs.reveal!)));
      out.push('line');
    }
    if (one && one.kind !== 'layer') {
      out.push({ label: 'Edit inside', icon: 'pencil', run: () => this.enter(one) });
      out.push(item(verbs.ungroup!, 'layers', () => void this.run(verbs.ungroup!.request, one)));
      for (const v of change) if (!v.why) out.push(item(v, 'reset', () => void this.run(v.request, one)));
      out.push('line');
    }
    if (one) {
      out.push({ label: 'Rename', icon: 'pencil', keys: 'F2', run: () => this.rename(one) });
      out.push(item(verbs.up!, 'up', () => void this.run(verbs.up!.request, parent)));
      out.push(item(verbs.down!, 'down', () => void this.run(verbs.down!.request, parent)));
      for (const v of moveTo(this.host.model(), picked)) if (!v.why) out.push({ label: v.label, icon: v.id.endsWith('at_rest') ? 'moon' : v.id.endsWith('base') ? 'map' : 'previous', run: () => void this.run(v.request) });
      const usable = use.filter((v) => !v.why);
      for (const v of usable) out.push({ label: `Use in ${v.label}`, icon: 'plus', run: () => void this.run(v.request) });
      if (one.uses > 1) out.push(item(verbs.separate!, 'layers'));
      out.push('line');
    }
    out.push({ label: 'Duplicate', icon: 'layers', keys: 'Ctrl+D', run: () => void this.duplicatePicked() });
    const allLocked = picked.every((r) => this.lockedRefs.has(r.ref));
    out.push({ label: allLocked ? 'Unlock' : 'Lock', icon: 'lock', run: () => this.lock(picked) });
    out.push('line', { label: 'Delete', icon: 'trash', keys: 'Del', danger: true, run: () => void this.deletePicked() });
    contextMenu(out, at, this.host.root, picked.length === 1 ? picked[0]!.name : `${picked.length} picked`);
  }

  private filterMenu(): void {
    const model = this.host.model();
    const box = this.filterButton.getBoundingClientRect();
    const set = (next: TreeFilter) => {
      this.filter = { text: this.filter.text, ...next };
      this.draw();
    };
    const tick = (on: boolean): string => (on ? 'check' : 'minus');
    const kinds: Kind[] = ['layer', 'set', 'reveal', 'slideshow'];
    const out: MenuItem[] = [
      { label: 'Everything', icon: tick(!this.filter.kind && !this.filter.label && !this.filter.sound && !this.filter.problems), run: () => set({}) },
      'line',
      ...kinds.map((kind) => ({ label: `${kindWord(kind)}s`, icon: tick(this.filter.kind === kind), run: () => set({ kind: this.filter.kind === kind ? undefined : kind }) })),
      'line',
      { label: 'With sound', icon: tick(Boolean(this.filter.sound)), run: () => set({ ...this.filter, sound: !this.filter.sound }) },
      { label: 'Needs attention', icon: tick(Boolean(this.filter.problems)), run: () => set({ ...this.filter, problems: !this.filter.problems }) },
      ...labelNames(model).map((name) => ({ label: `Label: ${name}`, icon: tick(this.filter.label === name), run: () => set({ ...this.filter, label: this.filter.label === name ? undefined : name }) })),
    ];
    contextMenu(out, { x: box.left, y: box.bottom + 2 }, this.host.root, 'Filter');
  }

  // ---- Keys -------------------------------------------------------------------

  private key(event: KeyboardEvent): void {
    if (typing(event)) return;
    const rows = flatRows(this.insideKey ? filterTree([{ id: 'left', title: '', hint: '', rows: findRow(this.sections, this.insideKey)?.children ?? [] }], this.filter) : filterTree(this.sections, this.filter), this.collapsed);
    const current = rows.findIndex((r) => r.key === (document.activeElement as HTMLElement | null)?.dataset.key);
    const row = rows[current];
    const go = (r: Row | undefined) => {
      if (!r) return;
      event.preventDefault();
      this.only(r);
      this.list.querySelector<HTMLElement>(`[data-key="${CSS.escape(r.key)}"]`)?.focus();
    };
    if (event.key === 'ArrowDown') go(rows[current + 1]);
    else if (event.key === 'ArrowUp') go(rows[Math.max(0, current - 1)]);
    else if (!row) return;
    else if (event.key === 'ArrowRight' && row.kind !== 'layer' && this.collapsed.has(row.key)) this.toggle(row);
    else if (event.key === 'ArrowLeft' && row.kind !== 'layer' && !this.collapsed.has(row.key)) this.toggle(row);
    else if (event.key === 'F2') {
      event.preventDefault();
      this.rename(row);
    } else if (event.key === 'Enter' && row.kind !== 'layer') {
      event.preventDefault();
      this.enter(row);
    } else if (event.key === 'Escape' && this.insideKey) {
      event.preventDefault();
      this.leave();
    }
  }

  // ---- Drag -------------------------------------------------------------------

  private drag(node: HTMLElement, row: Row): void {
    node.draggable = true;
    const model = () => this.host.model();
    const side = (index: number) => this.host.facts.side(model().top[index]?.ref ?? '', index);
    node.addEventListener('dragstart', (event) => {
      this.dragged = row;
      event.dataTransfer?.setData('text/x-mrs-ref', row.ref);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copyMove';
      node.classList.add('is-dragged');
    });
    node.addEventListener('dragend', () => {
      this.dragged = null;
      node.classList.remove('is-dragged');
      this.clearDrop();
    });
    node.addEventListener('dragover', (event) => {
      if (!this.dragged) return;
      const box = node.getBoundingClientRect();
      const drop = dropAt(row, event.clientY - box.top, box.height);
      const answer = dropRequest(model(), this.dragged, row, drop, event.altKey, side);
      this.clearDrop();
      if (typeof answer === 'string') {
        node.title = answer;
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'none';
        return;
      }
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = event.altKey ? 'copy' : 'move';
      node.classList.add(`is-drop-${drop}`);
    });
    node.addEventListener('dragleave', () => node.classList.remove('is-drop-before', 'is-drop-after', 'is-drop-into'));
    node.addEventListener('drop', (event) => {
      event.preventDefault();
      const dragged = this.dragged;
      this.clearDrop();
      if (!dragged) return;
      const box = node.getBoundingClientRect();
      const drop = dropAt(row, event.clientY - box.top, box.height);
      const answer = dropRequest(model(), dragged, row, drop, event.altKey, side);
      if (typeof answer === 'string') return;
      // Taking a member out of a reused group, or putting one in, changes the group everywhere.
      const into = drop === 'into' ? row : this.parentOf(row);
      const from = dragged.at ? this.parentOf(dragged) : null;
      const structural = [into, event.altKey ? null : from].find((g) => g && g.uses > 1) ?? null;
      void this.run(answer, structural).then((done) => done && queueMicrotask(() => this.pick(dragged.ref, (answer.params.to as { in: string }).in)));
    });
  }

  private emptyDrop(node: HTMLElement, slot: Section['id']): void {
    const list = slot === 'left' || slot === 'right' ? 'top' : slot;
    node.addEventListener('dragover', (event) => {
      if (!this.dragged) return;
      if ((list === 'base' || list === 'at_rest') && this.dragged.kind !== 'layer') return;
      event.preventDefault();
      node.classList.add('is-drop-into');
    });
    node.addEventListener('dragleave', () => node.classList.remove('is-drop-into'));
    node.addEventListener('drop', (event) => {
      event.preventDefault();
      node.classList.remove('is-drop-into');
      const dragged = this.dragged;
      if (!dragged) return;
      const length = list === 'top' ? this.host.model().top.length : this.host.model()[list].length;
      const to = { in: list, index: length };
      void this.run({ method: 'group.move', params: dragged.at ? { ref: dragged.ref, from: dragged.at, to, ...(event.altKey ? { reuse: true } : {}) } : { ref: dragged.ref, to } });
    });
  }

  /** A layer or group dragged in from the Library: it is placed where it is dropped. */
  offer(ref: string | null): void {
    this.dragged = ref ? { ref, key: `library:${ref}`, kind: this.host.model().groups[ref]?.kind ?? 'layer', at: null } : null;
    if (!ref) this.clearDrop();
  }

  private clearDrop(): void {
    for (const n of this.list.querySelectorAll('.is-drop-before, .is-drop-after, .is-drop-into')) n.classList.remove('is-drop-before', 'is-drop-after', 'is-drop-into');
  }
}

/** A request with one ref swapped for another, after Make separate made a copy for "only here". */
function retarget(request: Request, from: string, to: string): Request {
  const swap = (value: unknown): unknown => {
    if (value === from) return to;
    if (Array.isArray(value)) return value.map(swap);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === 'ref' && v === from ? v : swap(v)]));
    return value;
  };
  // The item moved keeps its ref; the group it moves in or out of is the copy.
  return { method: request.method, params: swap(request.params) as Record<string, unknown> };
}

function wrapIcon(name: string | undefined): HTMLElement {
  const box = el('span', 'ed-row-icon');
  box.append(icon(name));
  return box;
}

function badge(className: string, text: string, title: string): HTMLElement {
  const node = el('span', `tt-badge ${className}`, text);
  node.title = title;
  return node;
}

function emptyWords(section: Section['id']): string {
  return {
    base: 'Nothing under everything yet, such as a base map.',
    at_rest: 'Nothing at rest yet. Map life shows here when nothing is open.',
    left: 'No buttons on the left.',
    right: 'No buttons on the right.',
  }[section];
}
