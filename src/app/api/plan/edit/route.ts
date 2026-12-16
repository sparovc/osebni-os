import { requireUser } from "@/lib/auth";
import { bad, body, str } from "@/lib/http";
import { cleanOps, editPlan, EditError } from "@/lib/planEdit";

/** { sheet, ops: [{ r, c, v }], base }: changes cells, in the OneDrive file when one is linked. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  try {
    const pos = Number.isInteger(b.sheet) ? (b.sheet as number) : -1;
    return Response.json(await editPlan(u.id, pos, cleanOps(b.ops), str(b.base, 40) || undefined));
  } catch (e) {
    if (e instanceof EditError) return bad(e.message, e.status);
    console.error("plan edit", e);
    return bad("Saving failed. Try again.", 500);
  }
}
