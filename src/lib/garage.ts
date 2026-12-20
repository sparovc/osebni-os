/**
 * Garage: cars the user wants, ads for them, the cost of owning one and a service book.
 * Pure helpers (no database), so they can be tested.
 */

export type Fuel = "petrol" | "diesel" | "lpg" | "electric";
export const FUELS: Fuel[] = ["petrol", "diesel", "lpg", "electric"];
export const FUEL_LABEL: Record<Fuel, string> = {
  petrol: "Petrol",
  diesel: "Diesel",
  lpg: "LPG",
  electric: "Electric",
};
/** Litres per 100 km, or kWh for an electric car. */
export const UNIT: Record<Fuel, string> = { petrol: "l", diesel: "l", lpg: "l", electric: "kWh" };

/**
 * Slovenian pump prices from 15 Dec 2026, the day price regulation ended (petrol 95 and diesel, per
 * litre). Stations now set prices freely, so the user can change them. LPG and electricity: no
 * single price, the user adds theirs.
 */
export const FUEL_PRICES: Record<Fuel, number | null> = {
  petrol: 1.523,
  diesel: 1.669,
  lpg: null,
  electric: null,
};
export const FUEL_PRICES_FROM = "15 Dec 2026";

/** Annual e-vignette for a car (category 2A), 2026. */
export const VIGNETTE = 117.5;

/**
 * Annual road-use charge (letna dajatev) for a passenger car, from the engine size. The decree gives
 * a rate per day (Uredba o letni dajatvi za uporabo vozil v cestnem prometu, 1 Jan 2025); this is
 * that rate × 365. Unknown for electric cars and when the engine size isn't given.
 */
const ROAD_BANDS: [maxCc: number, perDay: number][] = [
  [1350, 0.169863],
  [1800, 0.263014],
  [2500, 0.419178],
  [3000, 0.772603],
  [4000, 1.238356],
  [Infinity, 1.547945],
];
export function roadCharge(cc: number | null | undefined, fuel: Fuel): number | null {
  if (fuel === "electric" || !cc || cc <= 0) return null;
  const band = ROAD_BANDS.find(([max]) => cc <= max)!;
  return Math.round(band[1] * 365 * 100) / 100;
}

export type CostInput = {
  price: number | null; // what the car costs (an ad's price, the target or what was paid)
  kmYear: number; // km driven a year
  consumption: number | null; // l or kWh per 100 km
  fuel: Fuel;
  fuelPrice: number | null; // € per l or kWh
  cc: number | null; // engine size, for the road-use charge
  insurance: number | null; // € a year (the user's own quote)
  maintenance: number | null; // € a year: service, tyres, repairs
  fees: number | null; // € a year: technical inspection and registration fees
  depreciation: number | null; // % of the price lost a year
};

export type CostLine = { key: string; label: string; year: number | null; note?: string };

