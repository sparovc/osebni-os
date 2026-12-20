import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body, str, UUID_RE } from "@/lib/http";
import { normalizeCalendarUrl } from "@/lib/safeFetch";
import { AISLES } from "@/lib/kitchen";
import { addItems, LIMITS, loadKitchen, loadShopping } from "@/lib/kitchenDb";

export const dynamic = "force-dynamic";

const lines = (v: unknown, n: number, len: number) =>
  (Array.isArray(v) ? v : typeof v === "string" ? v.split("\n") : [])
    .map((x) => (typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, len) : ""))
    .filter(Boolean)
    .slice(0, n);
const int = (v: unknown, min: number, max: number) => {
  if (v === null || v === "" || v === undefined) return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : undefined;
};

/** Checks a recipe's fields; only those present in the body (for an update). */
function recipeFields(b: Record<string, unknown>, partial: boolean): Record<string, unknown> | string {
  const out: Record<string, unknown> = {};
  if (!partial || "title" in b) {
    const t = str(b.title, 140);
    if (!t) return "Give the recipe a name.";
    out.title = t;
  }
  if ("url" in b) {
    const u = str(b.url, 1000);
    if (u && !normalizeCalendarUrl(u)) return "The link must start with https://.";
    out.url = u ? normalizeCalendarUrl(u)!.toString() : null;
  }
  if ("image" in b) out.image = typeof b.image === "string" && /^https:\/\/[^\s"'<>]+$/i.test(b.image) ? b.image.slice(0, 500) : null;
  for (const [k, max] of [["servings", 100], ["minutes", 2000], ["rating", 5]] as const) {
    if (!(k in b)) continue;
    const v = int(b[k], 1, max);
    if (v === undefined) return `Check the ${k}.`;
    out[k] = v;
  }
  if ("cost" in b) {
    const c = b.cost === null || b.cost === "" ? null : Number(String(b.cost).replace(",", "."));
    if (c !== null && !(Number.isFinite(c) && c > 0 && c < 10000)) return "Enter what one batch cost in €, e.g. 6.40.";
    out.cost = c === null ? null : Math.round(c * 100) / 100;
  }
  if ("ingredients" in b) out.ingredients = lines(b.ingredients, 60, 300);
  if ("steps" in b) out.steps = lines(b.steps, 40, 600);
  if ("tags" in b) out.tags = str(b.tags, 120) || null;
  if ("note" in b) out.note = str(b.note, 500) || null;
  if ("from_ai" in b) out.from_ai = b.from_ai === true;
  if ("status" in b) {
    if (b.status !== "try" && b.status !== "tried") return "Unknown status.";
    out.status = b.status;
    out.tried_at = b.status === "tried" ? new Date() : null;
  }
  return out;
}

/** Lists go into jsonb columns as JSON (not as Postgres arrays). */
function asRow(sql: Awaited<ReturnType<typeof db>>, f: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(f).map(([k, v]) => [k, Array.isArray(v) ? sql.json(v) : v]),
  ) as Record<string, unknown>;
}

/** Everything, or ?only=list for just the shopping list. */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  if (new URL(req.url).searchParams.get("only") === "list") return Response.json(await loadShopping(u.id));
  return Response.json(await loadKitchen(u.id));
}

/**
 * { type: "recipe", ...fields } · { type: "items", text } (one or more, comma separated) ·
 * { type: "from-recipe", recipe_id, lines: [...] } (chosen ingredients to the shopping list).
 */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const sql = await db();
  let added: number | undefined;
  if (b.type === "recipe") {
    const f = recipeFields(b, false);
    if (typeof f === "string") return bad(f);
    const [{ c }] = await sql`select count(*)::int as c from recipes where user_id = ${u.id}`;
    if (c >= LIMITS.recipes) return bad(`You have ${LIMITS.recipes} recipes; delete a few first.`);
    await sql`insert into recipes ${sql(asRow(sql, { ...f, user_id: u.id }))}`;
  } else if (b.type === "items") {
    const text = lines(b.text, 50, 2000);
    if (!text.length) return bad("Type what to buy, e.g. “milk, eggs, bread”.");
    ({ added } = await addItems(u.id, text));
  } else if (b.type === "from-recipe") {
    const id = str(b.recipe_id, 40);
    if (!UUID_RE.test(id)) return bad("Unknown recipe.");
    const [r] = await sql`select id from recipes where id = ${id} and user_id = ${u.id}`;
    if (!r) return bad("Unknown recipe.");
    const chosen = lines(b.lines, 60, 300);
    if (!chosen.length) return bad("Pick at least one ingredient.");
    // One line can name several things ("salt, pepper"): keep it whole, it's what the recipe says.
    ({ added } = await addItems(u.id, chosen.map((l) => l.replace(/[,;]/g, " ")), id));
  } else return bad("Unknown type.");
  return Response.json({ ...(await loadKitchen(u.id)), added });
}

/** { type: "recipe" | "item", id, ...fields }. */
export async function PATCH(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const id = str(b.id, 40);
  if (!UUID_RE.test(id)) return bad("Unknown item.");
  const sql = await db();
  if (b.type === "recipe") {
    const f = recipeFields(b, true);
    if (typeof f === "string") return bad(f);
    if (!Object.keys(f).length) return bad("Nothing to change.");
    await sql`update recipes set ${sql(asRow(sql, f))} where id = ${id} and user_id = ${u.id}`;
  } else if (b.type === "item") {
    const f: Record<string, unknown> = {};
    if ("done" in b) {
      f.done = b.done === true;
      f.done_at = b.done === true ? new Date() : null;
    }
    if ("text" in b) {
      const t = str(b.text, 120);
      if (!t) return bad("Type the item.");
      f.text = t;
    }
    if ("aisle" in b) {
      if (!AISLES.some((a) => a.id === b.aisle)) return bad("Unknown aisle.");
      f.aisle = b.aisle;
    }
    if (!Object.keys(f).length) return bad("Nothing to change.");
    await sql`update shopping_items set ${sql(f)} where id = ${id} and user_id = ${u.id}`;
  } else return bad("Unknown type.");
  return Response.json(await loadKitchen(u.id));
}

/** ?type=recipe|item&id=… · ?type=done (clears bought items). */
export async function DELETE(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const q = new URL(req.url).searchParams;
  const sql = await db();
  const type = q.get("type");
  if (type === "done") {
    await sql`delete from shopping_items where user_id = ${u.id} and done`;
  } else {
    const id = q.get("id") ?? "";
    const table = { recipe: "recipes", item: "shopping_items" }[type as "recipe" | "item"];
    if (!table || !UUID_RE.test(id)) return bad("Unknown item.");
    await sql`delete from ${sql(table)} where id = ${id} and user_id = ${u.id}`;
  }
  return Response.json(await loadKitchen(u.id));
}

/** { avoid: "apples, red wine" } — foods the user doesn't eat. */
export async function PUT(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const avoid = str(b.avoid, 300);
  const sql = await db();
  await sql`update users set food_avoid = ${avoid || null} where id = ${u.id}`;
  return Response.json(await loadKitchen(u.id));
}
