import { takesDrops } from './drops.ts';
import type { SiteInfo } from '@mrstudio/sdk';
import { el } from '../../controller/controls.ts';
import { ACCEPT } from '../../shared/media.ts';
import { icon } from '../icons.ts';
import { choose, type ImportReport } from './importer.ts';
import { type Guess, type SlotKind, SLOT_WORDS, lookOf, sortFiles, targetsOf } from '@mrstudio/sdk/src/data/sort-files.ts';

/** What the drop needs from the guide around it. */
export interface DropHost {
  site(): SiteInfo;
  /** Holds back the reload that `site.changed` causes, so every file lands before the page reloads once. */
  hold(on: boolean): void;
  /** A 3D model dropped on its own: the guide's 3D model row places it. */
  model(file: File): void;
  /** Opens the slot of known data a file could not fill, to bring it in there by hand. */
  show(target: string): void;
}

/** One file of the drop, with its guess, the kind chosen and how its bringing in went. */
interface Row {
  file: File;
  guess: Guess;
  kind: SlotKind;
  /** The host's first read, for the layer of a GeoPackage and the fixes it offers. */
  report: ImportReport | null;
  state: 'reading' | 'ready' | 'done' | 'failed';
  words: string;
  /** What the file holds, for sorting it among the others. */
  look?: ReturnType<typeof lookOf> | null;
  /** The author picked the kind; a later drop does not change it. */
  picked?: boolean;
}

/** Kept across the page's reload after the last file, so the author sees what came in. */
const DONE_KEY = 'mrs-drop-done';

/**
 * A 3D model in the drop waits out the reload in IndexedDB (a File cannot go in session
 * storage), and opens in the 3D model row when the page is back: its size and fit are set
 * there, with the buildings that came in the same drop to snap to.
 */
const STASH = { db: 'mrs-drop', store: 'model', key: 'file' } as const;

function stashDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(STASH.db, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STASH.store);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

