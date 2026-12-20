import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body, str, UUID_RE } from "@/lib/http";
import { localNow } from "@/lib/brief";
import { addDays, fillWeek, isDay, MEAL_KINDS, mondayOf, SLOTS, weekOf, type MealKind } from "@/lib/kitchen";
import { loadPlan } from "@/lib/kitchenDb";

export const dynamic = "force-dynamic";

/** The week (Monday from ?from=, else this week), its days and today's date. */
async function week(userId: string, from?: string | null) {
  const { day: today } = localNow();
  const monday = mondayOf(isDay(from) ? from : today);
  return { monday, days: weekOf(monday), today, plan: await loadPlan(userId, monday) };
}

export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  return Response.json(await week(u.id, new URL(req.url).searchParams.get("from")), { headers: { "Cache-Control": "private, no-store" } });
}

const KIND_TITLE: Record<Exclude<MealKind, "recipe" | "leftovers" | "other">, string> = { student: "Student meal", out: "Eating out" };

/**
 * Sets one meal: { day, slot, kind, recipe_id?, title?, servings?, price? }. A recipe or its leftovers
 * need the recipe; a student meal and eating out are named for you; "other" is anything typed.
 */
export async function PUT(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const day = str(b.day, 10);
  if (!isDay(day)) return bad("Unknown day.");
  const slot = SLOTS.find((s) => s.id === b.slot)?.id;
  if (!slot) return bad("Lunch or dinner?");
  const kind = MEAL_KINDS.find((k) => k === b.kind);
  if (!kind) return bad("Unknown kind of meal.");
  const sql = await db();
  let recipeId: string | null = null;
  let title = str(b.title, 100);
  if (kind === "recipe" || kind === "leftovers") {
    recipeId = str(b.recipe_id, 40);
    const [r] = UUID_RE.test(recipeId) ? await sql`select title from recipes where id = ${recipeId} and user_id = ${u.id}` : [];
    if (!r) return bad("Pick a recipe.");
    title = r.title;
  } else if (kind !== "other") title = title || KIND_TITLE[kind];
  if (!title) return bad("Type what you'll eat.");
  let servings: number | null = null;
  if (kind === "recipe") {
    servings = b.servings == null || b.servings === "" ? 1 : Number(b.servings);
    if (!Number.isInteger(servings) || servings < 1 || servings > 50) return bad("Servings: 1 to 50.");
  }
  let price: number | null = null;
  if (kind !== "recipe" && kind !== "leftovers" && b.price != null && b.price !== "") {
    price = Number(String(b.price).replace(",", "."));
    if (!Number.isFinite(price) || price < 0 || price >= 1000) return bad("Enter the price in €, e.g. 3.50.");
    price = Math.round(price * 100) / 100;
  }
  const { day: today } = localNow();
  // Old weeks go after four months; a year ahead at most.
  if (day > addDays(today, 366)) return bad("That's too far ahead.");
  await sql`delete from meal_plan where user_id = ${u.id} and day < ${addDays(today, -120)}::date`;
  await sql`insert into meal_plan (user_id, day, slot, kind, recipe_id, title, servings, price)
    values (${u.id}, ${day}::date, ${slot}, ${kind}, ${recipeId}, ${title}, ${servings}, ${price})
    on conflict (user_id, day, slot) do update set kind = excluded.kind, recipe_id = excluded.recipe_id, title = excluded.title,
      servings = excluded.servings, price = excluded.price`;
  return Response.json(await week(u.id, day));
}

/** { type: "fill", from }: fills the empty dinners of that week, from today on, with the user's recipes. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  if (b.type !== "fill") return bad("Unknown type.");
  const w = await week(u.id, str(b.from, 10));
  const sql = await db();
  const [recipes, [usr]] = await Promise.all([
    sql`select id, title, servings, status, rating, ingredients, created_at from recipes where user_id = ${u.id}`,
    sql`select food_avoid from users where id = ${u.id}`,
  ]);
  const add = fillWeek(
    w.days,
    w.today > w.monday ? w.today : w.monday,
    w.plan,
    recipes.map((r) => ({ ...r, created_at: new Date(r.created_at).toISOString() })) as never,
    (usr?.food_avoid as string | null) ?? "",
  );
  if (!add.length) {
    const none = recipes.length ? "Every free dinner of the week is planned, or all your recipes are already in it." : "Save a few recipes first.";
    return Response.json({ ...w, added: 0, note: none });
  }
  await sql`insert into meal_plan ${sql(add.map((m) => ({ ...m, user_id: u.id })), "user_id", "day", "slot", "kind", "recipe_id", "title", "servings", "price")}
    on conflict (user_id, day, slot) do nothing`;
  return Response.json({ ...(await week(u.id, w.monday)), added: add.filter((m) => m.kind === "recipe").length });
}

/** ?day=&slot= removes one meal. */
export async function DELETE(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const q = new URL(req.url).searchParams;
  const day = q.get("day") ?? "";
  const slot = q.get("slot");
  if (!isDay(day) || !SLOTS.some((s) => s.id === slot)) return bad("Unknown meal.");
  const sql = await db();
  await sql`delete from meal_plan where user_id = ${u.id} and day = ${day}::date and slot = ${slot}`;
  return Response.json(await week(u.id, day));
}
