import { db } from "@/lib/db";
import { endSession, hashPassword, requireUser, verifyPassword } from "@/lib/auth";
import { bad, body, str } from "@/lib/http";

export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  return Response.json(u);
}

/** Change name, weather place (looked up with Open-Meteo geocoding) or password. */
export async function PATCH(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const sql = await db();

  if (typeof b.name === "string") {
    const name = str(b.name, 60);
    if (!name) return bad("Ime ne sme biti prazno.");
    await sql`update users set name = ${name} where id = ${u.id}`;
  }

  if (typeof b.place === "string") {
    const q = str(b.place, 80);
    if (!q) return bad("Vpiši kraj.");
    try {
      const r = await fetch(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=1&language=sl&format=json`,
        { signal: AbortSignal.timeout(8000) },
      );
      const j = await r.json();
      const hit = j.results?.[0];
      if (!hit) return bad(`Kraja »${q}« nisem našel.`);
      await sql`update users set place = ${hit.name}, lat = ${hit.latitude}, lon = ${hit.longitude} where id = ${u.id}`;
    } catch {
      return bad("Iskanje kraja trenutno ne deluje.", 502);
    }
  }

  if (typeof b.newPassword === "string") {
    const [row] = await sql<{ password_hash: string }[]>`select password_hash from users where id = ${u.id}`;
    if (!(await verifyPassword(String(b.oldPassword ?? ""), row.password_hash))) return bad("Trenutno geslo ni pravilno.", 403);
    if (b.newPassword.length < 8 || b.newPassword.length > 200) return bad("Novo geslo mora imeti vsaj 8 znakov.");
    await sql`update users set password_hash = ${await hashPassword(b.newPassword)} where id = ${u.id}`;
  }

  const [fresh] = await sql`select id, username, name, place, lat, lon from users where id = ${u.id}`;
  return Response.json(fresh);
}

/** Deletes the account and all its data (calendars, events, tasks, notes). */
export async function DELETE(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const sql = await db();
  const [row] = await sql<{ password_hash: string }[]>`select password_hash from users where id = ${u.id}`;
  if (!(await verifyPassword(String(b.password ?? ""), row.password_hash))) return bad("Geslo ni pravilno.", 403);
  await sql`delete from users where id = ${u.id}`;
  await endSession();
  return Response.json({ ok: true });
}
