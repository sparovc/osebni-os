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
import { DEFAULT_WATCHLIST, getQuote } from "./markets";
import { WIDGET_SCRIPT_VERSION } from "./widgetScript";
import { listening, prefsOf, recent } from "./musicDb";
import {
  pickCar,
  pickEvents,
  pickMarkets,
  pickMusic,
  pickForecast,
  pickKitchen,
  pickTasks,
  recentMoves,
  sfSymbol,
  topCategories,
  widgetKeyHash,
  widgetNote,
  withExams,
  type WidgetData,
  type WidgetPart,
} from "./widget";

type WidgetUser = { id: string; name: string; place: string; lat: number; lon: number };

/**
 * The user a widget key belongs to; notes when it was last used (at most every 10 minutes) and which script
 * version asked (null: one made before scripts said).
 */
export async function userForWidgetKey(key: string, script: number | null = null): Promise<WidgetUser | null> {
  const sql = await db();
  const [u] = await sql<(WidgetUser & { widget_used_at: Date | null; widget_script: number | null })[]>`
    select id, name, place, lat, lon, widget_used_at, widget_script from users where widget_key = ${widgetKeyHash(key)}`;
  if (!u) return null;
  if (!u.widget_used_at || Date.now() - new Date(u.widget_used_at).getTime() > 10 * 60e3 || u.widget_script !== script)
    await sql`update users set widget_used_at = now(), widget_script = ${script} where id = ${u.id}`;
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

/** The first watchlist symbols (the default list until the user has opened Markets), with today's prices. */
async function marketsNow(userId: string): Promise<WidgetData["markets"]> {
  const sql = await db();
  const rows = await sql<{ symbol: string; name: string }[]>`
    select symbol, name from watchlist where user_id = ${userId} order by position, created_at limit 8`;
  const list = rows.length ? rows : DEFAULT_WATCHLIST.slice(0, 8).map(([symbol, name]) => ({ symbol, name }));
  const items = await Promise.all(
    list.map(async (w) => {
      const q = await within(getQuote(w.symbol, "1d", w.name), 3000);
      return { name: w.name || q?.name || w.symbol, quote: q };
    }),
  );
  return pickMarkets(items);
}

/** What's playing or was last (ListenBrainz), this week's top artists, the next album and records under target. */
async function musicNow(userId: string): Promise<WidgetData["music"]> {
  const sql = await db();
  const prefs = await prefsOf(userId);
  const [next, under, heard] = await Promise.all([
    sql<{ artist: string; title: string; cover: string | null }[]>`
      select artist, title, cover from music_albums where user_id = ${userId} and status = 'queue' order by created_at limit 1`,
    sql<{ artist: string; title: string; lowest: string | null }[]>`
      select artist, title, lowest from music_vinyl where user_id = ${userId} and not got and lowest is not null
        and max_price is not null and lowest <= max_price and for_sale > 0 order by lowest limit 3`,
    prefs.listenbrainz ? within(listening(prefs.listenbrainz, "this_week"), 3000) : null,
  ]);
  // The week's statistics can be slow to come; what's on now is a quicker call of its own.
  const now = heard ?? (prefs.listenbrainz ? await within(recent(prefs.listenbrainz), 1500) : null);
  return pickMusic({
    track: now?.recent[0] ?? null,
    today: now ? now.today : null,
    week: now ? now.week : null,
    artists: heard?.artists ?? [],
    next: next[0] ?? null,
    under: under.map((v) => ({ artist: v.artist, title: v.title, lowest: v.lowest == null ? null : Number(v.lowest) })),
  });
}

async function carNow(userId: string, today: string): Promise<WidgetData["car"]> {
  const sql = await db();
  const [cars, service, ads] = await Promise.all([
    sql<{ id: string; name: string; owned: boolean; km_now: number | null; target_price: string | null }[]>`
      select id, name, owned, km_now, target_price from garage_cars where user_id = ${userId} order by owned desc, created_at`,
    sql<{ car_id: string; day: string; what: string; next_day: string | null; next_km: number | null }[]>`
      select car_id, to_char(day, 'YYYY-MM-DD') as day, what, to_char(next_day, 'YYYY-MM-DD') as next_day, next_km
      from garage_service where user_id = ${userId} order by day desc, created_at desc limit 200`,
    sql<{ car_id: string | null; price: string | null }[]>`
      select car_id, price from garage_ads where user_id = ${userId} and status = 'active'`,
  ]);
  return pickCar(cars, service, ads, today);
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
  const [{ events }, tasks, exams, sky, money, portfolio, notes, shopping, meals, news, fuel, markets, music, car] = await Promise.all([
    loadUserEvents(u.id, 3),
    sql<{ title: string; day: string | null }[]>`
      select title, to_char(day, 'YYYY-MM-DD') as day from tasks
      where user_id = ${u.id} and not done and (day is null or day <= ${today}::date)
      order by day nulls last, created_at limit 200`,
    sql<{ title: string; kind: string; day: string; time: string | null; place: string | null; short: string | null; name: string | null }[]>`
      select x.title, x.kind, to_char(x.day, 'YYYY-MM-DD') as day, x.time, x.place, c.short, c.name from exams x
      left join courses c on c.id = x.course_id
      where x.user_id = ${u.id} and not x.done and x.day between ${today}::date and ${today}::date + 60
      order by x.day, x.time nulls first limit 5`,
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
    has("markets") ? within(marketsNow(u.id), 4000) : none,
    has("music") ? within(musicNow(u.id), 4000) : none,
    has("car") ? within(carNow(u.id, today), 3000) : none,
  ]);
  const label = (x: (typeof exams)[number]) => examLabel(x, x.name ? { name: x.name, short: x.short } : null);
  const x = exams[0];
  const data: WidgetData = {
    v: 1,
    at: new Date().toISOString(),
    script: WIDGET_SCRIPT_VERSION,
    date: shortDate(today),
    name: u.name,
    // Today's and tomorrow's exams are in the list too, so an exam day isn't "Nothing else planned".
    events: withExams(
      pickEvents(events, new Date(), today, tomorrow, 10),
      exams.map((e) => ({ label: label(e), kind: e.kind, short: e.short, day: e.day, time: e.time, place: e.place })),
      new Date(),
      today,
      tomorrow,
      10,
    ),
    tasks: pickTasks(tasks, today, 12),
    weather: sky?.weather ?? null,
    budget: money?.budget ?? null,
    // The next exam in the next 60 days (exam periods are often weeks ahead).
    exam: x ? { title: label(x), inDays: daysUntil(x.day, today) } : null,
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
  if (has("markets")) data.markets = markets ?? [];
  if (has("music")) data.music = music ?? null;
  if (has("car")) data.car = car ?? null;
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
