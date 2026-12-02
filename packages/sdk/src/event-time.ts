// Time settings for things that start and end (#828): events, openings, closures. Each item's
// strength is a pure function of the play head's time, so scrubbing back and forth gives the same
// picture: faint while it is coming up, a short start moment, on, then a wind-down after its end.
// Long-running items (an exhibition over weeks) sit at a calmer level so tonight's concert stands
// out. A period (tonight, this weekend, the next 7 days, a rolling window or dates) says which
// stretch of time the table shows. Not tied to any source: a CSV of events with start and end
// gets the same as a feed.

import { readTime, tableTimeZone, wallToUtc } from './time-read.ts';

export type EventPeriod = 'all' | 'tonight' | 'weekend' | 'next7' | 'rolling' | 'custom';

export interface EventTimeProps {
  /** The column with each item's end. With it, the timeline shows items by start and end. */
  end_column: string | null;
  /** Which stretch of time the table shows. */
  period: EventPeriod;
  /** For `custom`: the first and last day, as dates or date-times. */
  from: string | null;
  to: string | null;
  /** For `rolling`: hours ahead of now. */
  rolling_h: number;
  /** Minutes before its start that an item shows faintly as coming up. */
  lead_min: number;
  /** Seconds of its start moment, at the play head's pace. */
  start_s: number;
  /** Minutes after its end that it winds down. */
  tail_min: number;
  /** Items longer than this many hours are long-running… */
  long_h: number;
  /** …and shown at this level, 0 to 1. */
  long_level: number;
  /** Minutes an item without an end lasts. */
  default_min: number;
  /** Seconds, as the viewer sees them, that an item stays on at least, so its effect plays out at a fast pace (#917). */
  min_view_s: number;
  /** Playing, how many seconds of the play head pass each second (3600: an hour a second). 0 or 1: live when now is in the period, else through it in `duration_s`. */
  speed: number;
}

export const EVENT_TIME_DEFAULTS: EventTimeProps = {
  end_column: null,
  period: 'next7',
  from: null,
  to: null,
  rolling_h: 12,
  lead_min: 60,
  start_s: 2,
  tail_min: 20,
  long_h: 24,
  long_level: 0.5,
  default_min: 120,
  min_view_s: 10,
  speed: 0,
};

export const EVENT_PERIODS: [EventPeriod, string][] = [
  ['tonight', 'Tonight'],
  ['weekend', 'This weekend'],
  ['next7', 'Next 7 days'],
  ['rolling', 'The next hours'],
  ['custom', 'Dates'],
  ['all', 'Everything in the data'],
];

export type EventPhase = 'off' | 'coming' | 'starting' | 'on' | 'winding';

const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/**
 * How strongly an item shows at the play head `at` (all in ms): 0 to 1, how fresh its start is,
 * and its phase. `pace` is play-head ms per real second (1000 live), so the start moment lasts
 * `start_s` seconds as the viewer sees it whatever the speed.
 */
export function eventStrength(start: number, end: number | null, at: number, props: Partial<EventTimeProps> = {}, pace = 1000): { alpha: number; fresh: number; phase: EventPhase; age: number } {
  const o = { ...EVENT_TIME_DEFAULTS, ...props };
  const real = end !== null && Number.isFinite(end) && end > start ? end : start + o.default_min * MIN;
  const level = real - start > o.long_h * HOUR ? Math.min(1, Math.max(0, o.long_level)) : 1;
  // At a fast pace a two-hour concert would flash by in under a second (#917): on the table each
  // item stays on for `min_view_s` of the viewer's time at least, and comes and goes over a second or two.
  const view = Math.abs(pace);
  const finish = Math.max(real, start + Math.max(0, o.min_view_s) * view);
  const lead = Math.max(Math.max(0, o.lead_min) * MIN, 1.5 * view);
  const tail = Math.max(Math.max(0, o.tail_min) * MIN, 2 * view);
  // Seconds since the start as the viewer sees them (#830): effects that build up use it.
  const age = pace ? (at - start) / Math.abs(pace) : at >= start ? Infinity : -Infinity;
  if (at < start - lead || at >= finish + tail) return { alpha: 0, fresh: 0, phase: 'off', age };
  if (at < start) {
    // Coming up: faint, brightening towards its start.
    const k = lead > 0 ? 1 - (start - at) / lead : 1;
    return { alpha: level * (0.2 + 0.3 * k), fresh: 0, phase: 'coming', age };
  }
  if (at < finish) {
    const moment = Math.max(1, o.start_s * Math.abs(pace));
    const fresh = Math.max(0, 1 - (at - start) / moment);
    return { alpha: level, fresh, phase: fresh > 0 ? 'starting' : 'on', age };
  }
  const k = tail > 0 ? 1 - (at - finish) / tail : 0;
  return { alpha: level * 0.8 * k, fresh: 0, phase: 'winding', age };
}

