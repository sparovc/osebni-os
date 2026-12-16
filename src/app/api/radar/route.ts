import { requireUser } from "@/lib/auth";
import { arsoRadar } from "@/lib/arso";

export const dynamic = "force-dynamic";

/** The last two hours of ARSO precipitation radar, plus where the user lives to mark it. */
export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  try {
    return Response.json({ ...(await arsoRadar()), home: { lat: u.lat, lon: u.lon, place: u.place } });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
