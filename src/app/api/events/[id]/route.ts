import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body, optDay, optTime, str, UUID_RE } from "@/lib/http";
import { ownEvent } from "@/lib/calendars";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const { id } = await params;
  if (!UUID_RE.test(id)) return bad("Neveljaven dogodek.");
  const b = await body(req);
  const title = str(b.title, 200);
  const day = optDay(b.day);
  const start = optTime(b.startTime);
  let end = optTime(b.endTime);
  if (!title) return bad("Vpiši naslov.");
  if (!day) return bad("Izberi datum.");
  if (start === undefined || end === undefined) return bad("Čas mora biti v obliki 10:00.");
  if (!start) end = null;
  if (start && end && end <= start) return bad("Konec mora biti po začetku.");
  const sql = await db();
  const [r] = await sql<{ id: string; title: string; day: string; start_time: string | null; end_time: string | null; place: string | null }[]>`
    update events set title = ${title}, day = ${day}, start_time = ${start}, end_time = ${end}, place = ${str(b.place, 200) || null}
    where id = ${id} and user_id = ${u.id}
    returning id, title, to_char(day, 'YYYY-MM-DD') as day, start_time, end_time, place`;
  return r ? Response.json(ownEvent(r)) : bad("Dogodka ni.", 404);
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const { id } = await params;
  if (!UUID_RE.test(id)) return bad("Neveljaven dogodek.");
  const sql = await db();
  const r = await sql`delete from events where id = ${id} and user_id = ${u.id}`;
  return r.count ? Response.json({ ok: true }) : bad("Dogodka ni.", 404);
}
