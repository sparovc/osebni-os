import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body, UUID_RE } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const { id } = await params;
  if (!UUID_RE.test(id)) return bad("Invalid task.");
  const b = await body(req);
  if (typeof b.done !== "boolean") return bad("Missing done.");
  const sql = await db();
  const r = await sql`update tasks set done = ${b.done} where id = ${id} and user_id = ${u.id}`;
  return r.count ? Response.json({ ok: true }) : bad("Task not found.", 404);
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const { id } = await params;
  if (!UUID_RE.test(id)) return bad("Invalid task.");
  const sql = await db();
  const r = await sql`delete from tasks where id = ${id} and user_id = ${u.id}`;
  return r.count ? Response.json({ ok: true }) : bad("Task not found.", 404);
}
