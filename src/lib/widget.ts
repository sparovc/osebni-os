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
  // Only when asked for with ?parts=…
  forecast?: WidgetForecast | null;
  /** What to wear today, from the user's wardrobe: "Puffer jacket, hoodie and beanie". */
  wear?: string | null;
  money?: {
    spent: number;
    daysLeft: number;
    top: ReturnType<typeof topCategories>;
    recent: ReturnType<typeof recentMoves>;
    /** Money on the accounts now, when the plan says or it can be worked out. */
    balance: number | null;
  } | null;
  portfolio?: { value: number; dayEur: number; dayPct: number | null; plPct: number | null } | null;
  exams?: { title: string; inDays: number; date: string; time: string | null; place: string | null }[];
  notes?: { text: string; pinned: boolean }[];
  kitchen?: ReturnType<typeof pickKitchen> | null;
  news?: { title: string; source: string; level: number }[];
  fuel?: {
    /** Typical price today, €/l. */
    petrol: number | null;
    diesel: number | null;
    /** The cheapest station near home for each. */
    near: { kind: "petrol" | "diesel"; name: string; price: number; km: number }[];
  } | null;
};

/**
 * What else a widget can ask for with ?parts=…, so each widget loads only what it shows. Without the
 * parameter (scripts made before these existed) the answer is what it always was.
 */
export const WIDGET_PARTS = ["forecast", "wear", "money", "portfolio", "exams", "notes", "kitchen", "news", "fuel"] as const;
export type WidgetPart = (typeof WIDGET_PARTS)[number];

export function parseParts(q: string | null): Set<WidgetPart> {
  const ok = new Set<string>(WIDGET_PARTS);
  return new Set((q ?? "").split(",").map((s) => s.trim().toLowerCase()).filter((s): s is WidgetPart => ok.has(s)));
}

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const weekday = (day: string) => WD[new Date(`${day}T12:00:00Z`).getUTCDay()];

export type WidgetForecast = {
  /** The next hours, one an hour: "14" (local hour), symbol, °C, mm of rain. */
  hours: { hour: string; symbol: string; temp: number | null; rain: number | null }[];
  /** The next days from tomorrow: "Wed", symbol, low, high, chance of rain. */
  days: { day: string; symbol: string; low: number | null; high: number | null; rainPct: number | null }[];
};

type HourIn = { time: string; temp: number | null; icon: string; rain: number | null };
type DayIn = { date: string; min: number | null; max: number | null; icon: string; rainChance?: number | null };

/** The forecast a widget shows: up to 12 hours from now and up to 6 days after today. */
export function pickForecast(hours: HourIn[], days: DayIn[], now: Date, today: string): WidgetForecast {
  const hourOf = (iso: string) =>
    new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", hourCycle: "h23" }).format(new Date(iso));
  const seen = new Set<string>();
  const h = hours
    .filter((x) => Date.parse(x.time) > now.getTime() - 30 * 60e3)
    .filter((x) => {
      const k = hourOf(x.time);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, 12)
    .map((x) => ({ hour: hourOf(x.time), symbol: sfSymbol(x.icon), temp: x.temp, rain: x.rain }));
  const d = days
    .filter((x) => x.date > today)
    .slice(0, 6)
    .map((x) => ({ day: weekday(x.date), symbol: sfSymbol(x.icon), low: x.min, high: x.max, rainPct: x.rainChance ?? null }));
  return { hours: h, days: d };
}

/** A note for the widget: spaces tidied, at most 240 characters. */
export function widgetNote(text: string) {
  const t = text.replace(/[ \t]+/g, " ").replace(/\n{2,}/g, "\n").trim();
  return t.length > 240 ? `${t.slice(0, 238).replace(/\s+\S*$/, "")}…` : t;
}

/** The shopping list (what's not ticked off yet, oldest first) and today's planned meals. */
export function pickKitchen(items: { text: string; done: boolean }[], meals: { slot: string; title: string }[], max = 12) {
  const open = items.filter((i) => !i.done);
  return {
    open: open.length,
    list: open.slice(0, max).map((i) => (i.text.length > 40 ? `${i.text.slice(0, 39)}…` : i.text)),
    meals: meals.map((m) => ({ slot: m.slot, title: m.title })),
  };
}

/** The month's latest income and spending (not moves between accounts), newest first, for the money widget. */
export function recentMoves(list: { day: string; amount: number; category: string; note: string; kind?: string }[], max = 8) {
  return list
    .filter((x) => x.kind !== "transfer")
    .slice(0, max)
    .map((x) => {
      const what = (x.note || x.category || "").trim();
      return {
        day: `${weekday(x.day)} ${Number(x.day.slice(8, 10))}`,
        what: what.length > 32 ? `${what.slice(0, 31)}…` : what || "–",
        amount: Math.round(x.amount * 100) / 100,
        income: x.kind === "income",
      };
    });
}

/** The month's biggest spending categories, with their limits, for the money widget. */
export function topCategories(cats: { name: string; spent: number; limit: number | null }[], max = 6) {
  return [...cats]
    .filter((c) => c.spent > 0 || (c.limit ?? 0) > 0)
    .sort((a, b) => b.spent - a.spent)
    .slice(0, max)
    .map((c) => ({ name: c.name, spent: Math.round(c.spent * 100) / 100, limit: c.limit }));
}
