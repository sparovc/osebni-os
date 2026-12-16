import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, UUID_RE } from "@/lib/http";

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const { id } = await params;
  if (!UUID_RE.test(id)) return bad("Invalid calendar.");
  const sql = await db();
  const r = await sql`delete from calendars where id = ${id} and user_id = ${u.id}`;
  // Deadlines copied from it go too.
  if (r.count) await sql`delete from tasks where user_id = ${u.id} and source like ${id + ":%"}`;
  return r.count ? Response.json({ ok: true }) : bad("Calendar not found.", 404);
}

/** { localTimes: boolean }: read the feed's UTC times as Ljubljana wall-clock times. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const { id } = await params;
  if (!UUID_RE.test(id)) return bad("Invalid calendar.");
  const b = (await req.json().catch(() => null)) as { localTimes?: unknown } | null;
  if (typeof b?.localTimes !== "boolean") return bad("Nothing to change.");
  const sql = await db();
  const r = await sql`update calendars set local_times = ${b.localTimes} where id = ${id} and user_id = ${u.id}`;
  return r.count ? Response.json({ ok: true }) : bad("Calendar not found.", 404);
}
