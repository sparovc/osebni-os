import { requireUser } from "@/lib/auth";
import { bad } from "@/lib/http";
import { searchSymbols } from "@/lib/markets";

export const dynamic = "force-dynamic";

/** Finds symbols by name or ticker: ?q=bmw */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 40);
  if (q.length < 1) return Response.json([]);
  try {
    return Response.json(await searchSymbols(q));
  } catch {
    return bad("Search isn't reachable right now.", 502);
  }
}
