import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body, str } from "@/lib/http";
import { cleanSheets, LIMITS, type Sheet } from "@/lib/plan";
import { sync } from "@/lib/onedrive";

/** The user's financial plan (sheets of cell values) or null, plus the OneDrive link's state. A linked file is checked first. */
export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const onedrive = await sync(u.id);
  const sql = await db();
  const [p] = await sql<{ file_name: string; sheets: Sheet[]; updated_at: Date }[]>`
    select file_name, sheets, updated_at from finance_plans where user_id = ${u.id}`;
  return Response.json({ plan: p ? { fileName: p.file_name, sheets: p.sheets, updatedAt: p.updated_at } : null, onedrive });
}

/** Saves the sheets read in the browser from the user's .xlsx or .csv file (replaces the previous one). */
export async function PUT(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  if (Number(req.headers.get("content-length") ?? 0) > LIMITS.bytes * 1.2) return bad("The table is too large.");
  const b = await body(req);
  const sheets = cleanSheets(b.sheets);
  if (!sheets) return bad("No data found in the file.");
  const json = JSON.stringify(sheets);
  if (json.length > LIMITS.bytes) return bad("The table is too large (keep it under about 1,000 rows).");
  const fileName = str(b.fileName, 120) || "plan.xlsx";
  const sql = await db();
  const [p] = await sql<{ updated_at: Date }[]>`
    insert into finance_plans (user_id, file_name, sheets) values (${u.id}, ${fileName}, ${sql.json(sheets as never)})
    on conflict (user_id) do update set file_name = excluded.file_name, sheets = excluded.sheets, updated_at = now()
    returning updated_at`;
  return Response.json({ fileName, sheets, updatedAt: p.updated_at });
}

export async function DELETE() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const sql = await db();
  await sql`delete from finance_plans where user_id = ${u.id}`;
  return Response.json({ ok: true });
}
