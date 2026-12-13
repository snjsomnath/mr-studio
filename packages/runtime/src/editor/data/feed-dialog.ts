// Add data › From a web address (#820, #822, #841): a dataset from a web feed. Pick a source from Sources, say
// where the feed is on its server and how it pages, fetch a sample, then match its fields to what
// the table needs (title, when, where, category, link) with pickers, never typed names (#306).
// Saved to site.json `feeds` with `feed.set`; the host fetches it from then on. Items that only
// name a place are placed once by the author under Places (#825), kept as the feed's venue list.
import { FEED_ROLES, FEED_ROLE_WORDS, OTHER_GROUP, categoryCounts, feedPreset, describeTime, resolvePalette, venueKey, feedFirstPage, fieldsOf, guessMapping, mapRows, placeItems, readPosition, readRows, readVenues, tableTimeZone } from '@mrstudio/sdk';
import type { FeedGroup, FeedMapping, FeedRole, MappedItem, ReadRow, RowsRead, SiteFeed, Venue } from '@mrstudio/sdk';
import { colourPicker } from '../builder/builder.ts';
import { el } from '../../controller/controls.ts';
import type { Store } from '../../shared/store.ts';

export interface FeedDialogHost {
  store: Store;
  send: <T = unknown>(method: string, params: object) => Promise<T | null>;
}

interface SourceView {
  id: string;
  kind: string;
  name: string;
  url: string;
  ready: boolean;
}

interface FeedStatus {
  id: string;
  ok: boolean;
  fetched?: number;
  items?: number;
  pages: number;
  message?: string;
  needs_source?: boolean;
}

function field(label: string, input: HTMLElement, hint?: string): HTMLElement {
  const row = el('label', 'ed-field');
  row.append(el('span', undefined, label), input);
  if (!hint) return row;
  const wrap = el('div', 'ed-field-wrap');
  wrap.append(row, el('p', 'ed-hint', hint));
  return wrap;
}

function select(options: [string, string][], value: string, onChange: (value: string) => void): HTMLSelectElement {
  const box = el('select');
  for (const [v, label] of options) {
    const option = el('option', undefined, label);
    option.value = v;
    box.append(option);
  }
  box.value = value;
  box.addEventListener('change', () => onChange(box.value));
  return box;
}

function input(value: string, placeholder: string, onChange: (value: string) => void, type = 'text'): HTMLInputElement {
  const box = el('input');
  Object.assign(box, { type, value, placeholder });
  box.addEventListener('change', () => onChange(box.value.trim()));
  return box;
}

/** The first item's value for a role, as the table will read it, for the sample column. */
function sample(role: FeedRole, item: MappedItem | undefined, raw: unknown): string {
  if (raw === undefined || raw === null || raw === '' || !item) return '—';
  const when = (ms: number | null) => (ms === null ? '' : describeTime({ value: ms, kind: 'instant' }));
  switch (role) {
    case 'start':
      return item.start === null ? `${String(raw)} (not a time MR Studio reads)` : when(item.start);
    case 'end':
      return item.end === null ? `${String(raw)} (not a time MR Studio reads)` : when(item.end);
    case 'dates': {
      const [first] = item.dates;
      if (!first) return 'no date MR Studio reads';
      const more = item.dates.length > 1 ? `, and ${item.dates.length - 1} more` : '';
      return `${when(first[0])}${first[1] !== null ? ` to ${new Date(first[1]).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tableTimeZone() })}` : ''}${more}`;
    }
    case 'title':
      return item.title;
    case 'place':
      return item.place;
    case 'address':
      return item.address;
    case 'category':
      return item.category.join(', ') || '—';
    case 'link':
      return item.link;
    case 'free':
      return item.free === null ? '—' : item.free ? 'Free' : 'Not free';
    case 'lon':
    case 'lat': {
      const n = role === 'lon' ? item.lon : item.lat;
      return n === null ? `${String(raw)} (not a position)` : String(n);
    }
    default: {
      const text = typeof raw === 'object' ? JSON.stringify(raw) : String(raw);
      return text.length > 60 ? `${text.slice(0, 57)}…` : text;
    }
  }
}

/** What the feed editor's parts share: the feed being made or changed and what was read for it. */
interface FeedEditorState {
  host: FeedDialogHost;
  root: HTMLDivElement;
  sources: SourceView[];
  statuses: FeedStatus[];
  name: string;
  feed: SiteFeed;
  read: RowsRead | null;
  problem: string;
  busy: boolean;
  venues: Venue[];
  typed: Map<string, string>;
}

