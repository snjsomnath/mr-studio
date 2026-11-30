// Occurrences (#824): an event with several dates, a repeat rule or weekly opening hours becomes
// one row per time it is on, within a window (by default from yesterday to 60 days ahead), each
// keeping its parent's id so the controller can group them. Times keep their wall-clock hour in
// the table's zone across summer time: a 19:00 concert stays at 19:00 after the clocks change.
//
//   dates     a list of [start, end] pairs (Göteborg & Co `information.dates`, Helsingborg `occasions`)
//   RRULE     iCal: FREQ=DAILY|WEEKLY|MONTHLY, INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY; EXDATE, RDATE
//   hours     "Tue–Sun 11–17", "tis–sön 11-17", "Mon-Fri 10:00-18:00, Sat 11-16", "daily 10–16"

import { readTime, tableTimeZone, wallToUtc } from './time-read.ts';

/** One time an item is on. */
export interface Occurrence {
  /** The item's own id; the occurrence's is `<parent>#<n>`. */
  parent: string;
  id: string;
  start: number;
  end: number | null;
}

export interface OccurrenceOptions {
  /** The window, ms. Default: from 24 h before now to 60 days after. */
  from?: number;
  to?: number;
  zone?: string;
  /** The most occurrences one item gives. Default 400. */
  max?: number;
}

const DAY = 86400000;
const WEEKDAYS: Record<string, number> = {
  mo: 1, mon: 1, monday: 1, må: 1, mån: 1, måndag: 1,
  tu: 2, tue: 2, tues: 2, tuesday: 2, ti: 2, tis: 2, tisdag: 2,
  we: 3, wed: 3, wednesday: 3, on: 3, ons: 3, onsdag: 3,
  th: 4, thu: 4, thur: 4, thurs: 4, thursday: 4, to: 4, tor: 4, tors: 4, torsdag: 4,
  fr: 5, fri: 5, friday: 5, fre: 5, fredag: 5,
  sa: 6, sat: 6, saturday: 6, lö: 6, lör: 6, lördag: 6,
  su: 0, sun: 0, sunday: 0, sö: 0, sön: 0, söndag: 0,
};

/** The wall-clock parts of an instant in a zone. */
function wall(ms: number, zone: string): { y: number; mo: number; d: number; h: number; mi: number; s: number; wd: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', weekday: 'short', hourCycle: 'h23' }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '0';
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { y: +get('year'), mo: +get('month'), d: +get('day'), h: +get('hour') % 24, mi: +get('minute'), s: +get('second'), wd };
}

/** The same wall-clock time `days` later, in the zone. */
function addDays(ms: number, days: number, zone: string): number {
  const w = wall(ms, zone);
  const next = new Date(Date.UTC(w.y, w.mo - 1, w.d + days));
  return wallToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), w.h, w.mi, w.s, zone);
}

/** The same wall-clock time `months` later (the same day of the month; months without it are skipped by the caller). */
function addMonths(ms: number, months: number, zone: string): number | null {
  const w = wall(ms, zone);
  const next = new Date(Date.UTC(w.y, w.mo - 1 + months, w.d));
  if (next.getUTCDate() !== w.d) return null;
  return wallToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), w.h, w.mi, w.s, zone);
}

/** An iCal RRULE's parts. */
export function parseRrule(rule: string): Record<string, string> {
  return Object.fromEntries(
    rule
      .replace(/^RRULE:/i, '')
      .split(';')
      .map((p) => p.split('='))
      .filter((p) => p.length === 2)
      .map(([k, v]) => [k!.toUpperCase(), v!.toUpperCase()]),
  );
}

/** The starts an RRULE gives from a first start, up to `to`. Null when the rule is one this does not read. */
export function rruleStarts(first: number, rule: string, options: { to: number; zone: string; max: number; exdates?: number[] }): number[] | null {
  const r = parseRrule(rule);
  const freq = r.FREQ;
  if (!freq || !['DAILY', 'WEEKLY', 'MONTHLY'].includes(freq)) return null;
  const interval = Math.max(1, Number(r.INTERVAL ?? 1) || 1);
  const count = r.COUNT ? Number(r.COUNT) : Infinity;
  const until = r.UNTIL ? (readTime(r.UNTIL, { zone: options.zone })?.value ?? Infinity) : Infinity;
  const days = r.BYDAY ? r.BYDAY.split(',').map((d) => WEEKDAYS[d.replace(/^[+-]?\d+/, '').toLowerCase()]).filter((d): d is number => d !== undefined) : null;
  if (r.BYDAY && freq === 'MONTHLY') return null; // "the 2nd Tuesday": not read
  const monthDays = r.BYMONTHDAY ? r.BYMONTHDAY.split(',').map(Number) : null;
  const skip = new Set(options.exdates ?? []);
  const out: number[] = [];
  let made = 0;
  const take = (t: number) => {
    if (t < first || t > until || t > options.to) return t > until || t > options.to;
    made++;
    if (made > count) return true;
    if (!skip.has(t)) out.push(t);
    return out.length >= options.max;
  };
  if (freq === 'DAILY') {
    for (let n = 0; ; n += interval) if (take(addDays(first, n, options.zone))) break;
  } else if (freq === 'WEEKLY') {
    const firstDay = wall(first, options.zone).wd;
    const weekDays = (days?.length ? days : [firstDay]).sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
    // Weeks start on Monday (WKST=MO, the default in Europe and in RFC 5545).
    const monday = addDays(first, -((firstDay + 6) % 7), options.zone);
    outer: for (let week = 0; ; week += interval) {
      for (const d of weekDays) {
        const t = addDays(monday, week * 7 + ((d + 6) % 7), options.zone);
        if (t < first) continue;
        if (take(t)) break outer;
      }
      if (week > 5200) break;
    }
  } else {
    const w = wall(first, options.zone);
    for (let n = 0; n < 1200; n += interval) {
      if (monthDays) {
        let stop = false;
        for (const md of monthDays) {
          const base = new Date(Date.UTC(w.y, w.mo - 1 + n, md));
          if (base.getUTCDate() !== md) continue;
          if (take(wallToUtc(base.getUTCFullYear(), base.getUTCMonth() + 1, md, w.h, w.mi, w.s, options.zone))) {
            stop = true;
            break;
          }
        }
        if (stop) break;
      } else {
        const t = addMonths(first, n, options.zone);
        if (t !== null && take(t)) break;
      }
    }
  }
  return out;
}

