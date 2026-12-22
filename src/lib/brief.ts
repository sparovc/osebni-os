import { daysUntil, examLabel } from "./study";
import { db } from "./db";
import { loadUserEvents, TZ, zonedToUtc, type CalEvent } from "./calendars";
import { userWeather } from "./weather";
import { arsoWarnings } from "./arso";
import {
  eventsAlong,
  relevantEvents,
  trafficEvents,
  type TrafficEvent,
  type Trip,
} from "./promet";
import { loadPrefs } from "./trafficPrefs";
import { groqChat } from "./groq";
import { outfitLine } from "./outfit";
import { shortTitle } from "./titles";
import { ruleOutfitFor } from "./wardrobe";
import { loadPortfolio } from "./portfolioLoad";
import { stories } from "./news";
import { loadSpin, nearSpin, spinReachable } from "./spin";
import { cleanPrefs as cleanNewsPrefs, SOURCES } from "./newsRules";

type BriefUser = {
  id: string;
  name: string;
  place: string;
  lat: number;
  lon: number;
};

export function localNow(tz = TZ) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(new Date())
      .map((x) => [x.type, x.value]),
  );
  return {
    day: `${p.year}-${p.month}-${p.day}`,
    hour: Number(p.hour),
    minute: Number(p.minute),
  };
}

const hm = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
const dayOf = (e: CalEvent) =>
  e.allDay
    ? e.start
    : new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(
        new Date(e.start),
      );

/** Strongest hourly wind on a day, when the daily forecast has none. */
function maxWind(hours: { time: string; wind: number | null }[], day: string) {
  const w = hours
    .filter(
      (h) =>
        new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(
          new Date(h.time),
        ) === day,
    )
    .map((h) => h.wind ?? 0);
  return w.length ? Math.max(...w) : null;
}

/** Wind is only worth a word when it is stronger than usual. */
export const WINDY_KMH = 30;
export const GUSTY_KMH = 50;
/** Rain is only worth a word when it is likely. */
export const RAIN_LIKELY_PCT = 40;

/**
 * The weather the briefing gives: for today the temperature now and how it feels, then low and high;
 * wind only when it blows harder than usual; rain only when it is likely. `at` is where the user is now
 * (the browser's last position) or their home place.
 */
async function weatherFor(
  u: BriefUser,
  day: string,
  at: { lat: number; lon: number; place: string; here?: boolean },
  today: boolean,
) {
  try {
    // Where the user is: ARSO only when its forecast place is close (it names towns, e.g. Kranj for the
    // villages around it), else Open-Meteo's forecast for the exact point.
    const w = await userWeather(at.lat, at.lon, at.place, at.here ? 3 : 40);
    const d = w.days.find((x) => x.date === day) ?? w.days[0];
    if (!d) return null;
    // What to wear, by rule from the user's wardrobe (no AI call), e.g. "Puffer jacket, Hoodie and beanie".
    const o = await ruleOutfitFor(u.id, w, d.date).catch(() => null);
    const wind = d.wind ?? maxWind(w.hours, d.date);
    const gusts = d.gusts ?? null;
    const rainy =
      (d.rainChance ?? 0) >= RAIN_LIKELY_PCT || (d.rain ?? 0) >= 1;
    return {
      place: (at.here && at.place) || w.place || at.place,
      wear: o ? outfitLine(o) || null : null,
      text: d.text.toLowerCase(),
      now: today ? (w.now?.temp ?? null) : null,
      feelsNow: today ? (w.now?.feels ?? null) : null,
      low: d.min,
      high: d.max,
      rain: rainy
        ? { chancePct: d.rainChance ?? null, mm: d.rain ?? 0 }
        : null,
      wind:
        (wind ?? 0) >= WINDY_KMH || (gusts ?? 0) >= GUSTY_KMH
          ? { kmh: wind, gustsKmh: gusts }
          : null,
    };
  } catch {
    return null;
  }
}