function wallParts(ms: number, zone: string): { y: number; mo: number; d: number; h: number; wd: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', weekday: 'short', hourCycle: 'h23' }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '0';
  return { y: +get('year'), mo: +get('month'), d: +get('day'), h: +get('hour') % 24, wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday')) };
}

/** Midnight `days` after the day of `ms`, plus `hour`, at the table. */
function dayAt(ms: number, days: number, hour: number, zone: string): number {
  const w = wallParts(ms, zone);
  const d = new Date(Date.UTC(w.y, w.mo - 1, w.d + days));
  return wallToUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), hour, 0, 0, zone);
}

/**
 * The stretch of time a period stands for, around `now`, at the table: tonight is 17:00 to 03:00
 * (after midnight it is still last night), this weekend Friday 17:00 to Monday 00:00 (the coming
 * one from Monday to Thursday), the next 7 days from this morning, a rolling window from an hour
 * ago. `span` is the data's own first and last time, for `all`.
 */
export function periodRange(period: EventPeriod | string | undefined, now: number, props: Partial<EventTimeProps> = {}, zone = tableTimeZone(), span?: [number, number]): [number, number] {
  const o = { ...EVENT_TIME_DEFAULTS, ...props };
  switch (period) {
    case 'tonight': {
      const w = wallParts(now, zone);
      const back = w.h < 3 ? -1 : 0;
      return [dayAt(now, back, 17, zone), dayAt(now, back + 1, 3, zone)];
    }
    case 'weekend': {
      const w = wallParts(now, zone);
      // Days from today to this weekend's Friday: Fri 0, Sat -1, Sun -2, Mon 4 … Thu 1.
      const toFriday = w.wd === 0 ? -2 : w.wd === 6 ? -1 : 5 - w.wd;
      return [dayAt(now, toFriday, 17, zone), dayAt(now, toFriday + 3, 0, zone)];
    }
    case 'rolling':
      return [now - HOUR, now + Math.max(1, o.rolling_h) * HOUR];
    case 'custom': {
      // Dates are whole days at the table; date-times without a zone are the table's wall clock.
      const from = o.from ? readTime(o.from, { zone }) : null;
      const to = o.to ? readTime(o.to, { zone }) : null;
      const a = from && (from.kind === 'instant' || from.kind === 'date') ? from.value : NaN;
      let b = to && (to.kind === 'instant' || to.kind === 'date') ? to.value : NaN;
      if (to?.kind === 'date') b = dayAt(b + 12 * HOUR, 1, 0, zone);
      if (Number.isFinite(a) && Number.isFinite(b) && b > a) return [a, b];
      return [dayAt(now, 0, 0, zone), dayAt(now, 7, 0, zone)];
    }
    case 'all':
      if (span && span[1] > span[0]) return span;
      return [dayAt(now, 0, 0, zone), dayAt(now, 7, 0, zone)];
    default:
      return [dayAt(now, 0, 0, zone), dayAt(now, 7, 0, zone)];
  }
}

/**
 * The play head as the controller and TV show it, at the table: "Sat 19:30" within a week, where
 * the weekday says which day, else "Sat 5 Dec, 19:30".
 */
export function eventTimeLabel(ms: number, zone = tableTimeZone(), short = false): string {
  if (!Number.isFinite(ms)) return '';
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short', ...(short ? {} : { day: 'numeric', month: 'short' }), hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const parts = f.formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return short ? `${get('weekday')} ${get('hour')}:${get('minute')}` : `${get('weekday')} ${get('day')} ${get('month')}, ${get('hour')}:${get('minute')}`;
}

/** Whether an item from `start` to `end` is on at some time in a range (with its lead and tail). */
export function inRange(start: number, end: number | null, range: [number, number], props: Partial<EventTimeProps> = {}): boolean {
  const o = { ...EVENT_TIME_DEFAULTS, ...props };
  const finish = end !== null && Number.isFinite(end) && end > start ? end : start + o.default_min * MIN;
  return finish + o.tail_min * MIN > range[0] && start - o.lead_min * MIN < range[1];
}

export { DAY as EVENT_DAY_MS };