/** What a car costs a year, line by line. A line the user hasn't filled in has year = null. */
export function ownershipCost(c: CostInput) {
  const fuelYear =
    c.consumption && c.fuelPrice ? (c.kmYear / 100) * c.consumption * c.fuelPrice : null;
  const road = roadCharge(c.cc, c.fuel);
  const lines: CostLine[] = [
    {
      key: "fuel",
      label: c.fuel === "electric" ? "Electricity" : "Fuel",
      year: fuelYear,
      note:
        fuelYear == null
          ? !c.consumption
            ? "add consumption"
            : `add the price per ${UNIT[c.fuel]}`
          : `${fmtN(c.kmYear)} km × ${fmtN(c.consumption!, 1)} ${UNIT[c.fuel]}/100 km × ${c.fuelPrice!.toFixed(3)} €`,
    },
    {
      key: "road",
      label: "Road-use charge",
      year: road,
      note: road == null ? (c.fuel === "electric" ? "check for electric cars" : "add engine size") : `${fmtN(c.cc!)} cm³`,
    },
    { key: "vignette", label: "Motorway vignette", year: VIGNETTE, note: "annual, 2026" },
    { key: "insurance", label: "Insurance", year: c.insurance, note: c.insurance == null ? "add your quote" : undefined },
    { key: "maintenance", label: "Service, tyres, repairs", year: c.maintenance, note: c.maintenance == null ? "add an estimate" : undefined },
    { key: "fees", label: "Inspection and registration", year: c.fees, note: c.fees == null ? "add the fees" : undefined },
    {
      key: "depreciation",
      label: "Loss of value",
      year: c.price != null && c.depreciation != null ? (c.price * c.depreciation) / 100 : null,
      note:
        c.price == null
          ? "needs a price"
          : c.depreciation == null
            ? "add % a year"
            : `${fmtN(c.depreciation, 1)} % of ${fmtN(c.price)} €`,
    },
  ];
  const year = lines.reduce((s, l) => s + (l.year ?? 0), 0);
  return {
    lines,
    year: round2(year),
    month: round2(year / 12),
    perKm: c.kmYear > 0 ? Math.round((year / c.kmYear) * 1000) / 1000 : null,
    missing: lines.filter((l) => l.year == null).map((l) => l.label),
  };
}

const round2 = (v: number) => Math.round(v * 100) / 100;
function fmtN(v: number, digits = 0) {
  return v.toLocaleString("en-GB", { maximumFractionDigits: digits });
}

/* ---------- reading an ad ---------- */

export type AdFields = {
  title: string | null;
  price: number | null;
  year: number | null;
  km: number | null;
  fuel: Fuel | null;
  powerKw: number | null;
  location: string | null;
  image: string | null;
};

const EMPTY: AdFields = { title: null, price: null, year: null, km: null, fuel: null, powerKw: null, location: null, image: null };

/** "7.900", "7 900", "7,900", "12.345,00" → 7900 / 12345. */
export function amount(s: string): number | null {
  const t = s.replace(/[\s\u00a0\u202f]/g, "");
  let v: number;
  if (/^\d{1,3}([.,]\d{3})+([.,]\d{1,2})?$/.test(t)) {
    // thousands separators, maybe cents after the last mark
    const cents = t.match(/[.,](\d{1,2})$/);
    const whole = cents ? t.slice(0, -cents[0].length) : t;
    v = Number(whole.replace(/[.,]/g, ""));
  } else if (/^\d+([.,]\d{1,2})?$/.test(t)) {
    v = Number(t.replace(",", "."));
  } else return null;
  return Number.isFinite(v) ? v : null;
}

// A number, never starting inside another one ("2012 150.000 km" is 2012 and 150 000).
/** A number typed in a form: money and km may have thousands marks ("8.900", "187 500"). */
export function typedNumber(t: string, thousands = true): number | null {
  const s = t.trim().replace(/[\s\u00a0\u202f€]/g, "");
  if (s === "") return null;
  if (thousands) {
    const v = amount(s);
    if (v != null) return v;
  }
  const v = Number(s.replace(",", "."));
  return Number.isFinite(v) ? v : NaN;
}

const NUM = String.raw`(?<![\d.,])(?:\d{1,3}(?:[.,\s\u00a0\u202f]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)`;

/** The car's price: a sum in euros, preferring one named "cena"/"price"/"Preis", never a monthly rate. */
function findPrice(text: string): number | null {
  const re = new RegExp(String.raw`(?:€|\bEUR)\s*(${NUM})|(${NUM})\s*(?:€|EUR(?![a-z]))`, "gi");
  const found: { v: number; at: number; named: boolean }[] = [];
  for (const m of text.matchAll(re)) {
    const v = amount(m[1] ?? m[2]);
    if (v == null || v < 300 || v > 2_000_000) continue;
    const after = text.slice(m.index! + m[0].length, m.index! + m[0].length + 14).toLowerCase();
    if (/^\s*(\/|na)\s*(mes|month|monat|mo\b)/.test(after) || /^\s*\/\s*(mes|m)/.test(after)) continue;
    const before = text.slice(Math.max(0, m.index! - 40), m.index!).toLowerCase();
    if (/(mesečn|obrok|rata|leasing|monthly|monatl)/.test(before)) continue;
    found.push({ v, at: m.index!, named: /(cena|price|preis|prodajna)/.test(before) });
  }
  return (found.find((f) => f.named) ?? found[0])?.v ?? null;
}

