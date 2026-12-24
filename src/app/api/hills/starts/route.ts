import { requireUser } from "@/lib/auth";
import { bad } from "@/lib/http";
import { startsNear } from "@/lib/starts";

export const dynamic = "force-dynamic";

/** ?at=46.35,14.40 (a summit) → the car parks around it to start from. */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const at = (new URL(req.url).searchParams.get("at") ?? "").split(",").map(Number);
  if (at.length !== 2 || !at.every(Number.isFinite)) return bad("Which summit?");
  return Response.json({ starts: startsNear(at[0], at[1]) }, { headers: { "Cache-Control": "private, max-age=86400" } });
}