/** The body of Add data's From a web address tab (#841). */
export function feedEditor(host: FeedDialogHost): HTMLElement {
  const my = { host } as FeedEditorState;
  my.root = el('div', 'ed-feed');
  my.sources = [];
  my.statuses = [];
  /** The feed being made or changed, and its name. */
  my.name = '';
  my.feed = { source: '' };
  my.read = null;
  my.problem = '';
  my.busy = false;
  /** The feed's venue list (#825), and the positions typed for unknown places, by place. */
  my.venues = [];
  my.typed = new Map<string, string>();

  draw(my);
  void load(my);
  return my.root;
}

function feeds(my: FeedEditorState) {
  return my.host.store.state.site.feeds ?? {};
}

async function load(my: FeedEditorState) {
  try {
    const page = (await (await fetch('/api/sources', { cache: 'no-store' })).json()) as { sources: SourceView[]; presets?: { id: string; kind: string; name: string; url: string }[] };
    my.sources = page.sources.filter((s) => s.kind !== 'relay');
    // Ready-made sources work without being added under Sources (#838, #840), so they are offered here too.
    for (const p of page.presets ?? []) if (!my.sources.some((s) => s.id === p.id)) my.sources.push({ ...p, ready: true });
    my.statuses = ((await (await fetch('/api/feeds', { cache: 'no-store' })).json()) as { feeds: FeedStatus[] }).feeds;
  } catch {
    my.problem = 'MR Studio could not list the sources on this computer.';
  }
  if (!my.feed.source) my.feed.source = my.sources.find((s) => s.kind === 'feed')?.id ?? my.sources[0]?.id ?? '';
  usePreset(my);
  draw(my);
}

/**
 * A new feed from a source with a ready-made reading (#833), such as Göteborg & Co: its address,
 * pages, groups and credit are filled in, so Fetch a sample and Save are all that is left.
 */
function usePreset(my: FeedEditorState) {
  if (my.name && feeds(my)[my.name]) return;
  const source = my.sources.find((s) => s.id === my.feed.source);
  const preset = source ? feedPreset(source.id, source.url) : undefined;
  if (!preset) return;
  my.feed = { ...structuredClone(preset.feed), source: my.feed.source };
  if (!my.name) my.name = Object.keys(feeds(my)).includes(preset.dataset) ? '' : preset.dataset;
}

async function fetchSample(my: FeedEditorState) {
  const source = my.sources.find((s) => s.id === my.feed.source);
  if (!source) return;
  my.busy = true;
  my.problem = '';
  draw(my);
  try {
    const address = feedFirstPage(source.url, my.feed);
    const response = await fetch(`/api/sources/${encodeURIComponent(source.id)}/proxy?url=${encodeURIComponent(address)}`, { cache: 'no-store' });
    const text = await response.text();
    if (!response.ok) throw new Error((JSON.parse(text) as { error?: string }).error ?? `the feed answered ${response.status}`);
    my.read = readRows(text, { list: my.feed.list, contentType: response.headers.get('content-type') ?? undefined });
    if (my.read.list !== undefined) my.feed.list = my.read.list || undefined;
    my.feed.mapping = { ...guessMapping(my.read.rows), ...(my.feed.mapping ?? {}) };
  } catch (error) {
    my.read = null;
    my.problem = `The sample could not be read: ${(error as Error).message}`;
  }
  my.busy = false;
  draw(my);
}

async function save(my: FeedEditorState) {
  const id = my.name.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  if (!id) {
    my.problem = 'Give the feed a name.';
    return draw(my);
  }
  const clean: SiteFeed = Object.fromEntries(Object.entries(my.feed).filter(([, v]) => v !== undefined && v !== '')) as SiteFeed;
  const done = await my.host.send('feed.set', { name: id, feed: clean });
  if (done === null) return;
  my.host.store.state.site.feeds = { ...feeds(my), [id]: clean };
  my.name = id;
  my.busy = true;
  draw(my);
  try {
    const status = (await (await fetch(`/api/feeds/${encodeURIComponent(id)}/refresh`, { method: 'POST' })).json()) as FeedStatus | null;
    my.statuses = [...my.statuses.filter((s) => s.id !== id), ...(status ? [status] : [])];
  } catch {
    /* the host fetches it on its own within a minute */
  }
  my.busy = false;
  draw(my);
}

