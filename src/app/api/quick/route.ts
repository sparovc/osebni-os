import { budgetView } from "@/lib/budgetView";
import { describe, parseQuick, quickKeyFromRequest, quickText } from "@/lib/quick";
import { saveQuick, takeQuickTurn, userForQuickKey } from "@/lib/quickDb";
import { QUICK_SCRIPT_VERSION } from "@/lib/quickScript";

export const dynamic = "force-dynamic";

const reply = (status: number, said: string, extra: Record<string, unknown> = {}) =>
  Response.json({ ok: status === 200, said, script: QUICK_SCRIPT_VERSION, ...extra }, { status, headers: { "Cache-Control": "no-store" } });

/** Stops a slow step from holding Siri: after `ms` the fallback is used. */
function within<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([p.catch(() => fallback), new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);
}

/**
 * Quick add with the add key (Authorization: Bearer oosq_…): { text } or a plain-text body becomes tasks,
 * events, notes, expenses or shopping items, saved at once. The answer's `said` is one sentence for Siri.
 * The key can only add: nothing is read back beyond what was just added.
 */
export async function POST(req: Request) {
  const key = quickKeyFromRequest(req);
  const u = key ? await userForQuickKey(key) : null;
  if (!u) return reply(401, "This add key doesn't work any more. Make a new add script in Settings → Quick add.");
  const text = await quickText(req);
  if (!text) return reply(400, "Say or type what to add, e.g. “call mum tomorrow” or “coffee 2,50 €”.");
  if (!(await takeQuickTurn(u.id))) return reply(429, "That's a lot of adds for one hour. Try again a bit later.");
  const cats = (await within(budgetView(u.id), 2500, null))?.planCategories ?? [];
  const { items, ai, today } = await parseQuick(text, cats);
  if (!items.length) return reply(422, "I couldn't tell what to add. Try “task call mum tomorrow” or “coffee 2,50 €”.");
  const saved = await saveQuick(u.id, items);
  return reply(200, describe(saved, today), { items: saved, ai });
}
