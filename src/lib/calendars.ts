import ical from "node-ical";
import { cleanTitle } from "./titles";
import { db } from "./db";
import { fetchCalendarText } from "./safeFetch";
import { KINDS, type Kind } from "./kinds";

export { KINDS, type Kind };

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
  kind?: Kind;
  own?: { id: string; day: string; startTime: string | null; endTime: string | null };
};


const EXERCISE_RE = /\b(vaj[ae]?|vajah|seminar(?:i|ja|ju|ji|u|s)?|laboratorij\w*|exercises?|tutorials?|lab)\b|^V\b|\(V\)|\bV\s*[-–:]/i;

/** Guesses lecture / e-lecture / exercise from the title, description, category or place of a timetable event. */
export function detectKind(...texts: (string | undefined)[]): Kind | undefined {
  const t = texts.filter(Boolean).join(" ");
  // Online lectures: "ONLINE" in the title, or held in the e-classroom / Teams / Zoom.
  // FOV timetable marks e-lectures with "(e-P-)".
  if (/\be-P\b/i.test(t) && !EXERCISE_RE.test(t.replace(/\be-P\b/gi, ""))) return "electure";
  const online = /\b(online|on-line|e-?predavanj\w*|e-?lecture|e-?učilnic\w*|e-?ucilnic\w*|ms teams|teams|zoom|webex)\b/i.test(t);
  if (online && /\b(predavanj\w*|lecture)\b|^P\b|\(P\)|\bP\s*[-–:]|\be-?predavanj/i.test(t)) return "electure";
  // A timetable slot in the school's e-classroom that isn't marked as exercises is an e-lecture too.
  if (/\be-?(učilnic|ucilnic|predavanj)\w*/i.test(t) && !EXERCISE_RE.test(t)) return "electure";
  if (/\b(predavanj\w*|lecture)\b|^P\b|\(P\)|\bP\s*[-–:]/i.test(t)) return "lecture";
  if (EXERCISE_RE.test(t)) return "exercise";
  return undefined;
}

/** Shifts from a work calendar: by title only ("Delo", "Služba", "Shift", "Izmena"). */
export const WORK_RE = /^(delo|služba|sluzba|šiht|siht|izmena|work|shift)\b|(^|\s)(študentsko|studentsko) delo\b/i;

export const OWN_COLOR = "#111114";
export const CAL_COLORS = ["#2433ff", "#f2600c", "#16a34a", "#f59e0b", "#7c3aed", "#0ea5e9"];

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

/** Wall-clock "YYYY-MM-DD" + "HH:MM" of a Date in a time zone. */
function wallClock(d: Date, tz: string): [string, string] {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(d).map((x) => [x.type, x.value]),
  );
  return [`${p.year}-${p.month}-${p.day}`, `${p.hour}:${p.minute}`];
}

const validTz = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

/** The calendar's default zone (X-WR-TIMEZONE), else Ljubljana. */
export function calendarZone(text: string): string {
  const m = /^X-WR-TIMEZONE[^:]*:(.+)$/im.exec(text);
  const tz = m?.[1].trim();
  return tz && validTz(tz) ? tz : TZ;
}

/**
 * node-ical reads "floating" times (no TZID, no Z) in the server's zone, which is UTC on
 * Vercel, so 08:00 became 09:00 in Ljubljana. Read them in the calendar's own zone instead.
 */
function fixFloating(d: Tz, zone: string, localTimes = false): Date {
  if (d.dateOnly) return d;
  if (d.tz && !localTimes) return d;
  // "localTimes": the feed's clock times are right but its zone label isn't (e.g. local times marked …Z),
  // so keep the clock time it shows and read it in the calendar's zone.
  const shownIn = !d.tz ? serverTz() : d.tz === "Z" || !validTz(d.tz) ? "UTC" : d.tz;
  const [day, time] = wallClock(d, shownIn);
  return new Date(zonedToUtc(day, time, zone).getTime() + d.getSeconds() * 1000 + d.getMilliseconds());
}

