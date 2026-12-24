/**
 * Traffic from promet.si (DARS / DRSI traffic information centre), its public data channel:
 * agg.dogodki.v2 (events), agg.potovalnicasi.v2 (travel times), agg.kamere.v2 (cameras).
 * The feeds are GeoJSON-like; texts are Slovenian. Field names as used by the open-source
 * Prometnik app (github.com/dz0ny/prometnik).
 */

const BASE = () => process.env.PROMET_URL || "https://www.promet.si/dc";
export const PROMET_FEEDS = new Set([
  "agg.dogodki.v2",
  "agg.potovalnicasi.v2",
  "agg.kamere.v2",
]);

/**
 * On Vercel, promet.si is reached through our own Frankfurt edge relay (/api/traffic/relay),
 * because it drops connections from the US region the other functions run in.
 * PROMET_RELAY overrides the relay's origin; PROMET_URL skips the relay (tests, local mock).
 */
function relayOrigin(): string | null {
  if (process.env.PROMET_URL) return null;
  if (process.env.PROMET_RELAY)
    return process.env.PROMET_RELAY.replace(/\/$/, "");
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return host ? `https://${host}` : null;
}
export const feedUrl = (name: string) => {
  const relay = relayOrigin();
  return relay
    ? `${relay}/api/traffic/relay?feed=${encodeURIComponent(name)}`
    : `${BASE()}/${name}`;
};
export const cameraFetchUrl = (image: string) => {
  const relay = relayOrigin();
  return relay
    ? `${relay}/api/traffic/relay?img=${encodeURIComponent(image)}`
    : image;
};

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
  return value;
}

export type Feature = {
  geometry?: { type?: string; coordinates?: unknown } | null;
  properties?: Record<string, unknown>;
};

/**
 * promet.si refuses data centres (also through the Frankfurt relay), and the browser fills traffic in
 * itself. After a failure the server waits 30 minutes before trying again and logs it once, not per call.
 */
let down: { at: number } | null = null;
const DOWN_MS = 30 * 60e3;
function failed(why: string) {
  if (!down || Date.now() - down.at >= DOWN_MS)
    console.warn(
      `promet.si not reachable from the server (${why}); the browser fills traffic in. Next try in 30 min.`,
    );
  down = { at: Date.now() };
  return new Error("promet.si is not reachable right now.");
}

async function feed(name: string): Promise<Feature[]> {
  if (down && Date.now() - down.at < DOWN_MS)
    throw new Error("promet.si is not reachable right now.");
  let r: Response;
  try {
    r = await fetch(feedUrl(name), {
      headers: {
        Accept: "application/json",
        "User-Agent": "osebni-os/1.0 (+https://www.promet.si/)",
      },
      signal: AbortSignal.timeout(12000),
      cache: "no-store",
    });
  } catch (e) {
    const cause =
      (e as { cause?: { code?: string } })?.cause?.code ?? (e as Error)?.name;
    throw failed(
      `${name}: ${cause}, region ${process.env.VERCEL_REGION ?? "local"}`,
    );
  }
  if (!r.ok) {
    const why = (await r.json().catch(() => null)) as {
      error?: string;
      region?: string;
    } | null;
    if (r.status === 502 && why?.error)
      throw failed(`${name}: ${why.error}, relay region ${why.region}`);
    console.warn(`promet.si ${name}: HTTP ${r.status}`);
    throw new Error(`promet.si answered HTTP ${r.status}.`);
  }
  down = null;
  const j = (await r.json().catch(() => null)) as {
    features?: Feature[];
  } | null;
  if (!j || !Array.isArray(j.features))
    throw new Error("promet.si sent data in an unexpected shape.");
  return j.features;
}

const s = (v: unknown) =>
  v === null || v === undefined ? "" : String(v).trim();
const n = (v: unknown) => {
  const x = typeof v === "number" ? v : Number(v);
  return Number.isFinite(x) ? x : 0;
};
const b = (v: unknown) => v === true || v === "true" || v === 1 || v === "1";
const date = (v: unknown): string | null => {
  const t = s(v);
  if (!t) return null;
  const ms = Date.parse(t);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
};
function point(g: Feature["geometry"]): [number, number] | null {
  const c = g?.coordinates;
  if (
    Array.isArray(c) &&
    c.length >= 2 &&
    typeof c[0] === "number" &&
    typeof c[1] === "number"
  )
    return [c[1], c[0]];
  return null;
}

