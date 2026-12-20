import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body } from "@/lib/http";

export const dynamic = "force-dynamic";

/** { rate }: the user's hourly rate in EUR for the work month, or null. */
export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const sql = await db();
  const [r] = await sql<
    { hourly_rate: string | null }[]
  >`select hourly_rate from users where id = ${u.id}`;
  return Response.json({
    rate: r?.hourly_rate == null ? null : Number(r.hourly_rate),
  });
}

/** { rate: number | null } */
export async function PUT(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const rate =
    b.rate === null || b.rate === ""
      ? null
      : Number(String(b.rate).replace(",", "."));
  if (rate !== null && !(rate > 0 && rate <= 500))
    return bad("Enter an hourly rate between 0 and 500 €.");
  const sql = await db();
  const v = rate === null ? null : Math.round(rate * 100) / 100;
  await sql`update users set hourly_rate = ${v} where id = ${u.id}`;
  return Response.json({ rate: v });
}