/** Only red ARSO alarms (level 4) that touch the window (default: from now for 36 hours); no times. */
async function warningsFor(
  at: { lat: number; lon: number },
  from = Date.now(),
  until = Date.now() + 36 * 3600e3,
) {
  try {
    const { warnings } = await arsoWarnings(at.lat, at.lon);
    return warnings
      .filter(
        (w) =>
          w.level >= 4 &&
          (!w.onset || Date.parse(w.onset) < until) &&
          (!w.expires || Date.parse(w.expires) > from),
      )
      .slice(0, 2)
      .map((w) => ({
        warning: w.headline.replace(/\s*-\s*Slovenia.*$/, ""),
      }));
  } catch {
    return [];
  }
}

/** Traffic as the briefing sees it. checked: whether promet.si answered, so "all clear" may be said. */
export type BriefTraffic = {
  checked: boolean;
  events: {
    road: string;
    what: string;
    title: string;
    delayMin: number | null;
  }[];
  trips: {
    name: string;
    km: number | null;
    typicalMin: number | null;
    delayMin: number;
    onTheWay: string[];
  }[];
};

const brief = (e: TrafficEvent) => ({
  road: e.road,
  what: e.severity,
  title: e.title,
  delayMin: e.delayMin || null,
});
const serious = (e: TrafficEvent) =>
  e.severity !== "other" && e.severity !== "roadworks";

/** Driving route from OSRM (typical time, no live traffic). */
async function osrm(from: [number, number], to: [number, number]) {
  const r = await fetch(
    `https://router.project-osrm.org/route/v1/driving/${from[1]},${from[0]};${to[1]},${to[0]}?overview=full&geometries=geojson`,
    { signal: AbortSignal.timeout(6000), next: { revalidate: 3600 } },
  );
  const j = (await r.json()) as {
    code?: string;
    routes?: {
      distance: number;
      duration: number;
      geometry: { coordinates: [number, number][] };
    }[];
  };
  const x = j.routes?.[0];
  if (j.code !== "Ok" || !x) throw new Error("no route");
  return {
    km: Math.round(x.distance / 100) / 10,
    minutes: Math.round(x.duration / 60),
    line: x.geometry.coordinates.map(
      ([lo, la]) => [la, lo] as [number, number],
    ),
  };
}

/** Server side: promet.si usually refuses our server, so this often has trips with typical times only. */
async function trafficFor(u: BriefUser): Promise<BriefTraffic> {
  const prefs = await loadPrefs(u.id).catch(() => null);
  if (!prefs) return { checked: false, events: [], trips: [] };
  const all = await trafficEvents().catch(() => null);
  const home: [number, number] = [u.lat, u.lon];
  const events =
    all && (prefs.roads.length || prefs.radiusKm)
      ? relevantEvents(all, home, prefs).filter(serious).slice(0, 3).map(brief)
      : [];
  const trips = await Promise.all(
    (prefs.trips ?? []).map(async (t: Trip) => {
      try {
        const r = await osrm(home, [t.lat, t.lon]);
        const on = all ? eventsAlong(all, r.line).filter(serious) : [];
        return {
          name: t.name,
          km: r.km,
          typicalMin: r.minutes,
          delayMin: on.reduce((n, e) => n + (e.delayMin || 0), 0),
          onTheWay: on.slice(0, 3).map((e) => e.title),
        };
      } catch {
        return {
          name: t.name,
          km: null,
          typicalMin: null,
          delayMin: 0,
          onTheWay: [],
        };
      }
    }),
  );
  return { checked: Boolean(all), events, trips };
}

/**
 * What the briefing says about traffic: only the delays on the user's own trips (a closed road on a trip
 * counts), or that all is OK. Never driving times, and nothing about roads off the trips. null when
 * promet.si wasn't checked (the server is usually refused) or no trip is set.
 */
