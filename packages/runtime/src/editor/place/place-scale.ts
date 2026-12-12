import { el } from '../../controller/controls.ts';
import { COMMON_SCALES, scaleOf } from './place-map.ts';

/** The ground a table shows and the physical table it shows it on. */
export interface Ground {
  width_m: number;
  height_m: number;
  /** The physical table's width; its height is the ground's height at the same scale. */
  table_cm: number;
  /** The side of one square 3D-printed tile, or null when the table is not printed in tiles. */
  tile_cm?: number | null;
  /** How fine the analysis grid is (#513); left out, the table's own choice. */
  detail?: Detail;
}

/** How fine the grid is that sun, wind and shade are worked out on (#513). */
export type Detail = 'fine' | 'normal' | 'coarse';

/** The side of one square of that grid, in metres. The same rule as `mrs_site::detail`: about two million squares at normal. */
export function cellFor(width_m: number, height_m: number, detail: Detail): number {
  const area = width_m * height_m;
  const normal = area > 2_000_000 ? Math.ceil(Math.sqrt(area / 2_000_000)) : 1;
  return detail === 'fine' ? normal / 2 : detail === 'coarse' ? normal * 2 : normal;
}

/** The detail a table has now, from its cell and its ground. */
export function detailOf(width_m: number, height_m: number, cell_m: number): Detail {
  const ratio = cell_m / cellFor(width_m, height_m, 'normal');
  return ratio < 0.75 ? 'fine' : ratio > 1.5 ? 'coarse' : 'normal';
}

const DETAILS: Array<[Detail, string]> = [
  ['fine', 'Fine'],
  ['normal', 'Normal'],
  ['coarse', 'Coarse'],
];

/** "Sun, wind and shade are worked out on squares of 3 m, 1.1 million of them." and what the choice costs. */
export function detailWords(ground: Ground): string {
  const { width_m, height_m } = ground;
  if (!(width_m > 0 && height_m > 0)) return '';
  const detail = ground.detail ?? 'normal';
  const cell = cellFor(width_m, height_m, detail);
  const squares = Math.round(width_m / cell) * Math.round(height_m / cell);
  const count = squares >= 1e6 ? `${format(Math.round(squares / 1e5) / 10)} million` : format(Math.round(squares / 1000) * 1000);
  const cost = detail === 'fine' ? ' Fine is sharper, and about four times slower than Normal.' : detail === 'coarse' ? ' Coarse is blockier, and about four times faster than Normal.' : '';
  return `Sun, wind and shade are worked out on squares of ${format(cell)} m, ${count} of them.${cost}`;
}

const format = (n: number) => (Number.isInteger(n) ? n.toLocaleString('en-GB').replace(/,/g, ' ') : n.toLocaleString('en-GB', { maximumFractionDigits: 1 }));
const tenth = (n: number) => Math.round(n * 10) / 10;

/** The physical table's height: the ground's height at the scale its width sets. */
export const tableHeight = ({ width_m, height_m, table_cm }: Ground) => tenth((table_cm * height_m) / width_m);

/** "Shows 1 000 × 600 m of ground at 1 : 1 000, so 1 cm on the table is 10 m." */
export function scaleWords(ground: Ground): string {
  const { width_m, height_m, table_cm } = ground;
  if (!(width_m > 0 && height_m > 0 && table_cm > 0)) return '';
  const scale = Math.round(scaleOf(width_m, table_cm));
  return `Shows ${format(width_m)} × ${format(height_m)} m of ground at 1 : ${format(scale)}, so 1 cm on the table is ${format(scale / 100)} m.`;
}

/** A physical table: the model's own size, which nothing else changes. */
export interface TableSize {
  width_cm: number;
  height_cm: number;
}

/** Sizes offered when the author has used none before: the studio's 100 × 60 cm and two common ones. */
export const USUAL_TABLES: TableSize[] = [
  { width_cm: 100, height_cm: 60 },
  { width_cm: 120, height_cm: 80 },
  { width_cm: 150, height_cm: 100 },
];

/** "100 × 60 cm" */
export const sizeWords = (t: TableSize) => `${format(t.width_cm)} × ${format(t.height_cm)} cm`;

/**
 * The sizes to offer, first those of the author's own tables (newest first), then the usual
 * ones, without repeats, at most five.
 */
