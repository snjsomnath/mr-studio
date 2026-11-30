// The time reader (#823): every way a file or a feed writes a time, read into one instant (ms since
// 1970, UTC) the same way on every computer. Browsers' own `Date.parse` reads some texts differently
// (WebKit on the Mac and WebView2 on Windows disagree about "2026-11-30 19:00"), and reads a time
// without a zone in the zone of the computer showing it. Here a time without a zone is read in the
// table's own time zone (site.json `timezone`), with summer time handled.
//
// Reads, with or without a zone:
//   2026-12-05, 2026-12-05T19:00, 2026-12-05 19:00:30.5, 2026-12-05T19:00Z, 2026-12-05T19:00+01:00
//   20261205T190000Z (iCal), 2026/12/05, 05/12/2026 and 12/05/2026 (day or month first), 5.12.2026
//   5 december 2026, 5 dec, lör 6 dec 19.00, Saturday 5 December 2026 at 7:30 pm, 1 maj
//   19:00, 19.00, kl 19, kl. 19.30, 7pm, 7:30 PM   (a time of day: `kind: 'time'`)
//   2026 (a year), 1796065200 (Unix seconds), 1796065200000 (Unix milliseconds)
// and ranges: "30 nov – 28 mar", "19:00–21:00", "5 dec 2026 19:00 - 21:30", "a/b" (ISO intervals).

import { zoneOffsetMinutes } from './time.ts';

/** What a text was read as. */
export type TimeKind = 'instant' | 'date' | 'time' | 'year' | 'number';

export interface TimeRead {
  /** ms since 1970 UTC. A date is its midnight in the zone, a year its 1 January; a time of day is
   *  minutes after midnight; a number that isn't a time is itself. */
  value: number;
  kind: TimeKind;
  /** The text said its own zone (Z or an offset), so the table's zone was not used. */
  zoned?: boolean;
}

/** Day first (05/12 = 5 December, Europe) or month first (05/12 = 12 May, US). */
export type DayOrder = 'dmy' | 'mdy';

export interface TimeReadOptions {
  /** IANA zone for times without one. Default: the table's (`setTableTimeZone`), else this computer's. */
  zone?: string | null;
  /** For 05/12/2026. Default 'dmy' unless the zone is in the Americas. */
  order?: DayOrder;
  /** For a date without a year ("5 dec"): the year that puts it nearest this instant. Default now. */
  near?: number;
  /** Plain numbers: 'auto' reads 1e9..1e11 as Unix seconds and 1e11..1e14 as ms, else as numbers
   *  (years 1000-2200 as years); 'seconds', 'ms' or 'excel' (days since 1899-12-30) force a reading. */
  numbers?: 'auto' | 'seconds' | 'ms' | 'excel' | 'plain';
}

let tableZone: string | null = null;

/** The table's time zone, which times without one are read in. The runtime sets it from the site. */
export function setTableTimeZone(zone: string | null | undefined): void {
  tableZone = zone && validZone(zone) ? zone : null;
}

/** The zone times are read in now: the table's, else this computer's. */
export function tableTimeZone(): string {
  return tableZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC';
}

function validZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

const MONTHS: Record<string, number> = {};
[
  ['january', 'januari', 'jan'],
  ['february', 'februari', 'feb'],
  ['march', 'mars', 'mar'],
  ['april', 'apr'],
  ['may', 'maj'],
  ['june', 'juni', 'jun'],
  ['july', 'juli', 'jul'],
  ['august', 'augusti', 'aug'],
  ['september', 'sept', 'sep'],
  ['october', 'oktober', 'oct', 'okt'],
  ['november', 'nov'],
  ['december', 'dec'],
].forEach((names, i) => names.forEach((n) => (MONTHS[n] = i + 1)));

const WEEKDAYS = /\b(mon(day)?|tue(s(day)?)?|wed(nesday)?|thu(rs(day)?)?|fri(day)?|sat(urday)?|sun(day)?|må(n(dag)?)?|ti(s(dag)?)?|on(s(dag)?)?|to(r(s(dag)?)?)?|fr(e(dag)?)?|lö(r(dag)?)?|sö(n(dag)?)?)\b\.?,?/giu;

