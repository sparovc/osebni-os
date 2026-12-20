import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body } from "@/lib/http";

export const dynamic = "force-dynamic";

/** { lat, lon }: where the user is now, from the browser. Kept rounded to about 1 km, for the briefing's weather. */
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
  const sql = await db();
  await sql`update users set here_lat = ${Math.round(lat * 100) / 100}, here_lon = ${Math.round(lon * 100) / 100}, here_at = now() where id = ${u.id}`;
  return Response.json({ ok: true });
}
