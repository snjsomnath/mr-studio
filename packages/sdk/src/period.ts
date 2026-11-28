// Periods (#678): a year, a month, a day or an hour, as a control a visitor steps through. A period
// is a short ISO text that sorts as it reads: `2024`, `2024-03`, `2024-03-15`, `2024-03-15T14`.
// The host keeps it like any other control value; layers and panels read it from params.

/** How long one step of a period control is. */
export type PeriodUnit = 'year' | 'month' | 'day' | 'hour';

const FORMS: Record<PeriodUnit, RegExp> = {
  year: /^(\d{4})$/,
  month: /^(\d{4})-(\d{2})$/,
  day: /^(\d{4})-(\d{2})-(\d{2})$/,
  hour: /^(\d{4})-(\d{2})-(\d{2})T(\d{2})$/,
};

/** How each unit is written, for messages. */
export const PERIOD_FORMS: Record<PeriodUnit, string> = { year: 'YYYY', month: 'YYYY-MM', day: 'YYYY-MM-DD', hour: 'YYYY-MM-DDTHH' };

/** The moment a period starts, in UTC, or null when the text is not a period of that unit. */
function start(value: unknown, unit: PeriodUnit): Date | null {
  if (typeof value !== 'string') return null;
  const m = FORMS[unit]?.exec(value);
  if (!m) return null;
  const [year, month, day, hour] = [Number(m[1]), Number(m[2] ?? 1), Number(m[3] ?? 1), Number(m[4] ?? 0)];
  const date = new Date(Date.UTC(year, month - 1, day, hour));
  // 2024-02-30 rolls over into March: not a real day.
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day || date.getUTCHours() !== hour) return null;
  return date;
}

function write(date: Date, unit: PeriodUnit): string {
  const iso = date.toISOString();
  return unit === 'year' ? iso.slice(0, 4) : unit === 'month' ? iso.slice(0, 7) : unit === 'day' ? iso.slice(0, 10) : `${iso.slice(0, 10)}T${iso.slice(11, 13)}`;
}

/** Whether a text is a period of this unit: a real year, month, day or hour. */
export function isPeriod(value: unknown, unit: PeriodUnit): value is string {
  return start(value, unit) !== null;
}

/** The period `by` steps after (or, negative, before) this one. */
export function stepPeriod(value: string, unit: PeriodUnit, by: number): string {
  const date = start(value, unit);
  if (!date) return value;
  if (unit === 'year') date.setUTCFullYear(date.getUTCFullYear() + by);
  else if (unit === 'month') date.setUTCMonth(date.getUTCMonth() + by);
  else if (unit === 'day') date.setUTCDate(date.getUTCDate() + by);
  else date.setUTCHours(date.getUTCHours() + by);
  return write(date, unit);
}

/** The period kept between `min` and `max` (either may be left out). Periods sort as text. */
export function clampPeriod(value: string, min?: string, max?: string): string {
  if (min !== undefined && value < min) return min;
  if (max !== undefined && value > max) return max;
  return value;
}

/** How many steps from `from` to `to`, for a timeline's length. */
export function periodSteps(from: string, to: string, unit: PeriodUnit): number {
  const a = start(from, unit);
  const b = start(to, unit);
  if (!a || !b) return 0;
  if (unit === 'year') return b.getUTCFullYear() - a.getUTCFullYear();
  if (unit === 'month') return (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();
  return Math.round((b.getTime() - a.getTime()) / (unit === 'day' ? 86_400_000 : 3_600_000));
}

/** A period as a visitor reads it, in their language: "2024", "March 2024", "15 March 2024", "15 March, 14:00". */
export function periodLabel(value: string, unit: PeriodUnit, locale = 'en-GB'): string {
  const date = start(value, unit);
  if (!date) return value;
  const options: Intl.DateTimeFormatOptions =
    unit === 'year'
      ? { year: 'numeric' }
      : unit === 'month'
        ? { year: 'numeric', month: 'long' }
        : unit === 'day'
          ? { year: 'numeric', month: 'long', day: 'numeric' }
          : { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(date);
}