/** The instant of a wall-clock time in a zone. Two passes settle the offset across a summer time change. */
export function wallToUtc(y: number, mo: number, d: number, h: number, mi: number, s: number, zone: string): number {
  const wall = Date.UTC(y, mo - 1, d, h, mi, 0) + Math.round(s * 1000);
  let utc = wall - zoneOffsetMinutes(wall, zone) * 60000;
  utc = wall - zoneOffsetMinutes(utc, zone) * 60000;
  return utc;
}

function validDate(y: number, mo: number, d: number): boolean {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

interface Clock {
  h: number;
  mi: number;
  s: number;
}

/** A time of day anywhere in the text: 19:00, 19.00, 19:00:30, kl 19, 7pm, 7:30 pm. Removes it from the text. */
function takeClock(text: string): { clock: Clock | null; rest: string } {
  const patterns: [RegExp, (m: RegExpExecArray) => Clock | null][] = [
    [/\b(\d{1,2})(?:[:.](\d{2}))?\s*([ap])\.?m\.?\b/i, (m) => {
      let h = Number(m[1]);
      if (h < 1 || h > 12) return null;
      if (m[3]!.toLowerCase() === 'p' && h < 12) h += 12;
      if (m[3]!.toLowerCase() === 'a' && h === 12) h = 0;
      return { h, mi: Number(m[2] ?? 0), s: 0 };
    }],
    [/\b(?:kl\.?|klockan|at)\s*(\d{1,2})(?:[:.](\d{2}))?\b/i, (m) => ({ h: Number(m[1]), mi: Number(m[2] ?? 0), s: 0 })],
    [/(?:^|[\sT,])(\d{1,2})[:.](\d{2})(?:[:.](\d{2}(?:\.\d+)?))?(?![\d.]*\d{4})(?=$|[\s,Zz+\-–—])/, (m) => ({ h: Number(m[1]), mi: Number(m[2]), s: Number(m[3] ?? 0) })],
  ];
  for (const [re, make] of patterns) {
    const m = re.exec(text);
    if (!m) continue;
    const clock = make(m);
    if (!clock || clock.h > 24 || clock.mi > 59 || clock.s >= 61 || (clock.h === 24 && (clock.mi || clock.s))) continue;
    return { clock, rest: text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length) };
  }
  return { clock: null, rest: text };
}

/** A zone written in the text: Z, UTC, GMT, +01:00, +0100, +01. Removes it. Minutes ahead of UTC. */
function takeZone(text: string): { offset: number | null; rest: string } {
  const m = /(?:\s*(?:Z|UTC|GMT)\b|(?<=\d)Z)\s*(?:([+-])(\d{2}):?(\d{2})?)?|(?<=\d)\s*([+-])(\d{2}):?(\d{2})?$/i.exec(text);
  if (!m) return { offset: null, rest: text };
  const sign = m[1] ?? m[4];
  const hh = m[2] ?? m[5];
  const mm = m[3] ?? m[6];
  const offset = sign ? (sign === '-' ? -1 : 1) * (Number(hh) * 60 + Number(mm ?? 0)) : 0;
  return { offset, rest: text.slice(0, m.index) + text.slice(m.index + m[0].length) };
}

interface DateParts {
  y: number | null;
  mo: number;
  d: number;
}