/** Parse one ICS text and return the instances that touch [from, to]. */
export function eventsFromIcs(text: string, cal: string, from: Date, to: Date, color = CAL_COLORS[0], localTimes = false): CalEvent[] {
  const data = ical.sync.parseICS(text);
  const zone = calendarZone(text);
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
      const allDay = Boolean(inst.isFullDay);
      const s = (allDay ? inst.start : fixFloating(inst.start as Tz, zone, localTimes)) as Tz;
      const e = ((allDay || !inst.end ? inst.end : fixFloating(inst.end as Tz, zone, localTimes)) as Tz | undefined) ?? null;
      const title =
        typeof inst.summary === "string"
          ? inst.summary
          : ((inst.summary as { val?: string } | undefined)?.val ?? "(no title)");
      const ev = inst.event as { location?: unknown; description?: unknown; categories?: unknown };
      const loc = ev.location;
      const str = (v: unknown) => (typeof v === "string" ? v : (v as { val?: string } | undefined)?.val);
      const cats = Array.isArray(ev.categories) ? ev.categories.join(" ") : str(ev.categories);
      out.push({
        id: `${cal}:${item.uid}:${s.toISOString()}`,
        cal,
        color,
        title: cleanTitle(title),
        start: allDay ? dayString(s, s.tz) : s.toISOString(),
        end: e ? (allDay ? dayString(e, e.tz) : e.toISOString()) : null,
        allDay,
        location: typeof loc === "string" && loc ? loc : undefined,
        kind: detectKind(title, str(ev.description), cats, typeof loc === "string" ? loc : str(loc)) ?? (WORK_RE.test(title) ? "work" : undefined),
      });
    }
  }
  return out;
}

// Calendar files are shared by all users who link the same URL; keep them 10 minutes.
const cache = new Map<string, { at: number; text: string }>();
export async function cachedIcs(url: string) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < 10 * 60e3) return hit.text;
  const text = await fetchCalendarText(url);
  cache.set(url, { at: Date.now(), text });
  if (cache.size > 200) cache.delete(cache.keys().next().value!);
  return text;
}

/** Text of a linked calendar: an uploaded file is stored as is, a link is read (and cached). */
export function calendarText(c: { url: string; ics?: string | null }) {
  return c.ics != null ? Promise.resolve(c.ics) : cachedIcs(c.url);
}

/** What a user chose not to see: one occurrence, a whole series (same title in one calendar), or any title containing a word. */
export type HideRule = { id: string; type: "one" | "series" | "match"; value: string; label: string };
export const seriesKey = (e: { cal: string; title: string }) => `${e.cal}\u0001${e.title}`;
export function isHidden(e: CalEvent, rules: HideRule[]) {
  if (e.own) return false;
  const t = e.title.toLowerCase();
  // Series hidden before titles were cleaned still carry "UNI-redni" in their key.
  const key = seriesKey(e);
  const series = (v: string) => {
    if (v === key) return true;
    const [cal, ...rest] = v.split("\u0001");
    return seriesKey({ cal, title: cleanTitle(rest.join("\u0001")) }) === key;
  };
  return rules.some((r) => (r.type === "one" ? r.value === e.id : r.type === "series" ? series(r.value) : t.includes(r.value.toLowerCase())));
}

