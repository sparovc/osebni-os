/**
 * Where walks start: named car parks in and around Slovenia's hills. © OpenStreetMap contributors, ODbL.
 * The list (starts.json) is made by scripts/starts.py. Used on the server only: it's too big for the page.
 */
import data from "./starts.json";
import { dist, fold, sideOf } from "./hills";

export type Start = {
  name: string;
  lat: number;
  lon: number;
  /** From the summit in a straight line, and on which side of it. */
  km: number;
  side: string;
  /** Signposted hiking paths start within 300 m. */
  post: boolean;
  fee: "paid" | "free" | null;
};
type Row = { name: string; key: string; lat: number; lon: number; flags: string };
let all: Row[] | null = null;
const rows = (): Row[] =>
  (all ??= (data as string[]).map((line) => {
    const [name, lat, lon, flags] = line.split(";");
    return { name, key: fold(name), lat: +lat, lon: +lon, flags };
  }));

const as = (r: Row, top: [number, number]): Start => ({
  name: r.name,
  lat: r.lat,
  lon: r.lon,
  km: Math.round(dist(top, [r.lat, r.lon]) * 10) / 10,
  side: sideOf(top, [r.lat, r.lon]),
  post: r.flags.includes("g"),
  fee: r.flags.includes("p") ? "paid" : r.flags.includes("n") ? "free" : null,
});
const around = (top: [number, number], km: number) =>
  rows().filter((r) => Math.abs(r.lat - top[0]) < km / 111 && Math.abs(r.lon - top[1]) < km / 76 && dist(top, [r.lat, r.lon]) <= km);

/**
 * The car parks to start from, nearest to the summit first. One where signposted paths start is worth walking
 * 2 km further for, and of several with one name within a kilometre only the best stays.
 */
export function startsNear(lat: number, lon: number, n = 14): Start[] {
  const out: Start[] = [];
  const list = around([lat, lon], 12)
    .map((r) => as(r, [lat, lon]))
    .sort((a, b) => a.km - (a.post ? 2 : 0) - (b.km - (b.post ? 2 : 0)));
  for (const s of list) {
    if (out.length === n) break;
    if (!out.some((x) => fold(x.name) === fold(s.name) && dist([x.lat, x.lon], [s.lat, s.lon]) < 1)) out.push(s);
  }
  return out.sort((a, b) => a.km - b.km);
}

/** A start known only by name ("Mače"), found within 15 km of its summit. */
export function startNamed(name: string, top: [number, number]): Start | null {
  const strip = (k: string) => k.replace(/\s*\(.*$/, "").replace(/^(parkirisce|parking|p)\s+/, "").trim();
  const k = strip(fold(name));
  if (k.length < 3) return null;
  const [best] = around(top, 15)
    .filter((r) => strip(r.key) === k)
    .map((r) => as(r, top))
    .sort((a, b) => a.km - b.km);
  return best ?? null;
}
