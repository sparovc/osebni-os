/**
 * SPIN (Uprava RS za zaščito in reševanje): fire brigade and rescue call-outs in Slovenia, from the data
 * behind the public map at spin3.sos112.si/javno/zemljevid. Positions are approximate (about 100 m).
 * lokacija.json: call-outs of the last day or so; vecjiObseg.json: "major events" (storms, floods)
 * per municipality with the number of calls.
 */
import { zonedToUtc } from "./calendars";
import { distKm } from "./weather";

const SPIN_DATA = "https://spin3.sos112.si/javno/assets/data/";

/**
 * SPIN closes the connection to every data centre we tried (Vercel US and the Frankfurt relay, 20 Dec 2026),
 * before any address is sent, so its RSS doesn't help either, and browsers may not read it (no CORS).
 * On Vercel it is therefore not called at all, unless SPIN_URL points to a copy that can be reached
 * (e.g. a relay in Slovenia); locally and in tests SPIN_URL or SPIN itself is used.
 */
export const spinReachable = () => Boolean(process.env.SPIN_URL) || !process.env.VERCEL;
const spinUrl = (f: string) => `${process.env.SPIN_URL || SPIN_DATA}${f}`;
export const SPIN_MAP = "https://spin3.sos112.si/javno/zemljevid";

export type Incident = {
  id: string;
  at: number; // when it started (ms)
  type: string; // English, e.g. "Fire"
  what: string; // English detail, e.g. "House fire"
  place: string; // municipality
  lat: number;
  lon: number;
  text: string | null; // the report in Slovene, when published
  link: string;
};
export type MajorEvent = { place: string; at: number; what: string; calls: number | null; text: string };

const TYPES: Record<string, string> = {
  "Požar, eksplozija": "Fire",
  "Tehnična in druga pomoč": "Technical help",
  "Prometna nesreča": "Road accident",
  "Onesnaženje, nesreče z nevarnimi snovmi": "Hazardous substances",
  "Naravne nesreče": "Natural disaster",
  "Iskanje pogrešanih oseb": "Missing person",
};
const DETAILS: [RegExp, string][] = [
  [/nestanovanjskih stavbah/i, "Building fire"],
  [/stanovanjskih stavbah/i, "House fire"],
  [/v naravi|na prostem/i, "Outdoor fire"],
  [/sredstvih cestnega prometa/i, "Vehicle fire"],
  [/zabojnik/i, "Bin fire"],
  [/smetišč|odlagališč/i, "Dump fire"],
  [/strojih/i, "Machine fire"],
  [/poplav|meteorn/i, "Flooding"],
  [/cestnem prometu/i, "Road accident"],
  [/pogrešan/i, "Missing person"],
  [/nevarnih plinov/i, "Gas leak"],
  [/nevarnimi snovmi/i, "Spill"],
  [/plaz|usad/i, "Landslide"],
  [/drev/i, "Fallen tree"],
  [/potres/i, "Earthquake"],
  [/sneg|žled/i, "Snow / ice"],
];
const MAJOR: [RegExp, string][] = [
  [/močan veter|vihar|veter/i, "Strong wind"],
  [/poplav/i, "Floods"],
  [/neurje/i, "Storm"],
  [/toča/i, "Hail"],
  [/sneg|snežn/i, "Snow"],
  [/žled/i, "Ice"],
  [/plaz/i, "Landslides"],
  [/potres/i, "Earthquake"],
  [/požar/i, "Wildfire"],
];

/** "2026-12-20T13:46:05" (Ljubljana time, no zone) -> ms. */
export function ljTime(s: string): number {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2}))?/.exec(s);
  if (!m) return NaN;
  return zonedToUtc(m[1], m[2]).getTime() + Number(m[3] ?? 0) * 1000;
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export function parseIncidents(json: unknown): Incident[] {
  const list = (json as { value?: unknown })?.value;
  if (!Array.isArray(list)) return [];
  const out: Incident[] = [];
  for (const r of list as Record<string, unknown>[]) {
    const lat = Number(r.wgsLatApprox);
    const lon = Number(r.wgsLonApprox);
    const at = ljTime(str(r.nastanekCas) || str(r.prijavaCas));
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(at)) continue;
    const kind = str(r.intervencijaVrstaNaziv);
    const detail = str(r.dogodekNaziv);
    const type = TYPES[kind] ?? (kind || "Call-out");
    const what = DETAILS.find(([re]) => re.test(detail))?.[1] ?? (DETAILS.find(([re]) => re.test(str(r.besedilo)))?.[1] || type);
    out.push({
      id: `${at}:${lat.toFixed(3)}:${lon.toFixed(3)}`,
      at,
      type,
      what,
      place: str(r.obcinaNaziv),
      lat,
      lon,
      text: str(r.besedilo) || null,
      link: SPIN_MAP,
    });
  }
  return out.sort((a, b) => b.at - a.at);
}

