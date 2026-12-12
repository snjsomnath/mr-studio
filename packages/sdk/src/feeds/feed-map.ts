// Field mapping (#822): after a reader (#821), which field fills each role of an item on the
// table: its title, when it starts and ends, where it is, its category, its link. Guessed from
// names and values, changed with pickers in the editor or by the MCP, and saved with the feed in
// site.json (`feeds.<name>.mapping`). Mapped rows become GeoJSON points, so every layer that
// reads points (marks, appear through time, cultural gravity, place motions) shows a feed as it
// shows a file.

import type { SiteFeed } from '../types.ts';
import { readRows, type ReadRow } from '../data/readers.ts';
import { readTime, readTimeRange } from '../time/time-read.ts';
import { occurrencesOf, type OccurrenceOptions } from '../time/occurrences.ts';
import { placeItems, type UnknownPlace, type Venue } from './venues.ts';
import { OTHER_GROUP, groupOf, type FeedGroup } from './feed-groups.ts';

/** The roles a field can fill. */
export const FEED_ROLES = ['id', 'title', 'start', 'end', 'dates', 'repeat', 'lon', 'lat', 'place', 'address', 'category', 'link', 'free'] as const;
export type FeedRole = (typeof FEED_ROLES)[number];

/** Which field (a dotted path in the rows) fills each role, and which other fields to keep. */
export type FeedMapping = Partial<Record<FeedRole, string>> & { keep?: string[] };

/** Each role in words, for the editor's mapping table and the MCP. */
export const FEED_ROLE_WORDS: Record<FeedRole, { name: string; tip: string }> = {
  id: { name: 'Id', tip: 'Tells items apart between fetches' },
  title: { name: 'Title', tip: 'What it is called' },
  start: { name: 'Starts', tip: 'When it starts: a date and time, or a range such as "30 nov – 28 mar"' },
  end: { name: 'Ends', tip: 'When it ends. Without it, it lasts the day it starts' },
  dates: { name: 'Dates', tip: 'A list of dates, each with its own start and end (many events run on several days)' },
  repeat: { name: 'Repeats', tip: 'When it repeats: a calendar rule (RRULE) or opening hours such as "Tue–Sun 11–17"' },
  lon: { name: 'Longitude', tip: 'Where it is, east–west' },
  lat: { name: 'Latitude', tip: 'Where it is, north–south' },
  place: { name: 'Place', tip: 'The venue by name' },
  address: { name: 'Address', tip: 'The street address' },
  category: { name: 'Category', tip: 'What kind of thing it is, for colours and effects' },
  link: { name: 'Link', tip: 'Where to read more or buy tickets' },
  free: { name: 'Free', tip: 'Whether it costs nothing' },
};

/** Fields that hold pictures are never kept from a feed: their rights belong to the photographer. */
export const PICTURE_FIELD = /(^|[._])(image|images|img|thumbnail|thumb|photo|photos|picture|pictures|bild|bilder|media|featured_media|og_image)([._]|$)/i;

/** Names that suggest a role, best first. Matched against the last part of a dotted path, then the whole path. */
const NAMES: Record<FeedRole, RegExp[]> = {
  id: [/^(id|uid|_id|@id|identifier|guid|slug)$/i],
  title: [/^title\.rendered$/i, /^(title|name|namn|rubrik|summary|headline|titel|label)$/i],
  start: [/^(start|startdate|start_date|starts|starttime|start_time|dtstart|from|begin|datum|date|startdatum|time)$/i],
  end: [/^(end|enddate|end_date|ends|endtime|end_time|dtend|to|until|slutdatum|stop)$/i],
  dates: [/^(dates|occurrences|occasions|times|datum|schedule|eventschedule|sessions|instances)$/i],
  repeat: [/^(rrule|repeat|recurrence|opening_?hours|openinghours|hours|öppettider|oppettider)$/i],
  lon: [/^(lon|lng|long|longitude|x)$/i],
  lat: [/^(lat|latitude|y)$/i],
  place: [/^(place|venue|location|plats|lokal|arena|venue_name|location_name|placename)$/i, /^(location|venue)\.name$/i, /(^|\.)(place|venue|plats)\.(name|title|rendered)$/i],
  address: [/^(address|adress|streetaddress|street_address|gatuadress)$/i],
  // WordPress feeds (goteborg.com) keep their category names in `_embedded.wp:term`; `type` is often the same for every row.
  category: [/^(category|categories|kategori|kategorier|genre|tags|keywords|theme)$/i, /(^|\.)wp:term$/i, /^type$/i],
  link: [/^(link|url|permalink|href|website|tickets|ticket_url|webbplats)$/i],
  free: [/^(free|is_free|isaccessibleforfree|gratis|kostnadsfri)$/i],
};

