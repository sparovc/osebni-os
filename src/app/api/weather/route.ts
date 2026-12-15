export const revalidate = 900;

export async function GET() {
  const lat = process.env.WEATHER_LAT || "46.0569";
  const lon = process.env.WEATHER_LON || "14.5058";
  const place = process.env.WEATHER_PLACE || "Ljubljana";
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}` +
    "&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,precipitation" +
    "&hourly=temperature_2m,precipitation_probability,weather_code" +
    "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset" +
    "&timezone=Europe%2FLjubljana&forecast_days=3";
  try {
    const res = await fetch(url, { next: { revalidate: 900 } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = await res.json();
    return Response.json({ place, ...j });
  } catch (err) {
    return Response.json({ place, error: (err as Error).message }, { status: 502 });
  }
}
