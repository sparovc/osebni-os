import { db } from "@/lib/db";
import { after } from "next/server";
import { refreshFuel } from "@/lib/fuelDb";
import { requireUser } from "@/lib/auth";
import { bad, body, optDay, str, UUID_RE } from "@/lib/http";
import { normalizeCalendarUrl } from "@/lib/safeFetch";
import { FUELS, typedNumber, type Fuel } from "@/lib/garage";
import { cleanPrefs, LIMITS, loadGarage, notePrice } from "@/lib/garageDb";

export const dynamic = "force-dynamic";

/**
 * A number in [min, max]: null when empty, undefined when it isn't one. Typed money and km may have
 * thousands marks ("8.900"); a decimal value (consumption, %) is read with "," or "." as the point.
 */
function num(v: unknown, min: number, max: number, digits = 2, decimal = false): number | null | undefined {
  if (v === null || v === "" || v === undefined) return null;
  const x = typeof v === "number" ? v : typedNumber(String(v), !decimal);
  if (x == null) return null;
  if (!Number.isFinite(x) || x < min || x > max) return undefined;
  const f = 10 ** digits;
  return Math.round(x * f) / f;
}
const fuel = (v: unknown): Fuel | null => (FUELS.includes(v as Fuel) ? (v as Fuel) : null);
const https = (v: unknown) => {
  const s = str(v, 1000);
  if (!s) return null;
  const u = normalizeCalendarUrl(s);
  return u ? u.toString() : undefined;
};

type Fields = Record<string, unknown>;

/** Checks the fields of a car; only those present in the body (for an update). */
function carFields(b: Fields, partial: boolean): Fields | string {
  const out: Fields = {};
  if (!partial || "name" in b) {
    const name = str(b.name, 80);
    if (!name) return "Give the car a name, e.g. “BMW E90 320d”.";
    out.name = name;
  }
  if ("years" in b) out.years = str(b.years, 20) || null;
  if ("note" in b) out.note = str(b.note, 300) || null;
  if ("fuel" in b) out.fuel = fuel(b.fuel) ?? "petrol";
  const nums: [string, number, number, number, boolean?][] = [
    ["target_price", 0, 2_000_000, 2],
    ["consumption", 0, 60, 2, true],
    ["engine_cc", 0, 9000, 0],
    ["bought_price", 0, 2_000_000, 2],
    ["bought_km", 0, 2_000_000, 0],
    ["km_now", 0, 2_000_000, 0],
  ];
  for (const [k, min, max, d, dec] of nums) {
    if (!(k in b)) continue;
    const v = num(b[k], min, max, d, dec);
    if (v === undefined) return `Check the number for ${k.replace(/_/g, " ")}.`;
    out[k] = v;
  }
  if ("bought_on" in b) {
    const d = optDay(b.bought_on);
    if (d === undefined) return "Check the date you bought it.";
    out.bought_on = d;
  }
  if ("owned" in b) out.owned = b.owned === true;
  if ("costs" in b) {
    const c = (b.costs && typeof b.costs === "object" ? b.costs : {}) as Fields;
    const costs: Fields = {};
    for (const [k, max] of [["insurance", 20_000], ["maintenance", 50_000], ["fees", 5000], ["depreciation", 60]] as const) {
      const v = num(c[k], 0, max, 2, k === "depreciation");
      if (v === undefined) return `Check the number for ${k}.`;
      costs[k] = v;
    }
    costs.basis = ["target", "cheapest", "average", "paid"].includes(String(c.basis)) ? c.basis : "target";
    out.costs = costs;
  }
  return out;
}

function adFields(b: Fields, partial: boolean): Fields | string {
  const out: Fields = {};
  if (!partial || "title" in b) {
    const t = str(b.title, 140);
    if (!t) return "Give the ad a title.";
    out.title = t;
  }
  if ("url" in b) {
    const u = https(b.url);
    if (u === undefined) return "The link must start with https://.";
    out.url = u;
  }
  const nums: [string, number, number, number][] = [
    ["price", 0, 2_000_000, 2],
    ["year", 1950, 2100, 0],
    ["km", 0, 2_000_000, 0],
    ["power_kw", 0, 1500, 0],
  ];
  for (const [k, min, max, d] of nums) {
    if (!(k in b)) continue;
    const v = num(b[k], min, max, d);
    if (v === undefined) return `Check the ${k === "power_kw" ? "power" : k}.`;
    out[k] = v;
  }
  if ("fuel" in b) out.fuel = fuel(b.fuel);
  if ("location" in b) out.location = str(b.location, 80) || null;
  if ("note" in b) out.note = str(b.note, 300) || null;
  if ("image" in b) out.image = https(b.image) || null;
  if ("status" in b) {
    if (!["active", "sold", "gone"].includes(String(b.status))) return "Unknown status.";
    out.status = b.status;
  }
  return out;
}