/** "V času dogodkov večjega obsega Močan veter smo do 13:45 na območju Bohinj zabeležili več prijav dogodkov (6)…" */
export function parseMajor(json: unknown): MajorEvent[] {
  const list = (json as { value?: unknown })?.value;
  if (!Array.isArray(list)) return [];
  const out: MajorEvent[] = [];
  for (const o of list as Record<string, unknown>[]) {
    const place = str(o.obcinaNaziv);
    for (const b of Array.isArray(o.besediloList) ? (o.besediloList as Record<string, unknown>[]) : []) {
      const text = str(b.besedilo);
      const m = /obsega\s+(.+?)\s+smo\s/i.exec(text);
      const raw = m?.[1] ?? text;
      const calls = /prijav dogodkov \((\d+)\)/i.exec(text);
      out.push({
        place,
        at: ljTime(str(b.datum)),
        what: MAJOR.find(([re]) => re.test(raw))?.[1] ?? raw.slice(0, 40),
        calls: calls ? Number(calls[1]) : null,
        text,
      });
    }
  }
  return out;
}

let cache: { at: number; incidents: Incident[]; major: MajorEvent[] } | null = null;
let failed: { at: number; error: string } | null = null;

/** Both lists, cached for 3 minutes. Throws when SPIN can't be reached (and then doesn't retry for a minute). */
export async function loadSpin(): Promise<{ incidents: Incident[]; major: MajorEvent[]; at: number }> {
  if (cache && Date.now() - cache.at < 180_000) return cache;
  if (failed && Date.now() - failed.at < 60_000) throw new Error(failed.error);
  const get = async (f: string) => {
    const r = await fetch(spinUrl(f), {
      headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; personal-dashboard)" },
      signal: AbortSignal.timeout(9000),
      cache: "no-store",
    });
    if (!r.ok) throw new Error(`SPIN ${f}: HTTP ${r.status}`);
    return r.json();
  };
  try {
    const [loc, major] = await Promise.all([get("lokacija.json"), get("vecjiObseg.json").catch(() => null)]);
    cache = { at: Date.now(), incidents: parseIncidents(loc), major: parseMajor(major) };
    failed = null;
    return cache;
  } catch (e) {
    const error = e instanceof Error ? `${e.message}${e.cause instanceof Error ? ` (${e.cause.message})` : ""}` : String(e);
    failed = { at: Date.now(), error };
    console.warn("SPIN fetch failed:", error);
    // A slightly old list beats none.
    if (cache && Date.now() - cache.at < 30 * 60e3) return cache;
    throw new Error(error);
  }
}

/**
 * Call-outs within `km` of a point, newest first, with the distance; major events whose municipality has
 * a call-out within that distance (SPIN gives major events by municipality only).
 */
export function nearSpin(
  data: { incidents: Incident[]; major: MajorEvent[] },
  at: [number, number],
  km: number,
  sinceMs: number,
) {
  const incidents = data.incidents
    .filter((i) => i.at >= sinceMs)
    .map((i) => ({ ...i, km: Math.round(distKm(at, [i.lat, i.lon]) * 10) / 10 }))
    .filter((i) => i.km <= km);
  // Where a municipality is: the middle of its call-outs.
  const where = new Map<string, [number, number, number]>();
  for (const i of data.incidents) {
    const w = where.get(i.place) ?? [0, 0, 0];
    where.set(i.place, [w[0] + i.lat, w[1] + i.lon, w[2] + 1]);
  }
  const major = data.major
    .map((m) => {
      const w = where.get(m.place);
      return { ...m, km: w ? Math.round(distKm(at, [w[0] / w[2], w[1] / w[2]])) : null };
    })
    .filter((m) => m.km !== null && m.km <= km)
    .sort((a, b) => (b.calls ?? 0) - (a.calls ?? 0));
  return { incidents, major };
}
