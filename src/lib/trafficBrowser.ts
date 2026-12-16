/**
 * promet.si refuses requests from data centres (our server), but answers the user's own browser,
 * and allows cross-origin reads of its public feeds. So when the server comes back empty-handed,
 * the page fetches the feeds itself and filters them with the same code the server uses.
 */
import {
  parseCameras,
  parseEvents,
  parseTravels,
  trafficOptions,
  trafficView,
  type Feature,
  type TrafficOptions,
  type TrafficView,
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

const settle = async <T>(p: Promise<T>) => {
  try {
    return { v: await p, e: null as string | null };
  } catch (e) {
    return { v: null, e: (e as Error).message };
  }
};

/** Fill in what the server could not fetch. */
export async function completeTraffic(
  server: TrafficView,
): Promise<TrafficView> {
  if (
    server.events !== null &&
    server.travel !== null &&
    server.cameras !== null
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
      server.prefs.cameras.length
        ? feed("agg.kamere.v2", 30 * 60e3).then(parseCameras)
        : Promise.resolve([]),
    ),
  ]);
  return trafficView(
    server.prefs,
    server.home,
    server.homeAt,
    ev.v,
    tt.v,
    cams.v,
    // Camera pictures load straight from DARS in the browser; http ones are upgraded.
    (c) => c.image.replace(/^http:/, "https:"),
    ev.e ?? tt.e ?? cams.e,
  );
}

export async function browserOptions(): Promise<TrafficOptions> {
  const [ev, tt, cams] = await Promise.all([
    settle(feed("agg.dogodki.v2", 60e3).then(parseEvents)),
    settle(feed("agg.potovalnicasi.v2", 60e3).then(parseTravels)),
    settle(feed("agg.kamere.v2", 30 * 60e3).then(parseCameras)),
  ]);
  return trafficOptions(ev.v, tt.v, cams.v, ev.e ?? tt.e ?? cams.e);
}