/** Weekly opening hours read from text: per weekday (0 Sunday … 6 Saturday), [open, close] in minutes. */
export function readOpeningHours(text: string): Map<number, [number, number][]> | null {
  const hours = new Map<number, [number, number][]>();
  const dayName = `(${Object.keys(WEEKDAYS).sort((a, b) => b.length - a.length).join('|')}|daily|dagligen|alla dagar|every day)`;
  const clock = '(\\d{1,2})(?:[:.](\\d{2}))?';
  const part = new RegExp(`${dayName}\\.?(?:\\s*[-–—]\\s*${dayName}\\.?)?\\s*(?:kl\\.?\\s*)?${clock}\\s*[-–—]\\s*${clock}`, 'giu');
  let found = false;
  for (const m of text.toLowerCase().matchAll(part)) {
    const [, a, b, h1, m1, h2, m2] = m;
    const open = Number(h1) * 60 + Number(m1 ?? 0);
    let close = Number(h2) * 60 + Number(m2 ?? 0);
    if (close <= open) close += 24 * 60;
    const every = /daily|dagligen|alla dagar|every day/.test(a!);
    const from = every ? 1 : WEEKDAYS[a!]!;
    const to = every ? 0 : b ? WEEKDAYS[b]! : from;
    // Monday-first order: Tue–Sun is 2,3,4,5,6,0.
    const order = [1, 2, 3, 4, 5, 6, 0];
    const i = order.indexOf(from);
    for (let n = 0; n < 7; n++) {
      const day = order[(i + n) % 7]!;
      hours.set(day, [...(hours.get(day) ?? []), [open, close]]);
      if (day === to) break;
    }
    found = true;
  }
  return found ? hours : null;
}

/**
 * Every time an item is on within the window: its dates, or its repeat rule (an RRULE or weekly
 * opening hours) between its start and end, or its own start and end. A long exhibition with
 * hours gives one occurrence per open day; without hours it stays one.
 */
export function occurrencesOf(
  item: { id: string; start: number | null; end: number | null; dates?: [number, number | null][]; repeat?: string | null; exdates?: number[] },
  options: OccurrenceOptions = {},
): Occurrence[] {
  const zone = options.zone ?? tableTimeZone();
  const now = Date.now();
  const from = options.from ?? now - DAY;
  const to = options.to ?? now + 60 * DAY;
  const max = options.max ?? 400;
  const make = (pairs: [number, number | null][]) =>
    pairs
      .filter(([s, e]) => (e ?? s) >= from && s <= to)
      .slice(0, max)
      .map(([start, end], n) => ({ parent: item.id, id: `${item.id}#${n}`, start, end }));
  if (item.start === null) return [];
  const repeat = item.repeat?.trim();
  if (repeat && /FREQ=/i.test(repeat)) {
    const first = item.start;
    const duration = item.dates?.[0]?.[1] !== undefined && item.dates[0][1] !== null ? item.dates[0][1] - item.dates[0][0] : null;
    const starts = rruleStarts(first, repeat, { to, zone, max: max * 4, exdates: item.exdates });
    if (starts) return make(starts.map((s) => [s, duration === null ? null : s + duration]));
  }
  if (repeat) {
    const hours = readOpeningHours(repeat);
    if (hours) {
      const last = item.end ?? to;
      const pairs: [number, number | null][] = [];
      const begin = wall(Math.max(item.start, from - DAY), zone);
      for (let n = 0; n < 400; n++) {
        const day = new Date(Date.UTC(begin.y, begin.mo - 1, begin.d + n));
        const midnight = wallToUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), 0, 0, 0, zone);
        if (midnight > Math.min(last, to)) break;
        for (const [open, close] of hours.get(day.getUTCDay()) ?? []) {
          const start = wallToUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), Math.floor(open / 60), open % 60, 0, zone);
          const end = start + (close - open) * 60000;
          if (start >= item.start - DAY && start <= last) pairs.push([start, end]);
        }
      }
      return make(pairs);
    }
  }
  if (item.dates && item.dates.length) return make(item.dates);
  return make([[item.start, item.end]]);
}