/** The fields rows have, as dotted paths, in the order first seen (pictures left out). */
export function fieldsOf(rows: readonly ReadRow[], sample = 50): string[] {
  const seen = new Set<string>();
  for (const row of rows.slice(0, sample)) for (const key of Object.keys(row)) if (!PICTURE_FIELD.test(key)) seen.add(key);
  return [...seen];
}

const last = (path: string) => path.split('.').pop() ?? path;
const sampleOf = (rows: readonly ReadRow[], field: string) => rows.slice(0, 30).map((r) => r[field]).filter((v) => v !== undefined && v !== null && v !== '');

/**
 * Whether a feed's items happen at times (#842): a start, a list of dates or a repeat rule. Such a
 * feed becomes an Events layer; any other (a sensor list, places) a plain layer of its points.
 */
export function mappingHasTimes(mapping: FeedMapping | undefined): boolean {
  return Boolean(mapping && (mapping.start || mapping.dates || mapping.repeat));
}

/** Guesses the mapping from field names, checked against values (a start must read as a time, a latitude as -90..90). */
export function guessMapping(rows: readonly ReadRow[]): FeedMapping {
  const fields = fieldsOf(rows);
  const mapping: FeedMapping = {};
  const taken = new Set<string>();
  const fits: Partial<Record<FeedRole, (values: unknown[]) => boolean>> = {
    start: (v) => v.some((x) => readTime(x) !== null || readTimeRange(x) !== null),
    end: (v) => v.some((x) => readTime(x) !== null),
    lon: (v) => v.every((x) => Math.abs(Number(x)) <= 180),
    lat: (v) => v.every((x) => Math.abs(Number(x)) <= 90),
    dates: (v) => v.some((x) => Array.isArray(x) && x.some((d) => typeof d === 'object' && d !== null && Object.keys(d).some((k) => NAMES.start[0]!.test(k)))),
    title: (v) => v.some((x) => typeof x === 'string'),
    place: (v) => v.some((x) => typeof x === 'string'),
    // A category that is the same for every row (`type: event`) tells nothing apart.
    category: (v) => v.length < 3 || new Set(v.map((x) => asCategories(x).join('|'))).size > 1,
  };
  const order: FeedRole[] = ['title', 'dates', 'start', 'end', 'repeat', 'lat', 'lon', 'place', 'address', 'category', 'link', 'free', 'id'];
  for (const role of order) {
    for (const pattern of NAMES[role]) {
      // The shallowest match first: `title` before `place.title`, `location.lat` before `markers.location.lat`.
      const candidates = fields
        .filter((f) => !taken.has(f) && (pattern.test(f) || pattern.test(last(f))))
        .sort((a, b) => a.split('.').length - b.split('.').length);
      const found = candidates.find((f) => {
        const values = sampleOf(rows, f);
        return values.length > 0 && (fits[role]?.(values) ?? true);
      });
      if (found) {
        mapping[role] = found;
        taken.add(found);
        break;
      }
    }
  }
  // A list of dates covers start and end: those then name the keys inside each date.
  if (mapping.dates) {
    const first = sampleOf(rows, mapping.dates).find(Array.isArray) as Record<string, unknown>[] | undefined;
    const keys = Object.keys(first?.[0] ?? {});
    const inside = (role: 'start' | 'end') => keys.find((k) => NAMES[role].some((p) => p.test(k)));
    if (mapping.start && !inside('start')) delete mapping.dates;
    else {
      delete mapping.start;
      delete mapping.end;
    }
  }
  return mapping;
}

