import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body, DAY_RE } from "@/lib/http";
import { distKm, localDay } from "@/lib/meals";
import { allPlaces, cities, cleanPrefs, mealMonth, pick, placeDetails, type PlaceOut } from "@/lib/mealsDb";

export const dynamic = "force-dynamic";

const coord = (v: string | null, lim: number) => {
  const n = v === null || v === "" ? NaN : Number(v);
  return Number.isFinite(n) && Math.abs(n) <= lim ? n : null;
};

type UserRow = {
  meal_prefs: unknown;
  food_avoid: string | null;
  here_lat: number | null;
  here_lon: number | null;
  here_place: string | null;
  here_fresh: boolean;
};

/**
 * GET: restaurants that take student meal vouchers near the device (?lat&lon), in a city (?city),
 * or near the last saved position; with hours and today's menu for the first few.
 * ?id=N: one restaurant's page (hours, menu); ?ids=a,b,c: up to 6 of them. ?card=1: only if the
 * Today card is on.
 */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const q = new URL(req.url).searchParams;
  const sql = await db();

  // ?ids=1,2,3: hours and menus for more restaurants, a few at a time, after the list is shown.
  if (q.has("ids")) {
    const ids = [...new Set((q.get("ids") ?? "").split(",").map(Number))].filter((n) => Number.isInteger(n) && n > 0).slice(0, 6);
    const got = await placeDetails(sql, ids, 9000);
    return Response.json({ details: Object.fromEntries(got) });
  }
  const id = Number(q.get("id"));
  if (q.has("id")) {
    if (!Number.isInteger(id) || id <= 0) return bad("Unknown restaurant.");
    const d = (await placeDetails(sql, [id], 12_000)).get(id);
    if (!d) return bad("studentska-prehrana.si didn't answer. Try again in a minute.", 502);
    return Response.json({ id, details: d });
  }

  const [me] = await sql<UserRow[]>`select meal_prefs, food_avoid, here_lat, here_lon, here_place,
      (here_at > now() - interval '48 hours') as here_fresh from users where id = ${u.id}`;
  const prefs = cleanPrefs(me?.meal_prefs);
  const card = q.get("card") === "1";
  if (card && !prefs.card) return Response.json({ card: false });

  const lat = coord(q.get("lat"), 90);
  const lon = coord(q.get("lon"), 180);
  const saved: [number, number] | null =
    me?.here_fresh && me.here_lat != null && me.here_lon != null ? [me.here_lat, me.here_lon] : null;
  const at: [number, number] | null = lat !== null && lon !== null ? [lat, lon] : saved;
  // A city picked on the page wins over the position; "near" (city=) goes back to the position.
  const city = q.has("city") ? q.get("city")!.trim().slice(0, 60) || null : at ? null : prefs.city;

  const all = await allPlaces(sql);
  const list = pick(all.places, { at, city, favs: prefs.favs, max: card ? 8 : 30 });
  const first = list.slice(0, 8).map((p) => p.id);
  const extra = prefs.favs.filter((f) => list.some((p) => p.id === f) && !first.includes(f)).slice(0, 4);
  const details = await placeDetails(sql, [...first, ...extra], card ? 6000 : 8000);
  const places: PlaceOut[] = list.map((p) => ({ ...p, details: details.get(p.id) ?? null }));

  const label = city
    ? city
    : at
      ? saved && me?.here_place && distKm(at, saved) < 1.5
        ? `near ${me.here_place}`
        : lat !== null
          ? "near you"
          : `near ${me?.here_place || "your last position"}`
      : null;
  return Response.json({
    card: prefs.card,
    where: { label, city, at },
    places,
    cities: cities(all.places),
    prefs,
    avoid: me?.food_avoid ?? "",
    stale: all.stale,
    error: all.error,
    ...(await mealMonth(sql, u.id)),
  });
}

/** { placeId }: "I ate here today" (one subsidised meal a day, so it replaces today's). */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const id = Number(b.placeId);
  if (!Number.isInteger(id) || id <= 0) return bad("Unknown restaurant.");
  const sql = await db();
  const [p] = await sql<{ name: string; price: string | null; supplement: string | null }[]>`
    select name, price, supplement from meal_places where id = ${id}`;
  if (!p) return bad("Unknown restaurant.");
  const day = localDay(new Date());
  await sql`insert into meal_log (user_id, day, place_id, place_name, price, supplement)
    values (${u.id}, ${day}, ${id}, ${p.name}, ${p.price}, ${p.supplement})
    on conflict (user_id, day) do update set place_id = excluded.place_id, place_name = excluded.place_name,
      price = excluded.price, supplement = excluded.supplement, created_at = now()`;
  return Response.json(await mealMonth(sql, u.id));
}

/** ?day=YYYY-MM-DD (default today): undo a meal. */
export async function DELETE(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const day = new URL(req.url).searchParams.get("day") || localDay(new Date());
  if (!DAY_RE.test(day)) return bad("Invalid date.");
  const sql = await db();
  await sql`delete from meal_log where user_id = ${u.id} and day = ${day}`;
  return Response.json(await mealMonth(sql, u.id));
}

/** { favs?, card?, city? }: settings for this tab. */
export async function PUT(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const sql = await db();
  const [me] = await sql<{ meal_prefs: unknown }[]>`select meal_prefs from users where id = ${u.id}`;
  const prefs = cleanPrefs({ ...cleanPrefs(me?.meal_prefs), ...b });
  await sql`update users set meal_prefs = ${sql.json(prefs)} where id = ${u.id}`;
  return Response.json({ prefs });
}
