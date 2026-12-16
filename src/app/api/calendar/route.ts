import { requireUser } from "@/lib/auth";
import { loadUserEvents } from "@/lib/calendars";
import { DAY_RE } from "@/lib/http";

export const dynamic = "force-dynamic";

/**
 * The signed-in user's events: linked calendars plus own events.
 * Default: next 14 days. With ?from=YYYY-MM-DD&days=N (N up to 42): that range, for the week view.
 */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const q = new URL(req.url).searchParams;
  const from = q.get("from");
  const days = Math.min(42, Math.max(1, Number(q.get("days")) || 14));
  if (from && !DAY_RE.test(from)) return Response.json({ error: "Invalid date." }, { status: 400 });
  const data = await loadUserEvents(u.id, days, from || undefined);
  return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
}
