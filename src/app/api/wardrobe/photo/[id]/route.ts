import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, UUID_RE } from "@/lib/http";

export const dynamic = "force-dynamic";

/** One of the user's own photos. A new photo gets a new id, so the browser may keep it for good. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return bad("Unknown photo.", 404);
  const sql = await db();
  const [p] = await sql<{ data: Buffer }[]>`select data from wear_photos where id = ${id} and user_id = ${u.id}`;
  if (!p) return bad("Unknown photo.", 404);
  return new Response(new Uint8Array(p.data), {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
