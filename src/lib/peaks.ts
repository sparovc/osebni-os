/**
 * Summits of Slovenia and just over the border, from OpenStreetMap (© OpenStreetMap contributors, ODbL):
 * name, height and position. Made by scripts/peaks.mjs.
 */
import data from "./peaks.json";
import { dist, fold } from "./hills";

export type KnownPeak = { name: string; ele: number; lat: number; lon: number };
const ALL: (KnownPeak & { key: string })[] = (data as [string, number, number, number][]).map(([name, ele, lat, lon]) => ({ name, ele, lat, lon, key: fold(name) }));

/**
 * Summits by name, the likeliest first: the whole name, then its start, then a word in it; of several with one
 * name (there are many called Špik or Stol) the one with the right height, or near and high.
 */
export function findPeaks(q: string, o: { near: [number, number]; ele?: number | null; exact?: boolean }): KnownPeak[] {
  const k = fold(q);
  if (k.length < 2) return [];
  const hits = ALL.flatMap((p) => {
    const parts = p.key.split(/\s*[/;(–]\s*/).map((x) => x.replace(/\)$/, ""));
    const m = p.key === k || parts.includes(k) ? 0 : p.key.startsWith(k) ? 1 : p.key.split(/[\s-]+/).some((w) => w.startsWith(k)) || p.key.includes(` ${k}`) ? 2 : -1;
    if (m < 0 || (o.exact && m > 0)) return [];
    if (o.exact && o.ele != null && Math.abs(p.ele - o.ele) > 60) return [];
    // 10 km further counts like 100 m lower: a well-known high summit beats a small hill next door.
    const score = m * 1000 + dist(o.near, [p.lat, p.lon]) * 1.0 - p.ele / 10 + (o.ele != null ? Math.abs(p.ele - o.ele) : 0);
    return [{ p, score }];
  });
  return hits.sort((a, b) => a.score - b.score).slice(0, 20).map(({ p }) => ({ name: p.name, ele: p.ele, lat: p.lat, lon: p.lon }));
}

/** The named summit within 250 m of a point (a track's highest point), or null. */
export function peakAt(lat: number, lon: number): KnownPeak | null {
  const [best] = ALL.map((p) => ({ p, d: dist([lat, lon], [p.lat, p.lon]) })).filter((x) => x.d <= 0.25).sort((a, b) => a.d - b.d);
  return best ? { name: best.p.name, ele: best.p.ele, lat: best.p.lat, lon: best.p.lon } : null;
}
