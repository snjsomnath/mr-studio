// Readers (#821): one per format, each turning a file or a feed's answer into rows, so files and
// feeds share everything after it (field mapping #822, occurrences #824, places #825). Rows are flat:
// nested objects become dotted keys (`information.place`), lists stay lists.
//
//   JSON     a list of objects, found where `list` says (`events`, `data.items`) or the longest list
//   GeoJSON  a FeatureCollection: each feature's properties, with `lon`/`lat` for a point
//   CSV      with a header row (comma, semicolon or tab)
//   iCal     .ics calendars: VEVENT with times in their own zone (TZID), GEO, LOCATION, RRULE
//   JSON-LD  schema.org Event (Visit Sweden, many venue sites): name, dates, place, address, geo

import { parseCsv } from '../blocks/sources.ts';
import { readTime } from '../time/time-read.ts';

export type RowFormat = 'json' | 'geojson' | 'csv' | 'ical' | 'jsonld';
export type ReadRow = Record<string, unknown>;

export interface RowsRead {
  format: RowFormat;
  rows: ReadRow[];
  /** JSON: the lists of objects in the answer, longest first, to pick `list` from. */
  lists?: { path: string; count: number }[];
  /** JSON: the list the rows came from. */
  list?: string;
}

export interface ReadOptions {
  format?: RowFormat;
  /** JSON: where the list is, as dotted keys. Default: the longest list of objects. */
  list?: string;
  /** Helps the guess: the answer's content type or the file's name. */
  contentType?: string;
  name?: string;
}

/** Which reader fits a text, from its content type, its name, then its first characters. */
export function detectFormat(text: string, hint: { contentType?: string; name?: string } = {}): RowFormat {
  const type = (hint.contentType ?? '').toLowerCase();
  const name = (hint.name ?? '').toLowerCase();
  const start = text.replace(/^﻿/, '').trimStart();
  if (type.includes('calendar') || /\.ics$/.test(name) || start.startsWith('BEGIN:VCALENDAR')) return 'ical';
  if (type.includes('csv') || /\.(csv|tsv)$/.test(name)) return 'csv';
  if (type.includes('ld+json') || /\.jsonld$/.test(name)) return 'jsonld';
  if (start.startsWith('{') || start.startsWith('[')) {
    if (/\.geojson$/.test(name)) return 'geojson';
    let top: unknown;
    try {
      top = JSON.parse(start);
    } catch {
      return 'json';
    }
    return jsonKind(top);
  }
  return 'csv';
}

/** GeoJSON, JSON-LD or plain JSON, from the value's top level. */
function jsonKind(value: unknown): RowFormat {
  const first = Array.isArray(value) ? value[0] : value;
  if (isObject(value) && (value.type === 'FeatureCollection' || value.type === 'Feature')) return 'geojson';
  if (isObject(first) && typeof first['@context'] === 'string' && /schema\.org/.test(first['@context'])) return 'jsonld';
  return 'json';
}

/** Reads rows from a text in any of the formats. Throws with a sentence when the text isn't that format. */
export function readRows(text: string, options: ReadOptions = {}): RowsRead {
  const format = options.format ?? detectFormat(text, options);
  const body = text.replace(/^﻿/, '');
  if (format === 'csv') return { format, rows: parseCsv(body) };
  if (format === 'ical') return { format, rows: readIcal(body) };
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    throw new Error(`this isn't JSON, so it can't be read as ${format === 'geojson' ? 'GeoJSON' : format === 'jsonld' ? 'JSON-LD' : 'JSON'}`);
  }
  if (format === 'geojson') return { format, rows: readGeojson(value) };
  if (format === 'jsonld') return { format, rows: readJsonLdEvents(value) };
  const lists = listPaths(value);
  const list = options.list ?? lists[0]?.path;
  const found = list === undefined ? undefined : list === '' ? value : valueAt(value, list);
  if (!Array.isArray(found)) throw new Error(list ? `there is no list at '${list}'` : 'there is no list of items in this JSON');
  return { format, rows: found.filter(isObject).map((item) => flattenRow(item)), lists, list };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The value at dotted keys; a number picks from a list. */
export function valueAt(value: unknown, path: string): unknown {
  let at = value;
  for (const key of path.split('.').filter(Boolean)) {
    if (Array.isArray(at)) at = at[Number(key)];
    else if (isObject(at)) at = at[key];
    else return undefined;
  }
  return at;
}

