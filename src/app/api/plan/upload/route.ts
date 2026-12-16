import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad } from "@/lib/http";
import { readSheets } from "@/lib/onedrive";
import { LIMITS } from "@/lib/plan";

const MAX = 4 * 1024 * 1024; // Vercel takes request bodies up to 4.5 MB

/** The raw .xlsx or .csv file (?name=plan.xlsx). The site keeps the file, so edits keep its look and formulas. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const name = (new URL(req.url).searchParams.get("name") ?? "").trim().slice(0, 120);
  if (!/\.(xlsx|csv)$/i.test(name)) return bad("Choose an .xlsx or .csv file.");
  if (Number(req.headers.get("content-length") ?? 0) > MAX) return bad("The file is too large (max 4 MB).");
  const buf = Buffer.from(await req.arrayBuffer());
  if (!buf.length) return bad("The file is empty.");
  if (buf.length > MAX) return bad("The file is too large (max 4 MB).");
  const sheets = await readSheets(name, buf).catch(() => null);
  if (!sheets) return bad("Could not read this file, or it has no data. Save it as .xlsx or .csv and try again.");
  if (JSON.stringify(sheets).length > LIMITS.bytes) return bad("The table is too large (keep it under about 1,000 rows).");
  const sql = await db();
  const [p] = await sql<{ updated_at: Date }[]>`
    insert into finance_plans (user_id, file_name, sheets, original) values (${u.id}, ${name}, ${sql.json(sheets as never)}, ${buf})
    on conflict (user_id) do update set file_name = excluded.file_name, sheets = excluded.sheets, original = excluded.original, updated_at = now()
    returning updated_at`;
  return Response.json({ fileName: name, sheets, updatedAt: p.updated_at, downloadable: true });
}
