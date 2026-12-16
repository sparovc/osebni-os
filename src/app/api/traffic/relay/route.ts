import { CAMERA_HOSTS, PROMET_FEEDS } from "@/lib/promet";

/**
 * promet.si (and the DARS camera server) drop connections from US servers, where this app's
 * normal functions run. This small edge function runs in Frankfurt and only passes through the
 * three public promet.si feeds and camera pictures from the known camera hosts.
 */
export const runtime = "edge";
export const preferredRegion = ["fra1"];
export const dynamic = "force-dynamic";

const fail = (msg: string, status: number) =>
  Response.json({ error: msg, region: process.env.VERCEL_REGION ?? null }, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const feed = q.get("feed");
  const img = q.get("img");
  let target: URL;
  if (feed) {
    if (!PROMET_FEEDS.has(feed)) return fail("Unknown feed.", 400);
    target = new URL(`${process.env.PROMET_UPSTREAM || "https://www.promet.si/dc"}/${feed}`);
  } else if (img) {
    try {
      target = new URL(img);
    } catch {
      return fail("Bad image address.", 400);
    }
    if (!/^https?:$/.test(target.protocol) || !CAMERA_HOSTS.has(target.hostname)) return fail("Camera host not allowed.", 400);
  } else return fail("Nothing asked for.", 400);

  let r: Response;
  try {
    r = await fetch(target, {
      redirect: "error",
      headers: { Accept: feed ? "application/json" : "image/*", "User-Agent": "osebni-os/1.0 (+https://www.promet.si/)" },
      signal: AbortSignal.timeout(10000),
    });
  } catch (e) {
    const code = (e as { cause?: { code?: string } })?.cause?.code ?? (e as Error)?.name ?? "error";
    return fail(`Upstream not reachable: ${code}`, 502);
  }
  const type = r.headers.get("content-type") ?? "";
  if (!r.ok) return fail(`Upstream answered HTTP ${r.status}`, 502);
  if (feed ? !type.includes("json") : !type.startsWith("image/")) return fail("Upstream sent something unexpected.", 502);
  const len = Number(r.headers.get("content-length") ?? 0);
  if (len > 3 * 1024 * 1024) return fail("Too large.", 502);
  return new Response(r.body, {
    headers: {
      "Content-Type": type,
      "Cache-Control": feed ? "public, s-maxage=60, max-age=0" : "public, s-maxage=60, max-age=60",
      "X-Relay-Region": process.env.VERCEL_REGION ?? "local",
    },
  });
}
