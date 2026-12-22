import { db } from "./db";
import { loadUserEvents } from "./calendars";
import { localNow, nextDay, whereNow } from "./brief";
import { userWeather, type Weather } from "./weather";
import { budgetView } from "./budgetView";
import { daysUntil, examLabel, shortDate } from "./study";
import { ruleOutfitFor } from "./wardrobe";
import { outfitLine } from "./outfit";
import { loadPortfolio } from "./portfolioLoad";
import { loadPlan } from "./kitchenDb";
import { stories } from "./news";
import { cleanPrefs as cleanNewsPrefs, SOURCES } from "./newsRules";
import { savedFuel, fuelView } from "./fuelDb";
import {
  pickEvents,
  pickForecast,
  pickKitchen,
  pickTasks,
  recentMoves,
  sfSymbol,
  topCategories,
  widgetKeyHash,
  widgetNote,
  type WidgetData,
  type WidgetPart,
} from "./widget";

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

async function weatherNow(u: WidgetUser, today: string, parts: Set<WidgetPart>) {
  const at = await whereNow(u);
  const w: Weather = await userWeather(at.lat, at.lon, at.place, at.here ? 3 : 40);
  const d = w.days.find((x) => x.date === today) ?? w.days[0];
  const icon = w.now?.icon || d?.icon || "";
  const weather: WidgetData["weather"] = {
    place: (at.here && at.place) || w.place || at.place,
    temp: w.now?.temp ?? null,
    feels: w.now?.feels ?? null,
    text: w.now?.text || d?.text || "",
    symbol: sfSymbol(icon),
    low: d?.min ?? null,
    high: d?.max ?? null,
    rainPct: d?.rainChance ?? null,
  };
  const forecast = parts.has("forecast") ? pickForecast(w.hours, w.days, new Date(), today) : undefined;
  let wear: string | null | undefined;
  if (parts.has("wear")) {
    const o = d ? await within(ruleOutfitFor(u.id, w, d.date), 2000) : null;
    wear = o ? outfitLine(o) || null : null;
  }
  return { weather, forecast, wear };
}

async function budgetNow(userId: string, withMoney: boolean) {
  const b = await budgetView(userId);
  const budget: WidgetData["budget"] =
    b.limit !== null && b.left !== null ? { left: b.left, limit: b.limit, perDay: b.perDay } : null;
  const money: WidgetData["money"] = withMoney
    ? { spent: b.spent, daysLeft: b.daysLeft, top: topCategories(b.categories), recent: recentMoves(b.recent), balance: b.balance?.current ?? null }
    : undefined;
  return { budget, money };
}

async function portfolioNow(userId: string): Promise<WidgetData["portfolio"]> {
  const p = await loadPortfolio(userId);
  if (!p.positions.length || !p.totalEur) return null;
  return { value: p.totalEur, dayEur: p.dayEur, dayPct: p.dayPct, plPct: p.plPct };
}

async function newsNow(userId: string): Promise<WidgetData["news"]> {
  const sql = await db();
  const [r] = await sql<{ news_prefs: unknown }[]>`select news_prefs from users where id = ${userId}`;
  const list = await stories(cleanNewsPrefs(r?.news_prefs));
  return list
    .filter((x) => x.published > Date.now() - 24 * 3600e3 && x.level >= 3)
    .sort((a, b) => b.level - a.level || b.published - a.published)
    .slice(0, 5)
    .map((x) => ({ title: x.title, source: SOURCES.find((s) => s.id === x.source)?.name ?? x.source, level: x.level }));
}

async function fuelNow(u: WidgetUser): Promise<WidgetData["fuel"]> {
  const f = fuelView(await savedFuel(), u.lat, u.lon);
  if (!f) return null;
  const near: NonNullable<WidgetData["fuel"]>["near"] = [];
  for (const kind of ["petrol", "diesel"] as const) {
    const s = f.near?.[kind]?.[0];
    if (s) near.push({ kind, name: s.name, price: s.price, km: s.km });
  }
  return { petrol: f.summary.petrol?.median ?? null, diesel: f.summary.diesel?.median ?? null, near };
}