function findKm(text: string): number | null {
  const named = text.match(
    new RegExp(String.raw`(?:prevoženi|prevozeni|kilometri|kilometrina|mileage|kilometerstand|km\s*stanje|odometer)[^\d\n]{0,25}(${NUM})`, "i"),
  );
  if (named) {
    const v = amount(named[1]);
    if (v != null && v < 2_000_000) return Math.round(v);
  }
  let best: number | null = null;
  for (const m of text.matchAll(new RegExp(String.raw`(${NUM})\s*km\b(?!\s*\/\s*h)`, "gi"))) {
    const before = text.slice(Math.max(0, m.index! - 6), m.index!);
    if (/\/\s*$/.test(before) || /100\s*$/.test(before)) continue; // "/100 km"
    const v = amount(m[1]);
    if (v == null || v >= 2_000_000 || v < 100) continue;
    if (best == null || v > best) best = Math.round(v);
  }
  return best;
}

function findYear(text: string): number | null {
  const m = text.match(
    /(?:letnik|prva\s+registracija|1\.\s*registracija|first\s+registration|erstzulassung|\bEZ\b|model\s+year|year)[^\d\n]{0,20}(?:\d{1,2}\s*[./]\s*)?((?:19|20)\d{2})/i,
  );
  if (!m) return null;
  const y = Number(m[1]);
  return y >= 1950 && y <= new Date().getFullYear() + 1 ? y : null;
}

function findPower(text: string): number | null {
  const kw = text.match(/(\d{2,3})\s*kW\b/);
  if (kw) return Number(kw[1]);
  const hp = text.match(/(\d{2,4})\s*(?:KM|PS|hp|HP|KS)\b/);
  return hp ? Math.round(Number(hp[1]) * 0.7355) : null;
}

/** One word or short phrase ("Diesel", "bencinski motor", "Elektro") → fuel. */
export function fuelWord(s: string): Fuel | null {
  const t = s.toLowerCase();
  if (/(dizel|diesel)/.test(t)) return "diesel";
  if (/(hibrid|hybrid|bencin|benzin|petrol|gasoline)/.test(t)) return "petrol";
  if (/(lpg|avtoplin|autogas|plin)/.test(t)) return "lpg";
  if (/(elektr|electric)/.test(t)) return "electric";
  return null;
}

/** The fuel named in an ad: a "Gorivo:"/"Fuel:" field first, then words such as "320d" or "TSI". */
export function findFuel(text: string): Fuel | null {
  const t = text.toLowerCase();
  const field = t.match(/(?:vrsta goriva|gorivo|fuel(?: type)?|kraftstoff(?:art)?)\s*[:\-]?\s*([a-zščžäöü\- ]{3,30})/);
  const f = field ? fuelWord(field[1]) : null;
  if (f) return f;
  if (/(dizel|diesel|\btdi\b|\bcdi\b|\bhdi\b|\bcrdi\b|\bdci\b|\b\d{3}d\b)/.test(t)) return "diesel";
  if (/(bencin|benzin|petrol|gasoline|hibrid|hybrid|\btsi\b|\btfsi\b|vtec|skyactiv-g)/.test(t)) return "petrol";
  if (/(avtoplin|autogas|\blpg\b)/.test(t)) return "lpg";
  // not "elektri…" alone: ads list "električni pomik stekel" (electric windows)
  if (/(električni avto|elektroavto|electric car|\bbev\b|100\s*% električ)/.test(t)) return "electric";
  return null;
}