export function tableChoices(used: TableSize[]): TableSize[] {
  const out: TableSize[] = [];
  for (const t of [...used, ...USUAL_TABLES]) {
    const size = { width_cm: tenth(t.width_cm), height_cm: tenth(t.height_cm) };
    if (!(size.width_cm >= 10 && size.height_cm >= 10)) continue;
    if (out.some((o) => Math.abs(o.width_cm - size.width_cm) < 0.6 && Math.abs(o.height_cm - size.height_cm) < 0.6)) continue;
    out.push(size);
  }
  return out.slice(0, 5);
}

/**
 * The ground a table shows at a scale: the table's own size times 1 : n. Picking a table or a
 * scale goes through here, so the table is never resized as a side effect (change 1 of the
 * editor redesign: the table is a fact, the scale the one free choice).
 */
export function groundFor(table: TableSize, n: number): { width_m: number; height_m: number } {
  return { width_m: Math.round((table.width_cm * n) / 100), height_m: Math.round((table.height_cm * n) / 100) };
}

/** The ground's size for "No table yet": the author's free choice, with a table suggested to show it. */
export function suggestTable(width_m: number, height_m: number, sizes: TableSize[]): TableSize {
  const shape = width_m / height_m;
  const same = sizes.find((t) => Math.abs(t.width_cm / t.height_cm - shape) < 0.02);
  return same ?? { width_cm: 100, height_cm: tenth((100 * height_m) / width_m) };
}

const fits = (length: number, tile: number) => Math.abs(length / tile - Math.round(length / tile)) < 0.01;

/**
 * Whether the table divides into whole square tiles; null when it does, otherwise the
 * problem in words with tile sizes and table sizes that would fit.
 */
export function tileProblem(ground: Ground): string | null {
  const tile = ground.tile_cm;
  if (!tile) return null;
  const [w, h] = [ground.table_cm, tableHeight(ground)];
  if (!(tile > 0)) return 'A tile needs a size in centimetres.';
  if (tile > w || tile > h) return `A ${format(tile)} cm tile is bigger than the ${format(w)} × ${format(h)} cm table.`;
  if (fits(w, tile) && fits(h, tile)) return null;
  const sizes: number[] = [];
  for (let t = 50; t >= 5 && sizes.length < 3; t--) if (fits(w, t) && fits(h, t)) sizes.push(t);
  const across = `${format(tenth(w / tile))} × ${format(tenth(h / tile))}`;
  const nearest = (n: number) => format(Math.max(1, Math.round(n / tile)) * tile);
  const listed = sizes.map(format);
  const others = listed.length > 1 ? `${listed.slice(0, -1).join(', ')} or ${listed.at(-1)}` : listed[0];
  const instead = others ? ` Tiles of ${others} cm fit exactly, or make` : ' Make';
  return `The ${format(w)} × ${format(h)} cm table is ${across} tiles of ${format(tile)} cm, not a whole number.${instead} the table ${nearest(w)} × ${nearest(h)} cm.`;
}

/**
 * The physical table first, then the scale (change 1 of the editor redesign). The table is a
 * fact: one of the sizes the author has used before or a usual one, or a size of its own. The
 * scale is the one free choice, and the ground follows both: a table picked keeps the scale, a
 * scale picked keeps the table, and the frame dragged on the map changes the scale. Nothing here
 * ever resizes the table as a side effect (#580, P3 of the 2026-12-04 journey).
 *
 * With `noTable` there is a fourth choice, "No table yet": the ground is then the free choice
 * (its width and height in metres) and a table to show it is suggested.
 */
