import { requireUser } from "@/lib/auth";
import { body } from "@/lib/http";
import { cleanPrefs, loadPrefs, savePrefs } from "@/lib/trafficPrefs";

/** { roads?, radiusKm?, routes?, cameras? } */
export async function PUT(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const next = cleanPrefs(await body(req), await loadPrefs(u.id));
  await savePrefs(u.id, next);
  return Response.json(next);
}