/** What the controller's time strip draws (#829): items on per bin, by group, nights, and where items start. */
export interface EventBars {
  /** The period, ms. */
  from: number;
  to: number;
  /** Each bin's share of the period where it starts, and how many items are on in it, by group. */
  bins: { at: number; counts: Record<string, number> }[];
  /** Group colours (CSS), in legend order. */
  groups: { name: string; colour: string }[];
  /** Night, as [from, to] shares of the period. */
  nights: [number, number][];
  /** Where items start, as shares of the period, sorted: the controller's Next start. */
  starts: number[];
  /** The bin's length, minutes. */
  bin_min: number;
}

/**
 * The time strip's numbers for some items over a period: hourly bins within eight days, else
 * daily; night from the sun at `where` (or 22:00 to 06:00 without it).
 */
export function eventBars(
  items: readonly { start: number; end: number | null; group?: string }[],
  range: [number, number],
  options: { colours?: Record<string, string>; where?: { lat: number; lon: number }; zone?: string; props?: Partial<EventTimeProps>; sunAltitude?: (ms: number, lat: number, lon: number) => number } = {},
): EventBars {
  const o = { ...EVENT_TIME_DEFAULTS, ...options.props };
  const [from, to] = range;
  const span = Math.max(1, to - from);
  const bin = span <= 8 * DAY ? HOUR : DAY;
  const count = Math.min(400, Math.ceil(span / bin));
  const bins = Array.from({ length: count }, (_, i) => ({ at: (i * bin) / span, counts: {} as Record<string, number> }));
  const starts: number[] = [];
  const names = new Map<string, number>();
  for (const item of items) {
    const end = item.end !== null && Number.isFinite(item.end) && item.end > item.start ? item.end : item.start + o.default_min * MIN;
    if (end <= from || item.start >= to) continue;
    const group = item.group ?? '';
    names.set(group, (names.get(group) ?? 0) + 1);
    if (item.start >= from) starts.push((item.start - from) / span);
    // Long-running items would fill every bin: they count only where they start, or once.
    const longRunning = end - item.start > o.long_h * HOUR;
    const first = Math.max(0, Math.floor((Math.max(item.start, from) - from) / bin));
    const last = longRunning ? first : Math.min(count - 1, Math.floor((Math.min(end, to) - 1 - from) / bin));
    for (let i = first; i <= last; i++) bins[i]!.counts[group] = (bins[i]!.counts[group] ?? 0) + 1;
  }
  const nights: [number, number][] = [];
  const zone = options.zone ?? tableTimeZone();
  const dark = (ms: number) => {
    if (options.where && options.sunAltitude) return options.sunAltitude(ms, options.where.lat, options.where.lon) < -0.833;
    const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: 'numeric', hourCycle: 'h23' }).format(new Date(ms)));
    return h >= 22 || h < 6;
  };
  if (bin === HOUR) {
    // Every quarter hour, so the edges of night sit close to sunset and sunrise.
    let open: number | null = null;
    for (let t = from; t <= to; t += 15 * MIN) {
      const d = dark(t);
      if (d && open === null) open = (t - from) / span;
      if (!d && open !== null) {
        nights.push([open, (t - from) / span]);
        open = null;
      }
    }
    if (open !== null) nights.push([open, 1]);
  }
  return {
    from,
    to,
    bins,
    groups: [...names.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => ({ name, colour: options.colours?.[name] ?? '#8b93a7' })),
    nights,
    starts: [...new Set(starts.map((s) => Math.round(s * 1e4) / 1e4))].sort((a, b) => a - b),
    bin_min: bin / MIN,
  };
}

/** One thing on (or coming up) at the play head, as phones and the controller list it (#832). */
export interface WhatsOnItem {
  id: string;
  title: string;
  /** Its time at the table, such as "19:00–22:00", or "Fri 19:00 – Sun 17:00" across days. */
  when: string;
  place: string | null;
  group: string | null;
  /** CSS colour of its group, when known. */
  colour: string | null;
  free: boolean | null;
  link: string | null;
  /** `coming` up within its lead, or `on` (starting, on or winding down). */
  state: 'coming' | 'on';
  /** How far off the table it is, metres, when it is shown at the edge (#834). */
  away_m: number | null;
  start: number;
}

/** What is on at the play head (#832): for the phones' list and the TV's count. */
export interface WhatsOn {
  /** The play head, ms, and how the table says it ("Sat 20:00"). */
  at: number;
  label: string;
  /** How many are on now, and by group (legend order, then the rest). */
  total: number;
  groups: { name: string; colour: string | null; count: number }[];
  /** On now first (by start), then coming up; at most `max`. */
  items: WhatsOnItem[];
}

/** The stretches a visitor's phone can list on its own (#921), without moving the table. */
export const OWN_PERIODS = ['tonight', 'weekend', 'next7'] as const;
export type OwnPeriod = (typeof OWN_PERIODS)[number];

