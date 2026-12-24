import { requireUser } from "@/lib/auth";
import { bad, body, str } from "@/lib/http";
import { normalizeCalendarUrl } from "@/lib/safeFetch";
import { readRoute } from "@/lib/hillsDb";
import { findPeaks } from "@/lib/peaks";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** { url?, text? } → a route's facts from its page (hribi.net …) or a pasted post, to check before saving, and the summit it's for. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const url = str(b.url, 1000);
  const text = str(b.text, 20_000);
  if (!url && !text) return bad("Paste a link or the route's text.");
  if (url && !normalizeCalendarUrl(url)) return bad("The link must start with https://.");
  const r = await readRoute({ url: url ? normalizeCalendarUrl(url)!.toString() : undefined, text: text || undefined });
  const near: [number, number] = r.read.start_lat != null && r.read.start_lon != null ? [r.read.start_lat, r.read.start_lon] : [u.lat, u.lon];
  const peak = r.read.peak ? (findPeaks(r.read.peak, { near, ele: r.read.peak_ele, exact: true })[0] ?? null) : null;
  return Response.json({ ...r, peak });
}
