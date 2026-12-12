// The Format pane of a dataset or an analysis picked in the Library (docs/authoring-model.md,
// "Format pane"). Data: Source, Columns, Credit and Used by. An analysis (data the table works
// out from its known data, such as Sunlight): Settings, Needs and Used by. An analysis's settings
// live here and nowhere else, so every layer that draws it follows them.

import { isVisible, readRows } from '@mrstudio/sdk';
import type { Control, LayerManifest, SiteModel } from '@mrstudio/sdk';
import { el, visibleControls, widget } from '../../controller/controls.ts';
import type { Widget } from '../../controller/controls.ts';
import { icon } from '../icons.ts';
import { setting } from '../settings-list.ts';
import type { Editor } from '../editor.ts';
import { dataUsers, fileKind } from '../library/model.ts';
import { tableModel } from '../left-panel.ts';
import { tabBar } from './tabs.ts';
import { describe } from './layer.ts';

type Data = SiteModel.Data;

export function isAnalysis(data: Data): boolean {
  return data.source === 'analysis' && Boolean(data.analysis);
}

/** A dataset's name for people: its own, else its analysis's ("Sunlight", "Sunlight 2"), else its id. */
export function dataName(ed: Editor, id: string, data: Data | undefined): string {
  if (data?.name) return data.name;
  const kind = data?.analysis?.kind;
  const manifest = kind ? analysisPackage(ed, kind) : undefined;
  if (kind && manifest) return id === kind ? manifest.name : `${manifest.name} ${id.replace(`${kind}-`, '')}`;
  return id;
}

/** The package that works an analysis out: the core layer that declares it. */
export function analysisPackage(ed: Editor, kind: string): LayerManifest | undefined {
  return ed.store.manifests.find((m) => m.analysis === kind && !m.recipe);
}

/** An analysis's settings: its package's Data controls. */
export function analysisControls(manifest: LayerManifest | undefined): Control[] {
  return visibleControls(manifest?.controls).filter((c) => c.tab === 'data');
}

/** The settings that differ from the package's own, in words: "Sun hours · Midwinter". */
export function settingsWords(ed: Editor, data: Data): string {
  const manifest = data.analysis ? analysisPackage(ed, data.analysis.kind) : undefined;
  const settings = data.analysis?.settings ?? {};
  return analysisControls(manifest)
    .filter((c) => c.id in settings && c.type !== 'action')
    .slice(0, 3)
    .map((c) => describe(c, settings[c.id]))
    .join(' · ');
}

type DataTab = 'source' | 'columns' | 'credit' | 'used';
type AnalysisTab = 'settings' | 'needs' | 'used';

const DATA_TABS: readonly [DataTab, string, string][] = [
  ['source', 'Source', 'file'],
  ['columns', 'Columns', 'grid'],
  ['credit', 'Credit', 'info'],
  ['used', 'Used by', 'layers'],
];
const ANALYSIS_TABS: readonly [AnalysisTab, string, string][] = [
  ['settings', 'Settings', 'settings'],
  ['needs', 'Needs', 'check'],
  ['used', 'Used by', 'layers'],
];

let openData: DataTab = 'source';
let openAnalysis: AnalysisTab = 'settings';

function row(label: string, value: HTMLElement | string): HTMLElement {
  const node = el('div', 'ed-field fp-fact');
  node.append(el('span', undefined, label), typeof value === 'string' ? el('span', 'fp-fact-value', value) : value);
  return node;
}

/** The layers that draw or read it, each a link that picks the layer in the Table tab. */
function usedBy(ed: Editor, id: string): HTMLElement {
  const section = el('section', 'ed-section');
  const users = dataUsers(tableModel(ed), id);
  section.append(el('h3', undefined, users.length ? `Used by ${users.length} layer${users.length === 1 ? '' : 's'}` : 'Not used yet'));
  if (!users.length) section.append(el('p', 'ed-hint', 'No layer draws it. Right-click it in the Library, or New layer, to show it on the table.'));
  const list = el('ul', 'fp-data-list');
  for (const ref of users) {
    const li = el('li', 'fp-data');
    const link = el('button', 'ed-link', ed.panel.tree.nameOf(ref));
    link.type = 'button';
    link.addEventListener('click', () => {
      ed.panel.show('table');
      ed.panel.tree.pick(ref);
    });
    li.append(icon('layers', 14), link);
    list.append(li);
  }
  section.append(list);
  return section;
}

const SOURCE_WORDS: Record<Data['source'], string> = {
  file: 'A file in the table folder',
  feed: 'A web feed, fetched on a timer',
  service: 'A web map service',
  visitors: 'Made by visitors at the table',
  analysis: 'Worked out by the table',
};

