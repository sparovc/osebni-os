import { requireUser } from "@/lib/auth";
import { bad } from "@/lib/http";
import { radarImageUrl } from "@/lib/arso";

export const dynamic = "force-dynamic";

const NAME = /^inca_si0zm_\d{8}-\d{4}\+0000\.png$/;

/** One ARSO radar picture, passed through so the page can clean it up on a canvas. */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const name = new URL(req.url).searchParams.get("f") ?? "";
  if (!NAME.test(name)) return bad("Unknown radar picture.", 400);
  try {
    const r = await fetch(radarImageUrl(name), { redirect: "error", signal: AbortSignal.timeout(8000), cache: "no-store" });
    if (!r.ok || r.headers.get("content-type") !== "image/png") return bad("Radar picture unavailable.", 502);
    const buf = await r.arrayBuffer();
    if (buf.byteLength > 2 * 1024 * 1024) return bad("Radar picture too large.", 502);
    // A radar picture never changes once published.
    return new Response(buf, { headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=86400, immutable" } });
  } catch {
    return bad("Radar picture unavailable.", 502);
  }
}
