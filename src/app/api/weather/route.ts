import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Weather for the signed-in user's place (set in Nastavitve). */
export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${u.lat}&longitude=${u.lon}` +
    "&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,precipitation" +
    "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max" +
    "&timezone=Europe%2FLjubljana&forecast_days=3";
  try {
    const res = await fetch(url, { next: { revalidate: 900 }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return Response.json({ place: u.place, ...(await res.json()) });
  } catch (err) {
    return Response.json({ place: u.place, error: (err as Error).message }, { status: 502 });
  }
}
