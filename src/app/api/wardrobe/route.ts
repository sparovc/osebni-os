import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body } from "@/lib/http";
import { cleanItem, forgetOutfits, loadWardrobe, prunePhotos } from "@/lib/wardrobe";

export const dynamic = "force-dynamic";

/** { items, style } */
export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  return Response.json(await loadWardrobe(u.id));
}

/** Add one piece { name, kind, warmth, rain, color? } or several { items: [...] }. Up to 150 pieces. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const list = (
    Array.isArray(b.items) ? (b.items as Record<string, unknown>[]) : [b]
  )
    .slice(0, 50)
    .map((x) => cleanItem(x));
  if (list.some((x) => !x))
    return bad("Each piece needs a name, a kind and a warmth (1–3).");
  const sql = await db();
  const [{ n }] = await sql<
    { n: number }[]
  >`select count(*)::int as n from wardrobe_items where user_id = ${u.id}`;
  if (n + list.length > 150) return bad("Your wardrobe is full (150 pieces).");
  const rows = list.map((x) => ({
    user_id: u.id,
    name: x!.name as string,
    kind: x!.kind as string,
    warmth: x!.warmth as number,
    rain: x!.rain as boolean,
    color: (x!.color as string | null | undefined) ?? null,
  }));
  const added = rows.length
    ? await sql<{ id: string }[]>`insert into wardrobe_items ${sql(rows, "user_id", "name", "kind", "warmth", "rain", "color")} returning id`
    : [];
  await forgetOutfits(u.id);
  // The new pieces' ids, so a photo can follow.
  return Response.json({ ...(await loadWardrobe(u.id)), added: added.map((r) => r.id) });
}

/** { id, ...fields }: edit a piece (name, kind, warmth, rain, color, pattern, fav, away = in the wash). */
export async function PATCH(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  if (typeof b.id !== "string" || !/^[0-9a-f-]{36}$/i.test(b.id)) return bad("Unknown piece.");
  const f = cleanItem(b, true);
  if (!f) return bad("Check the piece: a name, a kind, warmth 1–3 and a known colour.");
  if (!Object.keys(f).length) return bad("Nothing to change.");
  const sql = await db();
  const r = await sql`update wardrobe_items set ${sql(f)} where id = ${b.id} and user_id = ${u.id} returning id`;
  if (!r.length) return bad("Unknown piece.", 404);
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
  await prunePhotos(u.id);
  await forgetOutfits(u.id);
  return Response.json(await loadWardrobe(u.id));
}
