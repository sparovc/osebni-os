import { db } from "@/lib/db";
import { startSession, verifyPassword } from "@/lib/auth";
import { bad, body, str } from "@/lib/http";

// Slows down password guessing from one server instance.
const fails = new Map<string, { n: number; until: number }>();

export async function POST(req: Request) {
  const b = await body(req);
  const username = str(b.username, 30).toLowerCase();
  const password = typeof b.password === "string" ? b.password.slice(0, 200) : "";
  const f = fails.get(username);
  if (f && f.until > Date.now()) return bad("Preveč poskusov. Poskusi čez minuto.", 429);
  const sql = await db();
  const [u] = await sql<{ id: string; password_hash: string }[]>`select id, password_hash from users where username = ${username}`;
  const ok = u ? await verifyPassword(password, u.password_hash) : false;
  if (!ok) {
    const n = (f?.n ?? 0) + 1;
    fails.set(username, { n, until: n >= 5 ? Date.now() + 60_000 : 0 });
    return bad("Napačno uporabniško ime ali geslo.", 401);
  }
  fails.delete(username);
  await startSession(u.id);
  return Response.json({ ok: true });
}
