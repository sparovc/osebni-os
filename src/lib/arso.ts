/**
 * Weather from ARSO, the Slovenian national weather service.
 * - vreme.arso.gov.si/api/1.0: nearest forecast place, its latest observation, 1-hour and daily forecast (JSON).
 * - meteo.arso.gov.si CAP files: official warnings per region (with an English text).
 * - meteo.arso.gov.si INCA: the last two hours of precipitation radar as transparent PNGs.
 * Texts in the JSON are Slovenian only, so conditions are read from the icon codes and written in English.
 */

const API = () =>
  process.env.ARSO_API_URL || "https://vreme.arso.gov.si/api/1.0";
const METEO = () => process.env.ARSO_METEO_URL || "https://meteo.arso.gov.si";
export const ICON_BASE =
  "https://vreme.arso.gov.si/app/common/images/svg/weather/";

// ---- small cache, per server instance ----------------------------------------

const cache = new Map<string, { at: number; value: unknown }>();
async function cached<T>(
  key: string,
  ttlMs: number,
  load: () => Promise<T>,
): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 200) cache.delete(cache.keys().next().value as string);
  return value;
}

async function get(url: string): Promise<Response> {
  const r = await fetch(url, {
    headers: { "User-Agent": "osebni-os/1.0" },
    signal: AbortSignal.timeout(10000),
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`ARSO answered HTTP ${r.status}`);
  return r;
}

// ---- words ---------------------------------------------------------------------

const CLOUDS: Record<string, string> = {
  clear: "Clear",
  mostClear: "Mostly clear",
  slightCloudy: "Slightly cloudy",
  partCloudy: "Partly cloudy",
  modCloudy: "Cloudy",
  prevCloudy: "Mostly cloudy",
  overcast: "Overcast",
  FG: "Fog",
};
const PHENOMENA: Record<string, string> = {
  FG: "fog",
  DZ: "drizzle",
  FZDZ: "freezing drizzle",
  RA: "rain",
  FZRA: "freezing rain",
  RASN: "sleet",
  SN: "snow",
  SHRA: "showers",
  SHRASN: "sleet showers",
  SHSN: "snow showers",
  SHGR: "hail showers",
  GR: "hail",
  TS: "thunderstorms",
  TSRA: "thunderstorms with rain",
  TSRASN: "thunderstorms with sleet",
  TSSN: "thunderstorms with snow",
  TSGR: "thunderstorms with hail",
};
const INTENSITY: Record<string, string> = {
  light: "light",
  mod: "",
  heavy: "heavy",
};

/** "overcast_modRA_day" → "Overcast, rain"; "partCloudy_lightFG_night" → "Partly cloudy, light fog". */
export function conditionText(icon: string): string {
  const parts = icon
    .split("_")
    .filter((p) => p !== "day" && p !== "night" && p);
  if (!parts.length) return "";
  const out: string[] = [];
  for (const p of parts) {
    if (CLOUDS[p] && !out.length) {
      out.push(CLOUDS[p]);
      continue;
    }
    const m = p.match(/^(light|mod|heavy)?([A-Z]+)$/);
    if (m && PHENOMENA[m[2]]) {
      const words = [INTENSITY[m[1] ?? "mod"], PHENOMENA[m[2]]]
        .filter(Boolean)
        .join(" ");
      out.push(out.length ? words : words[0].toUpperCase() + words.slice(1));
    }
  }
  return out.join(", ");
}

const DIRS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const SL_DIRS: Record<string, string> = {
  S: "N",
  SV: "NE",
  V: "E",
  JV: "SE",
  J: "S",
  JZ: "SW",
  Z: "W",
  SZ: "NW",
};

/** Wind direction (where it blows from) in English letters, from "lightNE" or the Slovenian "SV". */
export function windDir(ddffIcon?: string, sl?: string): string {
  const m = (ddffIcon ?? "").match(/(NE|NW|SE|SW|N|E|S|W)$/);
  if (m && DIRS.includes(m[1])) return m[1];
  return SL_DIRS[(sl ?? "").trim()] ?? "";
}

const num = (v: unknown): number | null => {
  if (v === "" || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

// ---- forecast -------------------------------------------------------------------

type Point = {
  valid: string;
  t?: string;
  txsyn?: string;
  tnsyn?: string;
  rh?: string;
  ff_val?: string;
  ffmax_val?: string;
  ddff_icon?: string;
  dd_shortText?: string;
  clouds_icon_wwsyn_icon?: string;
  tp_acc?: string;
  tp_24h_acc?: string;
  sn_acc?: string;
};
type Feed = {
  features?: {
    geometry?: { coordinates?: [number, number] };
    properties: {
      title?: string;
      days?: { date: string; timeline: Point[] }[];
    };
  }[];
  tsUpdated?: string;
};
type LocationJson = {
  observation?: Feed;
  forecast1h?: Feed;
  forecast3h?: Feed;
  forecast24h?: Feed;
};

export type WeatherNow = {
  time: string;
  temp: number | null;
  /** What it feels like: wind chill when cold and windy, heat index when hot and humid. */
  feels: number | null;
  text: string;
  icon: string;
  wind: number | null;
  gusts: number | null;
  dir: string;
  humidity: number | null;
};
export type WeatherHour = {
  time: string;
  temp: number | null;
  text: string;
  icon: string;
  rain: number | null;
  wind: number | null;
  dir: string;
};
export type WeatherDay = {
  date: string;
  min: number | null;
  max: number | null;
  text: string;
  icon: string;
  rain: number | null;
  /** Highest chance of rain or snow that day, %, from Open-Meteo. */
  rainChance?: number | null;
  /** Strongest mean wind and gusts that day, km/h, from Open-Meteo. */
  wind?: number | null;
  gusts?: number | null;
  /** Lowest and highest "feels like" temperature that day, from Open-Meteo. */
  feelsMin?: number | null;
  feelsMax?: number | null;
};

/**
 * "Feels like" in °C from temperature (°C), wind (km/h) and humidity (%): the wind chill formula used by
 * Environment Canada and the US weather service at 10 °C or below with wind, the heat index from 27 °C
 * with humidity, otherwise the temperature itself.
 */
export function feelsLike(
  t: number | null,
  windKmh: number | null,
  humidity: number | null,
): number | null {
  if (t == null || !Number.isFinite(t)) return null;
  if (t <= 10 && windKmh != null && windKmh > 4.8) {
    const v = windKmh ** 0.16;
    return Math.round(13.12 + 0.6215 * t - 11.37 * v + 0.3965 * t * v);
  }
  if (t >= 27 && humidity != null && humidity >= 40) {
    const f = (t * 9) / 5 + 32;
    const r = humidity;
    const hi =
      -42.379 +
      2.04901523 * f +
      10.14333127 * r -
      0.22475541 * f * r -
      0.00683783 * f * f -
      0.05481717 * r * r +
      0.00122874 * f * f * r +
      0.00085282 * f * r * r -
      0.00000199 * f * f * r * r;
    return Math.round(Math.max(t, ((hi - 32) * 5) / 9));
  }
  return Math.round(t);
}
export type ArsoWeather = {
  place: string;
  lat: number;
  lon: number;
  updated: string | null;
  now: WeatherNow | null;
  hours: WeatherHour[];
  days: WeatherDay[];
};

const points = (f?: Feed) =>
  (f?.features?.[0]?.properties.days ?? []).flatMap((d) => d.timeline ?? []);

/** The ARSO forecast place nearest to the given point, e.g. "Ljubljana". */
export async function nearestPlace(
  lat: number,
  lon: number,
): Promise<{ title: string; lat: number; lon: number }> {
  const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  return cached(`near:${key}`, 7 * 864e5, async () => {
    const j = (await (
      await get(
        `${API()}/locations/?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`,
      )
    ).json()) as {
      properties?: { title?: string };
      geometry?: { coordinates?: [number, number] };
    };
    const title = j.properties?.title;
    if (!title) throw new Error("ARSO has no forecast place near you");
    const [plon, plat] = j.geometry?.coordinates ?? [lon, lat];
    return { title, lat: plat, lon: plon };
  });
}

export function parseLocation(
  j: LocationJson,
  place: string,
  now = Date.now(),
): ArsoWeather {
  const obs = points(j.observation).at(-1);
  const icon = (p?: Point) => p?.clouds_icon_wwsyn_icon ?? "";
  const hours = points(j.forecast1h)
    .filter((p) => Date.parse(p.valid) > now - 30 * 60e3)
    .slice(0, 24)
    .map((p) => ({
      time: p.valid,
      temp: num(p.t),
      text: conditionText(icon(p)),
      icon: icon(p),
      rain: num(p.tp_acc),
      wind: num(p.ff_val),
      dir: windDir(p.ddff_icon, p.dd_shortText),
    }));
  const days = (j.forecast24h?.features?.[0]?.properties.days ?? []).map(
    (d) => {
      const p = d.timeline?.[0];
      return {
        date: d.date,
        min: num(p?.tnsyn),
        max: num(p?.txsyn),
        text: conditionText(icon(p)),
        icon: icon(p),
        rain: num(p?.tp_24h_acc),
      };
    },
  );
  const [lon, lat] = j.observation?.features?.[0]?.geometry?.coordinates ??
    j.forecast24h?.features?.[0]?.geometry?.coordinates ?? [NaN, NaN];
  return {
    place: j.observation?.features?.[0]?.properties.title || place,
    lat,
    lon,
    updated: j.forecast1h?.tsUpdated ?? j.observation?.tsUpdated ?? null,
    now: obs
      ? {
          time: obs.valid,
          temp: num(obs.t),
          feels: feelsLike(num(obs.t), num(obs.ff_val), num(obs.rh)),
          text: conditionText(icon(obs)),
          icon: icon(obs),
          wind: num(obs.ff_val),
          gusts: num(obs.ffmax_val),
          dir: windDir(obs.ddff_icon, obs.dd_shortText),
          humidity: num(obs.rh),
        }
      : null,
    hours,
    days,
  };
}

/** Current conditions and forecast for the ARSO place nearest to lat/lon (cached 10 min). */
export async function arsoWeather(
  lat: number,
  lon: number,
): Promise<ArsoWeather> {
  const near = await nearestPlace(lat, lon);
  return cached(`loc:${near.title}`, 10 * 60e3, async () => {
    const j = (await (
      await get(
        `${API()}/location/?lang=sl&location=${encodeURIComponent(near.title)}`,
      )
    ).json()) as LocationJson;
    return parseLocation(j, near.title);
  });
}

// ---- warnings -------------------------------------------------------------------

export const WARNING_REGIONS = [
  "SLOVENIA_NORTH-WEST",
  "SLOVENIA_NORTH-EAST",
  "SLOVENIA_MIDDLE",
  "SLOVENIA_SOUTH-WEST",
  "SLOVENIA_SOUTH-EAST",
];

export type Warning = {
  level: number;
  color: string;
  type: string;
  headline: string;
  description: string;
  instruction: string;
  onset: string;
  expires: string;
  area: string;
};

const unescape = (s: string) =>
  s
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) =>
      String.fromCodePoint(parseInt(h, 16)),
    )
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
const tag = (block: string, name: string) =>
  unescape(
    block.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1] ?? "",
  );