/** Reads what it can from an ad's text (copied from the page): price, year, km, power, fuel. */
export function parseAdText(text: string): AdFields {
  const t = text.replace(/\r/g, "").slice(0, 20_000);
  const first = t.split("\n").map((l) => l.trim()).find((l) => l.length >= 4) ?? null;
  return {
    ...EMPTY,
    title: first ? cleanTitle(first) : null,
    price: findPrice(t),
    year: findYear(t),
    km: findKm(t),
    fuel: findFuel(t),
    powerKw: findPower(t),
    location: findPlace(t),
  };
}

/** "Lokacija: Kranj", "Kraj ogleda: Ljubljana", "Standort: Graz". */
function findPlace(text: string): string | null {
  const m = text.match(/(?:lokacija|kraj ogleda|kraj vozila|location|standort|fahrzeugstandort)\s*[:\-]\s*([^\n,|;]{2,40})/i);
  return m ? m[1].trim() : null;
}

export function cleanTitle(s: string) {
  return decode(s)
    .replace(/\s*[-|–]\s*(avto\.net|mobile\.de|autoscout24.*|bolha.*|willhaben.*)\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);
}

function decode(s: string) {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function meta(html: string, prop: string): string | null {
  const re = new RegExp(
    `<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']*)["']|<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${prop}["']`,
    "i",
  );
  const m = html.match(re);
  return m ? decode(m[1] ?? m[2]).trim() || null : null;
}

type Json = Record<string, unknown>;
function ldObjects(html: string): Json[] {
  const out: Json[] = [];
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const j = JSON.parse(m[1].trim());
      const walk = (v: unknown) => {
        if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === "object") {
          out.push(v as Json);
          if ((v as Json)["@graph"]) walk((v as Json)["@graph"]);
        }
      };
      walk(j);
    } catch {
      // a broken block: skip it
    }
  }
  return out;
}

const num = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") return amount(v.replace(/[^\d.,\s]/g, "").trim());
  return null;
};
const typeOf = (o: Json) => [o["@type"]].flat().map(String).join(" ");

/** Reads an ad page: structured data (schema.org) first, then the page's meta tags and text. */
export function parseAdHtml(html: string): AdFields {
  const car = ldObjects(html).find((o) => /\b(Car|Vehicle|Motorcycle|Product)\b/.test(typeOf(o)));
  const fields: AdFields = { ...EMPTY };
  if (car) {
    fields.title = typeof car.name === "string" ? cleanTitle(car.name) : null;
    const offers = [car.offers].flat()[0] as Json | undefined;
    const spec = offers?.priceSpecification as Json | undefined;
    fields.price = num(offers?.price ?? spec?.price);
    const odo = car.mileageFromOdometer as Json | string | undefined;
    fields.km = num(typeof odo === "object" && odo ? odo.value : odo);
    const yr = String(car.vehicleModelDate ?? car.dateVehicleFirstRegistered ?? car.productionDate ?? car.modelDate ?? "");
    const y = yr.match(/(?:19|20)\d{2}/);
    fields.year = y ? Number(y[0]) : null;
    fields.fuel = typeof car.fuelType === "string" ? fuelWord(car.fuelType) : null;
    const eng = [car.vehicleEngine].flat()[0] as Json | undefined;
    const pw = eng?.enginePower as Json | undefined;
    const pv = num(pw?.value);
    if (pv) fields.powerKw = /BHP|HP|PS/i.test(String(pw?.unitCode ?? "")) ? Math.round(pv * 0.7355) : Math.round(pv);
    const img = [car.image].flat()[0] as string | Json | undefined;
    fields.image = typeof img === "string" ? img : typeof img?.url === "string" ? img.url : null;
  }
  const text = pageText(html);
  const fromText = parseAdText(text);
  const title = meta(html, "og:title") ?? html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? null;
  return {
    title: fields.title ?? (title ? cleanTitle(title) : null),
    price: fields.price ?? findPrice(`${meta(html, "og:description") ?? ""}\n${text}`),
    year: fields.year ?? fromText.year,
    km: fields.km ?? fromText.km,
    fuel: fields.fuel ?? fromText.fuel ?? findFuel(title ?? ""),
    powerKw: fields.powerKw ?? fromText.powerKw,
    location: null,
    image: httpsOnly(fields.image ?? meta(html, "og:image")),
  };
}

