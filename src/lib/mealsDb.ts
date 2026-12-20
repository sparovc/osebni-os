import { db } from "./db";
import { distKm, localDay, parseDetails, parsePlaces, type Details, type Place } from "./meals";

/** studentska-prehrana.si, or a copy for tests (MEALS_URL). */
export const MEALS_BASE = () => (process.env.MEALS_URL || "https://www.studentska-prehrana.si").replace(/\/+$/, "");
export const placeUrl = (id: number) => `https://www.studentska-prehrana.si/sl/restaurant/Details/${id}`;

type Sql = Awaited<ReturnType<typeof db>>;

export type MealPrefs = { favs: number[]; card: boolean; city: string | null };
export type PlaceOut = Place & { km: number | null; details: (Details & { menuToday: boolean }) | null };

async function get(path: string, timeoutMs: number) {
  const r = await fetch(`${MEALS_BASE()}${path}`, {
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; osebni-os personal dashboard)",
      Accept: "text/html",
      "Accept-Language": "sl-SI,sl;q=0.9",
    },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

type PlaceRow = {
  id: number;
  name: string;
  address: string | null;
  city: string | null;
  lat: number;
  lon: number;
  price: string | null;
  supplement: string | null;
  services: string;
  age_h: number;
};

const toPlace = (r: PlaceRow): Place => ({
  id: r.id,
  name: r.name,
  address: r.address ?? "",
  city: r.city ?? "",
  lat: r.lat,
  lon: r.lon,
  price: Number(r.price ?? 0),
  supplement: Number(r.supplement ?? 0),
  services: r.services ? r.services.split(",").map(Number) : [],
});

/**
 * All restaurants. The list (about 350, one 1.5 MB page) is read from the site at most once in
 * 20 hours for everyone; if the site can't be reached the last copy is used.
 */
export async function allPlaces(sql: Sql): Promise<{ places: Place[]; stale: boolean; error?: string }> {
  const rows = await sql<PlaceRow[]>`select id, name, address, city, lat, lon, price, supplement, services,
      extract(epoch from now() - seen_at) / 3600 as age_h from meal_places`;
  const newest = rows.length ? Math.min(...rows.map((r) => Number(r.age_h))) : Infinity;
  if (newest < 20) return { places: rows.map(toPlace), stale: false };
  try {
    const list = parsePlaces(await get("/sl/restaurant", 20_000));
    if (list.length < 20) throw new Error(`only ${list.length} restaurants on the page`);
    const data = list.map((p) => ({
      id: p.id,
      name: p.name,
      address: p.address,
      city: p.city,
      lat: p.lat,
      lon: p.lon,
      price: p.price,
      supplement: p.supplement,
      services: p.services.join(","),
    }));
    for (let i = 0; i < data.length; i += 200) {
      await sql`insert into meal_places ${sql(data.slice(i, i + 200))}
        on conflict (id) do update set name = excluded.name, address = excluded.address, city = excluded.city,
          lat = excluded.lat, lon = excluded.lon, price = excluded.price, supplement = excluded.supplement,
          services = excluded.services, seen_at = now()`;
    }
    // Restaurants no longer on the list have left the scheme.
    await sql`delete from meal_places where id <> all(${list.map((p) => p.id)}::int[])`;
    return { places: list, stale: false };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("Student meals list failed:", msg);
    return {
      places: rows.map(toPlace),
      stale: rows.length > 0,
      error: rows.length ? undefined : "studentska-prehrana.si didn't answer. Try again in a few minutes.",
    };
  }
}

type DetailRow = { place_id: number; day: string; data: Details; fresh: boolean };

/**
 * A restaurant's hours and today's menu, from its page, kept for 3 hours (the menu only for the day
 * it was read). Pages not cached are read, 4 at a time, while the time budget lasts.
 */
export async function placeDetails(sql: Sql, ids: number[], budgetMs = 8000) {
  const out = new Map<number, Details & { menuToday: boolean }>();
  if (!ids.length) return out;
  const today = localDay(new Date());
  const rows = await sql<DetailRow[]>`select place_id, to_char(day, 'YYYY-MM-DD') as day, data,
      (fetched_at > now() - interval '3 hours') as fresh from meal_details where place_id = any(${ids}::int[])`;
  const have = new Map(rows.map((r) => [r.place_id, r]));
  const todo: number[] = [];
  for (const id of ids) {
    const r = have.get(id);
    if (r) out.set(id, { ...r.data, menuToday: r.day === today });
    if (!r || !r.fresh || r.day !== today) todo.push(id);
  }
  const until = Date.now() + budgetMs;
  const one = async (id: number) => {
    const left = until - Date.now();
    if (left < 1500) return;
    try {
      const d = parseDetails(await get(`/sl/restaurant/Details/${id}`, Math.min(left, 10_000)));
      await sql`insert into meal_details (place_id, day, data) values (${id}, ${today}, ${sql.json(d)})
        on conflict (place_id) do update set day = excluded.day, data = excluded.data, fetched_at = now()`;
      out.set(id, { ...d, menuToday: true });
    } catch (e) {
      console.warn(`Student meals page ${id} failed:`, e instanceof Error ? e.message : e);
    }
  };
  for (let i = 0; i < todo.length; i += 4) await Promise.all(todo.slice(i, i + 4).map(one));
  // An old copy still has the hours, but not today's menu.
  for (const [id, d] of out) if (!d.menuToday) out.set(id, { ...d, menu: [], noMenu: false });
  return out;
}

export function cleanPrefs(v: unknown): MealPrefs {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const favs = Array.isArray(o.favs) ? o.favs.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 50) : [];
  const city = typeof o.city === "string" && o.city.trim() ? o.city.trim().slice(0, 60) : null;
  return { favs: [...new Set(favs)], card: o.card === true, city };
}

