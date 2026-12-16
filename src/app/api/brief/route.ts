import { requireUser } from "@/lib/auth";
import { cleanBriefTraffic, getBrief } from "@/lib/brief";
import { body } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Today's briefing (written once a day and stored). */
export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  return Response.json(await getBrief(u));
}

/** Write it again with fresh data (at most every 5 minutes). Body may carry { traffic } worked out in the browser. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req).catch(() => ({}) as Record<string, unknown>);
  return Response.json(
    await getBrief(u, { refresh: true, traffic: cleanBriefTraffic(b.traffic) }),
  );
}
