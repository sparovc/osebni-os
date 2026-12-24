import { requireUser } from "@/lib/auth";
import { findPeaks, peakAt } from "@/lib/peaks";

export const dynamic = "force-dynamic";

/** ?q=storzic → summits by name, the likeliest first · ?at=46.35,14.40&ele=2130 → the summit at a track's highest point. */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const q = new URL(req.url).searchParams;
  const at = q.get("at")?.split(",").map(Number);
  if (at?.length === 2 && at.every(Number.isFinite)) return Response.json({ peak: peakAt(at[0], at[1]) });
  return Response.json({ peaks: findPeaks((q.get("q") ?? "").slice(0, 80), { near: [u.lat, u.lon] }).slice(0, 8) });
}