async function loadVenues(my: FeedEditorState) {
  my.venues = [];
  my.typed = new Map();
  if (!my.feed.venues) return;
  try {
    const response = await fetch(`/site/${my.feed.venues}`, { cache: 'no-store' });
    if (response.ok) my.venues = readVenues(await response.text());
  } catch {
    /* a missing list leaves every place unknown */
  }
}

function edit(my: FeedEditorState, id: string) {
  my.name = id;
  my.feed = structuredClone(feeds(my)[id]!);
  my.read = null;
  void loadVenues(my).then(fetchSample.bind(null, my));
}

async function saveVenues(my: FeedEditorState, places: { place: string; lon: number; lat: number }[]) {
  const next = [...my.venues, ...places.map((p) => ({ name: p.place, aliases: [], lon: p.lon, lat: p.lat }))];
  const done = await my.host.send<{ venues: string }>('feed.venues', { name: my.name, venues: next });
  if (done === null) return;
  my.venues = next;
  my.feed.venues = done.venues;
  my.host.store.state.site.feeds = { ...feeds(my), [my.name]: { ...feeds(my)[my.name]!, venues: done.venues } };
  my.typed = new Map();
  draw(my);
}

/** The category map (#826): groups in order, each with a colour and season, and which group each category goes to. */
function grouping(my: FeedEditorState, items: MappedItem[]): HTMLElement | null {
  if (!my.feed.mapping?.category) return null;
  const palette = () => resolvePalette(my.host.store.state.site.palette);
  const groups: FeedGroup[] = (my.feed.groups ??= []);
  const section = el('section', 'ed-section ed-feed-groups');
  section.append(el('h3', undefined, 'Groups'));
  section.append(el('p', 'ed-hint', 'Fold the feed’s categories into a few groups the table shows, each with its colour. The first group that takes an item wins. A group with a season only takes items on in that season; the rest fall to the next group, or to the other group.'));
  const list = el('div', 'ed-feed-group-list');
  groups.forEach((g, i) => {
    const row = el('div', 'ed-feed-group');
    const named = input(g.name, 'Music & stage', (v) => {
      g.name = v || g.name;
      draw(my);
    });
    named.ariaLabel = 'Group name';
    const colour = colourPicker(g.colour ?? `@cat${(i % 8) + 1}`, palette, (v) => (g.colour = v ?? undefined), { label: `${g.name} colour` });
    const seasons: [string, string][] = [['', 'All year'], ['11-15/01-06', 'Christmas, 15 Nov to 6 Jan'], ['06-01/08-31', 'Summer, Jun to Aug'], ['09-01/11-30', 'Autumn, Sep to Nov'], ['03-01/05-31', 'Spring, Mar to May']];
    if (g.season && !seasons.some(([v]) => v === g.season)) seasons.push([g.season, g.season]);
    const season = select(seasons, g.season ?? '', (v) => (g.season = v || undefined));
    season.ariaLabel = `${g.name} season`;
    const up = el('button', 'ed-button', '↑');
    up.type = 'button';
    up.title = 'Try this group earlier';
    up.disabled = i === 0;
    up.addEventListener('click', () => {
      [groups[i - 1], groups[i]] = [groups[i]!, groups[i - 1]!];
      draw(my);
    });
    const gone = el('button', 'ed-button', 'Remove');
    gone.type = 'button';
    gone.addEventListener('click', () => {
      groups.splice(i, 1);
      draw(my);
    });
    row.append(named, colour, season, up, gone);
    list.append(row);
  });
  const other = el('div', 'ed-feed-group is-other');
  const otherName = input(my.feed.other_group ?? '', OTHER_GROUP, (v) => (my.feed.other_group = v || undefined));
  otherName.ariaLabel = 'The other group';
  other.append(otherName, colourPicker(my.feed.other_colour ?? '@neutral', palette, (v) => (my.feed.other_colour = v && v !== '@neutral' ? v : undefined), { label: 'Other colour' }), el('span', 'ed-hint', 'Everything no group takes'));
  list.append(other);
  const add = el('button', 'ed-button', 'Add a group');
  add.type = 'button';
  add.addEventListener('click', () => {
    groups.push({ name: `Group ${groups.length + 1}`, colour: `@cat${(groups.length % 8) + 1}`, match: [] });
    draw(my);
  });
  section.append(list, add);
  const counts = categoryCounts(items);
  if (counts.length && groups.length) {
    const table = el('table', 'ed-feed-map ed-feed-cats');
    const head = el('tr');
    head.append(el('th', undefined, 'Category in the feed'), el('th', undefined, 'Items'), el('th', undefined, 'Group'));
    table.append(head);
    for (const { category, count } of counts.slice(0, 60)) {
      const key = venueKey(category);
      const owner = groups.find((g) => g.match.some((m) => venueKey(m) === key));
      const pick = select([['', my.feed.other_group || OTHER_GROUP], ...groups.map((g) => [g.name, g.name] as [string, string])], owner?.name ?? '', (v) => {
        for (const g of groups) g.match = g.match.filter((m) => venueKey(m) !== key);
        const to = groups.find((g) => g.name === v);
        if (to) to.match.push(category);
        draw(my);
      });
      pick.ariaLabel = `${category} group`;
      const td = el('td');
      td.append(pick);
      const row = el('tr');
      row.append(el('th', undefined, category), el('td', undefined, String(count)), td);
      table.append(row);
    }
    section.append(table);
  }
  return section;
}