/** Every list of objects in a JSON value, by its dotted path ('' for the value itself), longest first. */
export function listPaths(value: unknown, depth = 4): { path: string; count: number }[] {
  const out: { path: string; count: number }[] = [];
  const walk = (v: unknown, path: string, left: number) => {
    if (Array.isArray(v)) {
      if (v.length && v.some(isObject)) out.push({ path, count: v.length });
      return;
    }
    if (!isObject(v) || left === 0) return;
    for (const [key, child] of Object.entries(v)) walk(child, path ? `${path}.${key}` : key, left - 1);
  };
  walk(value, '', depth);
  return out.sort((a, b) => b.count - a.count);
}

/** Nested objects become dotted keys; lists and plain values stay as they are. */
export function flattenRow(item: Record<string, unknown>, prefix = '', out: ReadRow = {}, depth = 6): ReadRow {
  for (const [key, value] of Object.entries(item)) {
    const name = prefix ? `${prefix}.${key}` : key;
    if (isObject(value) && depth > 0 && Object.keys(value).length) flattenRow(value, name, out, depth - 1);
    else out[name] = value;
  }
  return out;
}

// ---- GeoJSON ------------------------------------------------------------------

function readGeojson(value: unknown): ReadRow[] {
  const v = value as { type?: string; features?: unknown[] };
  const features = v?.type === 'FeatureCollection' && Array.isArray(v.features) ? v.features : v?.type === 'Feature' ? [v] : null;
  if (!features) throw new Error('this JSON is not a GeoJSON FeatureCollection');
  return features.filter(isObject).map((feature) => {
    const row = flattenRow(isObject(feature.properties) ? feature.properties : {});
    const geometry = feature.geometry as { type?: string; coordinates?: unknown } | null;
    if (geometry?.type === 'Point' && Array.isArray(geometry.coordinates)) {
      const [lon, lat] = geometry.coordinates as number[];
      if (Number.isFinite(lon) && Number.isFinite(lat)) Object.assign(row, { lon, lat });
    } else if (geometry) {
      row.geometry = geometry;
    }
    if (feature.id !== undefined && row.id === undefined) row.id = feature.id;
    return row;
  });
}

// ---- iCal ---------------------------------------------------------------------

/** One property line: its name, parameters and value. */
interface IcalLine {
  name: string;
  params: Record<string, string>;
  value: string;
}

