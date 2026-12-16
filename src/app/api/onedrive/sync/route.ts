import { requireUser } from "@/lib/auth";
import { sync } from "@/lib/onedrive";

/** Reads the linked OneDrive file again now. */
export async function POST() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  return Response.json(await sync(u.id, true));
}
