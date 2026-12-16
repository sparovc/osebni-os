import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body, str, UUID_RE } from "@/lib/http";
import type { HideRule } from "@/lib/calendars";

/** Events the user hid: one occurrence, a whole series, or every title containing a word. */
export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const sql = await db();
  return Response.json(await sql<HideRule[]>`select id, type, value, label from hidden_events where user_id = ${u.id} order by created_at`);
}

export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const type = b.type === "one" || b.type === "series" || b.type === "match" ? b.type : null;
  const value = str(b.value, 500);
  const label = str(b.label, 200) || value;
  if (!type) return bad("Unknown rule.");
  if (type === "match" && value.length < 2) return bad("Enter at least 2 letters.");
  if (!value) return bad("Nothing to hide.");
  const sql = await db();
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from hidden_events where user_id = ${u.id}`;
  if (n >= 300) return bad("Too many hidden items; show some again first.");
  const [row] = await sql<HideRule[]>`
    insert into hidden_events (user_id, type, value, label) values (${u.id}, ${type}, ${value}, ${label})
    on conflict (user_id, type, value) do update set label = excluded.label
    returning id, type, value, label`;
  return Response.json(row);
}

export async function DELETE(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!UUID_RE.test(id)) return bad("Invalid item.");
  const sql = await db();
  const r = await sql`delete from hidden_events where id = ${id} and user_id = ${u.id}`;
  return r.count ? Response.json({ ok: true }) : bad("Not found.", 404);
}