export class ScaleFields {
  readonly element = el('div', 'wz-scale');
  /** "Your table": the sizes, Other size… and No table yet. */
  readonly tablePart = el('div', 'wz-table-part');
  /** The scale, its words, and (no table yet) the ground's own size. */
  readonly scalePart = el('div', 'wz-scale-part');
  /** Tiles and the analysis detail, which most authors leave alone. */
  readonly morePart = el('div', 'wz-more-part');
  private readonly sizeChips = el('div', 'wz-chips wz-tables');
  private readonly otherRow = el('div', 'wz-pair wz-other');
  private readonly table = el('input');
  private readonly tableH = el('input');
  private readonly groundRow = el('div', 'wz-pair wz-ground');
  private readonly groundW = el('input');
  private readonly groundH = el('input');
  private readonly scaleRow = el('div', 'wz-scale-row');
  private readonly scale = el('input');
  private readonly words = el('p', 'wz-hint wz-scale-words');
  private readonly chips: HTMLButtonElement[] = [];
  private readonly tiled = el('input');
  private readonly tile = el('input');
  private readonly tileRow = el('div', 'wz-tiles');
  private readonly tileWords = el('p', 'wz-hint');
  private readonly detail = el('select');
  private readonly detailHint = el('small');
  private readonly get: () => Ground;
  private readonly set: (ground: Ground) => void;
  private readonly onTiles: (tile_m: number | null) => void;
  private readonly allowNone: boolean;
  private sizes: TableSize[] = tableChoices([]);
  /** Which choice is open: a size of the list, a size of its own, or no table yet. */
  private mode: 'size' | 'other' | 'none' = 'size';
  private lastTile = 20;
  /**
   * The physical table as last picked or typed. The ground is kept in whole metres, so working
   * the table back out of it drifts (a scale typed digit by digit passed 1 : 12, a 12 × 7 m
   * ground, and the table became 100 × 58.4 cm; #1071). The table is a fact: remember it.
   */
  private physical: TableSize | null = null;

  /**
   * `tiles` hears the tile grid's step in metres of ground, for the map to draw; null for none.
   * `used` answers the sizes of the author's own tables, offered first.
   */
  constructor(
    get: () => Ground,
    set: (ground: Ground) => void,
    tiles: (tile_m: number | null) => void = () => {},
    options: { noTable?: boolean; used?: () => Promise<TableSize[]> } = {},
  ) {
    this.get = get;
    this.set = set;
    this.onTiles = tiles;
    this.allowNone = options.noTable ?? false;
    const field = (label: string, input: HTMLElement, hint?: string) => {
      const row = el('label', 'wz-field');
      row.append(el('span', undefined, label), input);
      if (hint) row.append(el('small', undefined, hint));
      return row;
    };
    Object.assign(this.table, { type: 'number', min: '10', max: '2000', step: '1', name: 'table' });
    Object.assign(this.tableH, { type: 'number', min: '10', max: '2000', step: '1', name: 'table-height' });
    Object.assign(this.groundW, { type: 'number', min: '100', max: '20000', step: '50', name: 'width' });
    Object.assign(this.groundH, { type: 'number', min: '100', max: '20000', step: '50', name: 'height' });
    Object.assign(this.scale, { type: 'number', min: '10', max: '1000000', step: '10', name: 'scale' });
    Object.assign(this.tiled, { type: 'checkbox', name: 'tiled' });
    Object.assign(this.tile, { type: 'number', min: '1', max: '200', step: '0.5', name: 'tile' });

    this.sizeChips.setAttribute('role', 'radiogroup');
    this.sizeChips.ariaLabel = 'Your table';
    this.otherRow.append(field('Table width, cm', this.table), field('Table height, cm', this.tableH));
    this.tablePart.append(this.sizeChips, this.otherRow);

    const ratio = el('div', 'wz-ratio');
    ratio.append(el('span', 'wz-ratio-one', '1 :'), this.scale);
    const chips = el('div', 'wz-chips');
    for (const n of COMMON_SCALES) {
      const chip = el('button', 'wz-chip', `1 : ${format(n)}`);
      chip.type = 'button';
      chip.dataset.scale = String(n);
      chip.addEventListener('click', () => this.toScale(n));
      this.chips.push(chip);
      chips.append(chip);
    }
    this.scaleRow.append(field('Scale', ratio), chips);
    this.groundRow.append(field('Width, metres', this.groundW), field('Height, metres', this.groundH));
    this.scalePart.append(this.scaleRow, this.groundRow, this.words);

    const toggle = el('label', 'wz-check');
    toggle.append(this.tiled, el('span', undefined, 'Show 3D-printing tiles'));
    this.tileRow.append(field('Tile size, cm', this.tile, 'Square tiles, edge to edge.'), this.tileWords);
    this.detail.name = 'detail';
    for (const [value, label] of DETAILS) {
      const option = el('option', undefined, label);
      option.value = value;
      this.detail.append(option);
    }
    const detailRow = el('label', 'wz-field wz-detail');
    detailRow.append(el('span', undefined, 'Analysis detail'), this.detail, this.detailHint);
    this.morePart.append(toggle, this.tileRow, detailRow);
    this.element.append(this.tablePart, this.scalePart, this.morePart);

    this.detail.addEventListener('change', () => {
      this.set({ ...this.get(), detail: this.detail.value as Detail });
      this.refresh();
    });
    // A size of its own: each side of the table, at the scale.
    const own = () => {
      const width_cm = Number(this.table.value);
      const height_cm = Number(this.tableH.value);
      if (!(width_cm >= 10 && width_cm <= 2000 && height_cm >= 10 && height_cm <= 2000)) return;
      this.toTable({ width_cm, height_cm });
    };
    this.table.addEventListener('input', own);
    this.tableH.addEventListener('input', own);
    // No table yet: the ground typed, the table suggested.
    const ground = () => {
      const width_m = Number(this.groundW.value);
      const height_m = Number(this.groundH.value);
      if (!(width_m >= 100 && height_m >= 100)) return;
      const table = suggestTable(width_m, height_m, this.sizes);
      this.physical = null;
      this.set({ ...this.get(), width_m, height_m, table_cm: table.width_cm });
      this.refresh();
    };
    this.groundW.addEventListener('input', ground);
    this.groundH.addEventListener('input', ground);
    this.scale.addEventListener('input', () => {
      const n = Number(this.scale.value);
      if (n >= 10) this.toScale(n, false);
    });
    this.tiled.addEventListener('change', () => {
      this.set({ ...this.get(), tile_cm: this.tiled.checked ? this.lastTile : null });
      this.refresh();
    });
    this.tile.addEventListener('input', () => {
      const tile = Number(this.tile.value);
      if (!(tile > 0)) return;
      this.lastTile = tile;
      this.set({ ...this.get(), tile_cm: tile });
      this.refresh();
    });
    // The table as it stands is offered too, so an open table's own size is always a choice.
    const now = this.current();
    this.sizes = tableChoices(now ? [now] : []);
    this.mode = this.matching() ? 'size' : 'other';
    void options.used?.().then(
      (used) => {
        this.sizes = tableChoices([...used, ...(this.current() ? [this.current()!] : [])]);
        if (this.mode === 'other' && this.matching()) this.mode = 'size';
        this.refresh();
      },
      () => {},
    );
    this.refresh();
  }

