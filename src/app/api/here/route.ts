import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body } from "@/lib/http";
import { distKm } from "@/lib/weather";
import { placeName } from "@/lib/geo";

export const dynamic = "force-dynamic";

/**
 * { lat, lon }: where the user is now, from the browser (kept to ~10 m), for the briefing's weather.
 * When it is a new place (over 1 km from the last one, or the last is old) its name is looked up, and
 * { moved: true } tells the page to write the briefing again.
 */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const lat = Number(b.lat);
  const lon = Number(b.lon);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180
  )
    return bad("Invalid position.");
  const at: [number, number] = [
    Math.round(lat * 1e4) / 1e4,
    Math.round(lon * 1e4) / 1e4,
  ];
  const sql = await db();
  const [r] = await sql<
    {
      here_lat: number | null;
      here_lon: number | null;
      here_at: Date | null;
      here_place: string | null;
    }[]
  >`select here_lat, here_lon, here_at, here_place from users where id = ${u.id}`;
  const fresh =
    r?.here_lat != null &&
    r.here_lon != null &&
    r.here_at &&
    Date.now() - new Date(r.here_at).getTime() < 48 * 3600e3;
  const moved = !fresh || distKm([r.here_lat!, r.here_lon!], at) > 1;
  const place =
    moved || !r?.here_place
      ? ((await placeName(at[0], at[1])) ?? (moved ? null : r.here_place))
      : r.here_place;
  await sql`update users set here_lat = ${at[0]}, here_lon = ${at[1]}, here_at = now(), here_place = ${place} where id = ${u.id}`;
  return Response.json({ ok: true, moved, place });
}