/** One item of a feed, read through its mapping. Times are ms; a missing end is null. */
export interface MappedItem {
  id: string;
  title: string;
  start: number | null;
  end: number | null;
  /** Every date when there is a list of them; [start, end] pairs. */
  dates: [number, number | null][];
  /** A repeat rule (RRULE) or weekly opening hours, as written, and dates the rule skips (#824). */
  repeat: string | null;
  exdates: number[];
  lon: number | null;
  lat: number | null;
  place: string;
  address: string;
  category: string[];
  link: string;
  free: boolean | null;
  /** The kept fields, by their last name. */
  keep: Record<string, unknown>;
}

const asText = (v: unknown): string => {
  if (v === undefined || v === null) return '';
  if (Array.isArray(v)) return v.map(asText).filter(Boolean).join(', ');
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return asText(o.name ?? o.title ?? o.rendered ?? o['@value'] ?? '');
  }
  return String(v)
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&#8211;|&ndash;/g, '–')
    .replace(/&#8217;|&rsquo;/g, '’')
    .replace(/&nbsp;/g, ' ')
    .trim();
};

// Lists inside lists (WordPress `wp:term`: one list per taxonomy) count as one list.
const asCategories = (v: unknown): string[] =>
  (Array.isArray(v) ? v.flat(Infinity) : typeof v === 'string' ? v.split(/[,;|]/) : v === undefined || v === null ? [] : [v]).map(asText).map((s) => s.trim()).filter(Boolean);

/** Reads one item's times: a list of dates, a range in one field, or a start and an end. */
function timesOf(row: ReadRow, mapping: FeedMapping, zone?: string): [number, number | null][] {
  const options = zone ? { zone } : {};
  const one = (start: unknown, end: unknown): [number, number | null] | null => {
    const range = end === undefined || end === null || end === '' ? readTimeRange(start, options) : null;
    if (range && range.end && range.start.kind !== 'time') return [range.start.value, range.end.value];
    const s = readTime(start, options);
    if (!s || (s.kind !== 'instant' && s.kind !== 'date')) return null;
    const e = end === undefined || end === null || end === '' ? null : readTime(end, options);
    let endMs = e && (e.kind === 'instant' || e.kind === 'date') ? e.value : null;
    // A date without a time lasts the whole day; an end date means the end of that day.
    if (e?.kind === 'date' && endMs !== null) endMs += 86400000;
    if (endMs === null && s.kind === 'date') endMs = s.value + 86400000;
    return [s.value, endMs !== null && endMs >= s.value ? endMs : null];
  };
  if (mapping.dates) {
    const list = row[mapping.dates];
    if (Array.isArray(list)) {
      return list
        .map((d) => {
          if (typeof d !== 'object' || d === null) return one(d, null);
          const o = d as Record<string, unknown>;
          const startKey = Object.keys(o).find((k) => NAMES.start.some((p) => p.test(k)));
          const endKey = Object.keys(o).find((k) => NAMES.end.some((p) => p.test(k)));
          return startKey ? one(o[startKey], endKey ? o[endKey] : null) : null;
        })
        .filter((t): t is [number, number | null] => t !== null);
    }
  }
  if (!mapping.start) return [];
  const t = one(row[mapping.start], mapping.end ? row[mapping.end] : null);
  return t ? [t] : [];
}

