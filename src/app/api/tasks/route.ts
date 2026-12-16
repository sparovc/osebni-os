import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body, optDay, optTime, str } from "@/lib/http";
import { syncDeadlines } from "@/lib/calendars";

const COLS = (sql: Awaited<ReturnType<typeof db>>) =>
  sql`id, title, to_char(day, 'YYYY-MM-DD') as date, time, done, (extract(epoch from created_at) * 1000)::bigint as created`;

export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  await syncDeadlines(u.id).catch(() => {});
  const sql = await db();
  const rows = await sql`select ${COLS(sql)}, source is not null as synced from tasks where user_id = ${u.id} order by day nulls last, time nulls last, created_at`;
  return Response.json(rows.map((r) => ({ ...r, created: Number(r.created) })));
}

/** One task, or { tasks: [...] } to import several at once (from an older browser-only version). */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const list = Array.isArray(b.tasks) ? (b.tasks as Record<string, unknown>[]).slice(0, 500) : [b];
  const clean = [];
  for (const t of list) {
    const title = str(t.title, 200);
    const day = optDay(t.date ?? null);
    const time = optTime(t.time ?? null);
    if (!title || day === undefined || time === undefined) {
      if (list.length === 1) return bad("Invalid task.");
      continue;
    }
    clean.push({ user_id: u.id, title, day, time, done: t.done === true });
  }
  if (!clean.length) return Response.json([]);
  const sql = await db();
  const rows = await sql`insert into tasks ${sql(clean)} returning ${COLS(sql)}`;
  const out = rows.map((r) => ({ ...r, created: Number(r.created) }));
  return Response.json(Array.isArray(b.tasks) ? out : out[0]);
}
