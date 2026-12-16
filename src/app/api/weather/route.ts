import { requireUser } from "@/lib/auth";
import { arsoWarnings } from "@/lib/arso";
import { userWeather } from "@/lib/weather";

export const dynamic = "force-dynamic";

/** Weather for the signed-in user's place (set in Settings): ARSO in Slovenia, Open-Meteo elsewhere, plus ARSO warnings. */
export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const [w, warn] = await Promise.allSettled([userWeather(u.lat, u.lon, u.place), arsoWarnings(u.lat, u.lon)]);
  if (w.status === "rejected") return Response.json({ place: u.place, error: (w.reason as Error).message }, { status: 502 });
  const warnings = w.value.source === "ARSO" && warn.status === "fulfilled" ? warn.value : { region: null, warnings: [] };
  return Response.json({ ...w.value, home: u.place, lat: u.lat, lon: u.lon, region: warnings.region, warnings: warnings.warnings }, { headers: { "Cache-Control": "private, max-age=300" } });
}
