import { requireUser } from "@/lib/auth";
import { bad } from "@/lib/http";
import { cameras, CAMERA_HOSTS } from "@/lib/promet";

export const dynamic = "force-dynamic";
// promet.si blocks some foreign servers; run near Slovenia (Frankfurt).
export const preferredRegion = "fra1";

/** The latest frame of one traffic camera, fetched by the server (some cameras are http-only, which a https page may not show). */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  let cam;
  try {
    cam = (await cameras()).find((c) => c.id === id);
  } catch (e) {
    return bad((e as Error).message, 502);
  }
  if (!cam) return bad("Unknown camera.", 404);
  const url = new URL(cam.image);
  if (!CAMERA_HOSTS.has(url.hostname)) return bad("Camera host not allowed.", 400);
  try {
    const r = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(8000), cache: "no-store" });
    const type = r.headers.get("content-type") ?? "";
    if (!r.ok || !type.startsWith("image/")) return bad("Camera image unavailable.", 502);
    const buf = await r.arrayBuffer();
    if (buf.byteLength > 3 * 1024 * 1024) return bad("Camera image too large.", 502);
    return new Response(buf, { headers: { "Content-Type": type, "Cache-Control": "private, max-age=60" } });
  } catch {
    return bad("Camera image unavailable.", 502);
  }
}