/** A calendar date anywhere in the text. Removes it. */
function takeDate(text: string, order: DayOrder): { date: DateParts | null; ambiguous: boolean; rest: string } {
  const cut = (m: RegExpExecArray) => text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length);
  let m = /\b(\d{4})-(\d{2})-(\d{2})(?=$|[^\d])/.exec(text) ?? /\b(\d{4})\/(\d{1,2})\/(\d{1,2})\b/.exec(text);
  if (m) return { date: { y: Number(m[1]), mo: Number(m[2]), d: Number(m[3]) }, ambiguous: false, rest: cut(m) };
  m = /\b(\d{4})(\d{2})(\d{2})(?=T\d{4,6}|$)/.exec(text);
  if (m) return { date: { y: Number(m[1]), mo: Number(m[2]), d: Number(m[3]) }, ambiguous: false, rest: cut(m) };
  m = /\b(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})\b/.exec(text);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[3]);
    let y = Number(m[4]);
    if (m[4]!.length === 2) y += y < 70 ? 2000 : 1900;
    // A dotted date (5.12.2026) is always day first; otherwise the order decides unless a part is over 12.
    const dayFirst = m[2] === '.' || a > 12 || (b <= 12 && order === 'dmy');
    const ambiguous = m[2] !== '.' && a <= 12 && b <= 12 && a !== b;
    return { date: dayFirst ? { y, mo: b, d: a } : { y, mo: a, d: b }, ambiguous, rest: cut(m) };
  }
  const names = Object.keys(MONTHS).sort((x, y) => y.length - x.length).join('|');
  m = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th|:e|:a)?\\.?\\s+(${names})\\.?(?:\\s+(\\d{4}))?\\b`, 'iu').exec(text);
  if (m) return { date: { y: m[3] ? Number(m[3]) : null, mo: MONTHS[m[2]!.toLowerCase()]!, d: Number(m[1]) }, ambiguous: false, rest: cut(m) };
  m = new RegExp(`\\b(${names})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?(?:\\s+(\\d{4}))?\\b`, 'iu').exec(text);
  if (m) return { date: { y: m[3] ? Number(m[3]) : null, mo: MONTHS[m[1]!.toLowerCase()]!, d: Number(m[2]) }, ambiguous: false, rest: cut(m) };
  return { date: null, ambiguous: false, rest: text };
}

function defaultOrder(zone: string): DayOrder {
  return /^America\/(?!Sao_Paulo|Argentina|Bogota|Lima|Santiago|Caracas|Montevideo)/.test(zone) ? 'mdy' : 'dmy';
}

/** The year that puts a month and day nearest `near` (for "5 dec" with no year). */
function nearestYear(mo: number, d: number, near: number): number {
  const y = new Date(near).getUTCFullYear();
  let best = y;
  let gap = Infinity;
  for (const c of [y - 1, y, y + 1]) {
    const g = Math.abs(Date.UTC(c, mo - 1, d) - near);
    if (g < gap) [best, gap] = [c, g];
  }
  return best;
}

/**
 * Reads one time. Returns null when the text isn't a time (it never guesses).
 * `readTime('2026-12-05 19:00', { zone: 'Europe/Stockholm' })` → `{ value: <18:00 UTC>, kind: 'instant' }`.
 */
export function readTime(input: unknown, options: TimeReadOptions = {}): TimeRead | null {
  const zone = options.zone && validZone(options.zone) ? options.zone : tableTimeZone();
  if (typeof input === 'number') return readNumber(input, options.numbers ?? 'auto');
  if (input instanceof Date) return Number.isFinite(input.getTime()) ? { value: input.getTime(), kind: 'instant', zoned: true } : null;
  if (typeof input !== 'string') return null;
  const raw = input.trim();
  if (!raw) return null;
  // "19.30" in text is a clock (Swedish style), not the number 19.3.
  const dotted = /^(\d{1,2})\.(\d{2})$/.exec(raw);
  if (dotted && Number(dotted[1]) <= 24 && Number(dotted[2]) < 60) return { value: Number(dotted[1]) * 60 + Number(dotted[2]), kind: 'time' };
  if (/^[+-]?\d+(\.\d+)?$/.test(raw) && !/^\d{8}$/.test(raw)) return readNumber(Number(raw), options.numbers ?? 'auto');

  const order = options.order ?? defaultOrder(zone);
  let text = raw.replace(/[–—]/g, '-');
  // iCal basic form: 20261205T190000Z
  const ical = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(text);
  if (ical) {
    const [, y, mo, d, h, mi, s, z] = ical;
    const parts = [Number(y), Number(mo), Number(d), Number(h), Number(mi), Number(s ?? 0)] as const;
    if (!validDate(parts[0], parts[1], parts[2])) return null;
    return z ? { value: Date.UTC(parts[0], parts[1] - 1, parts[2], parts[3], parts[4], parts[5]), kind: 'instant', zoned: true }
      : { value: wallToUtc(...parts, zone), kind: 'instant' };
  }
  const dated = takeDate(text, order);
  text = dated.rest;
  const zoned = dated.date ? takeZone(text) : { offset: null, rest: text };
  text = zoned.rest;
  const timed = takeClock(text);
  text = timed.rest.replace(WEEKDAYS, ' ').replace(/[,\s]+|\b(at|den|the|kl\.?)\b/giu, ' ').trim();
  if (text && !/^(-|to|till|until)?$/i.test(text)) return null;

  const clock = timed.clock;
  if (!dated.date) {
    if (!clock) return null;
    return { value: clock.h * 60 + clock.mi + clock.s / 60, kind: 'time' };
  }
  const { mo, d } = dated.date;
  const y = dated.date.y ?? nearestYear(mo, d, options.near ?? Date.now());
  if (!validDate(y, mo, d)) return null;
  if (!clock) return { value: wallToUtc(y, mo, d, 0, 0, 0, zone), kind: 'date' };
  if (zoned.offset !== null) {
    return { value: Date.UTC(y, mo - 1, d, clock.h, clock.mi, 0) + Math.round(clock.s * 1000) - zoned.offset * 60000, kind: 'instant', zoned: true };
  }
  return { value: wallToUtc(y, mo, d, clock.h, clock.mi, clock.s, zone), kind: 'instant' };
}

function readNumber(n: number, numbers: NonNullable<TimeReadOptions['numbers']>): TimeRead | null {
  if (!Number.isFinite(n)) return null;
  if (numbers === 'seconds') return { value: n * 1000, kind: 'instant', zoned: true };
  if (numbers === 'ms') return { value: n, kind: 'instant', zoned: true };
  if (numbers === 'excel') return { value: Math.round((n - 25569) * 86400000), kind: 'instant', zoned: true };
  if (numbers === 'auto') {
    const a = Math.abs(n);
    if (a >= 1e9 && a < 1e11) return { value: n * 1000, kind: 'instant', zoned: true };
    if (a >= 1e11 && a < 1e14) return { value: n, kind: 'instant', zoned: true };
  }
  if (Number.isInteger(n) && n >= 1000 && n <= 2200) return { value: n, kind: 'year' };
  return { value: n, kind: 'number' };
}

/** A start and an end read from one text. `end` is null for a single time. */
export interface TimeRange {
  start: TimeRead;
  end: TimeRead | null;
}

/**
 * Reads a range written in one field: "30 nov – 28 mar", "19:00–21:00", "5 dec 2026 19:00 - 21:30",
 * "2026-12-05T19:00/2026-12-05T21:00". An end that is only a time takes the start's date; an end
 * date before the start moves to the next year ("30 nov – 28 mar"). A single time gives `end: null`.
 */
export function readTimeRange(input: unknown, options: TimeReadOptions = {}): TimeRange | null {
  if (typeof input !== 'string') {
    const one = readTime(input, options);
    return one ? { start: one, end: null } : null;
  }
  const whole = readTime(input, options);
  if (whole) return { start: whole, end: null };
  const text = input.trim();
  // Split on a slash between two ISO times, or on a dash / "to" / "till" with spaces, or a dash between clocks.
  const split = /^(.+?\d)\/(\d.+)$/.exec(text) ?? /^(.+?)\s+(?:[-–—]|to|till|until)\s+(.+)$/iu.exec(text) ?? /^(.*?\d{1,2}[:.]\d{2})\s*[-–—]\s*(\d{1,2}[:.]\d{2}.*)$/.exec(text);
  if (!split) return null;
  const start = readTime(split[1], options);
  if (!start) return null;
  let endText = split[2]!;
  let end = readTime(endText, { ...options, near: start.value });
  if (end && end.kind === 'time' && (start.kind === 'instant' || start.kind === 'date')) {
    // "5 dec 2026 19:00 - 21:30": the end is that day at 21:30 (or the next day when it is earlier).
    const zone = options.zone ?? tableTimeZone();
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(start.value));
    const [y, mo, d] = day.split('-').map(Number) as [number, number, number];
    let value = wallToUtc(y, mo, d, Math.floor(end.value / 60), Math.round(end.value % 60), 0, zone);
    if (value <= start.value) value += 86400000;
    end = { value, kind: 'instant' };
  } else if (!end && (start.kind === 'date' || start.kind === 'instant')) {
    // "5 – 7 dec 2026": the start borrowed nothing, so try the end with the start's month and year.
    endText = endText.trim();
    end = readTime(endText, { ...options, near: start.value });
  }
  if (!end) return null;
  if (end.kind === 'date' && start.kind === 'date' && end.value < start.value && !/\d{4}/.test(endText)) {
    end = readTime(endText, { ...options, near: start.value + 300 * 86400000 });
    if (!end) return null;
  }
  return { start, end };
}

/** A date and a time from separate columns, as one instant in the zone. */
export function combineDateTime(date: unknown, time: unknown, options: TimeReadOptions = {}): TimeRead | null {
  const d = readTime(date, options);
  if (!d || (d.kind !== 'date' && d.kind !== 'instant')) return null;
  const t = time === null || time === undefined || time === '' ? null : readTime(time, options);
  if (!t) return d;
  if (t.kind !== 'time') return null;
  const zone = options.zone ?? tableTimeZone();
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d.value));
  const [y, mo, dd] = day.split('-').map(Number) as [number, number, number];
  return { value: wallToUtc(y, mo, dd, Math.floor(t.value / 60), Math.floor(t.value % 60), Math.round((t.value % 1) * 60), zone), kind: 'instant' };
}

/** How a column of times reads, for the import step. */
export interface TimeColumnRead {
  /** The kind most rows read as, or null when under half read as times. */
  kind: TimeKind | null;
  /** Rows that read, of rows with a value. */
  read: number;
  of: number;
  /** Indexes of rows with a value that didn't read (first 20), to list instead of guessing. */
  unreadable: number[];
  /** Day-first and month-first both fit every row (05/04 never 25/04): ask the author. */
  ambiguous: boolean;
  /** The order the column reads in: 'mdy' when some row only fits month first. */
  order: DayOrder;
  /** Plain numbers that look like Unix seconds or milliseconds. */
  numbers: 'seconds' | 'ms' | null;
}

/** Looks at a column's values and says how they read: the kind, the day order, and what didn't read. */
export function readTimeColumn(values: readonly unknown[], options: TimeReadOptions = {}): TimeColumnRead {
  const zone = options.zone ?? tableTimeZone();
  let order: DayOrder = options.order ?? defaultOrder(zone);
  let dmyOnly = false;
  let mdyOnly = false;
  let slashed = false;
  for (const v of values) {
    if (typeof v !== 'string') continue;
    const m = /\b(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})\b/.exec(v);
    if (!m) continue;
    slashed = true;
    if (Number(m[1]) > 12) dmyOnly = true;
    if (Number(m[2]) > 12) mdyOnly = true;
  }
  if (!options.order && mdyOnly && !dmyOnly) order = 'mdy';
  if (!options.order && dmyOnly && !mdyOnly) order = 'dmy';
  const kinds = new Map<TimeKind, number>();
  const unreadable: number[] = [];
  let of = 0;
  let read = 0;
  let seconds = 0;
  let ms = 0;
  values.forEach((v, i) => {
    if (v === null || v === undefined || v === '') return;
    of++;
    const r = readTime(v, { ...options, zone, order });
    if (!r) {
      if (unreadable.length < 20) unreadable.push(i);
      return;
    }
    read++;
    kinds.set(r.kind, (kinds.get(r.kind) ?? 0) + 1);
    const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : NaN;
    if (n >= 1e9 && n < 1e11) seconds++;
    else if (n >= 1e11 && n < 1e14) ms++;
  });
  const top = [...kinds.entries()].sort((a, b) => b[1] - a[1])[0];
  return {
    kind: top && read * 2 >= of ? top[0] : null,
    read,
    of,
    unreadable,
    ambiguous: slashed && !dmyOnly && !mdyOnly && !options.order,
    order,
    numbers: seconds > ms && seconds * 2 >= of ? 'seconds' : ms * 2 >= of ? 'ms' : null,
  };
}

/**
 * How a read time is shown back to the author: "Sat 5 Dec 2026, 19:00, Stockholm time".
 * `lang` 'sv' gives "lör 5 dec. 2026 19:00, Stockholmstid"-style Swedish from the platform.
 */
export function describeTime(read: TimeRead, options: { zone?: string | null; lang?: 'en' | 'sv' } = {}): string {
  const zone = options.zone && validZone(options.zone) ? options.zone : tableTimeZone();
  const locale = options.lang === 'sv' ? 'sv-SE' : 'en-GB';
  const place = zone.split('/').pop()!.replace(/_/g, ' ');
  if (read.kind === 'time') {
    const h = Math.floor(read.value / 60);
    const m = Math.round(read.value % 60);
    const clock = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    return options.lang === 'sv' ? `${clock} varje dag` : `${clock} every day`;
  }
  if (read.kind === 'year') return String(read.value);
  if (read.kind === 'number') return String(read.value);
  const date = new Intl.DateTimeFormat(locale, { timeZone: zone, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(read.value)).replace(/^(\p{L}+\.?),/u, '$1');
  if (read.kind === 'date') return options.lang === 'sv' ? `${date}, hela dagen` : `${date}, all day`;
  const clock = new Intl.DateTimeFormat(locale, { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(read.value));
  return options.lang === 'sv' ? `${date}, ${clock}, ${place}tid` : `${date}, ${clock}, ${place} time`;
}
