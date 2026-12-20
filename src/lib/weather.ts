import {
  arsoWeather,
  feelsLike,
  type ArsoWeather,
  type WeatherDay,
} from "./arso";

/** WMO weather codes (Open-Meteo) in English. */
export function weatherText(code: number): string {
  if (code === 0) return "clear";
  if (code <= 2) return "partly cloudy";
  if (code === 3) return "cloudy";
  if (code <= 48) return "fog";
  if (code <= 57) return "drizzle";
  if (code <= 67) return "rain";
  if (code <= 77) return "snow";
  if (code <= 82) return "showers";
  if (code <= 86) return "snow showers";
  return "thunderstorms";
}

/** An ARSO icon name for a WMO code, so both sources draw the same symbols. */
export function wmoIcon(code: number, day = true): string {
  const dn = day ? "day" : "night";
  if (code === 0) return `clear_${dn}`;
  if (code === 1) return `mostClear_${dn}`;
  if (code === 2) return `partCloudy_${dn}`;
  if (code === 3) return `overcast_${dn}`;
  if (code <= 48) return `FG_${dn}`;
  if (code <= 55) return `overcast_lightDZ_${dn}`;
  if (code <= 57) return `overcast_FZDZ_${dn}`;
  if (code === 61) return `overcast_lightRA_${dn}`;
  if (code === 63) return `overcast_modRA_${dn}`;
  if (code <= 65) return `overcast_heavyRA_${dn}`;
  if (code <= 67) return `overcast_FZRA_${dn}`;
  if (code === 71) return `overcast_lightSN_${dn}`;
  if (code <= 75) return `overcast_modSN_${dn}`;
  if (code === 77) return `overcast_lightSN_${dn}`;
  if (code <= 82) return `prevCloudy_modSHRA_${dn}`;
  if (code <= 86) return `prevCloudy_modSHSN_${dn}`;
  return `overcast_modTSRA_${dn}`;
}

const cap = (t: string) => (t ? t[0].toUpperCase() + t.slice(1) : t);
const DIRS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

export type Weather = ArsoWeather & {
  source: "ARSO" | "Open-Meteo";
  distanceKm?: number;
};

