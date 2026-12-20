import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body, UUID_RE } from "@/lib/http";
import { forgetOutfits, loadWishlist, prunePhotos } from "@/lib/wardrobe";
import { cleanPrice, cleanWish } from "@/lib/wishlist";
import { KINDS, parseWardrobeList, type WearKind } from "@/lib/outfit";

export const dynamic = "force-dynamic";

const reply = async (userId: string, extra: Record<string, unknown> = {}) =>
  Response.json({ wishlist: await loadWishlist(userId), ...extra }, { headers: { "Cache-Control": "private, no-store" } });

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Ljubljana" }).format(new Date());

export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  return reply(u.id);
}

/** Add a wish: { name, kind?, link?, price?, size?, priority?, note? }. Up to 200 on the list. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const w = cleanWish(await body(req));
  if (typeof w === "string") return bad(w);
  const sql = await db();
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from wear_wishlist where user_id = ${u.id}`;
  if (n >= 200) return bad("Your wishlist is full (200). Remove some bought ones first.");
  const row = {
    user_id: u.id,
    name: w.name as string,
    kind: (w.kind as string | null | undefined) ?? null,
    link: (w.link as string | null | undefined) ?? null,
    price: (w.price as number | null | undefined) ?? null,
    first_price: (w.price as number | null | undefined) ?? null,
    size: (w.size as string | null | undefined) ?? null,
    priority: (w.priority as number | undefined) ?? 2,
    note: (w.note as string | undefined) ?? "",
  };
  const [r] = await sql<{ id: string }[]>`insert into wear_wishlist ${sql(row)} returning id`;
  return reply(u.id, { added: r.id });
}

/**
 * Edit a wish { id, ...fields }, or mark it bought { id, bought: true, boughtPrice?, toWardrobe?: { kind } }
 * (toWardrobe adds it to the wardrobe with its photo), or not bought { id, bought: false }.
 */
export async function PATCH(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  if (typeof b.id !== "string" || !UUID_RE.test(b.id)) return bad("Unknown wish.");
  const sql = await db();
  const [wish] = await sql<{ name: string; kind: string | null; price: string | null; first_price: string | null; photo_id: string | null }[]>`
    select name, kind, price, first_price, photo_id from wear_wishlist where id = ${b.id} and user_id = ${u.id}`;
  if (!wish) return bad("Unknown wish.", 404);

  if (b.bought === false) {
    await sql`update wear_wishlist set bought_at = null, bought_price = null where id = ${b.id} and user_id = ${u.id}`;
    return reply(u.id);
  }
  if (b.bought === true) {
    const paid = "boughtPrice" in b ? cleanPrice(b.boughtPrice) : null;
    if (paid === undefined) return bad("The price paid must be a number of euros.");
    const to = b.toWardrobe as { kind?: unknown } | undefined;
    let added: string | null = null;
    if (to) {
      const kind = (to.kind ?? wish.kind) as WearKind;
      if (!KINDS.includes(kind)) return bad("Pick what kind of piece it is.");
      // Warmth, rain and colour are guessed from the name, as for a pasted list.
      const guess = parseWardrobeList(`${wish.name.slice(0, 60)}; ${kind}`).items[0];
      const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from wardrobe_items where user_id = ${u.id}`;
      if (n >= 150) return bad("Your wardrobe is full (150 pieces).");
      added = await sql.begin(async (tx) => {
        const [p] = await tx<{ id: string }[]>`
          insert into wardrobe_items ${tx({
            user_id: u.id,
            name: wish.name.slice(0, 60),
            kind,
            warmth: guess?.warmth ?? 2,
            rain: guess?.rain ?? false,
            color: guess?.color ?? null,
            photo_id: wish.photo_id,
          })} returning id`;
        await tx`update wear_wishlist set photo_id = null where id = ${b.id as string} and user_id = ${u.id}`;
        return p.id;
      });
      await forgetOutfits(u.id);
    }
    await sql`update wear_wishlist set bought_at = ${today()}::date, bought_price = ${paid ?? (wish.price == null ? null : Number(wish.price))}
      where id = ${b.id} and user_id = ${u.id}`;
    return reply(u.id, { piece: added });
  }

  const f = cleanWish(b, true);
  if (typeof f === "string") return bad(f);
  if (!Object.keys(f).length) return bad("Nothing to change.");
  if ("price" in f && wish.first_price == null) f.first_price = f.price;
  await sql`update wear_wishlist set ${sql(f)} where id = ${b.id} and user_id = ${u.id}`;
  return reply(u.id);
}

/** ?id=<wish> */
export async function DELETE(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!UUID_RE.test(id)) return bad("Unknown wish.");
  const sql = await db();
  await sql`delete from wear_wishlist where id = ${id} and user_id = ${u.id}`;
  await prunePhotos(u.id);
  return reply(u.id);
}
