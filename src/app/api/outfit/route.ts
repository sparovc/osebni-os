import { requireUser } from "@/lib/auth";
import { getOutfit } from "@/lib/wardrobe";

export const dynamic = "force-dynamic";

const which = (req: Request) =>
  new URL(req.url).searchParams.get("for") === "tomorrow"
    ? "tomorrow"
    : "today";

/** What to wear today (or ?for=tomorrow), picked once and stored. */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  try {
    return Response.json(await getOutfit(u, which(req)));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}

/** Another idea, or { swap: id } to leave a piece out for that day. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = (await req.json().catch(() => ({}))) as { swap?: unknown };
  try {
    return Response.json(
      await getOutfit(u, which(req), typeof b.swap === "string" ? { swap: b.swap } : { refresh: true }),
    );
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
