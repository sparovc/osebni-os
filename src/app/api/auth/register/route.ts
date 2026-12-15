import { db } from "@/lib/db";
import { hashPassword, startSession, USERNAME_RE } from "@/lib/auth";
import { bad, body, str } from "@/lib/http";

export async function POST(req: Request) {
  const b = await body(req);
  const username = str(b.username, 30).toLowerCase();
  const password = typeof b.password === "string" ? b.password : "";
  const name = str(b.name, 60);
  if (!USERNAME_RE.test(username)) return bad("Uporabniško ime: 3 do 30 znakov, male črke, številke, pika, pomišljaj.");
  if (password.length < 8) return bad("Geslo mora imeti vsaj 8 znakov.");
  if (password.length > 200) return bad("Geslo je predolgo.");
  if (process.env.SIGNUP_CODE && str(b.code, 100) !== process.env.SIGNUP_CODE) return bad("Napačna koda za registracijo.");
  const sql = await db();
  const rows = await sql<{ id: string }[]>`
    insert into users (username, name, password_hash) values (${username}, ${name || username}, ${await hashPassword(password)})
    on conflict (username) do nothing returning id`;
  if (!rows[0]) return bad("To uporabniško ime je že zasedeno.", 409);
  await startSession(rows[0].id);
  return Response.json({ ok: true });
}
