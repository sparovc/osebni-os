import { requireUser } from "@/lib/auth";
import { cameras, trafficEvents, trafficView, travelTimes } from "@/lib/promet";
import { loadPrefs } from "@/lib/trafficPrefs";

export const dynamic = "force-dynamic";

/**
 * The user's traffic preferences and home, plus the traffic itself when promet.si answers our server.
 * promet.si refuses data centres, so the page usually fills events/travel/cameras itself from the browser.
 */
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
  const ok = <T,>(r: PromiseSettledResult<T>) => (r.status === "fulfilled" ? r.value : null);
  return Response.json(
    trafficView(prefs, u.place, [u.lat, u.lon], ok(ev), ok(tt), ok(cams), (c) => `/api/traffic/cam?id=${encodeURIComponent(c.id)}`, error ? (error.reason as Error).message : null),
  );
}
