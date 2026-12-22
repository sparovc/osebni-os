import { createHash, randomBytes } from "node:crypto";
import { TZ, type CalEvent } from "./calendars";
import { cleanTitle, courseOf, shortTitle } from "./titles";

/**
 * Home-screen widgets for iPhone. A web app can't have widgets of its own on iOS, so the free Scriptable
 * app draws them from /api/widget, which answers to a personal key (Settings → Widgets) instead of the
 * session cookie. Only a hash of the key is stored; the key itself is shown once.
 */

export const WIDGET_KEY_RE = /^oosw_[A-Za-z0-9_-]{32}$/;

/** A new key: "oosw_" and 24 random bytes, URL-safe. */
export function newWidgetKey() {
  return `oosw_${randomBytes(24).toString("base64url")}`;
}

export function widgetKeyHash(key: string) {
  return createHash("sha256").update(key).digest("hex");
}

/** The key from "Authorization: Bearer oosw_…", or null. Never from the URL, so it stays out of logs. */
export function keyFromRequest(req: Request) {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "");
  return m && WIDGET_KEY_RE.test(m[1]) ? m[1] : null;
}

/** An SF Symbol (drawn by iOS in the widget) for an ARSO icon name such as "partCloudy_lightRA_day". */
export function sfSymbol(icon: string) {
  const night = /_night$/.test(icon);
  const has = (re: RegExp) => icon.split("_").some((p) => re.test(p));
  if (has(/TS/)) return "cloud.bolt.rain.fill";
  if (has(/GR$/)) return "cloud.hail.fill";
  if (has(/RASN$|FZRA$|FZDZ$/)) return "cloud.sleet.fill";
  if (has(/SN$/)) return "cloud.snow.fill";
  if (has(/^heavy(SH)?RA$/)) return "cloud.heavyrain.fill";
  if (has(/RA$/)) return night ? "cloud.moon.rain.fill" : "cloud.sun.rain.fill";
  if (has(/DZ$/)) return "cloud.drizzle.fill";
  if (has(/^(light|mod|heavy)?FG$/)) return "cloud.fog.fill";
  if (has(/^clear$/)) return night ? "moon.stars.fill" : "sun.max.fill";
  if (has(/^(mostClear|slightCloudy|partCloudy)$/)) return night ? "cloud.moon.fill" : "cloud.sun.fill";
  return "cloud.fill";
}

export type WidgetEvent = {
  /** "today" or "tomorrow". */
  day: "today" | "tomorrow";
  start: string | null; // "08:00", null when all day
  end: string | null;
  title: string; // the course name without its form, or the title
  short: string; // course initials ("TO") for the lock screen
  kind: string;
  place: string | null;
  /** Going on right now. */
  now: boolean;
  /** Start and end as ISO instants: "in 25 min" on the phone, and when to refresh. */
  at: string | null;
  until: string | null;
};

const hm = (d: Date) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
const localDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);

/**
 * What the widget lists: today's events that haven't ended (all-day ones first), then tomorrow's,
 * at most `max`.
 */
export function pickEvents(events: CalEvent[], now: Date, today: string, tomorrow: string, max = 6): WidgetEvent[] {
  const out: WidgetEvent[] = [];
  for (const day of [today, tomorrow] as const) {
    const of = events.filter((e) =>
      e.allDay ? (e.start <= day && day < (e.end ?? e.start)) || e.start === day : localDay(new Date(e.start)) === day,
    );
    const left = of.filter((e) => day !== today || e.allDay || new Date(e.end ?? e.start).getTime() > now.getTime());
    left.sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start));
    for (const e of left) {
      const s = e.allDay ? null : new Date(e.start);
      const en = e.allDay || !e.end ? null : new Date(e.end);
      out.push({
        day: day === today ? "today" : "tomorrow",
        start: s ? hm(s) : null,
        end: en ? hm(en) : null,
        title: courseOf(e.title, e.kind)?.name ?? cleanTitle(e.title),
        short: shortTitle(e.title, e.kind),
        kind: e.kind ?? "other",
        place: e.location?.trim() || null,
        now: Boolean(s && s.getTime() <= now.getTime() && (en ? en.getTime() > now.getTime() : false)),
        at: s ? s.toISOString() : null,
        until: en ? en.toISOString() : null,
      });
    }
  }
  return out.slice(0, max);
}

export type WidgetTask = { title: string; due: "overdue" | "today" | null };

/** Open tasks for the widget: overdue first, then due today, then the rest without a date. */
export function pickTasks(rows: { title: string; day: string | null }[], today: string, max = 5) {
  const rank = (d: string | null) => (d === null ? 2 : d < today ? 0 : d === today ? 1 : 3);
  const open = rows.filter((r) => rank(r.day) < 3).sort((a, b) => rank(a.day) - rank(b.day));
  const list: WidgetTask[] = open.slice(0, max).map((r) => ({
    title: r.title.length > 60 ? `${r.title.slice(0, 58).replace(/[\s-]+[^\s-]*$/, "")}…` : r.title,
    due: r.day === null ? null : r.day < today ? "overdue" : "today",
  }));
  const overdue = open.filter((r) => rank(r.day) === 0).length;
  const dueToday = open.filter((r) => rank(r.day) === 1).length;
  return { due: overdue + dueToday, overdue, open: open.length, list };
}

export type WidgetData = {
  v: 1;
  at: string;
  /** "Tue 22 Dec". */
  date: string;
  name: string;
  events: WidgetEvent[];
  tasks: ReturnType<typeof pickTasks>;
  weather: {
    place: string;
    temp: number | null;
    feels: number | null;
    text: string;
    symbol: string;
    low: number | null;
    high: number | null;
    rainPct: number | null;
  } | null;
  budget: { left: number; limit: number; perDay: number | null } | null;
  exam: { title: string; inDays: number } | null;
};