export function trafficNote(t: BriefTraffic | null | undefined) {
  if (!t?.checked || !t.trips.length) return null;
  const closed = new Set(
    t.events.filter((e) => e.what === "closed").map((e) => e.title),
  );
  const delays = t.trips
    .filter((x) => x.delayMin > 0 || x.onTheWay.some((w) => closed.has(w)))
    .map((x) => ({
      where: x.name,
      delayMin: x.delayMin,
      cause: x.onTheWay.find((w) => closed.has(w)) ?? x.onTheWay[0] ?? null,
    }));
  return { allOk: delays.length === 0, delays: delays.slice(0, 3) };
}
export type TrafficNote = ReturnType<typeof trafficNote>;

const str = (v: unknown, n: number) =>
  typeof v === "string" ? v.slice(0, n) : "";
const int = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v)
    ? Math.max(0, Math.round(v))
    : null;

/** Traffic the browser worked out (promet.si answers browsers), sent with a briefing refresh. */
export function cleanBriefTraffic(v: unknown): BriefTraffic | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const arr = (x: unknown) =>
    Array.isArray(x)
      ? x.filter(
          (y): y is Record<string, unknown> => !!y && typeof y === "object",
        )
      : [];
  return {
    checked: o.checked === true,
    events: arr(o.events)
      .slice(0, 5)
      .map((e) => ({
        road: str(e.road, 20),
        what: str(e.what, 20),
        title: str(e.title, 160),
        delayMin: int(e.delayMin),
      })),
    trips: arr(o.trips)
      .slice(0, 5)
      .map((t) => ({
        name: str(t.name, 40),
        km: int(t.km),
        typicalMin: int(t.typicalMin),
        delayMin: int(t.delayMin) ?? 0,
        onTheWay: (Array.isArray(t.onTheWay) ? t.onTheWay : [])
          .slice(0, 3)
          .map((x) => str(x, 160)),
      })),
  };
}

export type BriefFor = "today" | "tomorrow";

/** The calendar day after `day` (YYYY-MM-DD). */
export function nextDay(day: string) {
  return new Date(Date.parse(`${day}T12:00:00Z`) + 24 * 3600e3)
    .toISOString()
    .slice(0, 10);
}

/**
 * Where the user is now: the browser's last position (~10 m) and its village or town, kept 48 hours (the
 * last place is a better guess for the morning than the weather place), else the place set for weather.
 */
export async function whereNow(u: BriefUser) {
  const sql = await db();
  const [r] = await sql<{ here_lat: number | null; here_lon: number | null; here_at: Date | null; here_place: string | null }[]>`
    select here_lat, here_lon, here_at, here_place from users where id = ${u.id}`;
  if (r?.here_lat != null && r.here_lon != null && r.here_at && Date.now() - new Date(r.here_at).getTime() < 48 * 3600e3)
    return { lat: r.here_lat, lon: r.here_lon, place: r.here_place ?? "", here: true };
  return { lat: u.lat, lon: u.lon, place: u.place, here: false };
}

/** The portfolio's move in the last trading session, when the user has priced holdings. */
async function portfolioFor(u: BriefUser) {
  try {
    const p = await loadPortfolio(u.id);
    if (!p.totalEur || p.dayPct == null) return null;
    return { dayPct: Math.round(p.dayPct * 1000) / 10, dayEur: Math.round(p.dayEur) };
  } catch {
    return null;
  }
}

/** One headline worth starting the day with: breaking news, or major news about Slovenia. */
async function topNewsFor(u: BriefUser) {
  try {
    const sql = await db();
    const [r] = await sql<{ news_prefs: unknown }[]>`select news_prefs from users where id = ${u.id}`;
    const list = await stories(cleanNewsPrefs(r?.news_prefs));
    const s = list
      .filter((x) => x.published > Date.now() - 12 * 3600e3 && (x.level >= 5 || (x.level >= 4 && x.region === "slovenia")))
      .sort((a, b) => b.level - a.level || b.published - a.published)[0];
    return s ? { title: s.title, source: SOURCES.find((x) => x.id === s.source)?.name ?? s.source } : null;
  } catch {
    return null;
  }
}

