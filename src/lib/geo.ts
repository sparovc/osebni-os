/**
 * The name of the village or town at a point, from OpenStreetMap (Nominatim), for the briefing's
 * "Duplje: 3 °C" instead of the nearest weather station's town. The point is rounded to ~100 m first.
 * NOMINATIM_URL overrides the server (tests).
 */
const BASE = () => process.env.NOMINATIM_URL || "https://nominatim.openstreetmap.org";

type Reverse = {
  name?: string;
  address?: Partial<Record<"village" | "town" | "city" | "suburb" | "hamlet" | "municipality" | "county", string>>;
};

/** Settlement first (village, town, city), then a part of one, then the municipality. */
export function placeFromReverse(j: unknown): string | null {
  const a = (j as Reverse)?.address ?? {};
  const name = a.village ?? a.town ?? a.city ?? a.suburb ?? a.hamlet ?? a.municipality ?? (j as Reverse)?.name;
  return typeof name === "string" && name.trim() ? name.trim().slice(0, 60) : null;
}

export async function placeName(lat: number, lon: number): Promise<string | null> {
  try {
    const r = await fetch(
      `${BASE()}/reverse?format=jsonv2&zoom=14&accept-language=sl&lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}`,
      {
        // Nominatim's usage policy asks for an application name.
        headers: { "User-Agent": "osebni-os/1.0 (personal dashboard)", Accept: "application/json" },
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return placeFromReverse(await r.json());
  } catch (e) {
    console.warn("Place name lookup failed:", e instanceof Error ? e.message : e);
    return null;
  }
}