const param = (block: string, name: string) =>
  unescape(
    block.match(
      new RegExp(
        `<valueName>${name}</valueName>\\s*<value>([\\s\\S]*?)</value>`,
      ),
    )?.[1] ?? "",
  );

/** Is the point inside a CAP polygon ("lat,lon lat,lon …")? */
export function inPolygon(lat: number, lon: number, polygon: string): boolean {
  const pts = polygon
    .trim()
    .split(/\s+/)
    .map((p) => p.split(",").map(Number))
    .filter((p) => p.length === 2 && p.every(Number.isFinite));
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [yi, xi] = pts[i];
    const [yj, xj] = pts[j];
    if (
      yi > lat !== yj > lat &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi
    )
      inside = !inside;
  }
  return inside;
}

/** Reads one CAP file: does it cover the point, and its English warnings of level 2 (yellow) and up. */
export function parseCap(
  xml: string,
  lat: number,
  lon: number,
  now = Date.now(),
): { covers: boolean; warnings: Warning[] } {
  const infos = xml.match(/<info>[\s\S]*?<\/info>/g) ?? [];
  const covers = infos.some((i) =>
    (i.match(/<polygon>([^<]+)<\/polygon>/g) ?? []).some((p) =>
      inPolygon(lat, lon, p.replace(/<\/?polygon>/g, "")),
    ),
  );
  const warnings: Warning[] = [];
  for (const i of infos) {
    if (!/<language>en/i.test(i)) continue;
    const [lvl, color] = param(i, "awareness_level")
      .split(";")
      .map((s) => s.trim());
    const level = Number(lvl);
    if (!(level >= 2)) continue;
    const expires = tag(i, "expires");
    if (expires && Date.parse(expires) < now) continue;
    warnings.push({
      level,
      color: color || "yellow",
      type: (param(i, "awareness_type").split(";")[1] ?? "").trim(),
      headline: tag(i, "headline"),
      description: tag(i, "description"),
      instruction: tag(i, "instruction"),
      onset: tag(i, "onset"),
      expires,
      area: tag(i, "areaDesc"),
    });
  }
  const seen = new Set<string>();
  return {
    covers,
    warnings: warnings
      .filter((w) => {
        const k = `${w.type}|${w.level}|${w.onset}|${w.expires}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .sort((a, b) => a.onset.localeCompare(b.onset) || b.level - a.level),
  };
}

/** Official ARSO warnings (yellow and up) for the region the point is in. */
export async function arsoWarnings(
  lat: number,
  lon: number,
): Promise<{ region: string | null; warnings: Warning[] }> {
  const files = await cached("caps", 10 * 60e3, async () => {
    const out: { region: string; xml: string }[] = [];
    await Promise.all(
      WARNING_REGIONS.map(async (region) => {
        try {
          const xml = await (
            await get(
              `${METEO()}/uploads/probase/www/warning/text/sl/warning_${region}_latest_CAP.xml`,
            )
          ).text();
          out.push({ region, xml });
        } catch {
          // one region missing is not worth failing the card for
        }
      }),
    );
    if (!out.length) throw new Error("ARSO warnings are unavailable");
    return out;
  });
  for (const f of files) {
    const r = parseCap(f.xml, lat, lon);
    if (r.covers)
      return {
        region: r.warnings[0]?.area ?? regionName(f.region),
        warnings: r.warnings,
      };
  }
  return { region: null, warnings: [] };
}

const REGION_NAMES: Record<string, string> = {
  "SLOVENIA_NORTH-WEST": "North-West",
  "SLOVENIA_NORTH-EAST": "North-East",
  SLOVENIA_MIDDLE: "Central",
  "SLOVENIA_SOUTH-WEST": "South-West",
  "SLOVENIA_SOUTH-EAST": "South-East",
};
const regionName = (r: string) =>
  REGION_NAMES[r] ? `Slovenia / ${REGION_NAMES[r]}` : r;

// ---- radar ----------------------------------------------------------------------

export type RadarFrame = { url: string; time: string };
export type Radar = {
  bbox: [number, number, number, number];
  width: number;
  height: number;
  frames: RadarFrame[];
};

/** INCA map layers: si0zm = precipitation radar, sp = cloud cover (satellite analysis + short forecast). */
export type RadarLayer = "si0zm" | "sp";
/** One INCA picture, as ARSO names it, e.g. inca_si0zm_20261216-1010+0000.png or inca_sp_20261216-1200+0030.png. */
export const RADAR_NAME = /^inca_(si0zm|sp)_\d{8}-\d{4}\+\d{4}\.png$/;
const RADAR_FILE =
  /^\/uploads\/probase\/www\/nowcast\/inca\/(inca_[a-z0-9]+_\d{8}-\d{4}\+\d{4}\.png)$/;
export const radarImageUrl = (name: string) =>
  `${METEO()}/uploads/probase/www/nowcast/inca/${name}`;

/** The latest INCA pictures of one layer (radar: last two hours), oldest first. bbox = [south, west, north, east]. */
export async function arsoRadar(layer: RadarLayer = "si0zm"): Promise<Radar> {
  return cached(`radar-${layer}`, 4 * 60e3, async () => {
    const list = (await (
      await get(
        `${METEO()}/uploads/probase/www/nowcast/inca/inca_${layer}_data.json`,
      )
    ).json()) as {
      path: string;
      valid: string;
      bbox: string;
      width: string;
      height: string;
    }[];
    if (!Array.isArray(list) || !list.length)
      throw new Error("No radar images");
    const last = list.at(-1)!;
    const bbox = last.bbox.split(",").map(Number) as [
      number,
      number,
      number,
      number,
    ];
    return {
      bbox,
      width: Number(last.width) || 800,
      height: Number(last.height) || 600,
      frames: list
        .map((f) => ({ name: RADAR_FILE.exec(f.path)?.[1], time: f.valid }))
        .filter(
          (f): f is { name: string; time: string } =>
            !!f.name && RADAR_NAME.test(f.name),
        )
        .slice(-24)
        // Served through our own route so the page may read the pixels (ARSO sends no CORS header).
        .map((f) => ({
          url: `/api/radar/img?f=${encodeURIComponent(f.name)}`,
          time: f.time,
        })),
    };
  });
}