/** Places items name that no venue matches: each placed once by pasting a position or a map link. */
function places(my: FeedEditorState, items: MappedItem[]): HTMLElement | null {
  const { unknown } = placeItems(items, my.venues);
  if (!unknown.length && !my.venues.length) return null;
  const section = el('section', 'ed-section');
  section.append(el('h3', undefined, 'Places'));
  if (!unknown.length) {
    section.append(el('p', 'ed-hint', `Every place is on the map. ${my.venues.length} ${my.venues.length === 1 ? 'place is' : 'places are'} kept in ${my.feed.venues}.`));
    return section;
  }
  const saved = Boolean(my.name && feeds(my)[my.name]);
  section.append(el('p', 'ed-hint', saved
    ? `${unknown.length} ${unknown.length === 1 ? 'place has' : 'places have'} no position. Paste one for each, such as 57.6969, 11.9866 or a map link; MR Studio never guesses. Items there show from then on.`
    : 'Add the feed first, then place the places it names.'));
  if (!saved) return section;
  const table = el('table', 'ed-feed-map ed-feed-places');
  const head = el('tr');
  head.append(el('th', undefined, 'Place'), el('th', undefined, 'Items'), el('th', undefined, 'Position'));
  table.append(head);
  for (const u of unknown.slice(0, 40)) {
    const row = el('tr');
    const label = el('th', undefined, u.place);
    if (u.address && u.address !== u.place) label.title = u.address;
    const box = input(my.typed.get(u.place) ?? '', 'lat, lon or a map link', (v) => {
      my.typed.set(u.place, v);
      box.classList.toggle('ed-bad', Boolean(v) && !readPosition(v));
    });
    const find = el('a', 'ed-hint', 'Find on a map') as HTMLAnchorElement;
    find.href = `https://www.openstreetmap.org/search?query=${encodeURIComponent([u.place, u.address].filter(Boolean).join(', '))}`;
    find.target = '_blank';
    find.rel = 'noopener';
    const td = el('td');
    td.append(box, find);
    row.append(label, el('td', undefined, String(u.count)), td);
    table.append(row);
  }
  section.append(table);
  if (unknown.length > 40) section.append(el('p', 'ed-hint', `And ${unknown.length - 40} more, shown once these are placed.`));
  const keep = el('button', 'ed-button', 'Save the places');
  keep.type = 'button';
  keep.addEventListener('click', () => {
    const ready = unknown.flatMap((u) => {
      const at = readPosition(my.typed.get(u.place) ?? '');
      return at ? [{ place: u.place, ...at }] : [];
    });
    if (ready.length) void saveVenues(my, ready);
  });
  section.append(keep);
  return section;
}

async function remove(my: FeedEditorState, id: string) {
  if ((await my.host.send('feed.set', { name: id, feed: null })) === null) return;
  const next = { ...feeds(my) };
  delete next[id];
  my.host.store.state.site.feeds = next;
  if (my.name === id) {
    my.name = '';
    my.feed = { source: my.feed.source };
    my.read = null;
  }
  draw(my);
}