/** Major emergencies (storms, floods…) SPIN reports within 30 km in the last 12 hours; none when SPIN is down. */
async function emergenciesFor(at: { lat: number; lon: number }) {
  if (!spinReachable()) return [];
  try {
    const since = Date.now() - 12 * 3600e3;
    // SPIN often doesn't answer servers abroad; the briefing doesn't wait for it long.
    const data = await Promise.race([
      loadSpin(),
      new Promise<never>((_, no) => setTimeout(() => no(new Error("slow")), 3000)),
    ]);
    const { major } = nearSpin(data, [at.lat, at.lon], 30, since);
    return major
      .filter((m) => !(m.at < since))
      .slice(0, 3)
      .map((m) => ({ what: m.what, place: m.place, calls: m.calls }));
  } catch {
    return [];
  }
}

/**
 * Facts the briefing is written from: the day's events, open tasks, weather where the user is now, red
 * ARSO alarms, delays on the user's trips, the portfolio's move and a breaking headline.
 * "tomorrow" is the evening briefing: tomorrow's events, tasks due by then and tomorrow's weather.
 */
export async function briefFacts(
  u: BriefUser,
  clientTraffic?: BriefTraffic | null,
  forDay: BriefFor = "today",
) {
  const sql = await db();
  const { day: today } = localNow();
  const tmr = forDay === "tomorrow";
  const day = tmr ? nextDay(today) : today;
  const { events } = await loadUserEvents(u.id, tmr ? 3 : 2);
  const list = events
    .filter((e) =>
      e.allDay
        ? (e.start <= day && day < (e.end ?? e.start)) || e.start === day
        : dayOf(e) === day,
    )
    .map((e) => ({
      time: e.allDay
        ? "all day"
        : `${hm(e.start)}${e.end ? `–${hm(e.end)}` : ""}`,
      // Classes as the user's course initials, e.g. "TO" (Teorije organizacije), never with a form prefix.
      title: shortTitle(e.title, e.kind),
      place: e.location ?? null,
    }));
  const tasks = tmr
    ? await sql<{ title: string; date: string | null }[]>`
    select title, to_char(day, 'YYYY-MM-DD') as date from tasks
    where user_id = ${u.id} and not done and day is not null and day <= ${day}::date order by day, created_at limit 15`
    : await sql<{ title: string; date: string | null }[]>`
    select title, to_char(day, 'YYYY-MM-DD') as date from tasks
    where user_id = ${u.id} and not done and (day is null or day <= ${day}::date) order by day nulls last, created_at limit 15`;
  // Colloquia, exams and hand-ins in the coming week (Study tab).
  const exams = await sql<{ title: string; day: string; time: string | null; short: string | null; name: string | null }[]>`
    select x.title, to_char(x.day, 'YYYY-MM-DD') as day, x.time, c.short, c.name from exams x
    left join courses c on c.id = x.course_id
    where x.user_id = ${u.id} and not x.done and x.day between ${day}::date and ${day}::date + 7
    order by x.day, x.time nulls first limit 4`;
  const dayStart = zonedToUtc(day, "00:00").getTime();
  const at = await whereNow(u);
  const [weather, warnings, traffic, portfolio, topNews, emergencies] = await Promise.all([
    weatherFor(u, day, at, !tmr),
    tmr ? warningsFor(at, dayStart, dayStart + 24 * 3600e3) : warningsFor(at),
    // Live traffic says nothing about tomorrow morning, so the evening briefing leaves it out.
    tmr ? null : clientTraffic?.checked ? clientTraffic : trafficFor(u),
    tmr ? null : portfolioFor(u),
    tmr ? null : topNewsFor(u),
    tmr ? [] : emergenciesFor(at),
  ]);
  return {
    for: forDay,
    name: u.name,
    date: new Intl.DateTimeFormat("en-GB", {
      timeZone: TZ,
      weekday: "long",
      day: "numeric",
      month: "long",
    }).format(new Date(`${day}T12:00:00Z`)),
    place: weather?.place || u.place,
    weather,
    redAlerts: warnings,
    emergencies,
    traffic: trafficNote(traffic),
    portfolio,
    topNews,
    events: list,
    exams: exams.map((x) => ({
      title: examLabel(x, x.name ? { name: x.name, short: x.short } : null),
      // From today: 0 today, 1 tomorrow.
      inDays: daysUntil(x.day, today),
      time: x.time,
    })),
    tasks: tasks.map((t) => ({
      // Long task names make the briefing long; the Tasks tab has the full one.
      title: t.title.length > 42 ? `${t.title.slice(0, 40).replace(/[\s-]+[^\s-]*$/, "")}…` : t.title,
      overdue: Boolean(t.date && t.date < today),
      due: t.date === day,
    })),
  };
}