export function ownEvent(r: { id: string; title: string; day: string; start_time: string | null; end_time: string | null; place: string | null; kind?: string | null }): CalEvent {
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
    kind: KINDS.includes(r.kind as Kind) ? (r.kind as Kind) : "personal",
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
  // Deadline calendars (e.g. Moodle) show up as tasks instead, see syncDeadlines.
  const cals = await sql<{ id: string; name: string; url: string; ics: string | null; color: string; local_times: boolean }[]>`
    select id, name, url, ics, color, local_times from calendars where user_id = ${userId} and kind = 'events' order by created_at`;
  const rules = await sql<HideRule[]>`select id, type, value, label from hidden_events where user_id = ${userId} order by created_at`;
  const own = await sql<{ id: string; title: string; day: string; start_time: string | null; end_time: string | null; place: string | null; kind: string | null }[]>`
    select id, title, to_char(day, 'YYYY-MM-DD') as day, start_time, end_time, place, kind from events
    where user_id = ${userId} and day between ${dayString(from, TZ)}::date and ${dayString(to, TZ)}::date`;
  const errors: string[] = [];
  const lists = await Promise.all(
    cals.map(async (c) => {
      try {
        return eventsFromIcs(await calendarText(c), c.name, from, to, c.color, c.local_times);
      } catch (err) {
        errors.push(`${c.name}: ${(err as Error).message}`);
        return [];
      }
    }),
  );
  const all = [...lists.flat(), ...own.map(ownEvent)];
  const events = all.filter((e) => !isHidden(e, rules)).sort((a, b) => a.start.localeCompare(b.start));
  return { calendars: cals.map((c) => ({ name: c.name, color: c.color })), events, errors, hidden: rules, hiddenCount: all.length - events.length };
}

/** Moodle titles end in "is due" and similar; the task list doesn't need that. */
export function deadlineTitle(t: string) {
  return t.replace(/\s*(?:is due|je zapadl[aoi]?|zapade|rok za oddajo|opens|closes)\.?\s*$/i, "").trim() || t;
}

/** Links of a Moodle calendar export (Arnes učilnice and others) hold deadlines. */
export function looksLikeDeadlines(url: string) {
  return /\/calendar\/export_execute\.php/i.test(url);
}

/** A Moodle calendar file names itself in PRODID ("-//Moodle Pty Ltd//NONSGML Moodle Version ..."). */
export function looksLikeMoodleFile(text: string) {
  return /^PRODID:.*moodle/im.test(text.slice(0, 2000));
}

const lastSync = new Map<string, number>();

/**
 * Copies upcoming items of the user's deadline calendars into their tasks, at most every 5 minutes.
 * Title, date and time follow the calendar; "done" stays the user's. Items that vanish from the feed are
 * removed unless already done.
 */
export async function syncDeadlines(userId: string, force = false) {
  if (!force && Date.now() - (lastSync.get(userId) ?? 0) < 5 * 60e3) return;
  lastSync.set(userId, Date.now());
  const sql = await db();
  const cals = await sql<{ id: string; name: string; url: string; ics: string | null; local_times: boolean }[]>`
    select id, name, url, ics, local_times from calendars where user_id = ${userId} and kind = 'tasks'`;
  for (const c of cals) {
    let items: CalEvent[];
    try {
      items = eventsFromIcs(await calendarText(c), c.name, new Date(Date.now() - 14 * 864e5), new Date(Date.now() + 180 * 864e5), undefined, c.local_times);
    } catch {
      continue; // keep what we have when the feed is down
    }
    const rows = items.slice(0, 300).map((e) => ({
      user_id: userId,
      title: deadlineTitle(e.title).slice(0, 200),
      day: e.allDay ? e.start : dayString(new Date(e.start), TZ),
      time: e.allDay ? null : new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(e.start)),
      source: `${c.id}:${e.id}`.slice(0, 500),
    }));
    if (rows.length) {
      await sql`
        insert into tasks ${sql(rows)}
        on conflict (user_id, source) where source is not null
        do update set title = excluded.title, day = excluded.day, time = excluded.time`;
    }
    const keep = rows.map((r) => r.source);
    await sql`
      delete from tasks where user_id = ${userId} and not done and source like ${c.id + ":%"}
        and (day is null or day >= (now() - interval '14 days')::date)
        and not (source = any(${keep}::text[]))`;
  }
}