/** Dates a repeat rule skips: iCal's EXDATE beside the RRULE (`exdate` next to `rrule`). */
function exdatesOf(row: ReadRow, mapping: FeedMapping): number[] {
  if (!mapping.repeat) return [];
  const key = mapping.repeat.replace(/rrule$/i, 'exdate');
  const list = key !== mapping.repeat ? row[key] : undefined;
  return Array.isArray(list) ? list.map((v) => readTime(v)?.value).filter((v): v is number => v !== undefined) : [];
}

/** Rows through a mapping. Times without a zone are read in `zone`, else the table's. */
export function mapRows(rows: readonly ReadRow[], mapping: FeedMapping, options: { zone?: string } = {}): MappedItem[] {
  return rows.map((row, i) => {
    const get = (role: FeedRole) => (mapping[role] ? row[mapping[role]!] : undefined);
    const dates = timesOf(row, mapping, options.zone).sort((a, b) => a[0] - b[0]);
    const lon = Number(get('lon'));
    const lat = Number(get('lat'));
    const located = Number.isFinite(lon) && Number.isFinite(lat) && get('lon') !== '' && get('lat') !== '' && !(lon === 0 && lat === 0);
    const free = get('free');
    const keep: Record<string, unknown> = {};
    for (const field of mapping.keep ?? []) if (!PICTURE_FIELD.test(field) && row[field] !== undefined) keep[last(field)] = row[field];
    return {
      id: asText(get('id')) || String(i),
      title: asText(get('title')),
      start: dates[0]?.[0] ?? null,
      end: dates.length ? (dates[dates.length - 1]![1] ?? null) : null,
      dates,
      repeat: asText(get('repeat')) || null,
      exdates: exdatesOf(row, mapping),
      lon: located ? lon : null,
      lat: located ? lat : null,
      place: asText(get('place')),
      address: asText(get('address')),
      category: asCategories(get('category')),
      link: asText(get('link')),
      free: free === undefined || free === null || free === '' ? null : free === true || /^(true|yes|ja|1|gratis|free)$/i.test(String(free)),
      keep,
    };
  });
}

/**
 * GeoJSON points of the items that have a place on the map, one per occurrence within the window
 * (#824), each with its `parent`; the items without a place are counted.
 */
export function itemsToGeojson(
  items: readonly MappedItem[],
  window: OccurrenceOptions = {},
  groups?: { groups?: readonly FeedGroup[]; other_group?: string; other_colour?: string },
): { type: 'FeatureCollection'; features: unknown[]; unplaced: number; unknown?: UnknownPlace[] } {
  // Each point's group (#826), by its own time so a seasonal group holds only in season.
  const grouped = (item: MappedItem, at: number | null) => {
    if (!groups?.groups?.length) return {};
    const g = groupOf(item.category, groups.groups, at, window.zone);
    return { group: g?.name ?? groups.other_group ?? OTHER_GROUP, group_colour: g ? g.colour : (groups.other_colour ?? '@neutral') };
  };
  const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());
  const placed = items.filter((item) => item.lon !== null && item.lat !== null);
  const features = placed.flatMap((item) => {
    const base = {
      ...item.keep,
      parent: item.id,
      name: item.title,
      place: item.place || undefined,
      address: item.address || undefined,
      category: item.category[0],
      categories: item.category.length > 1 ? item.category : undefined,
      link: item.link || undefined,
      free: item.free ?? undefined,
    };
    const geometry = { type: 'Point', coordinates: [item.lon, item.lat] };
    // An item without a time is one point, on at every time.
    if (item.start === null) return [{ type: 'Feature', id: item.id, geometry, properties: { ...base, ...grouped(item, null), id: item.id, start: null, end: null } }];
    return occurrencesOf(item, window).map((o) => ({ type: 'Feature', id: o.id, geometry, properties: { ...base, ...grouped(item, o.start), id: o.id, start: iso(o.start), end: iso(o.end) } }));
  });
  return { type: 'FeatureCollection', features, unplaced: items.length - placed.length };
}

