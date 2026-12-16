import ical from "node-ical";
import { db } from "./db";
import { fetchCalendarText } from "./safeFetch";

export const TZ = "Europe/Ljubljana";

export type CalEvent = {
  id: string;
  cal: string; // calendar name, or "Mine" for own events
  color: string;
  title: string;
  start: string; // ISO instant, or YYYY-MM-DD for all-day
  end: string | null;
  allDay: boolean;
  location?: string;
  own?: { id: string; day: string; startTime: string | null; endTime: string | null };
};

export const OWN_COLOR = "#111114";
export const CAL_COLORS = ["#2433ff", "#ff4fa3", "#16a34a", "#f59e0b", "#7c3aed", "#0ea5e9"];

const serverTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function dayString(d: Date, tz?: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz || serverTz(),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

/** "2026-12-16" + "10:00" in Ljubljana -> UTC instant. */
export function zonedToUtc(day: string, time: string, tz = TZ): Date {
  const [y, m, d] = day.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    }).formatToParts(new Date(guess)).map((p) => [p.type, p.value]),
  );
  const asLocal = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return new Date(guess - (asLocal - guess));
}

type Tz = Date & { tz?: string; dateOnly?: boolean };

/** Parse one ICS text and return the instances that touch [from, to]. */
export function eventsFromIcs(text: string, cal: string, from: Date, to: Date, color = CAL_COLORS[0]): CalEvent[] {
  const data = ical.sync.parseICS(text);
  const out: CalEvent[] = [];
  for (const item of Object.values(data)) {
    if (!item || item.type !== "VEVENT") continue;
    if ((item as { recurrenceid?: unknown }).recurrenceid && !(item as { rrule?: unknown }).rrule) continue;
    let instances;
    try {
      instances = ical.expandRecurringEvent(item, { from, to, expandOngoing: true });
    } catch {
      continue;
    }
    for (const inst of instances) {
      const s = inst.start as Tz;
      const e = (inst.end as Tz | undefined) ?? null;
      const allDay = Boolean(inst.isFullDay);
      const title =
        typeof inst.summary === "string"
          ? inst.summary
          : ((inst.summary as { val?: string } | undefined)?.val ?? "(no title)");
      const loc = (inst.event as { location?: unknown }).location;
      out.push({
        id: `${cal}:${item.uid}:${s.toISOString()}`,
        cal,
        color,
        title,
        start: allDay ? dayString(s, s.tz) : s.toISOString(),
        end: e ? (allDay ? dayString(e, e.tz) : e.toISOString()) : null,
        allDay,
        location: typeof loc === "string" && loc ? loc : undefined,
      });
    }
  }
  return out;
}

// Calendar files are shared by all users who link the same URL; keep them 10 minutes.
const cache = new Map<string, { at: number; text: string }>();
async function cachedIcs(url: string) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < 10 * 60e3) return hit.text;
  const text = await fetchCalendarText(url);
  cache.set(url, { at: Date.now(), text });
  if (cache.size > 200) cache.delete(cache.keys().next().value!);
  return text;
}

export function ownEvent(r: { id: string; title: string; day: string; start_time: string | null; end_time: string | null; place: string | null }): CalEvent {
  const allDay = !r.start_time;
  return {
    id: `own:${r.id}`,
    cal: "Mine",
    color: OWN_COLOR,
    title: r.title,
    start: allDay ? r.day : zonedToUtc(r.day, r.start_time!).toISOString(),
    end: allDay ? null : r.end_time ? zonedToUtc(r.day, r.end_time).toISOString() : null,
    allDay,
    location: r.place || undefined,
    own: { id: r.id, day: r.day, startTime: r.start_time, endTime: r.end_time },
  };
}

/** All events of one user for the coming days: their linked calendars plus their own events. */
export async function loadUserEvents(userId: string, days = 14, fromDay?: string) {
  const sql = await db();
  const now = new Date();
  // From a given day (midnight in Ljubljana, minus a day for timezone slack), or from yesterday.
  const from = fromDay ? new Date(zonedToUtc(fromDay, "00:00").getTime() - 24 * 3600e3) : new Date(now.getTime() - 24 * 3600e3);
  const to = new Date((fromDay ? zonedToUtc(fromDay, "00:00").getTime() : now.getTime()) + days * 24 * 3600e3);
  const cals = await sql<{ id: string; name: string; url: string; color: string }[]>`
    select id, name, url, color from calendars where user_id = ${userId} order by created_at`;
  const own = await sql<{ id: string; title: string; day: string; start_time: string | null; end_time: string | null; place: string | null }[]>`
    select id, title, to_char(day, 'YYYY-MM-DD') as day, start_time, end_time, place from events
    where user_id = ${userId} and day between ${dayString(from, TZ)}::date and ${dayString(to, TZ)}::date`;
  const errors: string[] = [];
  const lists = await Promise.all(
    cals.map(async (c) => {
      try {
        return eventsFromIcs(await cachedIcs(c.url), c.name, from, to, c.color);
      } catch (err) {
        errors.push(`${c.name}: ${(err as Error).message}`);
        return [];
      }
    }),
  );
  const events = [...lists.flat(), ...own.map(ownEvent)].sort((a, b) => a.start.localeCompare(b.start));
  return { calendars: cals.map((c) => ({ name: c.name, color: c.color })), events, errors };
}
