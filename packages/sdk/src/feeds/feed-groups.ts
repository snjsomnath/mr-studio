// Category map (#826): a provider's categories ("Konsert", "Julmarknad", "Sport") fold into a few
// groups the table shows, each with a colour. Groups are tried in order, so the first that matches
// any of an item's categories wins. A seasonal group (Christmas, 15 Nov to 6 Jan) only takes items
// on in its season; out of season they fall to the next group that matches, or to the other group.
// Groups drive colour (`group` with `group_colour` beside it), effects (#830) and filters.

import { venueKey } from './venues.ts';
import { tableTimeZone } from '../time/time-read.ts';

export interface FeedGroup {
  name: string;
  /** A palette slot (`@cat1`) or `#rrggbb`. */
  colour?: string;
  /** The provider's categories this group takes, compared without case, accents or punctuation. */
  match: string[];
  /** Only in this season, as `MM-DD/MM-DD` (it may wrap the new year: `11-15/01-06`). */
  season?: string;
}

/** The group items no group takes. */
export const OTHER_GROUP = 'Other';

/** Whether an instant is in a season `MM-DD/MM-DD`, at the table. An unreadable season is always on. */
export function inSeason(season: string | undefined, ms: number | null, zone = tableTimeZone()): boolean {
  if (!season || ms === null) return true;
  const m = /^(\d{2})-(\d{2})\/(\d{2})-(\d{2})$/.exec(season.trim());
  if (!m) return true;
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, month: 'numeric', day: 'numeric' }).formatToParts(new Date(ms));
  const md = Number(parts.find((p) => p.type === 'month')!.value) * 100 + Number(parts.find((p) => p.type === 'day')!.value);
  const from = Number(m[1]) * 100 + Number(m[2]);
  const to = Number(m[3]) * 100 + Number(m[4]);
  return from <= to ? md >= from && md <= to : md >= from || md <= to;
}

/** The group an item with these categories is in, on at `at`; null when no group takes it. */
export function groupOf(categories: readonly string[], groups: readonly FeedGroup[], at: number | null = null, zone?: string): FeedGroup | null {
  const keys = new Set(categories.map(venueKey));
  for (const group of groups) {
    if (!group.match.some((m) => keys.has(venueKey(m)))) continue;
    if (inSeason(group.season, at, zone)) return group;
  }
  return null;
}

/** Each category in some rows with how many items have it, most first: what the editor lists to map. */
export function categoryCounts(items: readonly { category: readonly string[] }[]): { category: string; count: number }[] {
  const counts = new Map<string, { category: string; count: number }>();
  for (const item of items)
    for (const c of item.category) {
      const key = venueKey(c);
      if (!key) continue;
      const seen = counts.get(key) ?? { category: c, count: 0 };
      seen.count++;
      counts.set(key, seen);
    }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.category.localeCompare(b.category));
}
