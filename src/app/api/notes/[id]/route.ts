import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, UUID_RE } from "@/lib/http";

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const { id } = await params;
  if (!UUID_RE.test(id)) return bad("Neveljaven zapisek.");
  const sql = await db();
  const r = await sql`delete from notes where id = ${id} and user_id = ${u.id}`;
  return r.count ? Response.json({ ok: true }) : bad("Zapiska ni.", 404);
}