/** Where it comes from. Replacing it is done by bringing data in again. */
function sourceTab(id: string, data: Data): HTMLElement {
  const section = el('section', 'ed-section');
  section.append(row('Comes from', SOURCE_WORDS[data.source]));
  if (data.path) section.append(row('File', `${fileKind(data.path).kind} · ${data.path}`));
  if (data.feed) section.append(row('Feed', `${(data.feed as { url?: string }).url ?? 'A web address'}`));
  if (data.wms) section.append(row('Map', `${(data.wms as { url?: string }).url ?? 'A WMS map'}`));
  if (data.tiles) section.append(row('Tiles', data.tiles));
  if (data.known) section.append(row('Known data', `The table’s ${data.known}: analyses and At rest layers read it`));
  section.append(row('Id', id), el('p', 'ed-hint', 'To change where it comes from, right-click it in the Library and pick Replace with another file.'));
  return section;
}

/** Its columns: each property's name, what kind of values it holds and an example. */
function columnsTab(data: Data): HTMLElement {
  const section = el('section', 'ed-section fp-columns');
  if (!data.path || !/\.(geo)?json$|\.csv$/i.test(data.path)) {
    section.append(el('p', 'ed-empty', data.path ? `${fileKind(data.path).kind} data has no columns.` : 'Columns show for files of places, shapes or tables.'));
    return section;
  }
  const said = el('p', 'ed-hint', 'Reading the file…');
  section.append(said);
  void fetch(`/site/${data.path}`)
    .then((r) => r.text())
    .then((text) => {
      const { rows } = readRows(text, { name: data.path ?? '' });
      const columns = new Map<string, { numbers: number; texts: number; min: number; max: number; example: string }>();
      for (const r of rows.slice(0, 2000)) {
        for (const [key, value] of Object.entries(r)) {
          if (key === 'geometry' || value === null || value === undefined || typeof value === 'object') continue;
          const c = columns.get(key) ?? { numbers: 0, texts: 0, min: Infinity, max: -Infinity, example: '' };
          const n = typeof value === 'number' ? value : Number(value);
          if (Number.isFinite(n) && String(value).trim() !== '') {
            c.numbers++;
            c.min = Math.min(c.min, n);
            c.max = Math.max(c.max, n);
          } else c.texts++;
          c.example ||= String(value).slice(0, 40);
          columns.set(key, c);
        }
      }
      said.textContent = `${rows.length} row${rows.length === 1 ? '' : 's'}, ${columns.size} column${columns.size === 1 ? '' : 's'}.`;
      const table = el('table', 'fp-columns-table');
      const head = el('tr');
      head.append(el('th', undefined, 'Column'), el('th', undefined, 'Holds'), el('th', undefined, 'For example'));
      table.append(head);
      for (const [name, c] of columns) {
        const tr = el('tr');
        const holds = c.numbers && !c.texts ? `Numbers, ${round(c.min)} to ${round(c.max)}` : 'Words';
        tr.append(el('td', undefined, name), el('td', undefined, holds), el('td', undefined, c.example));
        table.append(tr);
      }
      section.append(table);
    })
    .catch(() => (said.textContent = 'The file could not be read.'));
  return section;
}

const round = (n: number) => (Math.abs(n) >= 100 ? String(Math.round(n)) : String(Math.round(n * 100) / 100));

/** Its name, credit and licence: every layer that draws it shows the same credit. */
function creditTab(ed: Editor, id: string, data: Data): HTMLElement {
  const section = setting('data.words', 'format:data', el('section', 'ed-section'));
  const text = (key: 'name' | 'credit' | 'licence', label: string, placeholder: string) => {
    const input = el('input');
    Object.assign(input, { type: 'text', value: data[key] ?? '', maxLength: 200, placeholder });
    input.dataset.synced = data[key] ?? '';
    input.addEventListener('change', () => void ed.send('data.update', { data: id, patch: { [key]: input.value.trim() || null } }));
    const node = el('label', 'ed-field');
    node.append(el('span', undefined, label), input);
    return node;
  };
  section.append(
    text('name', 'Name', id),
    text('credit', 'Credit', 'Who made it, for example Lantmäteriet'),
    text('licence', 'Licence', 'For example CC BY 4.0'),
    el('p', 'ed-hint', 'Every layer that draws it shows this credit under its name.'),
  );
  return section;
}

