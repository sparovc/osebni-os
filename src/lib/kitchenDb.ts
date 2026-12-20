import { db } from "./db";
import { groqChat, groqConfigured } from "./groq";
import { fetchPublicText } from "./safeFetch";
import { localNow } from "./brief";
import { addDays, aisleOf, itemKey, parseRecipeHtml, parseRecipeText, splitItems, type PlannedMeal, type RecipeFields } from "./kitchen";

export type Recipe = {
  id: string;
  title: string;
  url: string | null;
  image: string | null;
  servings: number | null;
  minutes: number | null;
  ingredients: string[];
  steps: string[];
  tags: string | null;
  status: "try" | "tried";
  rating: number | null;
  note: string | null;
  from_ai: boolean;
  tried_at: string | null;
  created_at: string;
  /** what one batch (all its servings) cost, € */
  cost: number | null;
};
export type ShopItem = {
  id: string;
  text: string;
  aisle: string;
  done: boolean;
  recipe_id: string | null;
  recipe: string | null;
  created_at: string;
};

export const LIMITS = { recipes: 300, items: 300 };

/** Just the shopping list and today's planned meals (for the Today card). */
export async function loadShopping(userId: string) {
  const sql = await db();
  const { day } = localNow();
  const [items, meals] = await Promise.all([
    sql`select i.id, i.text, i.aisle, i.done, i.recipe_id, r.title as recipe, i.created_at
      from shopping_items i left join recipes r on r.id = i.recipe_id
      where i.user_id = ${userId} order by i.done, i.created_at`,
    loadPlan(userId, day, 1),
  ]);
  return { shopping: items.map((i) => ({ ...i, created_at: new Date(i.created_at).toISOString() })) as ShopItem[], meals };
}

/** Planned meals for `days` days from `from` (YYYY-MM-DD), with the recipe's current name. */
export async function loadPlan(userId: string, from: string, days = 7): Promise<PlannedMeal[]> {
  const sql = await db();
  const rows = await sql`select m.id, to_char(m.day, 'YYYY-MM-DD') as day, m.slot, m.kind, m.recipe_id, coalesce(r.title, m.title) as title, m.servings, m.price
      from meal_plan m left join recipes r on r.id = m.recipe_id
      where m.user_id = ${userId} and m.day >= ${from}::date and m.day < ${addDays(from, days)}::date
      order by m.day, m.slot = 'dinner'`;
  return rows.map((r) => ({ ...r, price: r.price === null ? null : Number(r.price) })) as unknown as PlannedMeal[];
}

/** Everything on the Kitchen tab. */
export async function loadKitchen(userId: string) {
  const sql = await db();
  const [recipes, items, [u]] = await Promise.all([
    sql`select id, title, url, image, servings, minutes, ingredients, steps, tags, status, rating, note, from_ai, tried_at, created_at, cost
        from recipes where user_id = ${userId} order by status = 'try' desc, coalesce(tried_at, created_at) desc`,
    sql`select i.id, i.text, i.aisle, i.done, i.recipe_id, r.title as recipe, i.created_at
        from shopping_items i left join recipes r on r.id = i.recipe_id
        where i.user_id = ${userId} order by i.done, i.created_at`,
    sql`select food_avoid from users where id = ${userId}`,
  ]);
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
  return {
    recipes: recipes.map((r) => ({ ...r, tried_at: iso(r.tried_at), created_at: iso(r.created_at), cost: r.cost === null ? null : Number(r.cost) })) as Recipe[],
    shopping: items.map((i) => ({ ...i, created_at: iso(i.created_at) })) as ShopItem[],
    avoid: (u?.food_avoid as string | null) ?? "",
    ai: groqConfigured(),
  };
}

/**
 * Adds items to the shopping list, each in its aisle. An item already on the list (not yet bought)
 * isn't added twice. Returns how many were added.
 */
export async function addItems(userId: string, texts: string[], recipeId: string | null = null) {
  const sql = await db();
  const open = await sql`select text from shopping_items where user_id = ${userId} and not done`;
  const have = new Set(open.map((r) => itemKey(r.text)));
  const [{ c }] = await sql`select count(*)::int as c from shopping_items where user_id = ${userId}`;
  const rows: { user_id: string; text: string; aisle: string; recipe_id: string | null }[] = [];
  for (const t of texts.flatMap(splitItems)) {
    const k = itemKey(t);
    if (!k || have.has(k)) continue;
    have.add(k);
    rows.push({ user_id: userId, text: t, aisle: aisleOf(t), recipe_id: recipeId });
  }
  const room = Math.max(0, LIMITS.items - c);
  const take = rows.slice(0, room);
  if (take.length) await sql`insert into shopping_items ${sql(take, "user_id", "text", "aisle", "recipe_id")}`;
  return { added: take.length, full: rows.length > room };
}

const RECIPE_PROMPT = `You read a recipe the user pasted (often Slovenian or English). Return JSON only:
{"title": string|null, "servings": number|null, "minutes": number|null, "ingredients": string[], "steps": string[]}
- ingredients: one per line with its amount, exactly as written (same language).
- steps: the method in order, one step per item, as written (same language).
- minutes: total time if given.
Use null or [] for anything the text does not say. Never add anything that is not in the text.`;

/** Words of a line, to check that an AI line comes from the text. */
const words = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").match(/[a-z]{3,}/g) ?? [];

