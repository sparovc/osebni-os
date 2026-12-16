import { db } from "@/lib/db";
import { hashPassword, startSession, USERNAME_RE } from "@/lib/auth";
import { bad, body, str } from "@/lib/http";

export async function POST(req: Request) {
  const b = await body(req);
  const username = str(b.username, 30).toLowerCase();
  const password = typeof b.password === "string" ? b.password : "";
  const name = str(b.name, 60);
  if (!USERNAME_RE.test(username)) return bad("Username: 3 to 30 characters, lowercase letters, digits, dot, dash, underscore.");
  if (password.length < 8) return bad("Password must be at least 8 characters.");
  if (password.length > 200) return bad("Password is too long.");
  if (process.env.SIGNUP_CODE && str(b.code, 100) !== process.env.SIGNUP_CODE) return bad("Wrong sign-up code.");
  const sql = await db();
  const rows = await sql<{ id: string }[]>`
    insert into users (username, name, password_hash) values (${username}, ${name || username}, ${await hashPassword(password)})
    on conflict (username) do nothing returning id`;
  if (!rows[0]) return bad("That username is taken.", 409);
  await startSession(rows[0].id);
  return Response.json({ ok: true });
}
