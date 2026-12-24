/**
 * Summits in Slovenia and the higher ones just over the border: name, height and position.
 * © OpenStreetMap contributors, ODbL. The list (peaks.json) is made by scripts/peaks.py.
 */
import data from "./peaks.json";
import { dist, fold } from "./hills";

/** `alt`: the name in the neighbours' language, for summits on the border. */
export type KnownPeak = { name: string; alt: string | null; ele: number; lat: number; lon: number };
type Row = KnownPeak & { keys: string[] };
let all: Row[] | null = null;
function peaks(): Row[] {
  return (all ??= (data as string[]).map((line) => {
    const [full, ele, lat, lon] = line.split(";");
    const [name, ...rest] = full.split(/\s*\/\s*/);
    return { name, alt: rest.join(" / ") || null, ele: +ele, lat: +lat, lon: +lon, keys: [name, ...rest].map(fold) };
  }));
}
const known = ({ name, alt, ele, lat, lon }: Row): KnownPeak => ({ name, alt, ele, lat, lon });

/**
 * Summits by name, the likeliest first: the whole name, then its start, then a word in it. Many share a name
 * (Stol, Grintovec, Kriška gora): the one with the right height wins, otherwise the nearer and higher one.
 */
export function findPeaks(q: string, o: { near: [number, number]; ele?: number | null; exact?: boolean }): KnownPeak[] {
  const k = fold(q);
  if (k.length < 2) return [];
  const rank = (key: string) => (key === k || key.replace(/\s*\(.*$/, "") === k ? 0 : key.startsWith(k) ? 1 : key.includes(` ${k}`) || key.includes(`-${k}`) ? 2 : 9);
  const hits: { p: Row; score: number }[] = [];
  for (const p of peaks()) {
    const m = Math.min(...p.keys.map(rank));
    if (m === 9 || (o.exact && m > 0)) continue;
    if (o.exact && o.ele != null && Math.abs(p.ele - o.ele) > 60) continue;
    // A summit 10 km further away has to be 100 m higher: well-known ones beat the small hill next door.
    hits.push({ p, score: m * 1000 + dist(o.near, [p.lat, p.lon]) - p.ele / 10 + (o.ele != null ? Math.abs(p.ele - o.ele) : 0) });
  }
  return hits.sort((a, b) => a.score - b.score).slice(0, 20).map(({ p }) => known(p));
}

/** The named summit within 250 m of a point (a track's highest point), or null. */
export function peakAt(lat: number, lon: number): KnownPeak | null {
  let best: { p: Row; d: number } | null = null;
  for (const p of peaks()) {
    if (Math.abs(p.lat - lat) > 0.003 || Math.abs(p.lon - lon) > 0.004) continue;
    const d = dist([lat, lon], [p.lat, p.lon]);
    if (d <= 0.25 && (!best || d < best.d)) best = { p, d };
  }
  return best && known(best.p);
}

/**
 * What a hribi.net address already says: ".../dom_pod_storzicem_storzic_via_skarjev_rob/3/85/229" is from Dom pod
 * Storžičem to Storžič over Škarjev rob. Used when the page itself can't be read.
 */
export function fromHribiLink(url: string, near: [number, number]): { peak: KnownPeak; start: string | null; name: string | null } | null {
  const slug = url.match(/\/(?:izlet|hiking_tour|hiking_trip|planinarski_izlet|escursione|wanderung)\/([a-z0-9_-]+)\/\d+\/\d+\/\d+/i)?.[1];
  if (!slug) return null;
  const [way, ...via] = slug.toLowerCase().split(/_(?:via|cez|po|mimo|skozi|preko|over|along|on)_/);
  const words = way.split(/_+/).filter(Boolean);
  const nice = (w: string[]) => (w.length ? w.join(" ").replace(/^./, (c) => c.toUpperCase()) : null);
  // The goal comes last: the longest ending that is a summit's name.
  for (let i = way.startsWith("_") ? 0 : 1; i < words.length; i++) {
    const [peak] = findPeaks(words.slice(i).join(" "), { near, exact: true });
    if (peak) return { peak, start: nice(words.slice(0, i)), name: via.length ? `Via ${via.join(" ").replace(/_/g, " ")}` : null };
  }
  return null;
}
