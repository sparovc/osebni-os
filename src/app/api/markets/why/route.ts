import { requireUser } from "@/lib/auth";
import { bad } from "@/lib/http";
import { groqChat } from "@/lib/groq";
import { getQuote, newsFor, SYMBOL_RE } from "@/lib/markets";

export const dynamic = "force-dynamic";

const SYSTEM = `You explain in plain English why a market instrument moved, for a student who follows markets casually.
Rules:
- 2 or 3 short sentences.
- Base the explanation ONLY on the headlines given. If they don't explain the move, say so plainly and mention what usually moves this kind of asset, without inventing specific events.
- Never give buy or sell advice or price predictions.
- No markdown, no emojis.`;

const memo = new Map<string, { at: number; value: unknown }>();

/** AI note on why ?symbol= moved today, from recent headlines. Cached for 30 minutes. */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const symbol = new URL(req.url).searchParams.get("symbol") ?? "";
  if (!SYMBOL_RE.test(symbol)) return bad("Invalid symbol.");
  const hit = memo.get(symbol);
  if (hit && Date.now() - hit.at < 1800_000) return Response.json(hit.value);
  let quote, headlines;
  try {
    [quote, headlines] = await Promise.all([getQuote(symbol, "1d"), newsFor(symbol)]);
  } catch {
    return bad("Market data isn't reachable right now.", 502);
  }
  if (!quote) return bad(`No prices found for ${symbol}.`);
  const facts = {
    symbol,
    name: quote.name,
    change_today_percent: Math.round(quote.change * 1000) / 10,
    price: quote.price,
    currency: quote.currency,
    headlines: headlines.slice(0, 8).map((h) => ({ title: h.title, source: h.publisher, hours_ago: Math.round((Date.now() - h.at) / 3600e3) })),
  };
  const text = await groqChat(
    [
      { role: "system", content: SYSTEM },
      { role: "user", content: JSON.stringify(facts) },
    ],
    { temperature: 0.3, maxTokens: 400 },
  );
  const value = { text: text ? text.slice(0, 800) : null, ai: Boolean(text), headlines: headlines.slice(0, 5) };
  memo.set(symbol, { at: Date.now(), value });
  if (memo.size > 500) memo.delete(memo.keys().next().value!);
  return Response.json(value);
}
