// Place finder (#825): an item gets its spot from its own coordinates, else from the table's venue
// list (a CSV kept with the table: name, aliases, lon, lat), matched on its place or address.
// Items with neither are listed for the author to place once, never guessed. A feed that only
// names venues (Malmö's events) shows on the map after its unknown venues are placed once.

import { parseCsv } from '../blocks/sources.ts';

export interface Venue {
  name: string;
  aliases: string[];
  lon: number;
  lat: number;
}

/** A name as venues are matched: no accents, case, punctuation or words like "the". */
export function venueKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' och ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(the|och|and)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Reads a venue list: `name`, `aliases` (separated by `|` or `;`), `lon`, `lat`. Rows without a position are left out. */
export function readVenues(csv: string): Venue[] {
  return parseCsv(csv)
    .map((row) => {
      const get = (k: string) => row[Object.keys(row).find((key) => key.toLowerCase() === k) ?? ''];
      return {
        name: String(get('name') ?? get('namn') ?? '').trim(),
        aliases: String(get('aliases') ?? '')
          .split(/[|;]/)
          .map((a) => a.trim())
          .filter(Boolean),
        lon: Number(String(get('lon') ?? get('lng') ?? get('longitude') ?? '').replace(',', '.')),
        lat: Number(String(get('lat') ?? get('latitude') ?? '').replace(',', '.')),
      };
    })
    .filter((v) => v.name && Number.isFinite(v.lon) && Number.isFinite(v.lat) && Math.abs(v.lon) <= 180 && Math.abs(v.lat) <= 90);
}

/** A venue list as CSV, for the table to keep. */
export function venuesCsv(venues: readonly Venue[]): string {
  const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return ['name,aliases,lon,lat', ...venues.map((v) => [cell(v.name), cell(v.aliases.join('|')), v.lon.toFixed(6), v.lat.toFixed(6)].join(','))].join('\n') + '\n';
}

/** A place that no venue matched: its name, an address if the items had one, and how many items name it. */
export interface UnknownPlace {
  place: string;
  address: string;
  count: number;
}

/** The venue for a place or address, by name or alias; an address matches on its street part too. */
export function findVenue(venues: readonly Venue[], place: string, address = ''): Venue | null {
  const index = new Map<string, Venue>();
  for (const v of venues) for (const n of [v.name, ...v.aliases]) index.set(venueKey(n), v);
  for (const text of [place, address, address.split(',')[0] ?? '']) {
    const key = venueKey(text);
    if (key && index.has(key)) return index.get(key)!;
  }
  return null;
}

/**
 * Gives items without coordinates the spot of their venue. Answers the items (with lon and lat
 * filled where a venue matched) and the places still unknown, most named first.
 */
export function placeItems<T extends { lon: number | null; lat: number | null; place: string; address: string }>(items: readonly T[], venues: readonly Venue[]): { items: T[]; unknown: UnknownPlace[] } {
  const unknown = new Map<string, UnknownPlace>();
  const out = items.map((item) => {
    if (item.lon !== null && item.lat !== null) return item;
    const venue = findVenue(venues, item.place, item.address);
    if (venue) return { ...item, lon: venue.lon, lat: venue.lat };
    const name = item.place || item.address;
    if (name) {
      const key = venueKey(name);
      const seen = unknown.get(key) ?? { place: item.place || item.address, address: item.address, count: 0 };
      seen.count++;
      unknown.set(key, seen);
    }
    return item;
  });
  return { items: out, unknown: [...unknown.values()].sort((a, b) => b.count - a.count || a.place.localeCompare(b.place)) };
}

/** A position from what an author pastes: "57.70, 11.97", "11.97 57.70" (lon first when it can only be), or a map link. */
export function readPosition(text: string): { lon: number; lat: number } | null {
  const link = /[#/@=](-?\d{1,2}\.\d+)[,/](-?\d{1,3}\.\d+)/.exec(text) ?? /map=\d+\/(-?\d{1,2}\.\d+)\/(-?\d{1,3}\.\d+)/.exec(text);
  const pair = link ?? /(-?\d{1,3}(?:[.,]\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:[.,]\d+)?)/.exec(text);
  if (!pair) return null;
  let a = Number(pair[1]!.replace(',', '.'));
  let b = Number(pair[2]!.replace(',', '.'));
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  // Latitude first unless it can't be (|a| > 90), as map apps and Swedish sites write it.
  if (Math.abs(a) > 90) [a, b] = [b, a];
  if (Math.abs(a) > 90 || Math.abs(b) > 180) return null;
  return { lat: a, lon: b };
}
