import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body, str } from "@/lib/http";
import { loadSaved, SAVED_MAX, saveStory, unsaveStory } from "@/lib/news";
import { cleanPrefs } from "@/lib/newsRules";

export const dynamic = "force-dynamic";

const ID_RE = /^[\w-]{1,80}$/;

async function prefsOf(userId: string) {
  const sql = await db();
  const [u] = await sql<{ news_prefs: unknown }[]>`select news_prefs from users where id = ${userId}`;
  return cleanPrefs(u?.news_prefs);
}

const reply = async (userId: string) =>
  Response.json({ saved: await loadSaved(userId) }, { headers: { "Cache-Control": "private, no-store" } });

export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  return reply(u.id);
}

/** Save a story for later: { id } of a story in the feed now. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const id = str((await body(req)).id, 80);
  if (!ID_RE.test(id)) return bad("Which story?");
  const ok = await saveStory(u.id, await prefsOf(u.id), id);
  if (ok === "full") return bad(`You can keep ${SAVED_MAX} saved stories. Remove some first.`);
  if (!ok) return bad("That story is no longer in the feed.", 404);
  return reply(u.id);
}

/** Remove a saved story: ?id= */
export async function DELETE(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!ID_RE.test(id)) return bad("Which story?");
  await unsaveStory(u.id, await prefsOf(u.id), id);
  return reply(u.id);
}