function icalLines(text: string): IcalLine[] {
  // Long lines are folded: a line starting with a space or tab continues the one before.
  const unfolded = text.replace(/\r?\n[ \t]/g, '');
  const out: IcalLine[] = [];
  for (const line of unfolded.split(/\r?\n/)) {
    const m = /^([A-Za-z0-9-]+)((?:;[^:;]+=(?:"[^"]*"|[^:;]*))*):(.*)$/.exec(line);
    if (!m) continue;
    const params: Record<string, string> = {};
    for (const p of m[2]!.split(';').filter(Boolean)) {
      const at = p.indexOf('=');
      params[p.slice(0, at).toUpperCase()] = p.slice(at + 1).replace(/^"|"$/g, '');
    }
    out.push({ name: m[1]!.toUpperCase(), params, value: m[3]! });
  }
  return out;
}

const icalText = (value: string) => value.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim();

/** An iCal time as ISO text: UTC with Z, a zone's time as its instant, a date as YYYY-MM-DD. */
function icalTime(line: IcalLine, calendarZone: string | null): { iso: string; allDay: boolean } | null {
  const v = line.value.trim();
  const date = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (line.params.VALUE === 'DATE' || date) {
    if (!date) return null;
    return { iso: `${date[1]}-${date[2]}-${date[3]}`, allDay: true };
  }
  const zone = v.endsWith('Z') ? null : (line.params.TZID ?? calendarZone);
  const read = readTime(v, zone ? { zone } : {});
  if (!read || read.kind !== 'instant') return null;
  // A floating time (no Z, no zone) stays a wall-clock time, read later in the table's zone.
  if (!zone && !v.endsWith('Z')) return { iso: v.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?$/, (_, y, mo, d, h, mi, s) => `${y}-${mo}-${d}T${h}:${mi}:${s ?? '00'}`), allDay: false };
  return { iso: new Date(read.value).toISOString().replace('.000Z', 'Z'), allDay: false };
}

/** The events of an iCal calendar, one row each. RRULE, RDATE and EXDATE are kept for Occurrences (#824). */
export function readIcal(text: string): ReadRow[] {
  if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error("this isn't an iCal calendar (no BEGIN:VCALENDAR)");
  const lines = icalLines(text);
  const calendarZone = lines.find((l) => l.name === 'X-WR-TIMEZONE')?.value.trim() ?? null;
  const rows: ReadRow[] = [];
  let event: ReadRow | null = null;
  let nested = 0;
  for (const line of lines) {
    if (line.name === 'BEGIN' && line.value.toUpperCase() === 'VEVENT') {
      event = {};
      continue;
    }
    if (!event) continue;
    if (line.name === 'BEGIN') nested++;
    else if (line.name === 'END' && line.value.toUpperCase() === 'VEVENT') {
      rows.push(event);
      event = null;
      nested = 0;
      continue;
    } else if (line.name === 'END') nested--;
    if (nested > 0) continue; // an alarm inside the event
    switch (line.name) {
      case 'UID':
        event.id = line.value.trim();
        break;
      case 'SUMMARY':
        event.name = icalText(line.value);
        break;
      case 'DESCRIPTION':
        event.description = icalText(line.value);
        break;
      case 'LOCATION':
        event.place = icalText(line.value);
        break;
      case 'URL':
        event.url = line.value.trim();
        break;
      case 'CATEGORIES':
        event.categories = [...((event.categories as string[]) ?? []), ...icalText(line.value).split(',').map((c) => c.trim()).filter(Boolean)];
        break;
      case 'STATUS':
        event.status = line.value.trim().toLowerCase();
        break;
      case 'GEO': {
        const [lat, lon] = line.value.split(/[;,]/).map(Number);
        if (Number.isFinite(lat) && Number.isFinite(lon)) Object.assign(event, { lat, lon });
        break;
      }
      case 'DTSTART':
      case 'DTEND': {
        const t = icalTime(line, calendarZone);
        if (!t) break;
        event[line.name === 'DTSTART' ? 'start' : 'end'] = t.iso;
        if (line.name === 'DTSTART') event.all_day = t.allDay;
        break;
      }
      case 'DURATION':
        event.duration = line.value.trim();
        break;
      case 'RRULE':
        event.rrule = line.value.trim();
        break;
      case 'RDATE':
      case 'EXDATE': {
        const key = line.name === 'RDATE' ? 'rdate' : 'exdate';
        const times = line.value.split(',').map((v) => icalTime({ ...line, value: v }, calendarZone)?.iso).filter((v): v is string => !!v);
        event[key] = [...((event[key] as string[]) ?? []), ...times];
        break;
      }
    }
  }
  return rows;
}

// ---- schema.org Event (JSON-LD) --------------------------------------------------

const text = (v: unknown): string | undefined => {
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return text(v[0]);
  if (isObject(v)) return text(v['@value'] ?? v.name ?? v['@id']);
  return undefined;
};

/** schema.org Events anywhere in a JSON-LD value (a list, `@graph`, nested `subEvent`), one row each. */
export function readJsonLdEvents(value: unknown): ReadRow[] {
  const rows: ReadRow[] = [];
  const seen = new Set<unknown>();
  const visit = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(visit);
    if (!isObject(v) || seen.has(v)) return;
    seen.add(v);
    const types = [v['@type']].flat().map(String);
    if (types.some((t) => /(^|:|\/)(\w*Event)$/.test(t) && t !== 'EventSeries')) rows.push(jsonLdEvent(v, types));
    for (const key of ['@graph', 'itemListElement', 'item', 'subEvent', 'events', 'results']) if (key in v) visit(v[key]);
  };
  visit(value);
  return rows;
}

function jsonLdEvent(v: Record<string, unknown>, types: string[]): ReadRow {
  const place = [v.location].flat().find(isObject) as Record<string, unknown> | undefined;
  const geo = (place && isObject(place.geo) ? place.geo : undefined) as Record<string, unknown> | undefined;
  const address = place?.address;
  const offers = [v.offers].flat().filter(isObject) as Record<string, unknown>[];
  const row: ReadRow = {
    id: text(v['@id']) ?? text(v.identifier),
    type: types[0]?.split(/[:/]/).pop(),
    name: text(v.name),
    description: text(v.description),
    start: text(v.startDate),
    end: text(v.endDate),
    place: text(place?.name) ?? text(v.location),
    address: isObject(address) ? [address.streetAddress, address.postalCode, address.addressLocality].filter(Boolean).map(String).join(', ') : text(address),
    lat: Number(geo?.latitude ?? NaN),
    lon: Number(geo?.longitude ?? NaN),
    url: text(v.url),
    categories: [v.keywords, v.about, v.genre].flat().map(text).filter(Boolean),
    free: v.isAccessibleForFree === true || offers.some((o) => Number(o.price) === 0) || undefined,
    tickets: text(offers[0]?.url),
    organizer: text(v.organizer),
    status: text(v.eventStatus)?.split('/').pop(),
  };
  if (!Number.isFinite(row.lat) || !Number.isFinite(row.lon)) {
    delete row.lat;
    delete row.lon;
  }
  if (Array.isArray(v.eventSchedule) || isObject(v.eventSchedule)) row.schedule = v.eventSchedule;
  for (const k of Object.keys(row)) if (row[k] === undefined || (Array.isArray(row[k]) && !(row[k] as unknown[]).length)) delete row[k];
  return row;
}