/** Keeps the model's file (or clears it, with null) until the page is back. */
export async function stashModel(file: File | null): Promise<void> {
  const db = await stashDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STASH.store, 'readwrite');
    if (file) tx.objectStore(STASH.store).put({ name: file.name, type: file.type, blob: file }, STASH.key);
    else tx.objectStore(STASH.store).delete(STASH.key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

/** The model kept before the reload, taken out once. */
export async function takeModel(): Promise<File | null> {
  const db = await stashDb();
  const kept = await new Promise<{ name: string; type: string; blob: Blob } | undefined>((resolve, reject) => {
    const get = db.transaction(STASH.store, 'readonly').objectStore(STASH.store).get(STASH.key);
    get.onsuccess = () => resolve(get.result);
    get.onerror = () => reject(get.error);
  });
  db.close();
  if (!kept) return null;
  await stashModel(null);
  return new File([kept.blob], kept.name, { type: kept.type });
}

/** The kinds a row's menu offers for a file of this name. */
function kindsFor(name: string): SlotKind[] {
  const lower = name.toLowerCase();
  if (ACCEPT.media.some((e) => lower.endsWith(e))) return ['media', 'skip'];
  if (ACCEPT.sound.some((e) => lower.endsWith(e))) return ['sound', 'skip'];
  if (ACCEPT.model.some((e) => lower.endsWith(e))) return ['model', 'skip'];
  if (/\.tiff?$/.test(lower)) return ['terrain', 'own', 'skip'];
  return ['buildings', 'trees', 'water', 'context', 'streets', 'walkways', 'streets+walkways', 'trips', 'own', 'skip'];
}

/**
 * One drop for the whole Data step (change 1 of the editor redesign): every file at once, each
 * sorted into a slot by what it holds, with a menu on each row for a wrong guess. One streets
 * file can fill Streets and Walking paths. Then one button brings them all in, and the page
 * reloads once. A file the host refuses says why and opens its own slot below.
 */
export class DropAll {
  readonly element = el('section', 'wz-drop');
  private rows: Row[] = [];
  private busy = false;
  private readonly host: DropHost;
  private readonly input = el('input');

  constructor(host: DropHost) {
    this.host = host;
    Object.assign(this.input, { type: 'file', multiple: true, hidden: true, ariaLabel: 'Files for the table', accept: [...ACCEPT.dataset, ...ACCEPT.media, ...ACCEPT.sound, ...ACCEPT.model].join(',') });
    this.input.addEventListener('change', () => {
      const files = [...(this.input.files ?? [])];
      this.input.value = '';
      if (files.length) void this.take(files);
    });
    // The whole box takes a drop, not only its button.
    takesDrops(this.element, (files) => void this.take(files));
    this.render();
  }

  /**
   * Reads every file once and sorts it. A model alone goes straight to the 3D model row, unless a
   * list is waiting: a later drop joins the list, so nothing dropped is lost when it comes in (#1079).
   */
  async take(dropped: File[]): Promise<void> {
    if (this.busy) return;
    // A file from a drop can stop being readable once the drop is over (WebKit: "The object can not
    // be found here", seen after changing kinds before Bring in, #1074). Keep its bytes now.
    const files = await Promise.all(dropped.map((file) => held(file)));
    const waiting = this.rows.length > 0 && this.rows.every((r) => r.state === 'ready' || r.state === 'reading');
    if (!waiting && files.length === 1 && ACCEPT.model.some((e) => files[0]!.name.toLowerCase().endsWith(e))) {
      this.host.model(files[0]!);
      return;
    }
    // The same file dropped again replaces its row.
    const kept = waiting ? this.rows.filter((r) => !files.some((f) => f.name === r.file.name)) : [];
    const added: Row[] = files.map((file) => ({ file, guess: { kind: 'own', why: '' }, kind: 'own', report: null, state: 'reading', words: 'Reading…' }));
    this.rows = [...kept, ...added];
    this.render();
    await Promise.all(
      added.map(async (row) => {
        if (!/\.(geojson|json|csv|zip|gpkg|tiff?)$/i.test(row.file.name)) return (row.look = null);
        const report = await this.inspect(row.file);
        row.report = report;
        row.look = report?.ok || report?.preview ? lookOf(report, row.file.name) : /\.tiff?$/i.test(row.file.name) ? lookOf({}, row.file.name) : null;
      }),
    );
    if (!this.rows.includes(added[0]!) && added.length) return; // a newer drop took over
    const guesses = sortFiles(this.rows.map((row) => ({ name: row.file.name, look: row.look ?? null })));
    this.rows.forEach((row, i) => {
      if (row.state === 'reading' && !added.includes(row)) return; // still read by an earlier drop
      row.guess = guesses[i]!;
      if (!row.picked) row.kind = row.guess.kind;
      row.state = 'ready';
      const blocker = row.report && !row.report.ok ? row.report.issues.find((issue) => issue.severity === 'blocker') : undefined;
      row.words = [row.report?.summary, row.guess.why].filter(Boolean).join(' · ') + (blocker ? `. ${blocker.message}` : '');
    });
    this.render();
  }

  /** The host's first read of a file, as data of its own, writing nothing. */
  private async inspect(file: File): Promise<ImportReport | null> {
    try {
      const target = targetsOf('own', file.name)[0]!;
      const answer = await fetch(`/api/data/inspect?target=${encodeURIComponent(target)}`, { method: 'POST', headers: { 'X-Filename': encodeURIComponent(file.name) }, body: file });
      return answer.status === 200 || answer.status === 422 ? ((await answer.json()) as ImportReport) : null;
    } catch {
      return null;
    }
  }

  /** Brings every row in, one after another, with the page's reload held back to the last. */
  private async bringIn(): Promise<void> {
    this.busy = true;
    this.host.hold(true);
    this.render();
    let model: string | null = null;
    for (const row of this.rows) {
      if (row.kind === 'skip') continue;
      if (row.kind === 'model') {
        model = row.file.name;
        await stashModel(row.file).catch(() => (model = `!${row.file.name}`));
        continue;
      }
      row.state = 'reading';
      row.words = 'Bringing it in…';
      this.render();
      try {
        if (row.kind === 'media' || row.kind === 'sound') await this.keep(row);
        else for (const target of targetsOf(row.kind, row.file.name)) await this.import(row, target);
        row.state = 'done';
        row.words = `In the table as ${SLOT_WORDS[row.kind].toLowerCase()}`;
      } catch (error) {
        row.state = 'failed';
        row.words = (error as Error).message;
      }
      this.render();
    }
    const done = this.rows.filter((r) => r.kind !== 'skip' && r.kind !== 'model').map((r) => ({ file: r.file.name, kind: r.kind, ok: r.state === 'done', words: r.words }));
    try {
      sessionStorage.setItem(DONE_KEY, JSON.stringify({ done, model }));
    } catch {
      // Without session storage the list is lost with the reload; the slots below still show what came in.
    }
    this.busy = false;
    // The host tells every surface the site changed; the guide comes back at this step with the list.
    this.host.hold(false);
    this.render();
  }

  /** A picture, video or sound, kept as it came in the library. */
  private async keep(row: Row): Promise<void> {
    const answer = await fetch(`/api/data/${row.kind === 'sound' ? 'sounds' : 'media'}?name=${encodeURIComponent(row.file.name)}`, { method: 'POST', body: row.file });
    const page = (await answer.json().catch(() => ({}))) as { error?: string };
    if (!answer.ok) throw new Error(page.error ?? `${row.file.name} could not be added.`);
  }

  /** One file into one slot, with the fixes its first read offered: off-table parts left out, swapped coordinates turned. */
  private async import(row: Row, target: string): Promise<void> {
    const query = new URLSearchParams({ target });
    // Buildings around the table reach past it on purpose: they are never cut to the table.
    for (const fix of ['crop', 'swap'] as const) if (row.report?.issues.some((i) => i.fix === fix) && !(fix === 'crop' && target === 'context')) query.set(fix, '1');
    const layer = row.report?.layers?.find((l) => l.chosen)?.name;
    if (layer) query.set('layer', layer);
    const answer = await fetch(`/api/data/import?${query}`, { method: 'POST', headers: { 'X-Filename': encodeURIComponent(row.file.name) }, body: row.file });
    if (answer.status === 200) return;
    const report = (await answer.json().catch(() => null)) as ImportReport | { error?: string } | null;
    const blocker = report && 'issues' in report ? report.issues.find((i) => i.severity === 'blocker')?.message : (report as { error?: string } | null)?.error;
    throw new Error(blocker ?? `The table refused ${row.file.name} (${answer.status}).`);
  }

  render(): void {
    const nodes: HTMLElement[] = [];
    const head = el('div', 'wz-drop-head');
    const badge = el('span', 'wz-badge');
    badge.append(icon('plus', 20));
    const words = el('div');
    words.append(el('strong', undefined, 'Bring all your files at once'), el('p', undefined, 'Drop every file here together: footprints, ground heights, trees, streets, a 3D model, pictures and sounds. Each one is sorted by what it holds; change any guess before it comes in.'));
    const pick = el('button', 'ed-button', 'Choose files');
    pick.type = 'button';
    pick.disabled = this.busy;
    pick.addEventListener('click', () => this.input.click());
    head.append(badge, words, pick, this.input);
    nodes.push(head);
    const kept = this.kept();
    if (kept) nodes.push(kept);
    if (this.rows.length) {
      const table = el('table', 'wz-sort');
      const body = el('tbody');
      for (const row of this.rows) {
        const tr = el('tr', `is-${row.state}`);
        tr.dataset.file = row.file.name;
        const kind = el('td', 'wz-sort-kind');
        if (row.state === 'ready' && !this.busy) {
          kind.append(
            choose(
              `What ${row.file.name} holds`,
              kindsFor(row.file.name).map((k) => ({ value: k, label: SLOT_WORDS[k] })),
              row.kind,
              (value) => {
                row.kind = value as SlotKind;
                row.picked = true;
                this.render();
              },
            ),
          );
        } else kind.textContent = SLOT_WORDS[row.kind];
        const said = el('td', 'wz-sort-words', row.words);
        if (row.state === 'failed') {
          const fix = targetsOf(row.kind, row.file.name)[0];
          if (fix && !fix.startsWith('data:')) {
            const open = el('button', 'ed-button', 'Bring it in by hand');
            open.type = 'button';
            open.addEventListener('click', () => this.host.show(fix));
            said.append(' ', open);
          }
        }
        tr.append(el('td', 'wz-sort-file', row.file.name), kind, said);
        body.append(tr);
      }
      table.append(body);
      nodes.push(table);
      const ready = this.rows.some((r) => r.state === 'ready' && r.kind !== 'skip');
      if (ready || this.busy) {
        const count = this.rows.filter((r) => r.kind !== 'skip').length;
        const go = el('button', 'ed-button is-primary', this.busy ? 'Bringing them in…' : `Bring in ${count} file${count === 1 ? '' : 's'}`);
        go.type = 'button';
        go.disabled = this.busy || this.rows.some((r) => r.state === 'reading');
        go.addEventListener('click', () => void this.bringIn());
        const clear = el('button', 'ed-button', 'Start over');
        clear.type = 'button';
        clear.disabled = this.busy;
        clear.addEventListener('click', () => {
          this.rows = [];
          this.render();
        });
        const actions = el('div', 'wz-report-actions');
        actions.append(clear, go);
        nodes.push(actions);
      }
    }
    this.element.replaceChildren(...nodes);
  }

  /** What the last drop brought in, said once after the reload. */
  private kept(): HTMLElement | null {
    let saved: { done: { file: string; kind: SlotKind; ok: boolean; words: string }[]; model: string | null } | null = null;
    try {
      const text = sessionStorage.getItem(DONE_KEY);
      if (text && !this.busy && !this.rows.length) {
        saved = JSON.parse(text);
        sessionStorage.removeItem(DONE_KEY);
        this.saved = saved;
        if (saved?.model && !saved.model.startsWith('!')) void this.reopen();
      }
    } catch {
      // As above.
    }
    saved ??= this.saved;
    if (!saved || this.rows.length) return null;
    const box = el('div', 'wz-drop-done');
    box.setAttribute('role', 'status');
    const good = saved.done.filter((d) => d.ok);
    const bad = saved.done.filter((d) => !d.ok);
    if (good.length) box.append(el('p', 'wz-summary', `Brought in ${good.length} file${good.length === 1 ? '' : 's'}: ${good.map((d) => `${d.file} as ${SLOT_WORDS[d.kind].toLowerCase()}`).join(', ')}.`));
    for (const d of bad) box.append(el('p', 'wz-issue is-blocker', `${d.file}: ${d.words}`));
    const model = saved.model?.replace(/^!/, '');
    if (model && this.opened) box.append(el('p', 'wz-issue is-note', `Now the 3D model: ${model} is open in the 3D model row below. Set its size and fit it to the buildings, then Add to the table.`));
    else if (model) box.append(el('p', 'wz-issue is-note', `Now the 3D model: choose ${model} in the 3D model row below, to set its size and fit it to the buildings.`));
    return box;
  }

  /** Whether the dropped model came back after the reload and opened in its row. */
  private opened = false;

  /** Opens the dropped model in the 3D model row, once the page is back. */
  private async reopen(): Promise<void> {
    const file = await takeModel().catch(() => null);
    if (!file) return;
    this.opened = true;
    this.host.model(file);
    this.render();
  }

  private saved: { done: { file: string; kind: SlotKind; ok: boolean; words: string }[]; model: string | null } | null = null;
}

/** The file's bytes in memory, so it stays readable after the drop; a very large file stays as it is. */
async function held(file: File): Promise<File> {
  if (file.size > 512 * 1024 * 1024) return file;
  try {
    return new File([await file.arrayBuffer()], file.name, { type: file.type, lastModified: file.lastModified });
  } catch {
    return file;
  }
}
