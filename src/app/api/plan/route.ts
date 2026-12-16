import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import type { Sheet } from "@/lib/plan";
import { sync } from "@/lib/onedrive";

/** The user's financial plan (sheets of cell values) or null, plus the OneDrive link's state. A linked file is checked first. */
export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const onedrive = await sync(u.id);
  const sql = await db();
  const [p] = await sql<{ file_name: string; sheets: Sheet[]; updated_at: Date; downloadable: boolean }[]>`
    select file_name, sheets, updated_at, original is not null as downloadable from finance_plans where user_id = ${u.id}`;
  return Response.json({ plan: p ? { fileName: p.file_name, sheets: p.sheets, updatedAt: p.updated_at, downloadable: p.downloadable } : null, onedrive });
}

export async function DELETE() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const sql = await db();
  await sql`delete from finance_plans where user_id = ${u.id}`;
  return Response.json({ ok: true });
}
