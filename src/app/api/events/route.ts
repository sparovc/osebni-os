import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body, optDay, optTime, str } from "@/lib/http";
import { ownEvent } from "@/lib/calendars";

/** Create an own event: title, day, optional start/end time (Ljubljana time) and place. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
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
    insert into events (user_id, title, day, start_time, end_time, place)
    values (${u.id}, ${title}, ${day}, ${start}, ${end}, ${str(b.place, 200) || null})
    returning id, title, to_char(day, 'YYYY-MM-DD') as day, start_time, end_time, place`;
  return Response.json(ownEvent(r));
}
