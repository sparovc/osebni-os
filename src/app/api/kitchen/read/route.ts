import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body, str } from "@/lib/http";
import { normalizeCalendarUrl } from "@/lib/safeFetch";
import { cookingIdeas, readRecipe } from "@/lib/kitchenDb";

export const dynamic = "force-dynamic";
export const maxDuration = 40;

/**
 * { url?, text? } → a recipe read from its link and/or pasted text, to check before saving.
 * { have, minutes? } → three ideas from what the user has (AI), never with foods they avoid.
 */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  if (b.have !== undefined) {
    const have = str(b.have, 600);
    if (have.length < 3) return bad("Type what you have, e.g. “eggs, rice, spinach, feta”.");
    const minutes = Number(b.minutes);
    const sql = await db();
    const [row] = await sql`select food_avoid from users where id = ${u.id}`;
    const ideas = await cookingIdeas(have, row?.food_avoid ?? "", Number.isInteger(minutes) && minutes > 0 && minutes <= 600 ? minutes : null);
    if (!ideas) return bad("The AI isn't available right now. Try again in a minute.", 503);
    return Response.json({ ideas });
  }
  const url = str(b.url, 1000);
  const text = str(b.text, 30_000);
  if (!url && !text) return bad("Paste a link or the recipe's text.");
  if (url && !normalizeCalendarUrl(url)) return bad("The link must start with https://.");
  return Response.json(await readRecipe({ url: url || undefined, text: text || undefined }));
}
