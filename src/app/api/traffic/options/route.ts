import { requireUser } from "@/lib/auth";
import { cameras, trafficEvents, trafficOptions, travelTimes } from "@/lib/promet";

export const dynamic = "force-dynamic";

/** Everything the user can choose from (when promet.si answers our server; otherwise the page asks it directly). */
export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const [ev, tt, cams] = await Promise.allSettled([trafficEvents(), travelTimes(), cameras()]);
  const error = [ev, tt, cams].find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
  const ok = <T,>(r: PromiseSettledResult<T>) => (r.status === "fulfilled" ? r.value : null);
  return Response.json(trafficOptions(ok(ev), ok(tt), ok(cams), error ? (error.reason as Error).message : null));
}
