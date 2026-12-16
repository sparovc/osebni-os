import { db } from "./db";
import { loadUserEvents, TZ, type CalEvent } from "./calendars";
import { weatherText } from "./weather";
import { groqChat } from "./groq";

type BriefUser = { id: string; name: string; place: string; lat: number; lon: number };

export function localNow(tz = TZ) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(new Date())
      .map((x) => [x.type, x.value]),
  );
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute) };
}

const hm = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const dayOf = (e: CalEvent) => (e.allDay ? e.start : new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(e.start)));

async function weatherFor(u: BriefUser) {
  try {
    const r = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${u.lat}&longitude=${u.lon}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Europe%2FLjubljana&forecast_days=1`,
      { signal: AbortSignal.timeout(8000) },
    );
    const j = await r.json();
    const d = j.daily;
    return {
      text: weatherText(d.weather_code[0]),
      min: Math.round(d.temperature_2m_min[0]),
      max: Math.round(d.temperature_2m_max[0]),
      rain: d.precipitation_probability_max[0] ?? 0,
    };
  } catch {
    return null;
  }
}

/** Facts the briefing is written from: today's events, open tasks and the weather. */
export async function briefFacts(u: BriefUser) {
  const sql = await db();
  const { day } = localNow();
  const { events } = await loadUserEvents(u.id, 2);
  const today = events
    .filter((e) => (e.allDay ? e.start <= day && day < (e.end ?? e.start) || e.start === day : dayOf(e) === day))
    .map((e) => ({ time: e.allDay ? "all day" : `${hm(e.start)}${e.end ? `–${hm(e.end)}` : ""}`, title: e.title, place: e.location ?? null, calendar: e.cal }));
  const tasks = await sql<{ title: string; date: string | null }[]>`
    select title, to_char(day, 'YYYY-MM-DD') as date from tasks
    where user_id = ${u.id} and not done and (day is null or day <= ${day}::date) order by day nulls last, created_at limit 15`;
  const weather = await weatherFor(u);
  return {
    name: u.name,
    date: new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" }).format(new Date()),
    place: u.place,
    weather,
    events: today,
    tasks: tasks.map((t) => ({ title: t.title, overdue: Boolean(t.date && t.date < day), dueToday: t.date === day })),
  };
}

type Facts = Awaited<ReturnType<typeof briefFacts>>;

/** Used when no AI key is set or the AI is busy. */
export function ruleBrief(f: Facts) {
  const h = localNow().hour;
  const parts = [`${h < 12 ? "Good morning" : h < 18 ? "Hi" : "Good evening"}, ${f.name}.`];
  if (!f.events.length) parts.push("Nothing in your calendar today.");
  else parts.push(`Today: ${f.events.slice(0, 4).map((e) => `${e.time} ${e.title}`).join(", ")}${f.events.length > 4 ? " and more" : ""}.`);
  const overdue = f.tasks.filter((t) => t.overdue).length;
  if (f.tasks.length) parts.push(`Open tasks: ${f.tasks.length}${overdue ? `, ${overdue} overdue` : ""}.`);
  if (f.weather) parts.push(`${f.place}: ${f.weather.text}, ${f.weather.min} to ${f.weather.max} °C${f.weather.rain >= 50 ? `, ${f.weather.rain} % chance of rain, take an umbrella` : ""}.`);
  return parts.join(" ");
}

const SYSTEM = `You are a personal assistant writing a short morning briefing in English.
Rules:
- 3 to 5 short sentences, relaxed friendly tone, address the user by name.
- Write ONLY in English, even when event titles, places or task names are in Slovenian or another language. Quote such titles exactly as written; do not translate them and do not switch language around them.
- Use ONLY the data in the JSON. Never invent events, times, places or weather.
- Most important first: the first event of the day and any overdue tasks or deadlines.
- If rain is likely (50 % or more), suggest an umbrella; if it is cold, a warm layer.
- No headings, bullet points, emojis or markdown. Times in 24-hour format like 10:00.`;

/** Writes the briefing with Groq. Returns null when AI is not configured or fails. */
export async function aiBrief(f: Facts): Promise<string | null> {
  const text = await groqChat([
    { role: "system", content: SYSTEM },
    { role: "user", content: `Today's data:\n${JSON.stringify(f)}` },
  ]);
  return text ? text.slice(0, 1200) : null;
}

/** Today's briefing for a user: stored one, or a new one (AI if possible). */
export async function getBrief(u: BriefUser, opts: { refresh?: boolean } = {}) {
  const sql = await db();
  const { day } = localNow();
  if (!opts.refresh) {
    const [row] = await sql<{ text: string; ai: boolean; created_at: Date }[]>`
      select text, ai, created_at from briefs where user_id = ${u.id} and day = ${day}::date and lang = 'en'`;
    if (row) return { text: row.text, ai: row.ai, at: row.created_at };
  } else {
    // Refresh at most every 5 minutes, to stay well inside the free AI quota.
    const [row] = await sql<{ text: string; ai: boolean; created_at: Date }[]>`
      select text, ai, created_at from briefs where user_id = ${u.id} and day = ${day}::date and lang = 'en' and created_at > now() - interval '5 minutes'`;
    if (row) return { text: row.text, ai: row.ai, at: row.created_at };
  }
  const facts = await briefFacts(u);
  const ai = await aiBrief(facts);
  const text = ai ?? ruleBrief(facts);
  const [row] = await sql<{ created_at: Date }[]>`
    insert into briefs (user_id, day, text, ai, lang) values (${u.id}, ${day}::date, ${text}, ${Boolean(ai)}, 'en')
    on conflict (user_id, day) do update set text = excluded.text, ai = excluded.ai, lang = 'en', created_at = now()
    returning created_at`;
  return { text, ai: Boolean(ai), at: row.created_at };
}
