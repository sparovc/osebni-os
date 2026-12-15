import { requireUser } from "@/lib/auth";
import { loadUserEvents } from "@/lib/calendars";

export const dynamic = "force-dynamic";

/** The signed-in user's agenda: linked calendars plus own events, next 14 days. */
export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const data = await loadUserEvents(u.id, 14);
  return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
}
