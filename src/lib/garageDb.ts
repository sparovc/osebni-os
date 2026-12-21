import { db } from "./db";
import { fuelStale, fuelView, savedFuel } from "./fuelDb";
import { groqChat, groqConfigured } from "./groq";
import { fetchPublicText } from "./safeFetch";
import { sendToUser } from "./push";
import {
  FUEL_PRICES,
  FUEL_PRICES_FROM,
  FUELS,
  VIGNETTE,
  parseAdHtml,
  parseAdText,
  pageText,
  trustAi,
  type AdFields,
  type Fuel,
} from "./garage";

export type GaragePrefs = { kmYear: number; fuelPrices: Partial<Record<Fuel, number>> };
export const DEFAULT_KM_YEAR = 10_000;
export type CarCosts = {
  insurance?: number | null;
  maintenance?: number | null;
  fees?: number | null;
  depreciation?: number | null;
  basis?: "target" | "cheapest" | "average" | "paid";
};

export type Ad = {
  id: string;
  car_id: string;
  url: string | null;
  title: string;
  price: number | null;
  year: number | null;
  km: number | null;
  fuel: Fuel | null;
  power_kw: number | null;
  location: string | null;
  image: string | null;
  status: "active" | "sold" | "gone";
  auto_ok: boolean;
  checked_at: string | null;
  note: string | null;
  created_at: string;
  history: { at: string; price: number }[];
};
export type Service = {
  id: string;
  car_id: string;
  day: string;
  km: number | null;
  what: string;
  cost: number | null;
  next_day: string | null;
  next_km: number | null;
};
export type Car = {
  id: string;
  name: string;
  years: string | null;
  target_price: number | null;
  fuel: Fuel;
  consumption: number | null;
  engine_cc: number | null;
  costs: CarCosts;
  owned: boolean;
  bought_price: number | null;
  bought_on: string | null;
  bought_km: number | null;
  km_now: number | null;
  note: string | null;
  ads: Ad[];
  service: Service[];
};

export const LIMITS = { cars: 30, ads: 200, service: 500, history: 100 };

const n = (v: unknown) => (v == null ? null : Number(v));

export function cleanPrefs(v: unknown): GaragePrefs {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const km = Number(o.kmYear);
  const fp = (o.fuelPrices && typeof o.fuelPrices === "object" ? o.fuelPrices : {}) as Record<string, unknown>;
  const fuelPrices: Partial<Record<Fuel, number>> = {};
  for (const f of FUELS) {
    const p = Number(fp[f]);
    if (Number.isFinite(p) && p > 0 && p < 10) fuelPrices[f] = Math.round(p * 1000) / 1000;
  }
  return { kmYear: Number.isFinite(km) && km >= 0 && km <= 200_000 ? Math.round(km) : DEFAULT_KM_YEAR, fuelPrices };
}