let siteFeeds: Record<string, SiteFeed> = {};

/** The site's feeds, so a feed read by its address is mapped as site.json says. The runtime sets it. */
export function setSiteFeeds(feeds: Record<string, SiteFeed> | null | undefined): void {
  siteFeeds = feeds ?? {};
}

/** The feed a URL reads (`/api/feeds/<name>`), if it is one. */
export function feedAt(url: string): { name: string; feed: SiteFeed } | null {
  const m = /^(?:https?:\/\/[^/]+)?\/api\/feeds\/([^/?#]+)/.exec(url);
  if (!m) return null;
  const name = decodeURIComponent(m[1]!);
  const feed = siteFeeds[name];
  return feed ? { name, feed } : null;
}

/**
 * A feed's kept answer as GeoJSON points, through its list and mapping (guessed when it has none).
 * Items without coordinates take their spot from `venues` (#825); the places still unknown are
 * listed in `unknown`, most named first.
 */
export function feedToGeojson(feed: SiteFeed, text: string, contentType?: string, window: OccurrenceOptions = {}, venues: readonly Venue[] = []): ReturnType<typeof itemsToGeojson> {
  const read = readRows(text, { list: feed.list, contentType });
  if (read.format === 'geojson' && !feed.mapping) return { type: 'FeatureCollection', features: (JSON.parse(text) as { features: unknown[] }).features, unplaced: 0, unknown: [] };
  const placed = placeItems(mapRows(read.rows, feed.mapping ?? guessMapping(read.rows)), venues);
  return { ...itemsToGeojson(placed.items, window, feed), unknown: placed.unknown };
}

/**
 * A feed's first page, as the host asks for it (`datafeeds::address` and `page_address`): the
 * path on the connection's server, with the paging parameters for page one.
 */
export function feedFirstPage(base: string, feed: Pick<SiteFeed, 'path' | 'pages'>): string {
  const path = feed.path ?? '';
  let url: URL;
  if (/^https?:\/\//.test(path)) url = new URL(path);
  else if (!path) url = new URL(base);
  else if (path.startsWith('/')) {
    const root = new URL(base);
    const prefix = root.pathname.replace(/\/+$/, '');
    const rest = path.slice(1);
    const joined = !prefix || rest.startsWith(prefix.replace(/^\//, '')) ? `/${rest}` : `${prefix}/${rest}`;
    url = new URL(joined, root.origin);
  } else url = new URL(path, base.endsWith('/') ? base : `${base}/`);
  const pages = feed.pages;
  if (pages) {
    if (pages.param) url.searchParams.delete(pages.param);
    if (pages.size_param) url.searchParams.delete(pages.size_param);
    if (pages.param && pages.by === 'page') url.searchParams.append(pages.param, '1');
    if (pages.param && pages.by === 'offset') url.searchParams.append(pages.param, '0');
    if (pages.size_param && pages.size) url.searchParams.append(pages.size_param, String(pages.size));
  }
  return url.toString();
}

/**
 * The credits of the feeds a layer drawn by blocks reads (#831), as they are shown while it is on:
 * "Source: goteborg.com/Göteborg & Co (CC BY 4.0)". Needs no setup by the author.
 */
export function feedCredits(recipe: { data?: readonly { dataset?: string }[] } | null | undefined, feeds: Record<string, SiteFeed> | null | undefined): string[] {
  const out: string[] = [];
  for (const data of recipe?.data ?? []) {
    const feed = data.dataset ? feeds?.[data.dataset] : undefined;
    if (!feed?.credit?.trim()) continue;
    const line = feed.licence?.trim() ? `${feed.credit.trim()} (${feed.licence.trim()})` : feed.credit.trim();
    if (!out.includes(line)) out.push(line);
  }
  return out;
}
