/** Work days and hours of a month from calendar events of the type "work", and pay at an hourly rate. */
import { kindOf } from "./kinds";

const TZ = "Europe/Ljubljana";
const dayOf = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(iso));

export type WorkDay = { day: string; hours: number; planned: boolean };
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

/**
 * A timed work event counts its length on the day it starts; an all-day one counts as a day without hours.
 * Overlapping work events on one day are not double-counted beyond the time they cover.
 */
export function workMonth(events: Ev[], month: string, now: Date): WorkMonth {
  const byDay = new Map<string, { spans: [number, number][]; allDay: boolean }>();
  for (const e of events) {
    if (kindOf(e) !== "work") continue;
    const day = e.allDay ? e.start.slice(0, 10) : dayOf(e.start);
    if (!day.startsWith(month)) continue;
    const d = byDay.get(day) ?? { spans: [], allDay: false };
    if (e.allDay) d.allDay = true;
    else {
      const s = Date.parse(e.start);
      const end = e.end ? Date.parse(e.end) : s + 3600e3;
      if (end > s) d.spans.push([s, end]);
    }
    byDay.set(day, d);
  }
  let done = 0;
  let planned = 0;
  const days: WorkDay[] = [];
  for (const [day, d] of [...byDay].sort(([a], [b]) => a.localeCompare(b))) {
    // Merge overlaps, then split each span into before and after now.
    const spans = d.spans.sort((a, b) => a[0] - b[0]);
    const merged: [number, number][] = [];
    for (const sp of spans) {
      const last = merged[merged.length - 1];
      if (last && sp[0] <= last[1]) last[1] = Math.max(last[1], sp[1]);
      else merged.push([...sp]);
    }
    let h = 0;
    let future = 0;
    for (const [s, e] of merged) {
      h += (e - s) / 3600e3;
      future += Math.max(0, e - Math.max(s, now.getTime())) / 3600e3;
    }
    done += h - future;
    planned += future;
    days.push({ day, hours: round(h), planned: merged.length ? merged[0][0] > now.getTime() : day > dayOf(now.toISOString()) });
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
