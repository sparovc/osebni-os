import { requireUser } from "@/lib/auth";
import { cameras, trafficEvents, travelTimes } from "@/lib/promet";

export const dynamic = "force-dynamic";
// promet.si blocks some foreign servers; run near Slovenia (Frankfurt).
export const preferredRegion = "fra1";

/** Everything the user can choose from: roads with events now, all travel-time routes, all cameras. */
export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const [ev, tt, cams] = await Promise.allSettled([trafficEvents(), travelTimes(), cameras()]);
  const error = [ev, tt, cams].find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
  return Response.json({
    roads: ev.status === "fulfilled" ? [...new Set(ev.value.map((e) => e.road).filter((r) => /^[AH]\d/.test(r)))].sort() : [],
    routes: tt.status === "fulfilled" ? tt.value.map((t) => ({ id: t.id, route: t.route })).sort((a, b) => a.route.localeCompare(b.route, "sl")) : [],
    cameras: cams.status === "fulfilled" ? cams.value.map((c) => ({ id: c.id, title: c.title, region: c.region })).sort((a, b) => (a.region + a.title).localeCompare(b.region + b.title, "sl")) : [],
    error: error ? (error.reason as Error).message : null,
  });
}