/** An analysis's settings, as its package names them, saved on the data. */
function settingsTab(ed: Editor, id: string, data: Data, manifest: LayerManifest | undefined): HTMLElement {
  const section = setting('analysis.settings', 'format:data', el('section', 'ed-section fp-controls'));
  const controls = analysisControls(manifest);
  if (!manifest || !controls.length) {
    section.append(el('p', 'ed-empty', manifest ? `${manifest.name} has no settings.` : `The table does not know the analysis “${data.analysis?.kind}”.`));
    return section;
  }
  section.append(el('p', 'ed-hint', `Every layer that draws ${dataName(ed, id, data)} follows these. Visitors can still change the ones its layers offer on the controller, for as long as the layer is open.`));
  let pending: Record<string, unknown> | null = null;
  const send = (patch: Record<string, unknown>) => {
    if (pending) return void Object.assign(pending, patch);
    pending = { ...patch };
    setTimeout(() => {
      const settings = pending!;
      pending = null;
      void ed.send('data.update', { data: id, patch: { analysis: { settings } } });
    }, 60);
  };
  const values = (): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const c of controls) out[c.id] = 'default' in c ? c.default : undefined;
    return { ...out, ...(data.analysis?.settings ?? {}) };
  };
  const list = el('div', 'controls');
  const widgets: Widget[] = [];
  for (const control of controls) {
    if (control.type === 'action') continue;
    const w = widget(control, (value) => send({ [control.id]: value }), () => {}, { exact: true });
    const wrap = el('div', 'ed-setting');
    wrap.dataset.control = control.id;
    const fallback = 'default' in control ? (control.default as unknown) : undefined;
    wrap.append(w.row);
    if (fallback !== undefined && data.analysis?.settings && control.id in data.analysis.settings) {
      const reset = el('button', 'ed-reset');
      reset.type = 'button';
      reset.append(icon('reset', 12));
      reset.title = `Back to ${describe(control, fallback)}`;
      reset.addEventListener('click', () => send({ [control.id]: null }));
      wrap.append(reset);
    }
    widgets.push(w);
    list.append(wrap);
  }
  const all = values();
  for (const w of widgets) {
    w.sync(all[w.control.id], all, {});
    w.row.parentElement!.hidden = !isVisible(w.control, all);
  }
  section.append(list);
  return section;
}

/** What the analysis needs from the table's known data, and whether the table has it. */
function needsTab(data: Data, manifest: LayerManifest | undefined): HTMLElement {
  const section = el('section', 'ed-section fp-needs');
  const kind = data.analysis?.kind ?? '';
  const list = el('ul', 'fp-data-list');
  section.append(el('p', 'ed-hint', `${manifest?.name ?? kind} is worked out from the table’s known data. When that data changes, it is worked out again.`), list);
  void fetch('/api/analyses')
    .then((r) => (r.ok ? r.json() : null))
    .then((answer: { analyses?: { kind: string; needs?: Record<string, string[]>; uses?: string[]; unmet?: { known: string; words: string; fixes?: string[] }[] }[] } | null) => {
      const entries = answer?.analyses ?? [];
      const entry = entries.find((a) => a.kind === kind);
      if (!entry) {
        list.append(el('li', 'ed-hint', 'Its needs are not known.'));
        return;
      }
      const unmet = new Map((entry.unmet ?? []).map((u) => [u.known, u]));
      for (const [known, columns] of Object.entries(entry.needs ?? {})) {
        const missing = unmet.get(known);
        const li = el('li', `fp-data${missing ? ' is-missing' : ''}`);
        li.append(icon(missing ? 'alert' : 'check', 14), el('span', undefined, missing ? `${missing.words}${missing.fixes?.length ? `. ${missing.fixes.join(', or ')}.` : ''}` : `The table’s ${known}${columns.length ? ` with ${columns.join(', ')}` : ''}`));
        list.append(li);
      }
      for (const known of entry.uses ?? []) list.append(Object.assign(el('li', 'fp-data is-optional'), { textContent: `Its ${known}, when the table has it` }));
    })
    .catch(() => list.append(el('li', 'ed-hint', 'Its needs could not be read.')));
  return section;
}

/** The pane of one dataset or analysis. */
export function dataPane(ed: Editor, id: string): HTMLElement[] {
  const data = ed.store.state.library?.data?.[id];
  const head = el('header', 'ed-inspector-head');
  if (!data) {
    head.append(icon('layers'), el('strong', undefined, id), el('span', undefined, 'Data'));
    return [head, el('p', 'ed-empty', 'This data is no longer in the library.')];
  }
  if (isAnalysis(data)) {
    const manifest = analysisPackage(ed, data.analysis!.kind);
    head.append(icon(manifest?.icon ?? 'sparkle'), el('strong', undefined, dataName(ed, id, data)), el('span', undefined, `Analysis · ${manifest?.name ?? data.analysis!.kind}`));
    const bar = tabBar(ANALYSIS_TABS, openAnalysis, (tab) => {
      openAnalysis = tab;
      ed.renderPane();
    });
    bar.dataset.for = 'analysis';
    const body = el('div', 'fp-body');
    body.dataset.tab = openAnalysis;
    body.append(openAnalysis === 'settings' ? settingsTab(ed, id, data, manifest) : openAnalysis === 'needs' ? needsTab(data, manifest) : usedBy(ed, id));
    return [head, bar, body];
  }
  head.append(icon(data.path ? fileKind(data.path).icon : data.feed ? 'globe' : 'layers'), el('strong', undefined, dataName(ed, id, data)), el('span', undefined, data.known ? `Known data · ${data.known}` : 'Data'));
  const bar = tabBar(DATA_TABS, openData, (tab) => {
    openData = tab;
    ed.renderPane();
  });
  bar.dataset.for = 'data';
  const body = el('div', 'fp-body');
  body.dataset.tab = openData;
  body.append(openData === 'source' ? sourceTab(id, data) : openData === 'columns' ? columnsTab(data) : openData === 'credit' ? creditTab(ed, id, data) : usedBy(ed, id));
  return [head, bar, body];
}