/** A page's visible text, one block per line. */
export function pageText(html: string) {
  return decode(
    html
      .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d|td|th|dd|dt)>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/\n\s*\n+/g, "\n");
}

const httpsOnly = (u: string | null) => (u && /^https:\/\/[^\s"'<>]+$/i.test(u) ? u.slice(0, 500) : null);

/** Checks numbers an AI read from an ad's text: each one must appear in the text. */
export function trustAi(ai: Partial<Record<keyof AdFields, unknown>>, text: string): Partial<AdFields> {
  const digits = text.replace(/[^\d]/g, " ").replace(/\s+/g, " ");
  const plain = text.replace(/[.,\s\u00a0\u202f']/g, "");
  const seen = (n: number) => plain.includes(String(Math.round(n))) || digits.includes(String(Math.round(n)));
  const out: Partial<AdFields> = {};
  const n = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" ? amount(v) : null);
  const price = n(ai.price);
  if (price != null && price >= 300 && price < 2_000_000 && seen(price)) out.price = price;
  const km = n(ai.km);
  if (km != null && km >= 0 && km < 2_000_000 && seen(km)) out.km = Math.round(km);
  const year = n(ai.year);
  if (year != null && year >= 1950 && year <= new Date().getFullYear() + 1 && seen(year)) out.year = year;
  const kw = n(ai.powerKw);
  if (kw != null && kw > 10 && kw < 1200) out.powerKw = Math.round(kw);
  if (typeof ai.fuel === "string" && FUELS.includes(ai.fuel as Fuel)) out.fuel = ai.fuel as Fuel;
  if (typeof ai.title === "string" && ai.title.trim()) out.title = cleanTitle(ai.title);
  if (typeof ai.location === "string" && ai.location.trim()) out.location = ai.location.trim().slice(0, 80);
  return out;
}

/* ---------- watching ads ---------- */

export type PricePoint = { at: string; price: number };

/** The last price change of an ad: e.g. 8 300 → 7 900 = −400. Null when it never changed. */
export function lastChange(history: PricePoint[]) {
  const h = [...history].sort((a, b) => a.at.localeCompare(b.at));
  for (let i = h.length - 1; i > 0; i--) {
    if (h[i].price !== h[i - 1].price) {
      return { from: h[i - 1].price, to: h[i].price, diff: round2(h[i].price - h[i - 1].price), at: h[i].at };
    }
  }
  return null;
}

/** Ads of one car still for sale: how many, the average, the cheapest and how many at or under the target. */
export function modelStats(ads: { price: number | null; status: string }[], target: number | null) {
  const live = ads.filter((a) => a.status === "active" && a.price != null).map((a) => a.price!);
  if (!live.length) return { count: 0, avg: null, min: null, underTarget: 0, vsTarget: null };
  const avg = round2(live.reduce((s, v) => s + v, 0) / live.length);
  return {
    count: live.length,
    avg,
    min: Math.min(...live),
    underTarget: target == null ? 0 : live.filter((p) => p <= target).length,
    vsTarget: target == null ? null : round2(avg - target),
  };
}

/** A service entry that is due: by date within 30 days (or past), or within 1 000 km of the car's km. */
export function serviceDue(
  s: { next_day: string | null; next_km: number | null },
  today: string,
  carKm: number | null,
) {
  const soon = new Date(`${today}T12:00:00Z`);
  soon.setUTCDate(soon.getUTCDate() + 30);
  const byDay = s.next_day != null && s.next_day <= soon.toISOString().slice(0, 10);
  const byKm = s.next_km != null && carKm != null && carKm >= s.next_km - 1000;
  return byDay || byKm;
}
