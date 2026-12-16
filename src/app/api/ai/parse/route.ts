import { requireUser } from "@/lib/auth";
import { bad, body, str } from "@/lib/http";
import { parseInput } from "@/lib/aiParse";

export const dynamic = "force-dynamic";

/** Turns a free-text line into events, tasks and notes to confirm. Nothing is saved here. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const text = str((await body(req)).text, 500);
  if (!text) return bad("Write what you want to add.");
  return Response.json(await parseInput(text));
}