type Facts = Awaited<ReturnType<typeof briefFacts>>;

const deg = (n: number | null) => `${n ?? "?"} °C`;
const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n)}`;

/** Used when no AI key is set or the AI is busy. Short: only what matters today. */
export function ruleBrief(f: Facts) {
  const h = localNow().hour;
  const tmr = f.for === "tomorrow";
  const parts = [
    `${tmr || h >= 18 ? "Good evening" : h < 12 ? "Good morning" : "Hi"}, ${f.name}.`,
  ];
  const when = tmr ? "Tomorrow" : "Today";
  if (!f.events.length)
    parts.push(`Nothing in your calendar ${when.toLowerCase()}.`);
  else
    parts.push(
      `${when}: ${f.events
        .slice(0, 4)
        .map((e) => `${e.time} ${e.title}`)
        .join(", ")}${f.events.length > 4 ? " and more" : ""}.`,
    );
  const overdue = f.tasks.filter((t) => t.overdue).length;
  const due = f.tasks.filter((t) => t.due);
  if (due.length)
    parts.push(
      `Due ${tmr ? "tomorrow" : "today"}: ${due
        .slice(0, 3)
        .map((t) => t.title)
        .join(", ")}${due.length > 3 ? " and more" : ""}.`,
    );
  if (overdue) parts.push(`${overdue} overdue task${overdue > 1 ? "s" : ""}.`);
  if (f.exams.length)
    parts.push(
      `Coming up: ${f.exams
        .map((e) => `${e.title} ${e.inDays === 0 ? "today" : e.inDays === 1 ? "tomorrow" : `in ${e.inDays} days`}`)
        .join(", ")}.`,
    );
  const w = f.weather;
  if (w) {
    const temp =
      !tmr && w.now != null
        ? `${deg(w.now)}${w.feelsNow != null && w.feelsNow !== w.now ? `, feels like ${deg(w.feelsNow)}` : ""}; low ${w.low ?? "?"}, high ${deg(w.high)}`
        : `low ${w.low ?? "?"}, high ${deg(w.high)}`;
    const extra: string[] = [];
    if (w.wind)
      extra.push(
        `windy, up to ${w.wind.kmh ?? "?"} km/h${w.wind.gustsKmh ? ` (gusts ${w.wind.gustsKmh})` : ""}`,
      );
    if (w.rain)
      extra.push(
        w.rain.chancePct != null && w.rain.chancePct >= RAIN_LIKELY_PCT
          ? `rain likely (${w.rain.chancePct} %), take an umbrella`
          : `some rain (about ${Math.max(1, Math.round(w.rain.mm))} mm), take an umbrella`,
      );
    parts.push(
      `${tmr ? "Tomorrow in " : ""}${f.place}: ${temp}${extra.length ? `, ${extra.join(", ")}` : ""}.`,
    );
  }
  for (const a of f.redAlerts) parts.push(`Red alert: ${a.warning}.`);
  if (f.emergencies.length)
    parts.push(
      `Emergencies nearby: ${f.emergencies
        .map((e) => `${e.what.toLowerCase()} in ${e.place}${e.calls ? ` (${e.calls} call${e.calls > 1 ? "s" : ""})` : ""}`)
        .join(", ")}.`,
    );
  const tr = f.traffic;
  if (tr?.allOk) parts.push("Traffic: all OK.");
  else if (tr)
    parts.push(
      `Traffic: ${tr.delays
        .map(
          (d) =>
            `${d.where} ${d.delayMin ? `+${d.delayMin} min delay` : "closed"}${d.cause ? ` (${d.cause})` : ""}`,
        )
        .join("; ")}.`,
    );
  if (f.portfolio)
    parts.push(`Portfolio ${signed(f.portfolio.dayPct)} % since yesterday.`);
  if (f.topNews) parts.push(`Top news: ${f.topNews.title} (${f.topNews.source}).`);
  if (w?.wear) parts.push(`Wear: ${w.wear}.`);
  return parts.join(" ");
}

const SYSTEM = `You are a personal assistant writing a short, dense morning briefing in English.
Rules:
- At most 5 short sentences, friendly but to the point, address the user by name once. No filler.
- Write ONLY in English, even when event titles, places or task names are in Slovenian. Quote them exactly; never translate.
- Class titles like "TO", "MIS" or "OV" are the user's own shorthand (course initials): write them exactly like that, never expand them and never add "lecture", "tutorial" or a prefix like P-, eP- or V-.
- Use ONLY the data in the JSON. Never invent events, times, places, weather, traffic, prices or news.
- Order: first event(s) of the day and anything due or overdue; then weather; then the rest.
- exams are the user's colloquia, exams and hand-ins in the coming week (inDays from today: 0 today, 1 tomorrow): if any, one short clause like "Colloquium · PIS in 3 days". Quote the titles exactly.
- Weather, one sentence for the place in "place": the temperature now (weather.now) and what it feels like (weather.feelsNow), then low and high. Mention wind only if weather.wind is not null, and rain only if weather.rain is not null (then suggest an umbrella). Never mention normal wind or a small chance of rain.
- redAlerts are red ARSO alarms: if any, state each in a few words. There are no other warnings to mention.
- emergencies are major events the fire brigades report near the user (storms, floods): if any, one short clause like "Emergencies nearby: strong wind in Bohinj (6 calls)".
- Traffic: if traffic is null, say nothing about traffic. If traffic.allOk, say traffic is all OK. Otherwise only the delay per trip, like "Work: +15 min delay (accident on A2)"; delayMin 0 means closed. Never driving times.
- If portfolio is not null, say how much it moved since yesterday in percent (portfolio.dayPct), e.g. "portfolio +0.8 %".
- If topNews is not null, add it as "Top news: …" in one short clause.
- If weather.wear is given, end with a 3–6 word tip on what to wear built from it.
- No headings, bullet points, emojis or markdown. Times in 24-hour format like 10:00.`;

const EVENING = `You are a personal assistant writing a short, dense evening briefing in English about TOMORROW.
Rules:
- At most 4 short sentences. Start with "Good evening" and the user's name.
- Write ONLY in English, even when event titles, places or task names are in Slovenian. Quote them exactly; never translate.
- Class titles like "TO", "MIS" or "OV" are the user's own shorthand (course initials): write them exactly like that, never expand them and never add "lecture", "tutorial" or a prefix like P-, eP- or V-.
- Use ONLY the data in the JSON. Never invent anything.
- First: tomorrow's first event (time and place) and anything due tomorrow (due=true) or overdue, so the user can prepare tonight.
- exams are colloquia, exams and hand-ins in the coming week (inDays from today: 1 = tomorrow): if any, one short clause with when; stress one that is tomorrow.
- Weather tomorrow in one sentence: low and high; wind only if weather.wind is not null; rain only if weather.rain is not null (suggest an umbrella). If weather.wear is given, suggest laying out those clothes tonight.
- redAlerts are red ARSO alarms for tomorrow: if any, state each in a few words.
- No traffic, no driving times. If tomorrow is empty, say so briefly.
- No headings, bullet points, emojis or markdown. Times in 24-hour format like 10:00.`;

/** Version of the briefing rules; a stored briefing from older rules is written again once. */
const BRIEF_RULES = 5;

/** Writes the briefing with Groq. Returns null when AI is not configured or fails. */
export async function aiBrief(f: Facts): Promise<string | null> {
  const tmr = f.for === "tomorrow";
  const text = await groqChat([
    { role: "system", content: tmr ? EVENING : SYSTEM },
    {
      role: "user",
      content: `${tmr ? "Tomorrow's" : "Today's"} data:\n${JSON.stringify(f)}`,
    },
  ]);
  return text ? text.slice(0, 1200) : null;
}

/**
 * A user's briefing for today (morning) or tomorrow (evening): the stored one, or a new one (AI if possible).
 * Tomorrow's are kept apart (evening_briefs), so they never stand in for the next morning's briefing.
 */
export async function getBrief(
  u: BriefUser,
  opts: {
    refresh?: boolean;
    traffic?: BriefTraffic | null;
    for?: BriefFor;
  } = {},
) {
  const sql = await db();
  const forDay: BriefFor = opts.for === "tomorrow" ? "tomorrow" : "today";
  const { day: today } = localNow();
  const day = forDay === "tomorrow" ? nextDay(today) : today;
  type Row = { text: string; ai: boolean; created_at: Date };
  // Briefings stored before the current rules (short form, current place, red alarms only) are written again.
  const rules = BRIEF_RULES;
  // Refresh at most every 5 minutes (1 with fresh traffic from the browser), to stay inside the free AI quota.
  const gap = opts.traffic?.checked ? "1 minute" : "5 minutes";
  const [row] =
    forDay === "tomorrow"
      ? opts.refresh
        ? await sql<
            Row[]
          >`select text, ai, created_at from evening_briefs where user_id = ${u.id} and day = ${day}::date and created_at > now() - ${gap}::interval and rules >= ${rules}`
        : await sql<
            Row[]
          >`select text, ai, created_at from evening_briefs where user_id = ${u.id} and day = ${day}::date and rules >= ${rules}`
      : opts.refresh
        ? await sql<
            Row[]
          >`select text, ai, created_at from briefs where user_id = ${u.id} and day = ${day}::date and lang = 'en' and created_at > now() - ${gap}::interval and rules >= ${rules}`
        : await sql<
            Row[]
          >`select text, ai, created_at from briefs where user_id = ${u.id} and day = ${day}::date and lang = 'en' and rules >= ${rules}`;
  if (row)
    return { text: row.text, ai: row.ai, at: row.created_at, for: forDay };
  const facts = await briefFacts(u, opts.traffic, forDay);
  const ai = await aiBrief(facts);
  const text = ai ?? ruleBrief(facts);
  const [saved] =
    forDay === "tomorrow"
      ? await sql<{ created_at: Date }[]>`
    insert into evening_briefs (user_id, day, text, ai, rules) values (${u.id}, ${day}::date, ${text}, ${Boolean(ai)}, ${rules})
    on conflict (user_id, day) do update set text = excluded.text, ai = excluded.ai, rules = excluded.rules, created_at = now()
    returning created_at`
      : await sql<{ created_at: Date }[]>`
    insert into briefs (user_id, day, text, ai, lang, rules) values (${u.id}, ${day}::date, ${text}, ${Boolean(ai)}, 'en', ${rules})
    on conflict (user_id, day) do update set text = excluded.text, ai = excluded.ai, lang = 'en', rules = excluded.rules, created_at = now()
    returning created_at`;
  return { text, ai: Boolean(ai), at: saved.created_at, for: forDay };
}
