/**
 * promet.si refuses requests from data centres (our server), but answers the user's own browser,
 * and allows cross-origin reads of its public feeds. So when the server comes back empty-handed,
 * the page fetches the feeds itself and filters them with the same code the server uses.
 */
import type { BriefTraffic } from "./brief";
import {
  eventsAlong,
  parseCameras,
  parseEvents,
  parseTravels,
  trafficOptions,
  trafficView,
  type Camera,
  type Feature,
  type TrafficEvent,
  type TrafficOptions,
  type TrafficView,
  type Trip,
  type TripInfo,
} from "./promet";

const BASE = "https://www.promet.si/dc";
const memo = new Map<string, { at: number; value: Promise<Feature[]> }>();

function feed(name: string, ttlMs: number): Promise<Feature[]> {
  const hit = memo.get(name);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  const value = fetch(`${BASE}/${name}`, {
    cache: "no-store",
    credentials: "omit",
    signal: AbortSignal.timeout(15000),
  })
    .then(async (r) => {
      if (!r.ok) throw new Error(`promet.si answered HTTP ${r.status}.`);
      const j = (await r.json()) as { features?: Feature[] };
      if (!Array.isArray(j.features))
        throw new Error("promet.si sent data in an unexpected shape.");
      return j.features;
    })
    .catch((e) => {
      memo.delete(name);
      throw e instanceof TypeError
        ? new Error("promet.si is not reachable right now.")
        : e;
    });
  memo.set(name, { at: Date.now(), value });
  return value;
}

/** Every DARS and DRSI camera, with its position. */
export const allCameras = (): Promise<Camera[]> =>
  feed("agg.kamere.v2", 30 * 60e3).then(parseCameras);
/** Pictures load straight from the camera's server in the browser; http ones are upgraded. */
export const cameraSrc = (c: Camera) => c.image.replace(/^http:/, "https:");

const settle = async <T>(p: Promise<T>) => {
  try {
    return { v: await p, e: null as string | null };
  } catch (e) {
    return { v: null, e: (e as Error).message };
  }
};

// Driving routes from the public OSRM server (OpenStreetMap data, no live traffic).
const routes = new Map<
  string,
  Promise<{ km: number; minutes: number; line: [number, number][] }>
>();
function route(from: [number, number], to: [number, number]) {
  const key = [...from, ...to].map((x) => x.toFixed(4)).join(",");
  if (!routes.has(key)) {
    const url = `https://router.project-osrm.org/route/v1/driving/${from[1]},${from[0]};${to[1]},${to[0]}?overview=full&geometries=geojson`;
    const p = fetch(url, {
      credentials: "omit",
      signal: AbortSignal.timeout(15000),
    })
      .then((r) => r.json())
      .then(
        (j: {
          code?: string;
          routes?: {
            distance: number;
            duration: number;
            geometry: { coordinates: [number, number][] };
          }[];
        }) => {
          const r = j.routes?.[0];
          if (j.code !== "Ok" || !r) throw new Error("No route found.");
          return {
            km: Math.round(r.distance / 100) / 10,
            minutes: Math.round(r.duration / 60),
            line: r.geometry.coordinates.map(
              ([lon, lat]) => [lat, lon] as [number, number],
            ),
          };
        },
      )
      .catch((e) => {
        routes.delete(key);
        throw e instanceof TypeError
          ? new Error("Route service is not reachable right now.")
          : e;
      });
    routes.set(key, p);
  }
  return routes.get(key)!;
}

/** Drive time for each saved trip from home, plus the events along the way and the delay they add. */
export async function tripInfo(
  trips: Trip[],
  from: [number, number],
  all: TrafficEvent[] | null,
): Promise<TripInfo[]> {
  return Promise.all(
    trips.map(async (t): Promise<TripInfo> => {
      const to: [number, number] = [t.lat, t.lon];
      try {
        const r = await route(from, to);
        const events = all ? eventsAlong(all, r.line) : [];
        return {
          name: t.name,
          to,
          km: r.km,
          minutes: r.minutes,
          delayMin: events.reduce((s, e) => s + e.delayMin, 0),
          events,
          line: r.line,
          error: null,
        };
      } catch (e) {
        return {
          name: t.name,
          to,
          km: null,
          minutes: null,
          delayMin: 0,
          events: [],
          line: [],
          error: (e as Error).message,
        };
      }
    }),
  );
}

/** Fill in what the server could not fetch, and work out the user's trips. */
export async function completeTraffic(
  server: TrafficView,
): Promise<TrafficView> {
  const trips = server.prefs.trips ?? [];
  if (
    server.events !== null &&
    server.travel !== null &&
    server.cameras !== null &&
    !trips.length
  )
    return server;
  const [ev, tt, cams] = await Promise.all([
    settle(feed("agg.dogodki.v2", 60e3).then(parseEvents)),
    settle(
      server.prefs.routes.length
        ? feed("agg.potovalnicasi.v2", 60e3).then(parseTravels)
        : Promise.resolve([]),
    ),
    settle(
      server.prefs.cameras.length ? allCameras() : Promise.resolve([]),
    ),
  ]);
  const view = trafficView(
    server.prefs,
    server.home,
    server.homeAt,
    ev.v,
    tt.v,
    cams.v,
    cameraSrc,
    ev.e ?? tt.e ?? cams.e,
  );
  return {
    ...view,
    trips: trips.length ? await tripInfo(trips, server.homeAt, ev.v) : [],
  };
}

export async function browserOptions(): Promise<TrafficOptions> {
  const [ev, tt, cams] = await Promise.all([
    settle(feed("agg.dogodki.v2", 60e3).then(parseEvents)),
    settle(feed("agg.potovalnicasi.v2", 60e3).then(parseTravels)),
    settle(allCameras()),
  ]);
  return trafficOptions(ev.v, tt.v, cams.v, ev.e ?? tt.e ?? cams.e);
}

/** What the briefing needs from traffic the browser worked out. */
export function briefTraffic(v: TrafficView): BriefTraffic | null {
  if (v.events === null) return null;
  const serious = (e: TrafficEvent) =>
    e.severity !== "other" && e.severity !== "roadworks";
  return {
    checked: true,
    events: v.events
      .filter(serious)
      .slice(0, 3)
      .map((e) => ({
        road: e.road,
        what: e.severity,
        title: e.title,
        delayMin: e.delayMin || null,
      })),
    trips: (v.trips ?? []).map((t) => ({
      name: t.name,
      km: t.km,
      typicalMin: t.minutes,
      delayMin: t.delayMin,
      onTheWay: t.events
        .filter(serious)
        .slice(0, 3)
        .map((e) => e.title),
    })),
  };
}