async function aiRecipe(text: string): Promise<Partial<RecipeFields>> {
  if (!groqConfigured() || text.trim().length < 30) return {};
  const reply = await groqChat(
    [
      { role: "system", content: RECIPE_PROMPT },
      { role: "user", content: text.slice(0, 8000) },
    ],
    { json: true, temperature: 0, maxTokens: 1500, timeoutMs: 20_000 },
  );
  if (!reply) return {};
  try {
    const j = JSON.parse(reply);
    const src = new Set(words(text));
    // Keep a line only when most of its words are in the pasted text (no invented ingredients).
    const real = (l: unknown) => {
      if (typeof l !== "string" || !l.trim()) return false;
      const w = words(l);
      return w.length === 0 || w.filter((x) => src.has(x)).length / w.length >= 0.6;
    };
    const list = (v: unknown, n: number) => (Array.isArray(v) ? v.filter(real).map((s) => String(s).trim().slice(0, 600)).slice(0, n) : []);
    const num = (v: unknown, max: number) => (typeof v === "number" && v > 0 && v <= max ? Math.round(v) : null);
    return {
      title: typeof j.title === "string" && j.title.trim() ? j.title.trim().slice(0, 140) : null,
      servings: num(j.servings, 100),
      minutes: num(j.minutes, 2000),
      ingredients: list(j.ingredients, 60),
      steps: list(j.steps, 40),
    };
  } catch {
    return {};
  }
}

const pageText = (html: string) =>
  html
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|li|h\d|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n");

/** Reads a recipe from its link (recipe data on the page) and/or text the user pasted. */
export async function readRecipe(input: { url?: string; text?: string }) {
  let fields: RecipeFields = parseRecipeText("");
  let page: "ok" | "failed" | "none" = "none";
  let pageError: string | null = null;
  if (input.url) {
    try {
      const html = await fetchPublicText(input.url, {
        accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        what: "page",
        timeoutMs: 8000,
        maxBytes: 4 * 1024 * 1024,
      });
      fields = parseRecipeHtml(html);
      if (!fields.ingredients.length) {
        const ai = await aiRecipe(pageText(html));
        fields = { ...fields, ...Object.fromEntries(Object.entries(ai).filter(([, v]) => v != null && !(Array.isArray(v) && !v.length))) };
      }
      page = fields.ingredients.length ? "ok" : "failed";
      if (page === "failed") pageError = "no recipe found on the page";
    } catch (e) {
      page = "failed";
      const m = String((e as Error)?.message ?? e);
      pageError = /HTTP (401|403|429)/.test(m) ? "the site blocks servers" : /timeout|aborted/i.test(m) ? "the site didn't answer in time" : m.slice(0, 80);
    }
  }
  if (input.text?.trim()) {
    const rules = parseRecipeText(input.text);
    // The rules are exact when the text has "Ingredients" and "Method" headings; otherwise ask the AI.
    const ai = rules.ingredients.length && rules.steps.length ? {} : await aiRecipe(input.text);
    const pick = <T,>(a: T, b: T) => (Array.isArray(a) ? (a.length ? a : b) : (a ?? b));
    fields = {
      title: pick(ai.title ?? null, pick(rules.title, fields.title)),
      image: fields.image,
      servings: pick(ai.servings ?? null, pick(rules.servings, fields.servings)),
      minutes: pick(ai.minutes ?? null, pick(rules.minutes, fields.minutes)),
      ingredients: pick(rules.ingredients, pick(ai.ingredients ?? [], fields.ingredients)),
      steps: pick(rules.steps, pick(ai.steps ?? [], fields.steps)),
    };
  }
  return { fields, page, pageError };
}

export type Idea = { title: string; minutes: number | null; why: string; uses: string[]; missing: string[]; steps: string[] };

/** Three dishes from what the user has, never with foods they avoid. English, short. */
export async function cookingIdeas(have: string, avoid: string, maxMinutes: number | null): Promise<Idea[] | null> {
  if (!groqConfigured()) return null;
  const reply = await groqChat(
    [
      {
        role: "system",
        content: `You suggest home cooking for a student in Slovenia. Return JSON only: {"ideas":[{"title":string,"minutes":number,"why":string,"uses":string[],"missing":string[],"steps":string[]}]}
- Exactly 3 different, realistic dishes, mostly from what the user has. "uses": what you use from their list. "missing": at most 4 cheap things to buy (none if possible); basics like salt, pepper, oil and water count as at home.
- "why": one short sentence. "steps": 3 to 6 short steps. English.
- ${avoid.trim() ? `Never use these foods or anything made from them: ${avoid.trim()}.` : "No restrictions."}
- ${maxMinutes ? `Each takes at most ${maxMinutes} minutes.` : "Prefer dishes under 45 minutes."}`,
      },
      { role: "user", content: `I have: ${have.slice(0, 600)}` },
    ],
    { json: true, temperature: 0.6, maxTokens: 1400, timeoutMs: 25_000 },
  );
  if (!reply) return null;
  try {
    const j = JSON.parse(reply);
    const strs = (v: unknown, n: number, len = 120) =>
      Array.isArray(v) ? v.filter((x) => typeof x === "string" && x.trim()).map((x: string) => x.trim().slice(0, len)).slice(0, n) : [];
    return (Array.isArray(j.ideas) ? j.ideas : [])
      .filter((i: unknown) => i && typeof (i as Idea).title === "string")
      .slice(0, 3)
      .map((i: Record<string, unknown>) => ({
        title: String(i.title).trim().slice(0, 100),
        minutes: typeof i.minutes === "number" && i.minutes > 0 && i.minutes < 600 ? Math.round(i.minutes) : null,
        why: typeof i.why === "string" ? i.why.trim().slice(0, 200) : "",
        uses: strs(i.uses, 12),
        missing: strs(i.missing, 4),
        steps: strs(i.steps, 8, 300),
      }));
  } catch {
    return null;
  }
}