function serviceFields(b: Fields, partial: boolean): Fields | string {
  const out: Fields = {};
  if (!partial || "what" in b) {
    const w = str(b.what, 140);
    if (!w) return "Say what was done, e.g. “Oil and filters”.";
    out.what = w;
  }
  if (!partial || "day" in b) {
    const d = optDay(b.day);
    if (!d) return "Pick the date.";
    out.day = d;
  }
  if ("next_day" in b) {
    const d = optDay(b.next_day);
    if (d === undefined) return "Check the next date.";
    out.next_day = d;
  }
  for (const [k, max, d] of [["km", 2_000_000, 0], ["next_km", 2_000_000, 0], ["cost", 200_000, 2]] as const) {
    if (!(k in b)) continue;
    const v = num(b[k], 0, max, d);
    if (v === undefined) return `Check the ${k.replace("_", " ")}.`;
    out[k] = v;
  }
  return out;
}

export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const g = await loadGarage(u.id);
  // Fuel prices older than 6 hours are read again after this answer (the next visit shows them).
  if (g.fuelStale) after(() => refreshFuel());
  return Response.json(g);
}

/** Add { type: "car" | "ad" | "service", ... }. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const sql = await db();
  if (b.type === "car") {
    const f = carFields(b, false);
    if (typeof f === "string") return bad(f);
    const [{ c }] = await sql`select count(*)::int as c from garage_cars where user_id = ${u.id}`;
    if (c >= LIMITS.cars) return bad(`Your garage is full (${LIMITS.cars} cars).`);
    await sql`insert into garage_cars ${sql({ ...f, user_id: u.id })}`;
  } else if (b.type === "ad" || b.type === "service") {
    const carId = str(b.car_id, 40);
    if (!UUID_RE.test(carId)) return bad("Unknown car.");
    const [car] = await sql`select id from garage_cars where id = ${carId} and user_id = ${u.id}`;
    if (!car) return bad("Unknown car.");
    if (b.type === "ad") {
      const f = adFields(b, false);
      if (typeof f === "string") return bad(f);
      const [{ c }] = await sql`select count(*)::int as c from garage_ads where user_id = ${u.id}`;
      if (c >= LIMITS.ads) return bad(`You have ${LIMITS.ads} ads; delete a few first.`);
      const [ad] = await sql`insert into garage_ads ${sql({
        ...f,
        user_id: u.id,
        car_id: carId,
        auto_ok: b.page_ok === true && Boolean(f.url),
        checked_at: b.page_ok === true ? new Date() : null,
      })} returning id`;
      await notePrice(ad.id, (f.price as number | null) ?? null);
    } else {
      const f = serviceFields(b, false);
      if (typeof f === "string") return bad(f);
      const [{ c }] = await sql`select count(*)::int as c from garage_service where user_id = ${u.id}`;
      if (c >= LIMITS.service) return bad(`The service book is full (${LIMITS.service} entries).`);
      await sql`insert into garage_service ${sql({ ...f, user_id: u.id, car_id: carId })}`;
      // The car's km is at least what the latest service says.
      if (f.km != null) await sql`update garage_cars set km_now = greatest(coalesce(km_now, 0), ${f.km as number}) where id = ${carId}`;
    }
  } else return bad("Unknown type.");
  return Response.json(await loadGarage(u.id));
}

/** Change { type, id, ...fields } (only the fields sent). */
export async function PATCH(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const id = str(b.id, 40);
  if (!UUID_RE.test(id)) return bad("Unknown item.");
  const pick = { car: carFields, ad: adFields, service: serviceFields }[String(b.type) as "car" | "ad" | "service"];
  if (!pick) return bad("Unknown type.");
  const f = pick(b, true);
  if (typeof f === "string") return bad(f);
  if (!Object.keys(f).length) return bad("Nothing to change.");
  const sql = await db();
  const table = { car: "garage_cars", ad: "garage_ads", service: "garage_service" }[b.type as "car" | "ad" | "service"];
  const done = await sql`update ${sql(table)} set ${sql(f)} where id = ${id} and user_id = ${u.id} returning id`;
  if (!done.length) return bad("Unknown item.");
  if (b.type === "ad" && "price" in f) await notePrice(id, (f.price as number | null) ?? null);
  return Response.json(await loadGarage(u.id));
}

/** ?type=car|ad|service&id=… (a car takes its ads and service book with it). */
export async function DELETE(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const q = new URL(req.url).searchParams;
  const id = q.get("id") ?? "";
  const table = { car: "garage_cars", ad: "garage_ads", service: "garage_service" }[q.get("type") as "car" | "ad" | "service"];
  if (!table || !UUID_RE.test(id)) return bad("Unknown item.");
  const sql = await db();
  await sql`delete from ${sql(table)} where id = ${id} and user_id = ${u.id}`;
  return Response.json(await loadGarage(u.id));
}

/** Settings { kmYear, fuelPrices: { petrol, diesel, lpg, electric } } (empty price = the default). */
export async function PUT(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const prefs = cleanPrefs(b);
  const sql = await db();
  await sql`update users set garage_prefs = ${sql.json(prefs)} where id = ${u.id}`;
  return Response.json(await loadGarage(u.id));
}