export async function mealMonth(sql: Sql, userId: string) {
  const today = localDay(new Date());
  const month = today.slice(0, 7);
  const [m] = await sql<{ n: number; paid: string | null; subsidy: string | null }[]>`
    select count(*)::int as n, sum(supplement) as paid, sum(greatest(price - supplement, 0)) as subsidy
    from meal_log where user_id = ${userId} and to_char(day, 'YYYY-MM') = ${month}`;
  const [t] = await sql<{ place_id: number | null; place_name: string; supplement: string | null }[]>`
    select place_id, place_name, supplement from meal_log where user_id = ${userId} and day = ${today}`;
  const [y, mo] = month.split("-").map(Number);
  return {
    month: {
      key: month,
      count: m?.n ?? 0,
      paid: Number(m?.paid ?? 0),
      subsidy: Number(m?.subsidy ?? 0),
      days: new Date(Date.UTC(y, mo, 0)).getUTCDate(),
    },
    today: t ? { placeId: t.place_id, name: t.place_name, supplement: Number(t.supplement ?? 0) } : null,
  };
}

/** Restaurants to show: near a point (within 30 km), or in a city; favourites always, at the top. */
export function pick(places: Place[], opts: { at: [number, number] | null; city: string | null; favs: number[]; max?: number }) {
  const max = opts.max ?? 30;
  const withKm = places.map((p) => ({ ...p, km: opts.at ? distKm(opts.at, [p.lat, p.lon]) : null }));
  let list: typeof withKm;
  if (opts.city) {
    list = withKm
      .filter((p) => p.city.toLowerCase() === opts.city!.toLowerCase())
      .sort((a, b) => (a.km ?? 0) - (b.km ?? 0) || a.supplement - b.supplement || a.name.localeCompare(b.name));
  } else if (opts.at) {
    list = withKm.filter((p) => p.km! <= 30).sort((a, b) => a.km! - b.km!);
  } else list = [];
  // Favourites first, wherever they are.
  const favs = withKm.filter((p) => opts.favs.includes(p.id)).sort((a, b) => (a.km ?? 0) - (b.km ?? 0));
  return [...favs, ...list.filter((p) => !opts.favs.includes(p.id)).slice(0, max)];
}

/** Cities with how many restaurants each, biggest first (for the place picker). */
export function cities(places: Place[]) {
  const n = new Map<string, number>();
  for (const p of places) if (p.city) n.set(p.city, (n.get(p.city) ?? 0) + 1);
  return [...n].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "sl"));
}
