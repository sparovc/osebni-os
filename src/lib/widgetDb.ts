import { db } from "./db";
import { loadUserEvents } from "./calendars";
import { localNow, nextDay, whereNow } from "./brief";
import { userWeather } from "./weather";
import { budgetView } from "./budgetView";
import { daysUntil, examLabel, shortDate } from "./study";
import { pickEvents, pickTasks, sfSymbol, widgetKeyHash, type WidgetData } from "./widget";

type WidgetUser = { id: string; name: string; place: string; lat: number; lon: number };

/** The user a widget key belongs to; notes when it was last used (at most every 10 minutes). */
export async function userForWidgetKey(key: string): Promise<WidgetUser | null> {
  const sql = await db();
  const [u] = await sql<(WidgetUser & { widget_used_at: Date | null })[]>`
    select id, name, place, lat, lon, widget_used_at from users where widget_key = ${widgetKeyHash(key)}`;
  if (!u) return null;
  if (!u.widget_used_at || Date.now() - new Date(u.widget_used_at).getTime() > 10 * 60e3)
    await sql`update users set widget_used_at = now() where id = ${u.id}`;
  return { id: u.id, name: u.name, place: u.place, lat: u.lat, lon: u.lon };
}

/** Gives up on a slow source after `ms`, so the widget always gets an answer in time. */
const within = <T,>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<null>((ok) => setTimeout(() => ok(null), ms))]).catch(() => null);

async function weatherNow(u: WidgetUser, today: string): Promise<WidgetData["weather"]> {
  const at = await whereNow(u);
  const w = await userWeather(at.lat, at.lon, at.place, at.here ? 3 : 40);
  const d = w.days.find((x) => x.date === today) ?? w.days[0];
  const icon = w.now?.icon || d?.icon || "";
  return {
    place: (at.here && at.place) || w.place || at.place,
    temp: w.now?.temp ?? null,
    feels: w.now?.feels ?? null,
    text: w.now?.text || d?.text || "",
    symbol: sfSymbol(icon),
    low: d?.min ?? null,
    high: d?.max ?? null,
    rainPct: d?.rainChance ?? null,
  };
}

async function budgetNow(userId: string): Promise<WidgetData["budget"]> {
  const b = await budgetView(userId);
  return b.limit !== null && b.left !== null ? { left: b.left, limit: b.limit, perDay: b.perDay } : null;
}

/** Everything a widget shows: the next events, open tasks, weather where the user is, the budget and the next exam. */
export async function widgetData(u: WidgetUser): Promise<WidgetData> {
  const sql = await db();
  const { day: today } = localNow();
  const tomorrow = nextDay(today);
  const [{ events }, tasks, exams, weather, budget] = await Promise.all([
    loadUserEvents(u.id, 3),
    sql<{ title: string; day: string | null }[]>`
      select title, to_char(day, 'YYYY-MM-DD') as day from tasks
      where user_id = ${u.id} and not done and (day is null or day <= ${today}::date)
      order by day nulls last, created_at limit 200`,
    sql<{ title: string; day: string; short: string | null; name: string | null }[]>`
      select x.title, to_char(x.day, 'YYYY-MM-DD') as day, c.short, c.name from exams x
      left join courses c on c.id = x.course_id
      where x.user_id = ${u.id} and not x.done and x.day between ${today}::date and ${today}::date + 14
      order by x.day, x.time nulls first limit 1`,
    within(weatherNow(u, today), 5000),
    within(budgetNow(u.id), 4000),
  ]);
  const x = exams[0];
  return {
    v: 1,
    at: new Date().toISOString(),
    date: shortDate(today),
    name: u.name,
    events: pickEvents(events, new Date(), today, tomorrow),
    tasks: pickTasks(tasks, today),
    weather,
    budget,
    exam: x ? { title: examLabel(x, x.name ? { name: x.name, short: x.short } : null), inDays: daysUntil(x.day, today) } : null,
  };
}

/** How many open tasks are overdue or due today: the number on the app's icon. */
export async function badgeCount(userId: string) {
  const sql = await db();
  const { day: today } = localNow();
  const [r] = await sql<{ n: number }[]>`
    select count(*)::int as n from tasks where user_id = ${userId} and not done and day is not null and day <= ${today}::date`;
  return r?.n ?? 0;
}
