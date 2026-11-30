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
export function eventStrength(start: number, end: number | null, at: number, props: Partial<EventTimeProps> = {}, pace = 1000): { alpha: number; fresh: number; phase: EventPhase } {
  const o = { ...EVENT_TIME_DEFAULTS, ...props };
  const finish = end !== null && Number.isFinite(end) && end > start ? end : start + o.default_min * MIN;
  const level = finish - start > o.long_h * HOUR ? Math.min(1, Math.max(0, o.long_level)) : 1;
  const lead = Math.max(0, o.lead_min) * MIN;
  const tail = Math.max(0, o.tail_min) * MIN;
  if (at < start - lead || at >= finish + tail) return { alpha: 0, fresh: 0, phase: 'off' };
  if (at < start) {
    // Coming up: faint, brightening towards its start.
    const k = lead > 0 ? 1 - (start - at) / lead : 1;
    return { alpha: level * (0.2 + 0.3 * k), fresh: 0, phase: 'coming' };
  }
  if (at < finish) {
    const moment = Math.max(1, o.start_s * Math.abs(pace));
    const fresh = Math.max(0, 1 - (at - start) / moment);
    return { alpha: level, fresh, phase: fresh > 0 ? 'starting' : 'on' };
  }
  const k = tail > 0 ? 1 - (at - finish) / tail : 0;
  return { alpha: level * 0.8 * k, fresh: 0, phase: 'winding' };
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