/** Everything on the Garage tab: cars with their ads (and price history) and service book. */
export async function loadGarage(userId: string) {
  const sql = await db();
  const [cars, ads, prices, service, [u]] = await Promise.all([
    sql`select id, name, years, target_price, fuel, consumption, engine_cc, costs, owned, bought_price,
          to_char(bought_on, 'YYYY-MM-DD') as bought_on, bought_km, km_now, note
        from garage_cars where user_id = ${userId} order by owned desc, created_at`,
    sql`select id, car_id, url, title, price, year, km, fuel, power_kw, location, image, status, auto_ok, checked_at, note, created_at
        from garage_ads where user_id = ${userId} order by status = 'active' desc, price nulls last, created_at`,
    sql`select p.ad_id, p.at, p.price from garage_prices p join garage_ads a on a.id = p.ad_id
        where a.user_id = ${userId} order by p.at`,
    sql`select id, car_id, to_char(day, 'YYYY-MM-DD') as day, km, what, cost,
          to_char(next_day, 'YYYY-MM-DD') as next_day, next_km
        from garage_service where user_id = ${userId} order by day desc, created_at desc`,
    sql`select garage_prefs, lat, lon, place from users where id = ${userId}`,
  ]);
  const fuel = await savedFuel().catch(() => null);
  const hist = new Map<string, { at: string; price: number }[]>();
  for (const p of prices) {
    const list = hist.get(p.ad_id) ?? [];
    list.push({ at: new Date(p.at).toISOString(), price: Number(p.price) });
    hist.set(p.ad_id, list);
  }
  const out: Car[] = cars.map((c) => ({
    id: c.id,
    name: c.name,
    years: c.years,
    target_price: n(c.target_price),
    fuel: (FUELS.includes(c.fuel) ? c.fuel : "petrol") as Fuel,
    consumption: n(c.consumption),
    engine_cc: c.engine_cc,
    costs: (c.costs ?? {}) as CarCosts,
    owned: c.owned,
    bought_price: n(c.bought_price),
    bought_on: c.bought_on,
    bought_km: c.bought_km,
    km_now: c.km_now,
    note: c.note,
    ads: ads
      .filter((a) => a.car_id === c.id)
      .map((a) => ({
        id: a.id,
        car_id: a.car_id,
        url: a.url,
        title: a.title,
        price: n(a.price),
        year: a.year,
        km: a.km,
        fuel: a.fuel,
        power_kw: a.power_kw,
        location: a.location,
        image: a.image,
        status: a.status,
        auto_ok: a.auto_ok,
        checked_at: a.checked_at ? new Date(a.checked_at).toISOString() : null,
        note: a.note,
        created_at: new Date(a.created_at).toISOString(),
        history: hist.get(a.id) ?? [],
      })),
    service: service
      .filter((s) => s.car_id === c.id)
      .map((s) => ({ ...s, cost: n(s.cost) }) as Service),
  }));
  return {
    cars: out,
    prefs: cleanPrefs(u?.garage_prefs),
    defaults: {
      // Today's typical price at Slovenian stations (goriva.si) where known, else the last regulated price.
      fuelPrices: {
        ...FUEL_PRICES,
        ...Object.fromEntries(Object.entries(fuel?.summary ?? {}).map(([k, v]) => [k, v.median])),
      } as Record<Fuel, number | null>,
      fuelPricesFrom: FUEL_PRICES_FROM,
      vignette: VIGNETTE,
      kmYear: DEFAULT_KM_YEAR,
    },
    fuel: fuelView(fuel, u?.lat == null ? null : Number(u.lat), u?.lon == null ? null : Number(u.lon)),
    place: (u?.place as string | null) ?? null,
    fuelStale: fuelStale(fuel),
    ai: groqConfigured(),
  };
}

/** Stores a price in an ad's history when it differs from the last one (max 100 per ad). */
export async function notePrice(adId: string, price: number | null) {
  if (price == null) return;
  const sql = await db();
  const [last] = await sql`select price from garage_prices where ad_id = ${adId} order by at desc limit 1`;
  if (last && Number(last.price) === price) return;
  await sql`insert into garage_prices (ad_id, price) values (${adId}, ${price})`;
  await sql`delete from garage_prices where ad_id = ${adId} and at < (
    select at from garage_prices where ad_id = ${adId} order by at desc offset ${LIMITS.history - 1} limit 1)`;
}

const AI_PROMPT = `You read a used-car ad (often Slovenian or German). Return JSON only:
{"title": string|null, "price": number|null, "year": number|null, "km": number|null, "fuel": "petrol"|"diesel"|"lpg"|"electric"|null, "powerKw": number|null, "location": string|null}
- title: make, model and version, e.g. "BMW 320d Touring".
- price: the full asking price in euros, never a monthly rate or a leasing instalment.
- year: year of first registration. km: odometer reading.
- fuel: hybrids are "petrol". powerKw: power in kW (convert hp/KM/PS × 0.7355).
- location: town of the seller if given.
Use null for anything the text does not say. Never guess.`;

async function aiRead(text: string): Promise<Partial<AdFields>> {
  if (!groqConfigured() || text.trim().length < 20) return {};
  const reply = await groqChat(
    [
      { role: "system", content: AI_PROMPT },
      { role: "user", content: text.slice(0, 6000) },
    ],
    { json: true, temperature: 0, maxTokens: 300, timeoutMs: 15_000 },
  );
  if (!reply) return {};
  try {
    return trustAi(JSON.parse(reply), text);
  } catch {
    return {};
  }
}

const filled = (o: Partial<AdFields>) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== "")) as Partial<AdFields>;

/**
 * Reads an ad from its link (if the site lets the server in) and/or from text the user pasted.
 * Returns the fields found and whether the page itself could be read.
 */