  /** The table's tiles, when it is printed in tiles and they fit; otherwise null. */
  problem(): string | null {
    return tileProblem(this.get());
  }

  /** The physical table as the ground and its width give it. */
  private current(): TableSize | null {
    const ground = this.get();
    if (!(ground.table_cm > 0 && ground.width_m > 0 && ground.height_m > 0)) return null;
    const known = this.physical;
    // The table remembered, while the ground still has its shape (within a whole metre of rounding).
    if (known && Math.abs(known.width_cm - ground.table_cm) < 0.01 && Math.abs((ground.width_m * known.height_cm) / known.width_cm - ground.height_m) <= 1) return known;
    return { width_cm: ground.table_cm, height_cm: tableHeight(ground) };
  }

  /** The size of the list the table is, if it is one. */
  private matching(): TableSize | undefined {
    const now = this.current();
    return now ? this.sizes.find((t) => Math.abs(t.width_cm - now.width_cm) < 0.6 && Math.abs(t.height_cm - now.height_cm) < 0.6) : undefined;
  }

  /** The model scale, 1 : n, of the ground on the table now. */
  private n(): number | null {
    const ground = this.get();
    return ground.table_cm > 0 && ground.width_m > 0 ? Math.round(scaleOf(ground.width_m, ground.table_cm)) : null;
  }

