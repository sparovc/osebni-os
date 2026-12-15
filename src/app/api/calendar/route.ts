import { loadCalendars } from "@/lib/calendars";

export const dynamic = "force-dynamic";

export async function GET() {
  const data = await loadCalendars(14);
  return Response.json(data, { headers: { "Cache-Control": "private, max-age=60" } });
}
