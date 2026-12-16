import { requireUser } from "@/lib/auth";
import { getBrief } from "@/lib/brief";

export const dynamic = "force-dynamic";

/** Today's briefing (written once a day and stored). */
export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  return Response.json(await getBrief(u));
}

/** Write it again with fresh data (at most every 5 minutes). */
export async function POST() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  return Response.json(await getBrief(u, { refresh: true }));
}
