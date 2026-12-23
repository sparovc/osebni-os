import { createHash, randomBytes } from "node:crypto";
import { TZ, zonedToUtc, type CalEvent } from "./calendars";
import { examKind } from "./study";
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

/** The version of the script that asks (X-Widget-Script), or null for scripts made before it was sent. */
export function scriptFromRequest(req: Request) {
  const v = Number(req.headers.get("x-widget-script"));
  return Number.isInteger(v) && v > 0 && v < 1000 ? v : null;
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

/** An exam, colloquium or hand-in from the Study tab, as the widget query reads it. */
export type WidgetExamRow = { label: string; kind: string; short: string | null; day: string; time: string | null; place: string | null };

const EXAM_WORD: Record<string, string> = { midterm: "Colloquium", exam: "Exam", handin: "Hand-in" };
const CLASSES = new Set(["lecture", "electure", "exercise"]);
const flat = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/**
 * Today's and tomorrow's exams from the Study tab go into the list of events, so Today doesn't
 * say "Nothing else planned" on an exam day. One that is also in a calendar (same day, a title that
 * names it) is listed once, from the calendar. A timed one stays for 3 hours after it starts,
 * since exams have no end time.
 */
export function withExams(events: WidgetEvent[], exams: WidgetExamRow[], now: Date, today: string, tomorrow: string, max = 10): WidgetEvent[] {
  const out = events.slice();
  for (const x of exams) {
    if (x.day !== today && x.day !== tomorrow) continue;
    const day = x.day === today ? "today" : "tomorrow";
    const m = /^(\d{1,2})[:.](\d{2})/.exec(x.time?.trim() ?? "");
    const start = m ? `${m[1].padStart(2, "0")}:${m[2]}` : null;
    const at = start ? zonedToUtc(x.day, start) : null;
    if (at && day === "today" && now.getTime() - at.getTime() > 3 * 3600e3) continue;
    const name = flat(x.label.replace(/^.*·\s*/, ""));
    const whole = flat(x.label);
    const dup = out.find((e) => {
      if (e.day !== day) return false;
      const t = flat(e.title);
      const named = t.length > 2 && (whole.includes(t) || t.includes(whole) || (name.length > 2 && t.includes(name)));
      // That course's lecture on the exam day isn't the exam; an entry at the exam's time, or one that isn't a class, is.
      return named && ((start !== null && e.start === start) || !CLASSES.has(e.kind));
    });
    if (dup) {
      // Marked, so the phone doesn't repeat it as "Exam · … today" next to the list.
      dup.kind = "exam";
      continue;
    }
    const word = examKind(x.label) ? "" : `${EXAM_WORD[x.kind] ?? "Exam"} · `;
    out.push({
      day,
      start,
      end: null,
      title: word + x.label,
      short: x.short || x.label.slice(0, 12),
      kind: "exam",
      place: x.place?.trim() || null,
      now: false,
      at: at ? at.toISOString() : null,
      until: null,
    });
  }
  const rank = (e: WidgetEvent) => (e.day === "today" ? 0 : 1);
  out.sort((a, b) => rank(a) - rank(b) || Number(Boolean(a.start)) - Number(Boolean(b.start)) || (a.start ?? "").localeCompare(b.start ?? ""));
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
  /** The newest script's version, so an older one can say a new one is ready. */
  script?: number;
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
  markets?: ReturnType<typeof pickMarkets>;
  music?: ReturnType<typeof pickMusic>;
  car?: ReturnType<typeof pickCar>;
};

/**
 * What else a widget can ask for with ?parts=…, so each widget loads only what it shows. Without the
 * parameter (scripts made before these existed) the answer is what it always was.
 */
export const WIDGET_PARTS = ["forecast", "wear", "money", "portfolio", "exams", "notes", "kitchen", "news", "fuel", "markets", "music", "car"] as const;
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

/** A price line thinned to at most n closes (the last one kept), for a widget's little chart. */
export function sparkPoints(points: [number, number][], n = 24): number[] {
  const v = points.map((p) => p[1]).filter((x) => Number.isFinite(x));
  if (v.length <= n) return v.map((x) => Number(x.toPrecision(6)));
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(v[Math.round((i * (v.length - 1)) / (n - 1))]);
  return out.map((x) => Number(x.toPrecision(6)));
}

/** The watchlist for the markets widget: name, price, the day's change and a little chart. */
export function pickMarkets(
  items: { name: string; quote: { price: number; currency: string; change: number; points: [number, number][] } | null }[],
  max = 8,
) {
  return items
    .filter((x) => x.quote && Number.isFinite(x.quote.price))
    .slice(0, max)
    .map((x) => {
      const q = x.quote!;
      return {
        name: x.name.length > 22 ? `${x.name.slice(0, 21)}…` : x.name,
        price: Number(q.price.toPrecision(7)),
        currency: q.currency,
        change: Math.round(q.change * 10000) / 10000,
        points: sparkPoints(q.points),
      };
    });
}

type TrackIn = { artist: string; name: string; album: string; cover: string | null; nowPlaying: boolean; at: string | null };

/** What the music widget shows: what's on (or was last), plays, top artists, the next album and records under target. */
export function pickMusic(o: {
  track: TrackIn | null;
  today: number | null;
  week: number | null;
  artists: { name: string; plays: number }[];
  next: { artist: string; title: string; cover: string | null } | null;
  under: { artist: string; title: string; lowest: number | null }[];
}) {
  if (!o.track && !o.next && !o.under.length) return null;
  const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
  return {
    track: o.track
      ? { artist: cut(o.track.artist, 40), name: cut(o.track.name, 60), album: cut(o.track.album, 40), cover: o.track.cover, now: o.track.nowPlaying, at: o.track.at }
      : null,
    today: o.today,
    week: o.week,
    artists: o.artists.slice(0, 5).map((a) => ({ name: cut(a.name, 30), plays: a.plays })),
    next: o.next ? { artist: cut(o.next.artist, 40), title: cut(o.next.title, 50), cover: o.next.cover } : null,
    vinyl: o.under
      .filter((v) => v.lowest != null)
      .slice(0, 3)
      .map((v) => ({ artist: cut(v.artist, 30), title: cut(v.title, 40), price: v.lowest! })),
  };
}

/**
 * The car widget: the car the user owns, with its next services (the latest entry of each kind that says
 * when it is due again, soonest first), and the cars they are watching, with their ads.
 */
export function pickCar(
  cars: { id: string; name: string; owned: boolean; km_now: number | null; target_price: number | string | null }[],
  service: { car_id: string; day: string; what: string; next_day: string | null; next_km: number | null }[],
  ads: { car_id: string | null; price: number | string | null }[],
  today: string,
) {
  const own = cars.find((c) => c.owned) ?? null;
  const days = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400e3);
  let mine = null;
  if (own) {
    const rows = service.filter((s) => s.car_id === own.id).sort((a, b) => b.day.localeCompare(a.day));
    const seen = new Set<string>();
    const due: { what: string; day: string | null; km: number | null; inDays: number | null; kmLeft: number | null; late: boolean }[] = [];
    for (const s of rows) {
      const k = s.what.trim().toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      if (s.next_day == null && s.next_km == null) continue;
      const inDays = s.next_day ? days(today, s.next_day) : null;
      const kmLeft = s.next_km != null && own.km_now != null ? s.next_km - own.km_now : null;
      due.push({
        what: s.what.length > 40 ? `${s.what.slice(0, 39)}…` : s.what,
        day: s.next_day,
        km: s.next_km,
        inDays,
        kmLeft,
        late: (inDays != null && inDays < 0) || (kmLeft != null && kmLeft < 0),
      });
    }
    // Soonest first: by days, or by km left at about 40 km a day when only the km is known.
    const when = (x: (typeof due)[number]) => Math.min(x.inDays ?? 1e9, x.kmLeft != null ? x.kmLeft / 40 : 1e9);
    due.sort((a, b) => when(a) - when(b));
    const last = rows[0] ? { what: rows[0].what.length > 40 ? `${rows[0].what.slice(0, 39)}…` : rows[0].what, day: rows[0].day } : null;
    mine = { name: own.name, km: own.km_now, due: due.slice(0, 4), last };
  }
  const watch = cars
    .filter((c) => !c.owned)
    .map((c) => {
      const prices = ads.filter((a) => a.car_id === c.id && a.price != null).map((a) => Number(a.price));
      const target = c.target_price == null ? null : Number(c.target_price);
      return { name: c.name, ads: prices.length, min: prices.length ? Math.min(...prices) : null, target };
    })
    .slice(0, 5);
  if (!mine && !watch.length) return null;
  return { own: mine, watch };
}
