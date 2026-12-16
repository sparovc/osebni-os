import { db } from "./db";
import { DEFAULT_PREFS, roadOf, type TrafficPrefs } from "./promet";

export async function loadPrefs(userId: string): Promise<TrafficPrefs> {
  const sql = await db();
  const [p] = await sql<{ roads: string[]; radius_km: number; routes: string[]; cameras: string[] }[]>`
    select roads, radius_km, routes, cameras from traffic_prefs where user_id = ${userId}`;
  return p ? { roads: p.roads, radiusKm: p.radius_km, routes: p.routes, cameras: p.cameras } : { ...DEFAULT_PREFS };
}

const list = (v: unknown, max: number, len = 120) =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string").map((x) => x.trim().slice(0, len)).filter(Boolean))].slice(0, max) : null;

/** Validates a partial update; undefined fields keep their value. */
export function cleanPrefs(b: Record<string, unknown>, old: TrafficPrefs): TrafficPrefs {
  const raw = list(b.roads, 12, 12);
  const roads = raw ? [...new Set(raw.map(roadOf).filter((r) => /^[A-Z]{1,3}\d{0,3}(-\d{1,4})?$/.test(r)))] : undefined;
  const radius = typeof b.radiusKm === "number" && Number.isFinite(b.radiusKm) ? Math.max(0, Math.min(100, Math.round(b.radiusKm))) : undefined;
  return {
    roads: roads ?? old.roads,
    radiusKm: radius ?? old.radiusKm,
    routes: list(b.routes, 8) ?? old.routes,
    cameras: list(b.cameras, 6) ?? old.cameras,
  };
}

export async function savePrefs(userId: string, p: TrafficPrefs) {
  const sql = await db();
  await sql`
    insert into traffic_prefs (user_id, roads, radius_km, routes, cameras)
    values (${userId}, ${p.roads}, ${p.radiusKm}, ${p.routes}, ${p.cameras})
    on conflict (user_id) do update set roads = excluded.roads, radius_km = excluded.radius_km, routes = excluded.routes, cameras = excluded.cameras`;
}
