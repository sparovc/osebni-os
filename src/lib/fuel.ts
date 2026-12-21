/**
 * Fuel prices at Slovenian stations from goriva.si, the ministry's portal where every station must report
 * a price change before it applies (prices are free since 16 Dec 2026). Pure helpers, so they can be tested.
 */

export type FuelKind = "petrol" | "diesel" | "lpg";
/** goriva.si names: petrol 95, diesel, autogas. */
export const FUEL_CODES: Record<FuelKind, string> = { petrol: "95", diesel: "dizel", lpg: "avtoplin-lpg" };
const KINDS = Object.keys(FUEL_CODES) as FuelKind[];
// A price outside these is a typo at the station (goriva.si has had 0.001 € petrol).
const SANE: Record<FuelKind, [number, number]> = { petrol: [0.9, 3.5], diesel: [0.9, 3.5], lpg: [0.3, 2.5] };

export type Station = {
  id: number;
  name: string;
  address: string;
  lat: number;
  lon: number;
  prices: Partial<Record<FuelKind, number>>;
};

export type FuelStat = { median: number; low: number; count: number };
export type FuelSummary = Partial<Record<FuelKind, FuelStat>>;

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() ? Number(v) : NaN);

/** Stations from a goriva.si answer ({ results: [...] } or a list); bad rows and silly prices are left out. */
export function cleanStations(json: unknown): Station[] {
  const list = Array.isArray(json) ? json : json && typeof json === "object" && Array.isArray((json as { results?: unknown }).results) ? (json as { results: unknown[] }).results : [];
  const out: Station[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const id = num(r.pk);
    const lat = num(r.lat);
    const lon = num(r.lng);
    if (!Number.isInteger(id) || !(lat > 45 && lat < 47.2) || !(lon > 13 && lon < 17)) continue;
    const p = (r.prices && typeof r.prices === "object" ? r.prices : {}) as Record<string, unknown>;
    const prices: Station["prices"] = {};
    for (const k of KINDS) {
      const v = num(p[FUEL_CODES[k]]);
      if (v >= SANE[k][0] && v <= SANE[k][1]) prices[k] = Math.round(v * 1000) / 1000;
    }
    if (!Object.keys(prices).length) continue;
    out.push({
      id,
      name: typeof r.name === "string" ? r.name.trim().slice(0, 80) : "",
      address: typeof r.address === "string" ? r.address.trim().slice(0, 120) : "",
      lat: Math.round(lat * 1e5) / 1e5,
      lon: Math.round(lon * 1e5) / 1e5,
      prices,
    });
  }
  return out;
}

/** Adds stations to a list, once each (goriva.si pages can repeat a station). */
export function mergeStations(into: Map<number, Station>, more: Station[]) {
  for (const s of more) into.set(s.id, s);
  return into;
}

function median(v: number[]) {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** The typical price (median) of each fuel, the lowest and how many stations sell it. */
export function fuelSummary(stations: Station[]): FuelSummary {
  const out: FuelSummary = {};
  for (const k of KINDS) {
    const v = stations.map((s) => s.prices[k]).filter((x): x is number => x != null);
    if (v.length < 5) continue;
    out[k] = { median: Math.round(median(v) * 1000) / 1000, low: Math.min(...v), count: v.length };
  }
  return out;
}

/** Kilometres between two points (as the crow flies). */
export function km(aLat: number, aLon: number, bLat: number, bLon: number) {
  const r = Math.PI / 180;
  const h = Math.sin(((bLat - aLat) * r) / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(((bLon - aLon) * r) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export type NearStation = { name: string; address: string; price: number; km: number };

/** The cheapest stations for a fuel within `radius` km, cheapest first (nearer first at the same price). */
export function cheapestNear(stations: Station[], lat: number, lon: number, fuel: FuelKind, radius = 15, n = 3): NearStation[] {
  return stations
    .filter((s) => s.prices[fuel] != null)
    .map((s) => ({ name: s.name, address: s.address, price: s.prices[fuel]!, km: Math.round(km(lat, lon, s.lat, s.lon) * 10) / 10 }))
    .filter((s) => s.km <= radius)
    .sort((a, b) => a.price - b.price || a.km - b.km)
    .slice(0, n);
}

/** "PETROL KRANJ - PRIMSKOVO" → "Petrol Kranj - Primskovo" (goriva.si writes names in capitals). */
export function stationName(name: string) {
  if (/\p{Ll}/u.test(name)) return name;
  return name
    .toLocaleLowerCase("sl")
    .replace(/(^|[\s\-/(.])(\p{L})/gu, (_, a: string, b: string) => a + b.toLocaleUpperCase("sl"))
    .replace(/\b(Bs|Omv|Mol|Ina|Ac|Ii)\b/g, (w) => w.toUpperCase())
    .replace(/(?<=\s)(Ob|Na|Pri|Pod|Nad|V|Pri|In)(?=\s)/g, (w) => w.toLowerCase());
}