/**
 * Everything on in a stretch (#921), by start: a phone's own list ("Tonight") while the table
 * shows another time. Each is `on` once started, else `coming`; groups count them all.
 */
export function whatsOnIn(
  items: readonly { id: string; start: number; end: number | null; title: string; place?: string | null; group?: string | null; free?: boolean | null; link?: string | null; away_m?: number | null }[],
  range: [number, number],
  now: number,
  label: string,
  o: { props?: Partial<EventTimeProps>; zone?: string; colours?: Record<string, string>; order?: string[]; max?: number } = {},
): WhatsOn {
  const zone = o.zone ?? tableTimeZone();
  const colours = o.colours ?? {};
  const counts = new Map<string, number>();
  const seen = new Set<string>();
  const list: WhatsOnItem[] = [];
  for (const item of [...items].sort((a, b) => a.start - b.start)) {
    if (!inRange(item.start, item.end, range, o.props)) continue;
    const key = `${item.title}|${item.place ?? ''}|${item.start}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const group = item.group ?? null;
    counts.set(group ?? '', (counts.get(group ?? '') ?? 0) + 1);
    // A list over days says which day each is on ("Fri 4 Dec 19:00–21:00").
    const span = eventSpan(item.start, item.end, zone);
    const when = /[A-Za-z]/.test(span) ? span : `${new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(item.start))} ${span}`;
    list.push({ id: item.id, title: item.title, when, place: item.place ?? null, group, colour: group ? (colours[group] ?? null) : null, free: item.free ?? null, link: item.link ?? null, state: item.start <= now ? 'on' : 'coming', start: item.start, away_m: item.away_m ?? null });
  }
  const order = o.order ?? [];
  const names = [...counts.keys()].sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib) || (counts.get(b)! - counts.get(a)!);
  });
  return {
    at: range[0],
    label,
    total: list.length,
    groups: names.map((name) => ({ name: name || 'Other', colour: name ? (colours[name] ?? null) : null, count: counts.get(name)! })),
    items: list.slice(0, o.max ?? 80),
  };
}

/** The time of one item at the table, short: the same day "19:00–22:00", else with the days. */
export function eventSpan(start: number, end: number | null, zone = tableTimeZone()): string {
  const hm = (ms: number) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
  const day = (ms: number) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(ms));
  if (end === null || !Number.isFinite(end) || end <= start) return hm(start);
  return day(start) === day(end) || end - start < 6 * HOUR ? `${hm(start)}–${hm(end)}` : `${day(start)} ${hm(start)} – ${day(end)} ${hm(end)}`;
}

/**
 * What is on at `at` among `items` (#832): each item's phase from `eventStrength`, on before
 * coming up, the count by group. Colours come from `colours` by group name.
 */
export function whatsOn(
  items: readonly { id: string; start: number; end: number | null; title: string; place?: string | null; group?: string | null; free?: boolean | null; link?: string | null; away_m?: number | null }[],
  at: number,
  o: { props?: Partial<EventTimeProps>; zone?: string; colours?: Record<string, string>; order?: string[]; max?: number } = {},
): WhatsOn {
  const zone = o.zone ?? tableTimeZone();
  const colours = o.colours ?? {};
  const list: WhatsOnItem[] = [];
  const counts = new Map<string, number>();
  const seen = new Set<string>();
  for (const item of items) {
    const { phase } = eventStrength(item.start, item.end, at, o.props, 0);
    if (phase === 'off') continue;
    const state = phase === 'coming' ? 'coming' : 'on';
    const group = item.group ?? null;
    // The same thing twice (two dates of one item at one moment cannot both be on): once.
    const key = `${item.title}|${item.place ?? ''}|${item.start}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (state === 'on') counts.set(group ?? '', (counts.get(group ?? '') ?? 0) + 1);
    list.push({ id: item.id, title: item.title, when: eventSpan(item.start, item.end, zone), place: item.place ?? null, group, colour: group ? (colours[group] ?? null) : null, free: item.free ?? null, link: item.link ?? null, state, start: item.start, away_m: item.away_m ?? null });
  }
  list.sort((a, b) => (a.state === b.state ? a.start - b.start : a.state === 'on' ? -1 : 1));
  const order = o.order ?? [];
  const names = [...counts.keys()].sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib) || (counts.get(b)! - counts.get(a)!);
  });
  return {
    at,
    label: eventTimeLabel(at, zone, true),
    total: [...counts.values()].reduce((a, b) => a + b, 0),
    groups: names.map((name) => ({ name: name || 'Other', colour: name ? (colours[name] ?? null) : null, count: counts.get(name)! })),
    items: list.slice(0, o.max ?? 60),
  };
}
