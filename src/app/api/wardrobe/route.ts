import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body } from "@/lib/http";
import { cleanItem, forgetOutfits, loadWardrobe } from "@/lib/wardrobe";

export const dynamic = "force-dynamic";

/** { items, style } */
export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  return Response.json(await loadWardrobe(u.id));
}

/** Add one piece { name, kind, warmth, rain } or several { items: [...] }. Up to 150 pieces. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const list = (
    Array.isArray(b.items) ? (b.items as Record<string, unknown>[]) : [b]
  )
    .slice(0, 50)
    .map(cleanItem);
  if (list.some((x) => !x))
    return bad("Each piece needs a name, a kind and a warmth (1–3).");
  const sql = await db();
  const [{ n }] = await sql<
    { n: number }[]
  >`select count(*)::int as n from wardrobe_items where user_id = ${u.id}`;
  if (n + list.length > 150) return bad("Your wardrobe is full (150 pieces).");
  const rows = list.map((x) => ({ ...x!, user_id: u.id }));
  if (rows.length)
    await sql`insert into wardrobe_items ${sql(rows, "user_id", "name", "kind", "warmth", "rain")}`;
  await forgetOutfits(u.id);
  return Response.json(await loadWardrobe(u.id));
}

/** { style } — the user's style in their own words, e.g. "Y2K, 90s skate, baggy fits". */
export async function PUT(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const style = typeof b.style === "string" ? b.style.trim().slice(0, 300) : "";
  const sql = await db();
  await sql`update users set wear_style = ${style} where id = ${u.id}`;
  await forgetOutfits(u.id);
  return Response.json(await loadWardrobe(u.id));
}

/** ?id=<piece> */
export async function DELETE(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return bad("Unknown piece.");
  const sql = await db();
  await sql`delete from wardrobe_items where id = ${id} and user_id = ${u.id}`;
  await forgetOutfits(u.id);
  return Response.json(await loadWardrobe(u.id));
}
