/** Work days and hours of a month from calendar events of the type "work", and pay at an hourly rate. */
import { kindOf } from "./kinds";

const TZ = "Europe/Ljubljana";
const dayOf = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(iso));

export type WorkDay = { day: string; hours: number; planned: boolean; changed?: boolean };
export type WorkMonth = {
  month: string; // YYYY-MM
  days: WorkDay[]; // only days with work, in order
  totalDays: number;
  totalHours: number;
  doneHours: number; // already worked (ended before now)
  plannedHours: number; // still to come this month
};

type Ev = { start: string; end: string | null; allDay: boolean; kind?: Parameters<typeof kindOf>[0]["kind"] };

const round = (v: number) => Math.round(v * 100) / 100;

export function daysInMonth(month: string) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export const DEFAULT_DAY_HOURS = 8;

/**
 * Every day with a "work" event counts as one work day of `dayHours` (8 by default), whatever the events'
 * length; `overrides` changes single days (YYYY-MM-DD → hours; 0 = not at work, and a day without an
 * event can be added). A day is planned until its first work event starts (or, without one, until it comes).
 */
export function workMonth(
  events: Ev[],
  month: string,
  now: Date,
  opts: { dayHours?: number | null; overrides?: Record<string, number> } = {},
): WorkMonth {
  const per = opts.dayHours && opts.dayHours > 0 ? opts.dayHours : DEFAULT_DAY_HOURS;
  const today = dayOf(now.toISOString());
  const starts = new Map<string, number>(); // day → earliest start (ms), NaN for all-day only
  for (const e of events) {
    if (kindOf(e) !== "work") continue;
    const day = e.allDay ? e.start.slice(0, 10) : dayOf(e.start);
    if (!day.startsWith(month)) continue;
    const s = e.allDay ? NaN : Date.parse(e.start);
    const prev = starts.get(day);
    starts.set(day, prev === undefined || Number.isNaN(prev) ? s : Number.isNaN(s) ? prev : Math.min(prev, s));
  }
  const all = new Set([...starts.keys(), ...Object.keys(opts.overrides ?? {}).filter((d) => d.startsWith(month))]);
  let done = 0;
  let planned = 0;
  const days: WorkDay[] = [];
  for (const day of [...all].sort()) {
    const o = opts.overrides?.[day];
    const hours = o ?? per;
    if (!(hours > 0)) continue;
    const s = starts.get(day);
    const isPlanned = day > today || (day === today && s !== undefined && !Number.isNaN(s) && s > now.getTime());
    if (isPlanned) planned += hours;
    else done += hours;
    days.push({ day, hours: round(hours), planned: isPlanned, ...(o !== undefined ? { changed: true } : {}) });
  }
  return {
    month,
    days,
    totalDays: days.length,
    totalHours: round(done + planned),
    doneHours: round(done),
    plannedHours: round(planned),
  };
}