  /** Shows the table, the scale and the ground as they now are, leaving the field being typed in alone. */
  refresh(): void {
    const ground = this.get();
    const n = this.n();
    const now = this.current();
    const shown = (input: HTMLInputElement, value: string) => {
      if (document.activeElement !== input) input.value = value;
    };
    // The table's choices: one chip per size, then Other size… and No table yet.
    const picked = this.mode === 'size' ? this.matching() : undefined;
    const choice = (label: string, on: boolean, pick: () => void, title?: string) => {
      const chip = el('button', 'wz-chip wz-table-chip', label);
      chip.type = 'button';
      chip.setAttribute('role', 'radio');
      chip.setAttribute('aria-checked', String(on));
      chip.classList.toggle('is-pressed', on);
      if (title) chip.title = title;
      chip.addEventListener('click', pick);
      return chip;
    };
    this.sizeChips.replaceChildren(
      ...this.sizes.map((t) =>
        choice(sizeWords(t), picked === t, () => {
          this.mode = 'size';
          this.toTable(t);
        }),
      ),
      choice('Other size…', this.mode === 'other' || (this.mode === 'size' && !picked), () => {
        this.mode = 'other';
        this.refresh();
        this.table.focus();
      }),
      ...(this.allowNone
        ? [
            choice('No table yet', this.mode === 'none', () => {
              this.mode = 'none';
              this.refresh();
              this.groundW.focus();
            }, 'Choose the ground first; a table to show it is suggested'),
          ]
        : []),
    );
    this.otherRow.hidden = !(this.mode === 'other' || (this.mode === 'size' && !picked));
    shown(this.table, now ? String(now.width_cm) : '');
    shown(this.tableH, now ? String(now.height_cm) : '');
    // No table yet: the ground is typed and the scale follows; otherwise the ground is only said.
    const none = this.mode === 'none';
    this.scaleRow.hidden = none;
    this.groundRow.hidden = !none;
    shown(this.groundW, String(ground.width_m));
    shown(this.groundH, String(ground.height_m));
    shown(this.scale, n ? String(n) : '');
    for (const chip of this.chips) {
      chip.classList.toggle('is-pressed', Number(chip.dataset.scale) === n);
      chip.ariaPressed = String(Number(chip.dataset.scale) === n);
    }
    this.words.textContent = none
      ? now
        ? `A table of ${sizeWords(now)} would show it at 1 : ${format(n ?? 0)}. Pick your table above once you have one; the ground stays.`
        : ''
      : `${scaleWords(ground)}${now ? ` Drag the frame’s corner on the map for more or less ground: the scale follows, and the table stays ${sizeWords(now)}.` : ''}`;
    const tile = ground.tile_cm ?? null;
    if (tile) this.lastTile = tile;
    this.tiled.checked = tile !== null;
    this.tileRow.hidden = tile === null;
    shown(this.tile, String(tile ?? this.lastTile));
    const problem = tileProblem(ground);
    this.tileWords.className = problem ? 'wz-problem' : 'wz-hint';
    this.tileWords.setAttribute('role', problem ? 'alert' : 'status');
    this.tileWords.textContent = tile
      ? (problem ?? `${format(Math.round(ground.table_cm / tile))} × ${format(Math.round(tableHeight(ground) / tile))} tiles, ${format(Math.round(ground.table_cm / tile) * Math.round(tableHeight(ground) / tile))} to print.`)
      : '';
    this.detail.value = ground.detail ?? 'normal';
    this.detailHint.textContent = detailWords(ground);
    this.onTiles(tile && ground.table_cm > 0 ? (tile * ground.width_m) / ground.table_cm : null);
  }

  /** A table picked keeps the scale: the ground grows or shrinks with it. */
  private toTable(table: TableSize): void {
    const n = this.n() ?? 1000;
    const ground = this.get();
    // From "No table yet" the ground stays, and the scale follows the table picked.
    const keep = this.mode === 'none';
    if (keep) this.mode = 'size';
    const size = keep ? { width_m: ground.width_m, height_m: Math.round((ground.width_m * table.height_cm) / table.width_cm) } : groundFor(table, n);
    if (size.width_m >= 100 && size.height_m >= 100) {
      this.physical = { ...table };
      this.set({ ...ground, ...size, table_cm: table.width_cm });
    }
    this.refresh();
  }

  /** A scale picked keeps the table: the ground follows. */
  private toScale(n: number, show = true): void {
    const now = this.current();
    if (!now) return;
    const size = groundFor(now, n);
    // A scale part typed (1 : 12 on the way to 1 : 1250) is not a ground to show yet.
    if (size.width_m >= 100 && size.height_m >= 100) {
      this.physical = now;
      this.set({ ...this.get(), ...size });
    }
    if (show) this.scale.value = String(n);
    this.refresh();
  }
}
