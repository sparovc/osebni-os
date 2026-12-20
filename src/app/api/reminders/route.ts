import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body } from "@/lib/http";
import { EVENT_REMINDERS } from "@/lib/reminders";

export const dynamic = "force-dynamic";

async function list(userId: string) {
  const sql = await db();
  const rows = await sql<{ event_id: string; minutes: number | null }[]>`
    select event_id, minutes from event_reminders where user_id = ${userId}`;
  return Object.fromEntries(rows.map((r) => [r.event_id, r.minutes]));
}

/** The user's own reminders per event: { [eventId]: minutes | null (none for this event) }. */
export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  return Response.json({ events: await list(u.id) });
}

/** { eventId, minutes }: minutes from the list, null for no reminder, "default" to use the general setting. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const id = typeof b.eventId === "string" ? b.eventId.slice(0, 600) : "";
  if (!id) return bad("Missing event.");
  const sql = await db();
  if (b.minutes === "default") {
    await sql`delete from event_reminders where user_id = ${u.id} and event_id = ${id}`;
  } else {
    const m = b.minutes === null ? null : Number(b.minutes);
    if (m !== null && !EVENT_REMINDERS.includes(m))
      return bad("Invalid reminder.");
    const [{ n }] = await sql<
      { n: number }[]
    >`select count(*)::int as n from event_reminders where user_id = ${u.id}`;
    if (n >= 2000) return bad("Too many reminders.");
    await sql`
      insert into event_reminders (user_id, event_id, minutes) values (${u.id}, ${id}, ${m})
      on conflict (user_id, event_id) do update set minutes = excluded.minutes, created_at = now()`;
  }
  return Response.json({ events: await list(u.id) });
}
