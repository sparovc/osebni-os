import { requireUser } from "@/lib/auth";
import { cleanBriefTraffic, getBrief } from "@/lib/brief";
import { body } from "@/lib/http";

export const dynamic = "force-dynamic";

const which = (req: Request) =>
  new URL(req.url).searchParams.get("for") === "tomorrow"
    ? "tomorrow"
    : "today";

/** Today's briefing, or ?for=tomorrow the evening one (each written once and stored). */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  return Response.json(await getBrief(u, { for: which(req) }));
}

/** Write it again with fresh data (at most every 5 minutes). Body may carry { traffic } worked out in the browser. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req).catch(() => ({}) as Record<string, unknown>);
  const f = which(req);
  return Response.json(
    await getBrief(u, {
      refresh: true,
      for: f,
      traffic: f === "today" ? cleanBriefTraffic(b.traffic) : null,
    }),
  );
}