export async function readAd(input: { url?: string; text?: string }) {
  let fields: AdFields = parseAdText("");
  let page: "ok" | "failed" | "none" = "none";
  let pageError: string | null = null;
  if (input.url) {
    try {
      const html = await fetchPublicText(input.url, {
        accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        what: "page",
        timeoutMs: 8000,
        maxBytes: 3 * 1024 * 1024,
      });
      const fromPage = parseAdHtml(html);
      fields = { ...fields, ...filled(fromPage) };
      if (fields.price == null || fields.km == null || fields.year == null) {
        fields = { ...fields, ...filled(await aiRead(pageText(html))), ...filled(fromPage) };
      }
      page = fields.price != null || fields.km != null || fields.year != null ? "ok" : "failed";
      if (page === "failed") pageError = "the page had no price, km or year the server could read";
    } catch (e) {
      page = "failed";
      pageError = whyNot(e);
    }
  }
  if (input.text?.trim()) {
    const fromText = parseAdText(input.text);
    const ai = await aiRead(input.text);
    // Pasted text is what the user sees on the ad, so it wins over the page; the AI wins over the regex.
    fields = { ...fields, ...filled(fromText), ...filled(ai) };
  }
  return { fields, page, pageError };
}

/**
 * Reads an ad again and stores a new price. Called from the tab ("Check again") and once a day from
 * the pinger for ads whose page could be read before. Returns the old and new price.
 */
export async function recheckAd(userId: string, adId: string) {
  const sql = await db();
  const [ad] = await sql`select id, url, price, title, image from garage_ads where id = ${adId} and user_id = ${userId}`;
  if (!ad?.url) return { ok: false, error: "This ad has no link." };
  const { fields, page, pageError } = await readAd({ url: ad.url });
  const ok = page === "ok" && fields.price != null;
  const old = n(ad.price);
  await sql`update garage_ads set
      checked_at = now(), auto_ok = ${ok},
      price = coalesce(${ok ? fields.price : null}::numeric, price),
      image = coalesce(image, ${fields.image})
    where id = ${adId}`;
  if (ok) await notePrice(adId, fields.price);
  return { ok, old, price: ok ? fields.price : old, error: ok ? null : pageError };
}

/** For the pinger: ads read fine before and not checked for 20 h, a few per run. Push when a price drops. */
export async function recheckDueAds(max = 3) {
  const sql = await db();
  const due = await sql`
    select a.id, a.user_id, a.title, c.name as car, c.target_price from garage_ads a join garage_cars c on c.id = a.car_id
    where a.auto_ok and a.status = 'active' and a.url is not null
      and (a.checked_at is null or a.checked_at < now() - interval '20 hours')
    order by a.checked_at nulls first limit ${max}`;
  let drops = 0;
  for (const a of due) {
    const r = await recheckAd(a.user_id, a.id);
    if (r.ok && r.old != null && r.price != null && r.price < r.old) {
      drops++;
      const target = n(a.target_price);
      await sendToUser(a.user_id, {
        title: `Price drop: ${a.car}`,
        body: `${a.title}: ${eur(r.price)} (was ${eur(r.old)})${target != null && r.price <= target ? " · under your target" : ""}`,
        url: "/#garage",
        tag: `garage-${a.id}`,
      });
    }
  }
  return { checked: due.length, drops };
}

/** Why a page couldn't be read, in a few plain words. */
function whyNot(e: unknown) {
  const m = String((e as Error)?.message ?? e);
  const code = String((e as { cause?: { code?: string } })?.cause?.code ?? "");
  if (/HTTP (401|403|429)/.test(m)) return `the site blocks servers, ${m.match(/HTTP \d+/)![0]}`;
  if (/HTTP \d+/.test(m)) return `the site answered ${m.match(/HTTP \d+/)![0]}`;
  if (/timeout|aborted/i.test(m)) return "the site didn't answer in time";
  if (/ENOTFOUND|EAI_AGAIN/.test(m + code)) return "the site couldn't be reached";
  if (/ECONNRESET|ECONNREFUSED|fetch failed/i.test(m + code)) return "the site closed the connection";
  return m.slice(0, 100);
}

const eur = (v: number) => `${v.toLocaleString("de-DE", { maximumFractionDigits: 0 })} €`;