function listOfFeeds(my: FeedEditorState): HTMLElement | null {
  const ids = Object.keys(feeds(my));
  if (!ids.length) return null;
  const section = el('section', 'ed-section');
  section.append(el('h3', undefined, 'Feeds on this table'));
  for (const id of ids) {
    const s = my.statuses.find((x) => x.id === id);
    const row = el('div', 'ed-feed-row');
    const when = s?.fetched ? new Date(s.fetched * 1000).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : 'not fetched yet';
    const state = s?.message ?? (s?.ok ? `${s.items ?? '?'} items, fetched ${when}` : `Not fetched yet`);
    const editing = el('button', 'ed-button', 'Change');
    editing.type = 'button';
    editing.addEventListener('click', () => edit(my, id));
    const gone = el('button', 'ed-button', 'Remove');
    gone.type = 'button';
    gone.addEventListener('click', () => void remove(my, id));
    row.append(el('strong', undefined, feeds(my)[id]!.name ?? id), el('span', s?.ok === false ? 'ed-warn' : 'ed-hint', state), editing, gone);
    section.append(row);
  }
  return section;
}

function whereFrom(my: FeedEditorState): HTMLElement {
  const section = el('section', 'ed-section');
  section.append(el('h3', undefined, my.name && feeds(my)[my.name] ? `Change ${my.name}` : 'A new feed'));
  if (!my.sources.length) {
    section.append(el('p', 'ed-hint', 'First add the feed’s server under Settings, Sources and keys: choose Data feed, give its address and any key, and press Test.'));
    return section;
  }
  const pick = select(my.sources.map((s) => [s.id, s.ready ? s.name : `${s.name} (needs a key)`]), my.feed.source, (v) => {
    my.feed.source = v;
    usePreset(my);
    draw(my);
  });
  const path = input(my.feed.path ?? '', '/v1/events?lang=en', (v) => (my.feed.path = v || undefined));
  const by = select(
    [['', 'One answer'], ['page', 'Page numbers (1, 2, 3…)'], ['offset', 'Offsets (0, 20, 40…)'], ['next', 'A next link in the answer']],
    my.feed.pages?.by ?? '',
    (v) => {
      my.feed.pages = v ? { ...(my.feed.pages ?? {}), by: v as 'page' | 'offset' | 'next', param: my.feed.pages?.param ?? (v === 'page' ? 'page' : v === 'offset' ? 'offset' : undefined) } : undefined;
      draw(my);
    },
  );
  const named = input(my.name, 'events', (v) => (my.name = v));
  section.append(
    field('Source', pick, 'The server, from Sources and keys. Keys stay on this computer.'),
    field('Address', path, 'Where the feed is on that server, with any choices such as language. Empty: the source’s own address.'),
    field('Pages', by),
  );
  if (my.feed.pages) {
    const p = my.feed.pages;
    if (p.by === 'next') section.append(field('Next link at', input(p.next ?? '', 'links.next', (v) => (p.next = v || undefined)), 'Where the next page’s address is in the answer, as names joined by dots.'));
    else {
      section.append(
        field('Page parameter', input(p.param ?? '', 'page', (v) => (p.param = v || undefined))),
        field('Size parameter', input(p.size_param ?? '', 'per_page', (v) => (p.size_param = v || undefined))),
        field('Items per page', input(p.size ? String(p.size) : '', '100', (v) => (p.size = Number(v) || undefined), 'number')),
      );
    }
  }
  section.append(field('Every', input(String(my.feed.every_min ?? 60), '60', (v) => (my.feed.every_min = Math.max(5, Number(v) || 60)), 'number'), 'Minutes between fetches, at least 5.'));
  // The credit the source asks for (#831): shown while a layer reading the feed is on.
  section.append(
    field('Credit', input(my.feed.credit ?? '', 'Source: goteborg.com/Göteborg & Co', (v) => (my.feed.credit = v || undefined)), 'What the source asks you to show. It shows under the layer on the controller while the layer is on, never in About.'),
    field('Licence', input(my.feed.licence ?? '', 'CC BY 4.0', (v) => (my.feed.licence = v || undefined)), 'Named beside the credit, if the data has one.'),
  );
  section.append(field('Name on the table', named, 'What layers call this dataset: lowercase letters, digits and dashes.'));
  const preset = feedPreset(my.feed.preset);
  if (preset) section.append(el('p', 'ed-hint', `Ready-made for ${preset.name}: address, pages, groups and credit are filled in. Fetch a sample, save, then make its layer under Insert, New layer (or skip this tab: New layer adds this feed and its layer in one click). Photos in the feed are never fetched or shown.`));
  const go = el('button', 'ed-button', my.busy ? 'Fetching…' : my.read ? 'Fetch the sample again' : 'Fetch a sample');
  go.type = 'button';
  go.disabled = my.busy || !my.feed.source;
  go.addEventListener('click', () => void fetchSample(my));
  section.append(go);
  return section;
}

