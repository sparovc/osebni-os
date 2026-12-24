import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body } from "@/lib/http";
import { arsoWarnings } from "@/lib/arso";
import { closuresFor } from "@/lib/hills";
import { ownPeak } from "@/lib/hillsDb";
import { AVALANCHE_URL, camViews, closures, snowNear, snowStations, summitWeather } from "@/lib/hillsWx";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * ?id=<summit> → the week at its top, snow at the nearest stations, warnings, closed paths that name it, cameras.
 * ?wishes=1&n=15 → only the week, for every summit on the wishlist (the days to go).
 */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const q = new URL(req.url).searchParams;
  const sql = await db();
  if (q.get("wishes")) {
    const rows = await sql<{ id: string; ele: number | null; lat: number; lon: number }[]>`
      select id, ele, lat, lon from hill_peaks where user_id = ${u.id} and wish and lat is not null and lon is not null order by created_at desc limit ${Math.min(15, Math.max(1, Number(q.get("n")) || 15))}`;
    const got = await Promise.allSettled(rows.map((p) => summitWeather({ lat: p.lat, lon: p.lon, ele: p.ele ?? 1000 })));
    return Response.json({ weather: Object.fromEntries(rows.flatMap((p, i) => (got[i].status === "fulfilled" ? [[p.id, got[i].value.days]] : []))) });
  }
  const p = await ownPeak(sql, u.id, q.get("id"));
  if (!p) return bad("Unknown summit.", 404);
  if (p.lat == null || p.lon == null) return bad("This summit has no position yet. Pick it from the list or add its coordinates.");
  const ele = p.ele ?? 1000;
  const starts = await sql<{ start_name: string | null }[]>`select start_name from hill_routes where peak_id = ${p.id}`;
  const [w, s, a, c, cams] = await Promise.allSettled([
    summitWeather({ lat: p.lat, lon: p.lon, ele }),
    snowStations(),
    arsoWarnings(p.lat, p.lon),
    closures(),
    camViews(p.lat, p.lon, p.ele),
  ]);
  return Response.json(
    {
      area: w.status === "fulfilled" ? w.value.area : null,
      days: w.status === "fulfilled" ? w.value.days : [],
      ask: w.status === "fulfilled" ? w.value.ask : null,
      snow: s.status === "fulfilled" ? snowNear(s.value, p.lat, p.lon, ele) : [],
      warnings: a.status === "fulfilled" ? a.value.warnings : [],
      closed: c.status === "fulfilled" ? closuresFor(c.value, [p.name, ...starts.map((x) => x.start_name)]) : null,
      cams: cams.status === "fulfilled" ? cams.value : [],
      avalanche: AVALANCHE_URL,
    },
    { headers: { "Cache-Control": "private, max-age=300" } },
  );
}

/** { id, om } → the week again, with Open-Meteo's answer to the browser (when it had refused the server). Nothing of it is kept. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const p = await ownPeak(await db(), u.id, b.id);
  if (!p || p.lat == null || p.lon == null) return bad("Unknown summit.", 404);
  if (!b.om || typeof b.om !== "object") return bad("No forecast in it.");
  try {
    const w = await summitWeather({ lat: p.lat, lon: p.lon, ele: p.ele ?? 1000 }, b.om);
    return Response.json({ area: w.area, days: w.days });
  } catch {
    return bad("That forecast couldn't be read.");
  }
}