const none = Promise.resolve(undefined);

/**
 * Everything a widget shows: the next events, open tasks, weather where the user is, the budget and the
 * next exam, and the extra parts it asks for. A slow source is left out rather than holding the widget up.
 */
export async function widgetData(u: WidgetUser, parts: Set<WidgetPart> = new Set()): Promise<WidgetData> {
  const sql = await db();
  const { day: today } = localNow();
  const tomorrow = nextDay(today);
  const has = (p: WidgetPart) => parts.has(p);
  const [{ events }, tasks, exams, sky, money, portfolio, notes, shopping, meals, news, fuel] = await Promise.all([
    loadUserEvents(u.id, 3),
    sql<{ title: string; day: string | null }[]>`
      select title, to_char(day, 'YYYY-MM-DD') as day from tasks
      where user_id = ${u.id} and not done and (day is null or day <= ${today}::date)
      order by day nulls last, created_at limit 200`,
    sql<{ title: string; day: string; time: string | null; place: string | null; short: string | null; name: string | null }[]>`
      select x.title, to_char(x.day, 'YYYY-MM-DD') as day, x.time, x.place, c.short, c.name from exams x
      left join courses c on c.id = x.course_id
      where x.user_id = ${u.id} and not x.done and x.day between ${today}::date and ${today}::date + ${has("exams") ? 60 : 14}::int
      order by x.day, x.time nulls first limit ${has("exams") ? 5 : 1}::int`,
    within(weatherNow(u, today, parts), 5000),
    within(budgetNow(u.id, has("money")), 4000),
    has("portfolio") ? within(portfolioNow(u.id), 4000) : none,
    has("notes")
      ? sql<{ text: string; pinned: boolean }[]>`
          select text, pinned from notes where user_id = ${u.id} order by pinned desc, created_at desc limit 6`
      : none,
    has("kitchen")
      ? sql<{ text: string; done: boolean }[]>`
          select text, done from shopping_items where user_id = ${u.id} and not done order by created_at limit 40`
      : none,
    has("kitchen") ? loadPlan(u.id, today, 1).catch(() => []) : none,
    has("news") ? within(newsNow(u.id), 3000) : none,
    has("fuel") ? within(fuelNow(u), 2000) : none,
  ]);
  const label = (x: (typeof exams)[number]) => examLabel(x, x.name ? { name: x.name, short: x.short } : null);
  const x = exams[0];
  const data: WidgetData = {
    v: 1,
    at: new Date().toISOString(),
    date: shortDate(today),
    name: u.name,
    events: pickEvents(events, new Date(), today, tomorrow, 10),
    tasks: pickTasks(tasks, today, 12),
    weather: sky?.weather ?? null,
    budget: money?.budget ?? null,
    exam: x && daysUntil(x.day, today) <= 14 ? { title: label(x), inDays: daysUntil(x.day, today) } : null,
  };
  if (has("forecast")) data.forecast = sky?.forecast ?? null;
  if (has("wear")) data.wear = sky?.wear ?? null;
  if (has("money")) data.money = money?.money ?? null;
  if (has("portfolio")) data.portfolio = portfolio ?? null;
  if (has("exams"))
    data.exams = exams.map((e) => ({ title: label(e), inDays: daysUntil(e.day, today), date: shortDate(e.day), time: e.time, place: e.place }));
  if (notes) data.notes = notes.slice(0, 4).map((n) => ({ text: widgetNote(n.text), pinned: n.pinned })).filter((n) => n.text);
  if (shopping) data.kitchen = pickKitchen(shopping, meals ?? []);
  if (has("news")) data.news = news ?? [];
  if (has("fuel")) data.fuel = fuel ?? null;
  return data;
}

/** How many open tasks are overdue or due today: the number on the app's icon. */
export async function badgeCount(userId: string) {
  const sql = await db();
  const { day: today } = localNow();
  const [r] = await sql<{ n: number }[]>`
    select count(*)::int as n from tasks where user_id = ${userId} and not done and day is not null and day <= ${today}::date`;
  return r?.n ?? 0;
}