/** Distance in km between two [lat, lon] points. */
export function km(a: [number, number], c: [number, number]): number {
  const R = 6371;
  const dLat = ((c[0] - a[0]) * Math.PI) / 180;
  const dLon = ((c[1] - a[1]) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a[0] * Math.PI) / 180) *
      Math.cos((c[0] * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// ---- events -------------------------------------------------------------------------

export type Severity = "closed" | "jam" | "accident" | "roadworks" | "other";
export type TrafficEvent = {
  id: string;
  title: string;
  description: string;
  road: string; // "A1", "H3", "R3-671"
  cause: string;
  severity: Severity;
  queueKm: number;
  delayMin: number;
  priority: number;
  from: string | null;
  to: string | null;
  updated: string | null;
  at: [number, number] | null;
  distanceKm?: number;
};

/** "A1-E57" → "A1"; "R3-671" stays. */
export const roadOf = (raw: string) =>
  raw
    .replace(/-E\d+.*$/i, "")
    .trim()
    .toUpperCase();

export function parseEvent(f: Feature): TrafficEvent {
  const p = f.properties ?? {};
  const closed = b(p.IsRoadClosed);
  const jam = b(p.IsZastoj);
  const works = b(p.IsDelo);
  const icon = s(p.Icon).toLowerCase();
  const cause = s(p.VzrokShortName);
  const accident = /nesre/.test(icon) || /nesre/i.test(cause);
  return {
    id: s(p.Id) || `${s(p.Title)}|${s(p.Cesta)}`,
    title: s(p.Title),
    description: s(p.Description)
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
    road: roadOf(s(p.Cesta)),
    cause,
    severity: closed
      ? "closed"
      : accident
        ? "accident"
        : jam
          ? "jam"
          : works
            ? "roadworks"
            : "other",
    queueKm: Math.round(n(p.QueueLength) / 100) / 10,
    delayMin: Math.round(n(p.DelaySeconds) / 60),
    priority: n(p.PrioritetaVal) || 9,
    from: date(p.VeljavnostOd),
    to: date(p.VeljavnostDo),
    updated: date(p.Updated),
    at: point(f.geometry),
  };
}

/** A trip the user makes often, from home to a saved place (e.g. "Work"). */
export type Trip = { name: string; lat: number; lon: number };
export type TrafficPrefs = {
  roads: string[];
  radiusKm: number;
  routes: string[];
  cameras: string[];
  trips: Trip[];
};
/** How many cameras the Traffic page keeps on show. */
export const MAX_CAMERAS = 12;
export const DEFAULT_PREFS: TrafficPrefs = {
  roads: [],
  radiusKm: 15,
  routes: [],
  cameras: [],
  trips: [],
};

/** Does an event's road match what the user watches? "411" matches "R2-411"; "A2" matches "A2". */
export function roadMatches(road: string, want: string): boolean {
  const w = want.trim().toUpperCase();
  if (!road || !w) return false;
  if (/^\d+$/.test(w)) return road === w || road.endsWith(`-${w}`);
  return road === roadOf(w);
}

/** Events that matter to the user: on a watched road, or within radiusKm of home. Active ones only. */
export function relevantEvents(
  all: TrafficEvent[],
  home: [number, number],
  prefs: TrafficPrefs,
  now = Date.now(),
): TrafficEvent[] {
  const rank: Record<Severity, number> = {
    closed: 0,
    accident: 1,
    jam: 2,
    roadworks: 4,
    other: 3,
  };
  return all
    .filter(
      (e) =>
        !(e.from && Date.parse(e.from) > now + 3600e3) &&
        !(e.to && Date.parse(e.to) < now),
    )
    .map((e) => ({
      ...e,
      distanceKm: e.at ? Math.round(km(home, e.at)) : undefined,
    }))
    .filter(
      (e) =>
        prefs.roads.some((w) => roadMatches(e.road, w)) ||
        (prefs.radiusKm > 0 &&
          e.distanceKm !== undefined &&
          e.distanceKm <= prefs.radiusKm),
    )
    .sort(
      (a, b) =>
        rank[a.severity] - rank[b.severity] ||
        a.priority - b.priority ||
        (a.distanceKm ?? 999) - (b.distanceKm ?? 999),
    )
    .slice(0, 30);
}

export const trafficEvents = () =>
  cached("events", 60e3, async () =>
    (await feed("agg.dogodki.v2")).map(parseEvent).filter((e) => e.title),
  );

// ---- travel times ---------------------------------------------------------------------

export type TravelTime = {
  id: string;
  route: string;
  minutes: number;
  text: string;
  delayMin: number;
  delayText: string;
  closed: boolean;
  status: "normal" | "slow" | "congested" | "closed";
};

export function parseTravel(f: Feature): TravelTime {
  const p = f.properties ?? {};
  const closed = b(p.IsClosed);
  const delayMs = n(p.Delay);
  const status = s(p.Status).toLowerCase();
  return {
    id: s(p.Id) || s(p.Title),
    route: s(p.Title),
    minutes: Math.round(n(p.Actual) / 60000),
    text: s(p.ActualDescription),
    delayMin: Math.round(delayMs / 60000),
    delayText: s(p.DelayDescription),
    closed,
    status: closed
      ? "closed"
      : delayMs >= 1500000 || /zast|congest|heavy/.test(status)
        ? "congested"
        : delayMs >= 600000
          ? "slow"
          : "normal",
  };
}

export const travelTimes = () =>
  cached("travel", 60e3, async () =>
    (await feed("agg.potovalnicasi.v2"))
      .map(parseTravel)
      .filter((t) => t.route),
  );

// ---- cameras ---------------------------------------------------------------------------

export type Camera = {
  id: string;
  title: string;
  region: string;
  image: string;
  at: [number, number] | null;
  /** The road's number ("G2-101") and which way the camera looks ("pogled proti Kopru"), as promet.si writes it. */
  road: string;
  view: string;
  /** The rest of the description, for searching. */
  about: string;
};

export const CAMERA_HOSTS = new Set([
  "kamere.dars.si",
  "www.drsc.si",
  "drsc.si",
  "meteo.arso.gov.si",
]);

export function parseCamera(f: Feature): Camera {
  const p = f.properties ?? {};
  const about = s(p.Description)
    .replace(/[\s,]*\bvir\s*[.:][\s\S]*$/i, "")
    .replace(/,\s*DRSI\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
  return {
    id: s(p.Id) || s(p.Title),
    title: s(p.Title) || about,
    region: s(p.Region),
    image: s(p.Image),
    at: point(f.geometry),
    road: about.match(/^[A-Z]{1,2}\d{0,2}(?:-\d{1,4})?(?=[/, ])/)?.[0] ?? "",
    view: about.match(/pogled proti [^,]+/i)?.[0].trim() ?? "",
    about,
  };
}

/** Passes and roads that climb to where people start walking: their cameras show the snow on the way up. */
const MOUNTAIN_ROADS: [number, number][] = [
  [46.4331, 13.7434], // Vršič
  [46.4706, 13.7849], // the gates above Kranjska Gora
  [46.4039, 13.74], // the gates in Trenta
  [46.429, 13.6103], // Mangart
  [46.4187, 13.5791], // Predel
  [46.5177, 13.7516], // Korensko sedlo
  [46.4944, 13.7207], // Rateče, towards Planica
  [46.4529, 13.9295], // Mojstrana, towards Vrata
  [46.4327, 14.2609], // Ljubelj
  [46.419, 14.527], // Jezerski vrh
  [46.3952, 14.5007], // Zgornje Jezersko
  [46.4255, 14.5857], // Pavličevo sedlo
  [46.4197, 14.6934], // Solčava
  [46.2607, 14.7022], // Črnivec
  [46.2156, 13.9996], // Petrovo Brdo
  [46.2062, 14.1112], // Zali Log
  [46.1924, 13.6192], // Livške Ravne
  [46.3024, 13.4512], // Učja
  [46.0118, 13.7918], // Lokve
  [45.9142, 14.0322], // Mrzli Log
  [46.645, 15.2064], // Radeljski prelaz
];
export const onMountainRoad = (c: Camera) =>
  !!c.at && !/^A\d/.test(c.road) && MOUNTAIN_ROADS.some((p) => km(p, c.at!) < 1);

export type NearCamera = Camera & { km: number };
/** The cameras nearest to a point, at most `within` km away. A mountain road counts as half as far as it is. */
export function camerasNear(
  cams: Camera[],
  at: [number, number],
  o: { n: number; within: number; mountainFirst?: boolean },
): NearCamera[] {
  const rank = (c: NearCamera) =>
    o.mountainFirst && onMountainRoad(c) ? c.km / 2 : c.km;
  return cams
    .flatMap((c) => (c.at ? [{ ...c, km: km(at, c.at) }] : []))
    .filter((c) => c.km <= o.within)
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, o.n);
}

const knownHost = (c: Camera) => {
  try {
    return !!c.image && CAMERA_HOSTS.has(new URL(c.image).hostname);
  } catch {
    return false;
  }
};

export const cameras = () =>
  cached("cams", 30 * 60e3, async () =>
    (await feed("agg.kamere.v2")).map(parseCamera).filter(knownHost),
  );

// ---- parsing raw feeds (also used in the browser, which promet.si does answer) ------------

export const parseEvents = (fs: Feature[]) =>
  fs.map(parseEvent).filter((e) => e.title);
export const parseTravels = (fs: Feature[]) =>
  fs.map(parseTravel).filter((t) => t.route);
export const parseCameras = (fs: Feature[]) =>
  fs.map(parseCamera).filter(knownHost);

export type TrafficView = {
  prefs: TrafficPrefs;
  home: string;
  homeAt: [number, number];
  events: TrafficEvent[] | null;
  travel: TravelTime[] | null;
  cameras:
    | {
        id: string;
        title: string;
        region: string;
        road: string;
        view: string;
        src: string;
        at: [number, number] | null;
      }[]
    | null;
  /** Filled in the browser: drive time and events on the way for each saved trip. */
  trips?: TripInfo[];
  error: string | null;
};

export type TripInfo = {
  name: string;
  to: [number, number];
  km: number | null;
  minutes: number | null;
  delayMin: number;
  events: TrafficEvent[];
  line: [number, number][];
  error: string | null;
};

/** Events within `nearKm` of a route line (lat/lon points), worst first. */
export function eventsAlong(
  all: TrafficEvent[],
  line: [number, number][],
  now = Date.now(),
  nearKm = 0.4,
): TrafficEvent[] {
  if (line.length < 2) return [];
  const rank: Record<Severity, number> = {
    closed: 0,
    accident: 1,
    jam: 2,
    roadworks: 4,
    other: 3,
  };
  return all
    .filter(
      (e) =>
        e.at &&
        !(e.from && Date.parse(e.from) > now + 3600e3) &&
        !(e.to && Date.parse(e.to) < now),
    )
    .filter((e) => line.some((p) => km(p, e.at!) <= nearKm))
    .sort(
      (a, b) => rank[a.severity] - rank[b.severity] || a.priority - b.priority,
    );
}

/** The user's traffic from whatever feeds arrived (null = that feed failed). */
export function trafficView(
  prefs: TrafficPrefs,
  home: string,
  homeAt: [number, number],
  ev: TrafficEvent[] | null,
  tt: TravelTime[] | null,
  cams: Camera[] | null,
  camSrc: (c: Camera) => string,
  error: string | null = null,
): TrafficView {
  return {
    prefs,
    home,
    homeAt,
    events: ev ? relevantEvents(ev, homeAt, prefs) : null,
    travel: tt
      ? prefs.routes
          .map((id) => tt.find((t) => t.id === id))
          .filter((t): t is TravelTime => !!t)
      : null,
    cameras: cams
      ? prefs.cameras
          .map((id) => cams.find((c) => c.id === id))
          .filter((c): c is Camera => !!c)
          .map((c) => ({
            id: c.id,
            title: c.title,
            region: c.region,
            road: c.road,
            view: c.view,
            src: camSrc(c),
            at: c.at,
          }))
      : null,
    error,
  };
}

export type TrafficOptions = {
  roads: string[];
  routes: { id: string; route: string }[];
  cameras: { id: string; title: string; region: string; road: string }[];
  error: string | null;
};

/** Everything the user can choose from: roads with events now, all travel-time routes, all cameras. */
export function trafficOptions(
  ev: TrafficEvent[] | null,
  tt: TravelTime[] | null,
  cams: Camera[] | null,
  error: string | null = null,
): TrafficOptions {
  return {
    // Motorways, expressways, main and regional roads with something on them now.
    roads: ev
      ? [
          ...new Set(
            ev.map((e) => e.road).filter((r) => /^([AH]\d|[GR]\d-\d)/.test(r)),
          ),
        ].sort((a, b) => a.localeCompare(b, "sl", { numeric: true }))
      : [],
    routes: tt
      ? tt
          .map((t) => ({ id: t.id, route: t.route }))
          .sort((a, b) => a.route.localeCompare(b.route, "sl"))
      : [],
    cameras: cams
      ? cams
          .map((c) => ({
            id: c.id,
            title: c.title,
            region: c.region,
            road: c.road,
          }))
          .sort((a, b) =>
            (a.region + a.title).localeCompare(b.region + b.title, "sl"),
          )
      : [],
    error,
  };
}
