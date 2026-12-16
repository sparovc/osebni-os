import { requireUser } from "@/lib/auth";
import { disconnect, sync } from "@/lib/onedrive";

/** The OneDrive link's state (checks the file if the last check is old). */
export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  return Response.json(await sync(u.id));
}

/** Forgets the Microsoft sign-in. The last copy of the table stays. */
export async function DELETE() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  await disconnect(u.id);
  return Response.json({ ok: true });
}
