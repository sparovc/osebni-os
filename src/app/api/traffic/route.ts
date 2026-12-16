import { requireUser } from "@/lib/auth";
import { cameras, relevantEvents, trafficEvents, travelTimes } from "@/lib/promet";
import { loadPrefs } from "@/lib/trafficPrefs";

export const dynamic = "force-dynamic";
// promet.si blocks some foreign servers; run near Slovenia (Frankfurt).
export const preferredRegion = "fra1";

/** Traffic that matters to the user: events on watched roads or near home, chosen travel times and cameras. */
export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const prefs = await loadPrefs(u.id);
  const [ev, tt, cams] = await Promise.allSettled([
    trafficEvents(),
    prefs.routes.length ? travelTimes() : Promise.resolve([]),
    prefs.cameras.length ? cameras() : Promise.resolve([]),
  ]);
  const error = [ev, tt, cams].find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
  return Response.json({
    prefs,
    home: u.place,
    events: ev.status === "fulfilled" ? relevantEvents(ev.value, [u.lat, u.lon], prefs) : null,
    travel: tt.status === "fulfilled" ? prefs.routes.map((id) => tt.value.find((t) => t.id === id)).filter(Boolean) : null,
    cameras:
      cams.status === "fulfilled"
        ? prefs.cameras
            .map((id) => cams.value.find((c) => c.id === id))
            .filter((c) => c !== undefined)
            .map((c) => ({ id: c.id, title: c.title, region: c.region, src: `/api/traffic/cam?id=${encodeURIComponent(c.id)}` }))
        : null,
    error: error ? (error.reason as Error).message : null,
  });
}
