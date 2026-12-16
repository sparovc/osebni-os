import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad } from "@/lib/http";

/** Downloads the uploaded file with the changes made on the site. */
export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const sql = await db();
  const [p] = await sql<{ file_name: string; original: Buffer | null }[]>`select file_name, original from finance_plans where user_id = ${u.id}`;
  if (!p?.original) return bad("There is no file to download.", 404);
  const csv = /\.csv$/i.test(p.file_name);
  return new Response(new Uint8Array(p.original), {
    headers: {
      "Content-Type": csv ? "text/csv; charset=utf-8" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${p.file_name.replace(/[^\w.\- ]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(p.file_name)}`,
      "Cache-Control": "no-store",
    },
  });
}
