import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body, str, UUID_RE } from "@/lib/http";

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const { id } = await params;
  if (!UUID_RE.test(id)) return bad("Invalid note.");
  const sql = await db();
  const r = await sql`delete from notes where id = ${id} and user_id = ${u.id}`;
  return r.count ? Response.json({ ok: true }) : bad("Note not found.", 404);
}

/** { pinned } pins a note to the top (and to Today); { text } changes it. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const { id } = await params;
  if (!UUID_RE.test(id)) return bad("Invalid note.");
  const b = await body(req);
  const f: Record<string, unknown> = {};
  if ("pinned" in b) f.pinned = b.pinned === true;
  if ("text" in b) {
    const t = str(b.text, 2000);
    if (!t) return bad("Note is empty.");
    f.text = t;
  }
  if (!Object.keys(f).length) return bad("Nothing to change.");
  const sql = await db();
  const [n] = await sql`
    update notes set ${sql(f)} where id = ${id} and user_id = ${u.id}
    returning id, text, pinned, (extract(epoch from created_at) * 1000)::bigint as created`;
  return n ? Response.json({ ...n, created: Number(n.created) }) : bad("Note not found.", 404);
}
