import { requireUser } from "@/lib/auth";
import { bad } from "@/lib/http";
import { RANGES, type Range } from "@/lib/markets";
import { buildHeatmap, MAPS } from "@/lib/heatmaps";

export const dynamic = "force-dynamic";

/** GET ?map=us|eu|cn|vwce|…&range=1d|5d|1mo|1y → tiles grouped by sector (or an ETF's holdings) with moves; no map → the list. */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const p = new URL(req.url).searchParams;
  const map = p.get("map");
  if (!map) return Response.json(MAPS.map((m) => ({ id: m.id, kind: m.kind, label: m.label, symbol: m.kind === "etf" ? m.symbol : undefined })));
  const r = p.get("range") ?? "1d";
  const range: Range = r in RANGES ? (r as Range) : "1d";
  try {
    const h = await buildHeatmap(map, range);
    return h ? Response.json(h) : bad("Unknown map.", 404);
  } catch {
    return bad("Market data is unavailable right now.", 502);
  }
}