export function distKm(a: [number, number], b: [number, number]) {
  const R = 6371;
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const dLon = ((b[1] - a[1]) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a[0] * Math.PI) / 180) *
      Math.cos((b[0] * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

type OM = {
  current?: {
    time: number;
    temperature_2m: number;
    apparent_temperature?: number;
    relative_humidity_2m: number;
    weather_code: number;
    wind_speed_10m: number;
    wind_gusts_10m: number;
    wind_direction_10m: number;
    is_day: number;
  };
  hourly?: {
    time: number[];
    temperature_2m: number[];
    weather_code: number[];
    precipitation: number[];
    wind_speed_10m: number[];
    wind_direction_10m: number[];
    is_day: number[];
  };
  daily?: {
    time: number[];
    weather_code: number[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
    precipitation_sum: number[];
    precipitation_probability_max?: (number | null)[];
    wind_speed_10m_max?: (number | null)[];
    wind_gusts_10m_max?: (number | null)[];
    apparent_temperature_max?: (number | null)[];
    apparent_temperature_min?: (number | null)[];
  };
};

/** Open-Meteo, in the same shape as ARSO: used outside Slovenia or when ARSO is down. */
export async function openMeteo(
  lat: number,
  lon: number,
  place: string,
): Promise<Weather> {
  const url =
    `${process.env.OPEN_METEO_URL || "https://api.open-meteo.com"}/v1/forecast?latitude=${lat}&longitude=${lon}` +
    "&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,is_day" +
    "&hourly=temperature_2m,weather_code,precipitation,wind_speed_10m,wind_direction_10m,is_day" +
    "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,apparent_temperature_max,apparent_temperature_min" +
    "&timezone=Europe%2FLjubljana&timeformat=unixtime&forecast_days=10";
  const r = await fetch(url, {
    signal: AbortSignal.timeout(8000),
    next: { revalidate: 900 },
  });
  if (!r.ok) throw new Error(`Open-Meteo answered HTTP ${r.status}`);
  const j = (await r.json()) as OM;
  const dir = (deg: number) =>
    DIRS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
  const iso = (t: number) => new Date(t * 1000).toISOString();
  const ymd = (t: number) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Ljubljana" }).format(
      new Date(t * 1000 + 6 * 3600e3),
    );
  const now = Date.now();
  const c = j.current;
  const h = j.hourly;
  const d = j.daily;
  const hours = (h?.time ?? [])
    .map((t, i) => ({
      time: iso(t),
      temp: Math.round(h!.temperature_2m[i]),
      text: cap(weatherText(h!.weather_code[i])),
      icon: wmoIcon(h!.weather_code[i], h!.is_day[i] === 1),
      rain: h!.precipitation[i],
      wind: Math.round(h!.wind_speed_10m[i]),
      dir: dir(h!.wind_direction_10m[i]),
    }))
    .filter((x) => Date.parse(x.time) > now - 30 * 60e3)
    .slice(0, 24);
  return {
    source: "Open-Meteo",
    place,
    lat,
    lon,
    updated: c?.time ? iso(c.time) : null,
    now: c
      ? {
          time: iso(c.time),
          temp: Math.round(c.temperature_2m),
          feels:
            typeof c.apparent_temperature === "number"
              ? Math.round(c.apparent_temperature)
              : feelsLike(
                  c.temperature_2m,
                  c.wind_speed_10m,
                  c.relative_humidity_2m,
                ),
          text: cap(weatherText(c.weather_code)),
          icon: wmoIcon(c.weather_code, c.is_day === 1),
          wind: Math.round(c.wind_speed_10m),
          gusts: Math.round(c.wind_gusts_10m),
          dir: dir(c.wind_direction_10m),
          humidity: c.relative_humidity_2m,
        }
      : null,
    hours,
    days: (d?.time ?? []).map((day, i) => ({
      date: ymd(day),
      min: Math.round(d!.temperature_2m_min[i]),
      max: Math.round(d!.temperature_2m_max[i]),
      text: cap(weatherText(d!.weather_code[i])),
      icon: wmoIcon(d!.weather_code[i]),
      rain: d!.precipitation_sum[i],
      rainChance: numOrNull(d!.precipitation_probability_max?.[i]),
      wind: numOrNull(d!.wind_speed_10m_max?.[i]),
      gusts: numOrNull(d!.wind_gusts_10m_max?.[i]),
      feelsMin: numOrNull(d!.apparent_temperature_min?.[i]),
      feelsMax: numOrNull(d!.apparent_temperature_max?.[i]),
    })),
  };
}

const numOrNull = (n: number | null | undefined) =>
  typeof n === "number" && Number.isFinite(n) ? Math.round(n) : null;

/**
 * ARSO when the place is in or near Slovenia (nearest ARSO place within 40 km), otherwise Open-Meteo.
 * ARSO gives no chance of rain or daily wind, so those come from Open-Meteo for the same days.
 */
export async function userWeather(
  lat: number,
  lon: number,
  place: string,
  /** How far ARSO's forecast place may be; further away, Open-Meteo's forecast for the exact point is used. */
  arsoMaxKm = 40,
): Promise<Weather> {
  const om = openMeteo(lat, lon, place);
  om.catch(() => {});
  try {
    const w = await arsoWeather(lat, lon);
    const d = Number.isFinite(w.lat) ? distKm([lat, lon], [w.lat, w.lon]) : 0;
    if (d <= arsoMaxKm) {
      const extra = await om
        .then((o) => new Map(o.days.map((x) => [x.date, x])))
        .catch(() => new Map<string, WeatherDay>());
      const days = w.days.map((x) => {
        const o = extra.get(x.date);
        return o
          ? {
              ...x,
              rainChance: o.rainChance ?? null,
              wind: o.wind ?? null,
              gusts: o.gusts ?? null,
              feelsMin: o.feelsMin ?? null,
              feelsMax: o.feelsMax ?? null,
            }
          : x;
      });
      return { ...w, days, source: "ARSO", distanceKm: Math.round(d) };
    }
  } catch {
    // fall through to Open-Meteo
  }
  return om;
}
