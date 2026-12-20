import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { loadSpin, nearSpin, SPIN_MAP, spinReachable } from "@/lib/spin";

export const dynamic = "force-dynamic";

const BLOCKED =
  "SPIN only lets in visitors from Slovenia, not servers, and it doesn't share its data with other sites. Its own map works in your browser.";

/**
 * Fire brigade and rescue call-outs (SPIN) of the last 24 hours near the user: ?lat&lon from the browser,
 * else the last position the browser sent (12 h), else the home place. ?km=10..200, or ?km=all for Slovenia.
 */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const q = new URL(req.url).searchParams;
  let at: [number, number] = [u.lat, u.lon];
  let from: "here" | "home" = "home";
  const lat = Number(q.get("lat"));
  const lon = Number(q.get("lon"));
  if (
    q.has("lat") &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180
  ) {
    at = [lat, lon];
    from = "here";
  } else {
    const sql = await db();
    const [r] = await sql<
      {
        here_lat: number | null;
        here_lon: number | null;
        here_at: Date | null;
      }[]
    >`
      select here_lat, here_lon, here_at from users where id = ${u.id}`;
    if (
      r?.here_lat != null &&
      r.here_lon != null &&
      r.here_at &&
      Date.now() - new Date(r.here_at).getTime() < 12 * 3600e3
    ) {
      at = [r.here_lat, r.here_lon];
      from = "here";
    }
  }
  const all = q.get("km") === "all";
  const km = all ? 400 : Math.min(200, Math.max(5, Number(q.get("km")) || 30));
  if (!spinReachable())
    return Response.json({
      blocked: true,
      error: BLOCKED,
      map: SPIN_MAP,
      from,
      km,
    });
  try {
    const data = await loadSpin();
    const near = nearSpin(data, at, km, Date.now() - 24 * 3600e3);
    return Response.json({
      from,
      at: at.map((n) => Math.round(n * 100) / 100),
      km: all ? null : km,
      checked: data.at,
      incidents: near.incidents.slice(0, all ? 150 : 60),
      major: near.major,
      total: data.incidents.length,
      map: SPIN_MAP,
    });
  } catch (e) {
    return Response.json(
      {
        error: BLOCKED,
        map: SPIN_MAP,
        from,
        km,
      },
      { status: 502 },
    );
  }
}