function matching(my: FeedEditorState, rows: readonly ReadRow[]): HTMLElement {
  const section = el('section', 'ed-section');
  const mapping: FeedMapping = (my.feed.mapping ??= {});
  const fields = fieldsOf(rows);
  section.append(el('h3', undefined, 'Match the fields'));
  const what = my.read!.format === 'json' ? `JSON, ${rows.length} items` : `${my.read!.format.toUpperCase()}, ${rows.length} rows`;
  section.append(el('p', 'ed-hint', `Read as ${what}. Pictures from feeds are never brought to the table.`));
  if (my.read!.lists && my.read!.lists.length > 1) {
    section.append(field('Items are in', select(my.read!.lists.map((l) => [l.path, `${l.path || 'the whole answer'} (${l.count})`]), my.read!.list ?? '', (v) => {
      my.feed.list = v || undefined;
      my.feed.mapping = undefined;
      void fetchSample(my);
    })));
  }
  const table = el('table', 'ed-feed-map');
  const head = el('tr');
  head.append(el('th', undefined, 'On the table'), el('th', undefined, 'From the field'), el('th', undefined, 'First item'));
  table.append(head);
  const first = rows[0] ?? {};
  const firstItem = rows.length ? mapRows([first], mapping)[0] : undefined;
  for (const role of FEED_ROLES) {
    const row = el('tr');
    const words = el('th');
    words.append(el('span', undefined, FEED_ROLE_WORDS[role].name));
    words.title = FEED_ROLE_WORDS[role].tip;
    const cell = el('td', undefined, sample(role, firstItem, mapping[role] ? first[mapping[role]!] : undefined));
    const pick = select([['', '—'], ...fields.map((f) => [f, f] as [string, string])], mapping[role] ?? '', (v) => {
      if (v) mapping[role] = v;
      else delete mapping[role];
      draw(my);
    });
    const td = el('td');
    td.append(pick);
    row.append(words, td, cell);
    table.append(row);
  }
  section.append(table);
  // Other fields to carry onto the table, such as the price or the organiser.
  const used = new Set(Object.values(mapping).flat());
  const rest = fields.filter((f) => !used.has(f) || (mapping.keep ?? []).includes(f));
  if (rest.length) {
    const keep = el('div', 'ed-feed-keep');
    keep.append(el('span', undefined, 'Also keep'));
    for (const f of rest.slice(0, 24)) {
      const label = el('label');
      const box = el('input');
      Object.assign(box, { type: 'checkbox', checked: (mapping.keep ?? []).includes(f) });
      box.addEventListener('change', () => {
        const set = new Set(mapping.keep ?? []);
        if (box.checked) set.add(f);
        else set.delete(f);
        mapping.keep = set.size ? [...set] : undefined;
      });
      label.append(box, el('span', undefined, f));
      keep.append(label);
    }
    section.append(keep);
  }
  const items = placeItems(mapRows(rows, mapping), my.venues).items;
  const located = items.filter((i) => i.lon !== null && i.lat !== null).length;
  const timed = items.filter((i) => i.start !== null).length;
  section.append(el('p', 'ed-hint', `${located} of ${items.length} have a place on the map${located < items.length ? ` (${items.length - located} still need one, see Places)` : ''}; ${timed} have a time.`));
  return section;
}

function saveButton(my: FeedEditorState): HTMLElement {
  const keep = el('button', 'ed-button ed-primary', my.name && feeds(my)[my.name] ? 'Save the feed' : 'Add the feed');
  keep.type = 'button';
  keep.addEventListener('click', () => void save(my));
  const bar = el('div', 'ed-feed-save');
  bar.append(keep);
  return bar;
}

function draw(my: FeedEditorState) {
  const nodes: (HTMLElement | null)[] = [listOfFeeds(my), whereFrom(my)];
  if (my.problem) nodes.push(el('p', 'ed-warn', my.problem));
  if (my.read) {
    const items = mapRows(my.read.rows, my.feed.mapping ?? {});
    nodes.push(matching(my, my.read.rows), grouping(my, items), saveButton(my), places(my, items));
  }
  my.root.replaceChildren(...nodes.filter((n): n is HTMLElement => n !== null));
}
