import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body, str } from "@/lib/http";

export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const sql = await db();
  const rows = await sql`
    select id, text, (extract(epoch from created_at) * 1000)::bigint as created
    from notes where user_id = ${u.id} order by created_at desc`;
  return Response.json(rows.map((r) => ({ ...r, created: Number(r.created) })));
}

/** One note, or { notes: [...] } to import several at once. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const list = Array.isArray(b.notes) ? (b.notes as Record<string, unknown>[]).slice(0, 500) : [b];
  const clean = list.map((n) => ({ user_id: u.id, text: str(n.text, 2000) })).filter((n) => n.text);
  if (!clean.length) return Array.isArray(b.notes) ? Response.json([]) : bad("Zapisek je prazen.");
  const sql = await db();
  const rows = await sql`insert into notes ${sql(clean)} returning id, text, (extract(epoch from created_at) * 1000)::bigint as created`;
  const out = rows.map((r) => ({ ...r, created: Number(r.created) }));
  return Response.json(Array.isArray(b.notes) ? out : out[0]);
}
