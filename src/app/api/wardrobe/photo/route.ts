import { requireUser } from "@/lib/auth";
import { bad, UUID_RE } from "@/lib/http";
import { dropPhoto, setPhoto, type PhotoOwner } from "@/lib/wardrobe";
import { isJpeg, PHOTO_MAX } from "@/lib/wishlist";

export const dynamic = "force-dynamic";

function target(req: Request): { owner: PhotoOwner; id: string } | null {
  const q = new URL(req.url).searchParams;
  const owner = q.get("for");
  const id = q.get("id") ?? "";
  if ((owner !== "piece" && owner !== "wish") || !UUID_RE.test(id)) return null;
  return { owner, id };
}

/**
 * A photo for a piece or wish: ?for=piece|wish&id=…, body = the JPEG itself (the browser shrinks it first).
 * Replaces the old photo. Returns { photo } = the new photo's id.
 */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const t = target(req);
  if (!t) return bad("Which piece?");
  if (req.headers.get("content-type") !== "image/jpeg") return bad("Send the photo as a JPEG.", 415);
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > PHOTO_MAX) return bad("That photo is too big.", 413);
  const data = new Uint8Array(await req.arrayBuffer());
  if (data.length > PHOTO_MAX) return bad("That photo is too big.", 413);
  if (!isJpeg(data)) return bad("That doesn't look like a photo.");
  const photo = await setPhoto(u.id, t.owner, t.id, data);
  if (!photo) return bad("Unknown piece.", 404);
  return Response.json({ photo });
}

/** Remove the photo: ?for=piece|wish&id=… */
export async function DELETE(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const t = target(req);
  if (!t) return bad("Which piece?");
  await dropPhoto(u.id, t.owner, t.id);
  return Response.json({ ok: true });
}
