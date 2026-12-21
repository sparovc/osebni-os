import { db } from "./db";
import { cheapestNear, cleanStations, fuelSummary, mergeStations, stationName, type FuelKind, type FuelSummary, type NearStation, type Station } from "./fuel";

// goriva.si's own API (what its map uses), page by page; a copy kept on GitHub by the goriva-data project
// (refreshed hourly) when goriva.si doesn't answer.
const SOURCE = () => process.env.GORIVA_URL || "https://goriva.si/api/v1/search/?format=json&franchise=&name=&o=&page=1&position=&radius=";
const MIRROR = () => process.env.GORIVA_MIRROR_URL || "https://raw.githubusercontent.com/stefanb/goriva-data/master/data/search.json";
const UA = "Mozilla/5.0 (compatible; personal-dashboard)";
/** Prices are read again when older than this. */
const FRESH_MS = 6 * 3600e3;

async function getJson(url: string) {
  const r = await fetch(url, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(12000), cache: "no-store" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json() as Promise<unknown>;
}

/** All stations from goriva.si, following its pages (at most 40). */
async function fromGoriva(): Promise<Station[]> {
  const first = SOURCE();
  const origin = new URL(first).origin;
  const all = new Map<number, Station>();
  let url: string | null = first;
  for (let i = 0; url && i < 40; i++) {
    const j = (await getJson(url)) as { next?: unknown };
    mergeStations(all, cleanStations(j));
    const next = typeof j?.next === "string" ? j.next : null;
    // Only pages of the same site.
    url = next && new URL(next, origin).origin === origin ? new URL(next, origin).toString() : null;
  }
  return [...all.values()];
}

type Saved = { at: string; source: string; stations: Station[]; summary: FuelSummary };

let running: Promise<void> | null = null;

/** Reads the prices again if they are older than 6 hours (or `force`). Never throws. */
export async function refreshFuel(force = false) {
  if (running) return running;
  running = (async () => {
    try {
      const sql = await db();
      const [row] = await sql<{ at: Date }[]>`select at from fuel_prices where k = 'si'`;
      if (!force && row && Date.now() - new Date(row.at).getTime() < FRESH_MS) return;
      let stations: Station[] = [];
      let source = "goriva.si";
      try {
        stations = await fromGoriva();
      } catch {
        stations = [];
      }
      if (stations.length < 50) {
        source = "goriva.si (copy)";
        stations = cleanStations(await getJson(MIRROR()).catch(() => null));
      }
      if (stations.length < 50) return; // keep what we had
      const data = { stations, summary: fuelSummary(stations) };
      await sql`
        insert into fuel_prices (k, at, source, data) values ('si', now(), ${source}, ${sql.json(data as never)})
        on conflict (k) do update set at = excluded.at, source = excluded.source, data = excluded.data`;
    } catch {
      // Prices are a nice-to-have; the fixed ones stay.
    } finally {
      running = null;
    }
  })();
  return running;
}

/** The last prices read, or null. */
export async function savedFuel(): Promise<Saved | null> {
  const sql = await db();
  const [row] = await sql<{ at: Date; source: string; data: { stations: Station[]; summary: FuelSummary } }[]>`
    select at, source, data from fuel_prices where k = 'si'`;
  if (!row) return null;
  return { at: new Date(row.at).toISOString(), source: row.source, stations: row.data.stations ?? [], summary: row.data.summary ?? {} };
}

export const fuelStale = (f: Saved | null) => !f || Date.now() - Date.parse(f.at) > FRESH_MS;

export type FuelView = {
  at: string;
  source: string;
  summary: FuelSummary;
  /** The cheapest stations within 15 km of home, per fuel (when the home place is set). */
  near: Partial<Record<FuelKind, NearStation[]>> | null;
};

/** What the Garage shows: typical prices today and the cheapest stations near home. */
export function fuelView(f: Saved | null, lat: number | null, lon: number | null): FuelView | null {
  if (!f) return null;
  let near: FuelView["near"] = null;
  if (lat != null && lon != null) {
    near = {};
    for (const k of ["petrol", "diesel", "lpg"] as FuelKind[]) {
      const list = cheapestNear(f.stations, lat, lon, k).map((s) => ({ ...s, name: stationName(s.name) }));
      if (list.length) near[k] = list;
    }
  }
  return { at: f.at, source: f.source, summary: f.summary, near };
}
