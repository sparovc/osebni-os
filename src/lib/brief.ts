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

async function weatherFor(u: BriefUser, day: string) {
  try {
    const w = await userWeather(u.lat, u.lon, u.place);
    const d = w.days.find((x) => x.date === day) ?? w.days[0];
    if (!d) return null;
    // What to wear, by rule from the user's wardrobe (no AI call), e.g. "Puffer jacket, Hoodie and beanie".
    const o = await ruleOutfitFor(u.id, w, d.date).catch(() => null);
    return {
      wear: o ? outfitLine(o) || null : null,
      text: d.text.toLowerCase(),
      low: d.min,
      high: d.max,
      rainChancePct: d.rainChance ?? null,
      rainMm: d.rain ?? 0,
      windKmh: d.wind ?? maxWind(w.hours, d.date),
      gustsKmh: d.gusts ?? null,
      now: w.now?.temp ?? null,
      source: w.source,
    };
  } catch {
    return null;
  }
}

const whenFmt = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));

/** ARSO warnings that touch the time window (default: from now for 36 hours). */
async function warningsFor(
  u: BriefUser,
  from = Date.now(),
  until = Date.now() + 36 * 3600e3,
) {
  try {
    const { warnings } = await arsoWarnings(u.lat, u.lon);
    return warnings
      .filter(
        (w) =>
          (!w.onset || Date.parse(w.onset) < until) &&
          (!w.expires || Date.parse(w.expires) > from),
      )
      .slice(0, 3)
      .map((w) => ({
        warning: w.headline.replace(/\s*-\s*Slovenia.*$/, ""),
        from: w.onset ? whenFmt(w.onset) : null,
        until: w.expires ? whenFmt(w.expires) : null,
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
async function trafficFor(u: BriefUser, live = true): Promise<BriefTraffic> {
  const prefs = await loadPrefs(u.id).catch(() => null);
  if (!prefs) return { checked: false, events: [], trips: [] };
  const all = live ? await trafficEvents().catch(() => null) : null;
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
 * Facts the briefing is written from: the day's events, open tasks, weather, ARSO warnings and traffic.
 * "tomorrow" is the evening briefing: tomorrow's events, tasks due by then, tomorrow's weather and
 * typical trip times (traffic now says little about tomorrow morning).
 */
export async function briefFacts(
  u: BriefUser,
  clientTraffic?: BriefTraffic | null,
  forDay: BriefFor = "today",
) {
  const sql = await db();
  const { day: today } = localNow();
  const day = forDay === "tomorrow" ? nextDay(today) : today;
  const { events } = await loadUserEvents(u.id, forDay === "tomorrow" ? 3 : 2);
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
      // Timetable entries short, e.g. "e-P TO" (e-lecture, Teorije organizacije).
      title: shortTitle(e.title),
      place: e.location ?? null,
      calendar: e.cal,
    }));
  const tasks =
    forDay === "tomorrow"
      ? await sql<{ title: string; date: string | null }[]>`
    select title, to_char(day, 'YYYY-MM-DD') as date from tasks
    where user_id = ${u.id} and not done and day is not null and day <= ${day}::date order by day, created_at limit 15`
      : await sql<{ title: string; date: string | null }[]>`
    select title, to_char(day, 'YYYY-MM-DD') as date from tasks
    where user_id = ${u.id} and not done and (day is null or day <= ${day}::date) order by day nulls last, created_at limit 15`;
  const dayStart = zonedToUtc(day, "00:00").getTime();
  const tripsOnly = async (): Promise<BriefTraffic> => {
    const t = await trafficFor(u, false);
    return {
      checked: false,
      events: [],
      trips: t.trips.map((x) => ({ ...x, delayMin: 0, onTheWay: [] })),
    };
  };
  const [weather, warnings, traffic] = await Promise.all([
    weatherFor(u, day),
    forDay === "tomorrow"
      ? warningsFor(u, dayStart, dayStart + 24 * 3600e3)
      : warningsFor(u),
    forDay === "tomorrow"
      ? tripsOnly()
      : clientTraffic?.checked
        ? clientTraffic
        : trafficFor(u),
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
    place: u.place,
    weather,
    weatherWarnings: warnings,
    traffic,
    events: list,
    tasks: tasks.map((t) => ({
      title: t.title,
      overdue: Boolean(t.date && t.date < today),
      due: t.date === day,
    })),
  };
}

type Facts = Awaited<ReturnType<typeof briefFacts>>;

/** Used when no AI key is set or the AI is busy. */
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
  if (tmr) {
    if (due.length)
      parts.push(
        `Due tomorrow: ${due
          .slice(0, 3)
          .map((t) => t.title)
          .join(", ")}${due.length > 3 ? " and more" : ""}.`,
      );
    if (overdue)
      parts.push(`${overdue} overdue task${overdue > 1 ? "s" : ""}.`);
  } else if (f.tasks.length)
    parts.push(
      `Open tasks: ${f.tasks.length}${overdue ? `, ${overdue} overdue` : ""}.`,
    );
  if (f.weather) {
    const w = f.weather;
    const bits = [`${w.text}`, `high ${w.high} °C, low ${w.low} °C`];
    if (w.rainChancePct != null)
      bits.push(`${w.rainChancePct} % chance of rain`);
    if (w.windKmh != null)
      bits.push(
        `wind up to ${w.windKmh} km/h${w.gustsKmh ? ` (gusts ${w.gustsKmh})` : ""}`,
      );
    parts.push(
      `${tmr ? "Tomorrow in " : ""}${f.place}: ${bits.join(", ")}${w.rainMm >= 2 ? `, take an umbrella` : ""}.`,
    );
    if (w.wear) parts.push(`Wear: ${w.wear}.`);
  }
  if (f.weatherWarnings.length)
    parts.push(
      `ARSO warning: ${f.weatherWarnings[0].warning}${f.weatherWarnings[0].from ? ` from ${f.weatherWarnings[0].from}` : ""}.`,
    );
  const tr = f.traffic;
  for (const t of tr.trips)
    if (t.typicalMin != null)
      parts.push(
        tmr
          ? `${t.name}: usually ${t.typicalMin} min.`
          : `${t.name}: about ${t.typicalMin + t.delayMin} min${t.delayMin ? ` (${t.delayMin} min delay${t.onTheWay[0] ? `: ${t.onTheWay[0]}` : ""})` : tr.checked ? ", no delays" : ""}.`,
      );
  if (tr.events.length)
    parts.push(
      `Traffic: ${tr.events.map((t) => `${t.road ? `${t.road} ` : ""}${t.title}${t.delayMin ? ` (+${t.delayMin} min)` : ""}`).join("; ")}.`,
    );
  else if (tr.checked && !tr.trips.some((t) => t.delayMin))
    parts.push("Roads look clear.");
  return parts.join(" ");
}

const SYSTEM = `You are a personal assistant writing a short morning briefing in English.
Rules:
- 4 to 6 short sentences, relaxed friendly tone, address the user by name.
- Write ONLY in English, even when event titles, places or task names are in Slovenian or another language. Quote such titles exactly as written; do not translate them and do not switch language around them.
- Short class titles like "e-P TO", "P MIS" or "V2 OV" are the user's own shorthand (e-P = e-lecture, P = lecture, V = tutorial, then the course initials): write them exactly like that, do not expand them.
- Use ONLY the data in the JSON. Never invent events, times, places, weather or traffic.
- Weather: always give today's high and low, the chance of rain (weather.rainChancePct, if not null) and the wind speed (weather.windKmh, and gusts if strong). One sentence.
- If there is a weather warning (weatherWarnings), mention it in one sentence.
- Traffic: for each trip (traffic.trips) give the expected driving time = typicalMin + delayMin, and the delay and its cause (onTheWay) if delayMin > 0. Mention closures, accidents or jams in traffic.events. If traffic.checked is true and there are no events and no delays, say briefly that the roads look clear. If traffic.checked is false, do NOT say the roads are clear; give trip times as typical times only. Road and place names stay as written.
- Most important first: the first event of the day and any overdue tasks or deadlines.
- If weather.wear is given, end with a short tip on what to wear built from it (it names the user's own clothes); otherwise suggest an umbrella for 2 mm of rain or more (weather.rainMm) or a warm layer when cold.
- No headings, bullet points, emojis or markdown. Times in 24-hour format like 10:00.`;

const EVENING = `You are a personal assistant writing a short evening briefing in English about TOMORROW.
Rules:
- 4 to 6 short sentences, relaxed friendly tone, address the user by name. Start with "Good evening".
- Write ONLY in English, even when event titles, places or task names are in Slovenian or another language. Quote such titles exactly as written; do not translate them.
- Short class titles like "e-P TO", "P MIS" or "V2 OV" are the user's own shorthand (e-P = e-lecture, P = lecture, V = tutorial, then the course initials): write them exactly like that, do not expand them.
- Use ONLY the data in the JSON. Never invent events, times, places, weather or traffic.
- Most important first: tomorrow's first event (time and place) and anything due tomorrow (tasks with due=true) or overdue, so the user can prepare tonight.
- Weather tomorrow: high and low, chance of rain (weather.rainChancePct, if not null) and wind (weather.windKmh, gusts if strong). If weather.wear is given, suggest laying out those clothes (the user's own) tonight; otherwise suggest an umbrella for 2 mm of rain or more (weather.rainMm) or a warm layer when cold.
- Mention ARSO warnings (weatherWarnings) for tomorrow in one sentence.
- Trips (traffic.trips): give the usual driving time (typicalMin) as a usual time; there is no live traffic for tomorrow, so never say the roads will be clear.
- If tomorrow is empty, say so briefly.
- No headings, bullet points, emojis or markdown. Times in 24-hour format like 10:00.`;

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
  // Refresh at most every 5 minutes (1 with fresh traffic from the browser), to stay inside the free AI quota.
  const gap = opts.traffic?.checked ? "1 minute" : "5 minutes";
  const [row] =
    forDay === "tomorrow"
      ? opts.refresh
        ? await sql<
            Row[]
          >`select text, ai, created_at from evening_briefs where user_id = ${u.id} and day = ${day}::date and created_at > now() - ${gap}::interval`
        : await sql<
            Row[]
          >`select text, ai, created_at from evening_briefs where user_id = ${u.id} and day = ${day}::date`
      : opts.refresh
        ? await sql<
            Row[]
          >`select text, ai, created_at from briefs where user_id = ${u.id} and day = ${day}::date and lang = 'en' and created_at > now() - ${gap}::interval`
        : await sql<
            Row[]
          >`select text, ai, created_at from briefs where user_id = ${u.id} and day = ${day}::date and lang = 'en'`;
  if (row)
    return { text: row.text, ai: row.ai, at: row.created_at, for: forDay };
  const facts = await briefFacts(u, opts.traffic, forDay);
  const ai = await aiBrief(facts);
  const text = ai ?? ruleBrief(facts);
  const [saved] =
    forDay === "tomorrow"
      ? await sql<{ created_at: Date }[]>`
    insert into evening_briefs (user_id, day, text, ai) values (${u.id}, ${day}::date, ${text}, ${Boolean(ai)})
    on conflict (user_id, day) do update set text = excluded.text, ai = excluded.ai, created_at = now()
    returning created_at`
      : await sql<{ created_at: Date }[]>`
    insert into briefs (user_id, day, text, ai, lang) values (${u.id}, ${day}::date, ${text}, ${Boolean(ai)}, 'en')
    on conflict (user_id, day) do update set text = excluded.text, ai = excluded.ai, lang = 'en', created_at = now()
    returning created_at`;
  return { text, ai: Boolean(ai), at: saved.created_at, for: forDay };
}
