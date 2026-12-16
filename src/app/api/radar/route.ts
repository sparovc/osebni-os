import { requireUser } from "@/lib/auth";
import { arsoRadar } from "@/lib/arso";

export const dynamic = "force-dynamic";

/** ARSO precipitation radar (last two hours) or cloud cover (?layer=clouds), plus where the user lives to mark it. */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  try {
    const layer = new URL(req.url).searchParams.get("layer") === "clouds" ? "sp" : "si0zm";
    return Response.json({ ...(await arsoRadar(layer)), home: { lat: u.lat, lon: u.lon, place: u.place } });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
