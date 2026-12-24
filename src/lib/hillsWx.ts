/**
 * Mountain weather for a summit: ARSO's forecast by height for seven mountain areas (about three days, every
 * three hours, at 500–3000 m), Open-Meteo at the summit's height for the days after, the snow measured at ARSO's
 * stations, and the paths the Alpine Association (PZS) has closed.
 */
import { conditionText, feelsLike } from "./arso";
import { distKm, weatherText, wmoIcon } from "./weather";
import { plainText, sunTimes, verdict, type Closure, type SummitDay, type Verdict } from "./hills";

const METEO = () => process.env.ARSO_METEO_URL || "https://meteo.arso.gov.si";
const API = () => process.env.ARSO_API_URL || "https://vreme.arso.gov.si/api/1.0";
const OM = () => process.env.OPEN_METEO_URL || "https://api.open-meteo.com";
const CLOSED = () => process.env.PZS_CLOSED_URL || "https://stanje-poti.pzs.si/en.php";
export const AVALANCHE_URL = "https://meteo.arso.gov.si/met/sl/weather/bulletin/mountain/avalanche/bulletin/";

const cache = new Map<string, { at: number; p: Promise<unknown> }>();
/** One request per key while it's fresh, also when several cards ask at once; a failed one is asked again. */
function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.p as Promise<T>;
  const p = load();
  cache.set(key, { at: Date.now(), p });
  p.catch(() => cache.delete(key));
  if (cache.size > 300) cache.delete(cache.keys().next().value as string);
  return p;
}
async function get(url: string, ms = 10_000) {
  const r = await fetch(url, { headers: { "User-Agent": "osebni-os/1.0" }, signal: AbortSignal.timeout(ms), cache: "no-store" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r;
}

// ---- ARSO, by height ------------------------------------------------------------------

/** ARSO's mountain areas: a point in each, and up to what height the area's summits go. */
const AREAS = [
  { id: "JULIAN-ALPS", label: "Julian Alps", at: [46.433, 13.883], top: 2900 },
  { id: "KARAVANKE-ALPS", label: "Karavanke", at: [46.457, 14.106], top: 2300 },
  { id: "KAMNIK-SAVINJA-ALPS", label: "Kamnik-Savinja Alps", at: [46.367, 14.583], top: 2600 },
  { id: "SKOFJELOSKO-HRIBOVJE", label: "Škofja Loka hills", at: [46.1635, 14.1134], top: 1700 },
  { id: "POHORJE", label: "Pohorje", at: [46.4533, 15.3], top: 1700 },
  { id: "EAST-MOUNTAINS", label: "eastern hills", at: [46.1, 15.3], top: 1300 },
  { id: "SNEZNIK", label: "Snežnik", at: [45.5881, 14.4475], top: 1800 },
] as const;

/** The nearest area whose summits reach that high (a 2000 m top near Škofja Loka is in the Alps), within 60 km. */
export function areaFor(lat: number, lon: number, ele: number) {
  const [best] = AREAS.filter((a) => a.top >= ele)
    .map((a) => ({ a, d: distKm([lat, lon], [a.at[0], a.at[1]]) }))
    .sort((x, y) => x.d - y.d);
  return best && best.d <= 60 ? best.a : null;
}

export type Slot = {
  time: number;
  t: [number, number][];
  wind: [number, number][];
  iconTop: string;
  iconLow: string;
  topAt: number;
  freezing: number | null;
};

/** One forecast file: a slot every three hours, temperature (°C) and wind (km/h) by height. */
export function parseMountain(xml: string): Slot[] {
  const out: Slot[] = [];
  for (const [, b] of xml.matchAll(/<metData>([\s\S]*?)<\/metData>/g)) {
    const one = (n: string) => b.match(new RegExp(`<${n}>([^<]*)</${n}>`))?.[1]?.trim() ?? "";
    const v = one("valid_UTC").match(/^(\d{1,2})\.(\d{1,2})\.(\d{4}) (\d{1,2}):(\d{2})/);
    if (!v) continue;
    const levels = (n: string, f = 1) =>
      [...b.matchAll(new RegExp(`<${n}_level_(\\d+)_m>([^<]+)<`, "g"))]
        .map((m) => [+m[1], +m[2] * f] as [number, number])
        .filter((x) => x[0] <= 3000 && Number.isFinite(x[1]))
        .sort((x, y) => x[0] - y[0]);
    const t = levels("t");
    if (!t.length) continue;
    const zero = Number(one("zero_alt") || NaN);
    out.push({
      time: Date.UTC(+v[3], +v[2] - 1, +v[1], +v[4], +v[5]),
      t,
      wind: levels("ffVal", 3.6),
      iconTop: one("nn_icon_domain_top-wwsyn_icon") || one("nn_icon-wwsyn_icon"),
      iconLow: one("nn_icon_domain_bottom-wwsyn_icon") || one("nn_icon-wwsyn_icon"),
      topAt: (Number(one("domain_top") || 2500) + Number(one("domain_bottom") || 1500)) / 2,
      freezing: Number.isFinite(zero) ? zero : null,
    });
  }
  return out;
}

/** The value at a height, between the two levels around it (the lowest or highest level outside them). */
export function atHeight(levels: [number, number][], ele: number): number | null {
  if (!levels.length) return null;
  if (ele <= levels[0][0]) return levels[0][1];
  for (let i = 1; i < levels.length; i++) {
    const [h0, v0] = levels[i - 1], [h1, v1] = levels[i];
    if (ele <= h1) return v0 + ((v1 - v0) * (ele - h0)) / (h1 - h0);
  }
  return levels.at(-1)![1];
}

const TZ = "Europe/Ljubljana";
/** Rounded, and never "-0". */
const round = (n: number) => Math.round(n) + 0;
const dayOf = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(ms));
const hourOf = (ms: number) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", hourCycle: "h23" }).format(new Date(ms)));

/** The worst weather of the day's icons: rain and snow count more than clouds. */
const worst = (icons: string[]) => {
  const score = (i: string) =>
    (/TS/.test(i) ? 100 : 0) + (/RA|SN|DZ|GR/.test(i) ? 40 : 0) + (/heavy/.test(i) ? 20 : /mod[A-Z]/.test(i) ? 10 : 0) + (/FG/.test(i) ? 9 : 0) +
    ["clear", "mostClear", "slightCloudy", "partCloudy", "modCloudy", "prevCloudy", "overcast"].findIndex((c) => i.startsWith(c)) + 1;
  // Clouds: what most of the day is like. Rain, snow, storms and fog: any time counts.
  const bad = icons.filter((i) => score(i) > 8).sort((a, b) => score(b) - score(a))[0];
  return bad ?? [...icons].sort((a, b) => score(a) - score(b))[Math.floor(icons.length / 2)] ?? "";
};

type Day = Omit<SummitDay, "sunrise" | "sunset">;
/** Days with at least three slots between 7 and 17, at the summit's height. */
export function arsoDays(slots: Slot[], ele: number): Day[] {
  const by = new Map<string, Slot[]>();
  for (const s of slots) {
    const h = hourOf(s.time);
    if (h >= 7 && h <= 17) by.set(dayOf(s.time), [...(by.get(dayOf(s.time)) ?? []), s]);
  }
  return [...by].filter(([, l]) => l.length >= 3).map(([date, l]) => {
    const t = l.map((s) => atHeight(s.t, ele)!);
    const wind = l.map((s) => atHeight(s.wind, ele) ?? 0);
    const icon = worst(l.map((s) => (ele >= s.topAt ? s.iconTop : s.iconLow)).filter(Boolean)).replace(/_(day|night)$/, "");
    const zero = l.map((s) => s.freezing).filter((z): z is number => z != null);
    return {
      date,
      src: "ARSO" as const,
      tMin: round(Math.min(...t)),
      tMax: round(Math.max(...t)),
      feels: round(Math.min(...t.map((x, i) => feelsLike(x, wind[i], 70) ?? x))),
      wind: round(Math.max(...wind)),
      gusts: null,
      rain: null,
      snow: null,
      chance: null,
      icon: icon ? `${icon}_day` : "",
      text: conditionText(icon),
      freezing: zero.length ? Math.round(zero.reduce((a, b) => a + b, 0) / zero.length / 50) * 50 : null,
    };
  });
}

// ---- Open-Meteo at the summit's height ---------------------------------------------------------

type Hourly = Record<string, (number | null)[]> & { time: never };
/** Open-Meteo's hours between 7 and 17 as days. Wind at the top: between the pressure levels around its height. */
export function meteoDays(j: { hourly?: unknown; daily?: unknown }, ele: number): SummitDay[] {
  const h = (j.hourly ?? {}) as Hourly;
  const times = ((h as unknown as { time?: string[] }).time ?? []) as string[];
  const d = (j.daily ?? {}) as { time?: string[] };
  const num = (k: string, i: number) => (typeof h[k]?.[i] === "number" ? (h[k][i] as number) : null);
  return (d.time ?? []).flatMap((date) => {
    const idx = times.map((t, i) => [t, i] as const).filter(([t]) => t.startsWith(date) && +t.slice(11, 13) >= 7 && +t.slice(11, 13) <= 17).map(([, i]) => i);
    if (idx.length < 6) return [];
    const all = (k: string) => idx.map((i) => num(k, i)).filter((n): n is number => n != null);
    const t = all("temperature_2m");
    if (!t.length) return [];
    const wind = idx.map((i) => {
      const free = [[760, num("wind_speed_925hPa", i)], [1460, num("wind_speed_850hPa", i)], [3010, num("wind_speed_700hPa", i)]]
        .filter((x): x is [number, number] => x[1] != null);
      return Math.max(num("wind_speed_10m", i) ?? 0, ele >= 760 ? (atHeight(free, ele) ?? 0) : 0);
    });
    const sum = (k: string) => Math.round(all(k).reduce((a, b) => a + b, 0) * 10) / 10;
    const icon = worst(all("weather_code").map((c) => wmoIcon(c)));
    const code = all("weather_code").find((c) => wmoIcon(c) === icon) ?? null;
    const zero = all("freezing_level_height");
    const chance = all("precipitation_probability");
    const gusts = all("wind_gusts_10m");
    const text = code == null ? "" : weatherText(code);
    return [{
      date,
      src: "Open-Meteo" as const,
      tMin: round(Math.min(...t)),
      tMax: round(Math.max(...t)),
      feels: round(Math.min(...idx.map((i, n) => {
        const x = num("temperature_2m", i) ?? t[0];
        return feelsLike(x, wind[n], num("relative_humidity_2m", i) ?? 70) ?? x;
      }))),
      wind: round(Math.max(...wind)),
      gusts: gusts.length ? Math.round(Math.max(...gusts)) : null,
      rain: sum("precipitation"),
      snow: sum("snowfall"),
      chance: chance.length ? Math.max(...chance) : null,
      icon,
      text: text ? text[0].toUpperCase() + text.slice(1) : "",
      freezing: zero.length ? Math.round(zero.reduce((a, b) => a + b, 0) / zero.length / 50) * 50 : null,
      sunrise: null,
      sunset: null,
    }];
  });
}

/** `ask`: Open-Meteo refused the server (a shared address over its daily limit); the browser can ask it instead. */
export type SummitWeather = { area: string | null; days: (SummitDay & { v: Verdict })[]; ask: string | null };

/** A week at the summit: ARSO's days where it has them (rain amounts and sunset from Open-Meteo), then Open-Meteo. */
export function mergeDays(arso: Day[], om: SummitDay[], today: string, at: { lat: number; lon: number }): SummitWeather["days"] {
  const dates = [...new Set([...arso, ...om].map((d) => d.date))].filter((d) => d >= today).sort().slice(0, 7);
  return dates.map((date) => {
    const a = arso.find((d) => d.date === date);
    const o = om.find((d) => d.date === date);
    const d: SummitDay = a
      ? { ...a, rain: o?.rain ?? null, snow: o?.snow ?? null, chance: o?.chance ?? null, gusts: o?.gusts ?? null, sunrise: null, sunset: null }
      : o!;
    return { ...d, ...sunTimes(date, at.lat, at.lon), v: verdict(d) };
  });
}

export async function summitWeather(p: { lat: number; lon: number; ele: number }, fromBrowser?: { hourly?: unknown; daily?: unknown }): Promise<SummitWeather> {
  const lat = +p.lat.toFixed(2), lon = +p.lon.toFixed(2), ele = Math.round(p.ele / 10) * 10;
  const area = areaFor(lat, lon, ele);
  const url =
    `${OM()}/v1/forecast?latitude=${lat}&longitude=${lon}&elevation=${ele}` +
    "&hourly=temperature_2m,relative_humidity_2m,precipitation,precipitation_probability,snowfall,weather_code,wind_speed_10m,wind_gusts_10m,wind_speed_925hPa,wind_speed_850hPa,wind_speed_700hPa,freezing_level_height" +
    "&daily=weather_code&timezone=Europe%2FLjubljana&forecast_days=7";
  const [a, o] = await Promise.allSettled([
    area
      ? cached(`area-${area.id}`, 30 * 60e3, async () =>
          parseMountain(await (await get(`${METEO()}/uploads/probase/www/fproduct/text/sl/forecast_SI_${area.id}_latest.xml`)).text()))
      : Promise.resolve([] as Slot[]),
    fromBrowser
      ? Promise.resolve(fromBrowser)
      : cached(`om-${lat},${lon},${ele}`, 60 * 60e3, async () => (await (await get(url)).json()) as { hourly?: unknown; daily?: unknown }),
  ]);
  const days = mergeDays(
    a.status === "fulfilled" ? arsoDays(a.value, ele) : [],
    o.status === "fulfilled" ? meteoDays(o.value, ele) : [],
    // From three in the afternoon the first day to go is tomorrow.
    dayOf(Date.now() + (hourOf(Date.now()) >= 15 ? 864e5 : 0)),
    { lat, lon },
  );
  const ask = o.status === "rejected" ? url : null;
  if (!days.length && !ask) throw new Error("The mountain forecast isn't available right now.");
  return { area: days.some((d) => d.src === "ARSO") ? area!.label : null, days, ask };
}

// ---- snow on the ground --------------------------------------------------------------------

export type Station = { name: string; ele: number; lat: number; lon: number; cm: number; fresh: number | null; time: string };
/** ARSO's snow stations. Sensors read a few millimetres on bare ground, so under 1 cm counts as none. */
export function parseSnow(list: unknown): Station[] {
  return (Array.isArray(list) ? list : []).flatMap((x: Record<string, unknown>) => {
    if (x?.snow == null) return [];
    const s = { name: String(x.title ?? ""), ele: Math.round(Number(x.altitude)), lat: Number(x.lat), lon: Number(x.lon), cm: Number(x.snow) };
    if (!s.name || ![s.ele, s.lat, s.lon, s.cm].every(Number.isFinite)) return [];
    const fresh = x.snow_new == null ? NaN : Number(x.snow_new);
    return [{ ...s, cm: s.cm < 1 ? 0 : Math.round(s.cm), fresh: Number.isFinite(fresh) && fresh >= 1 ? Math.round(fresh) : null, time: String(x.valid ?? "") }];
  });
}
export const snowStations = () =>
  cached("snow", 60 * 60e3, async () => parseSnow(await (await get(`${API()}/snow_cover/`)).json()));

/** The stations that say most about a summit: the closest in height (100 m counts like 5 km), at most 45 km away. */
export function snowNear(stations: Station[], lat: number, lon: number, ele: number, n = 2): (Station & { km: number })[] {
  return stations
    .map((s) => ({ ...s, km: Math.round(distKm([lat, lon], [s.lat, s.lon])) }))
    .filter((s) => s.km <= 45)
    .sort((a, b) => a.km + Math.abs(a.ele - ele) / 20 - (b.km + Math.abs(b.ele - ele) / 20))
    .slice(0, n);
}
/** The depth to go by for packing: only from a station within 400 m of the summit's height. */
export const snowAt = (near: (Station & { km: number })[], ele: number) => near.find((s) => Math.abs(s.ele - ele) <= 400)?.cm ?? null;

// ---- closed paths ----------------------------------------------------------------------------

/** The PZS page: tables with a row of regions and under it a row with their closed paths, a link each. */
export function parseClosures(html: string): Closure[] {
  const body = html.replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, " ");
  const out: Closure[] = [];
  let regions: string[] = [];
  for (const [, row] of body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
    if (!/mapzs\.pzs\.si/i.test(row)) {
      // "JULIAN ALPS (Julijske Alpe)" → "Julian Alps". Rows with blanks only sit between the tables.
      const names = cells.map((c) => plainText(c).replace(/\s+/g, " ").replace(/\s*\(.*$/, "").trim());
      if (names.some((n) => n.length > 2 && n.length < 60)) regions = names;
      continue;
    }
    cells.forEach((c, i) => {
      const region = (regions[i] ?? "").toLowerCase().replace(/(^|[\s-])(?!and\b)\p{L}/gu, (x) => x.toUpperCase());
      for (const m of c.matchAll(/<a\b[^>]*href=["'](https:\/\/mapzs\.pzs\.si\/(?:path|poi)\/\d+)[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi)) {
        const name = plainText(m[2]).replace(/\s+/g, " ").slice(0, 160);
        if (name.length >= 3) out.push({ region, name, url: m[1] });
      }
    });
  }
  return out;
}
export const closures = () => cached("closed", 6 * 3600e3, async () => parseClosures(await (await get(CLOSED(), 8000)).text()));

// ---- cameras ------------------------------------------------------------------------------------

export type CamPlace = { id: string; name: string; ele: number | null; lat: number; lon: number; dirs: string[] };
export type Frame = { url: string; time: string };
/** One picture card: a place, the direction it shows ("NE") and the last three hours, oldest first. */
export type CamView = CamPlace & { dir: string; km: number | null; frames: Frame[] };

const DIRS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const CAM_PATH = /^\/uploads\/probase\/www\/observ\/webcam\/[A-Z0-9_-]+_dir\/siwc_\d{8}-\d{4}_[A-Z0-9_-]+_[a-z]{1,2}\.jpg$/;
export const CAM_ID = /^METEO-\d{1,6}_$/;

/** Heights of the camera places, from ARSO's station list (the camera list has none). A new place just shows without one. */
const CAM_ELE: Record<string, number> = {
  "Blegoš": 1188, "Celje": 244, "Cerkniško jezero": 586, "Jeruzalem": 335, "Kanin": 2260, "Korensko sedlo": 1072, "Kredarica": 2514, "Krn": 918,
  "Krvavec": 1740, "Kum": 1211, "Lisca": 947, "Ljubljana": 299, "Letališče Jožeta Pučnika Ljubljana": 364, "Logarska dolina": 776,
  "Letališče Edvarda Rusjana Maribor": 264, "Maribor": 279, "Miklavž na Gorjancih": 959, "Murska Sobota": 188, "Nanos": 1242, "Novo mesto": 220,
  "Pasja ravan": 1019, "Pavličevo sedlo": 1337, "Planina v Podbočju": 686, "Letališče Portorož": 2, "Postojna": 538, "Predel": 1155, "Ptuj": 222,
  "Radegunda": 794, "Rogla": 1495, "Rudno polje": 1344, "Slavnik": 1020, "Šmartno pri Slovenj Gradcu": 455, "Sviščaki": 1302, "Tolmin - Volče": 187,
  "Trojane - Limovce": 673, "Uršlja gora": 1696, "Vogel": 1515, "Vrhnika": 310, "Vršič": 1684, "Zelenica": 1534, "Zgornja Kapla": 722, "Zgornja Sorica": 846,
};
const LOWLAND = new Set(["Bovec", "Bilje pri Novi Gorici", "Dolenje pri Ajdovščini", "Koper Markovec"]);
/** Up in the hills: 700 m or more, or a place without a height that isn't in a valley. */
export const isHigh = (c: CamPlace) => (c.ele != null ? c.ele >= 700 : !LOWLAND.has(c.name));

/** ARSO's camera places and the directions each one looks in. */
export function parseCams(list: unknown): CamPlace[] {
  const all = Object.values((list && typeof list === "object" ? list : {}) as Record<string, unknown>);
  const fc = all.find((v): v is { features: unknown[] } => !!v && !Array.isArray(v) && Array.isArray((v as { features?: unknown }).features));
  return ((fc?.features ?? []) as { geometry?: { coordinates?: number[] }; properties?: Record<string, unknown> }[]).flatMap((f) => {
    const p = f.properties ?? {};
    const [lon, lat] = f.geometry?.coordinates ?? [];
    const id = String(p.id ?? ""), name = String(p.title ?? "");
    const dirs = (Array.isArray(p.directions) ? p.directions : []).map((d) => String(d).toUpperCase()).filter((d) => DIRS.includes(d));
    if (!CAM_ID.test(id) || !name || !Number.isFinite(lat) || !Number.isFinite(lon) || !dirs.length) return [];
    return [{ id, name, ele: CAM_ELE[name] ?? null, lat, lon, dirs }];
  });
}
export function parseFrames(list: unknown): Frame[] {
  return (Array.isArray(list) ? list : []).flatMap((x: { path?: string; valid?: string }) =>
    x?.path && CAM_PATH.test(x.path) && x.valid ? [{ url: METEO() + x.path, time: x.valid }] : []);
}

export const camPlaces = () =>
  cached("cams", 6 * 3600e3, async () => {
    const places = parseCams(await (await get(`${API()}/webcam_list/`)).json());
    if (!places.length) throw new Error("no cameras in the answer");
    return places;
  });
export const camFrames = (id: string, dir: string) =>
  cached(`cam-${id}${dir}`, 5 * 60e3, async () =>
    parseFrames(await (await get(`${METEO()}/uploads/probase/www/observ/webcam/json/sl/webcam_${id}${dir.toLowerCase()}_data.json`, 8000)).json()));

/** The camera's direction that looks most towards a point. */
export function dirTowards(c: CamPlace, lat: number, lon: number): string {
  const deg = (Math.atan2((lon - c.lon) * Math.cos((lat * Math.PI) / 180), lat - c.lat) * 180) / Math.PI;
  const off = (d: string) => Math.abs(((DIRS.indexOf(d) * 45 - deg + 540) % 360) - 180);
  return [...c.dirs].sort((a, b) => off(a) - off(b))[0];
}

/** The camera places nearest to a summit (a similar height counts too), at most 30 km away. */
export function camsNear(cams: CamPlace[], lat: number, lon: number, ele: number | null, n = 3): (CamPlace & { km: number })[] {
  const score = (c: CamPlace & { km: number }) => c.km + Math.abs((c.ele ?? (isHigh(c) ? 1100 : 300)) - (ele ?? 1500)) / 100;
  return cams
    .map((c) => ({ ...c, km: Math.round(distKm([lat, lon], [c.lat, c.lon])) }))
    .filter((c) => c.km <= 30)
    .sort((a, b) => score(a) - score(b))
    .slice(0, n);
}

/** Pictures around a summit, each looking towards it. Cameras that are down are left out and the next ones take their place. */
export async function camViews(lat: number, lon: number, ele: number | null, n = 3): Promise<CamView[]> {
  const near = camsNear(await camPlaces(), lat, lon, ele, n + 2);
  const views = await Promise.all(
    near.map(async (c) => {
      const dir = dirTowards(c, lat, lon);
      return { ...c, dir, frames: await camFrames(c.id, dir).catch(() => []) };
    }),
  );
  return views.filter((v) => v.frames.length).slice(0, n);
}
