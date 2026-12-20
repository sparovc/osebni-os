import { requireUser } from "@/lib/auth";
import { bad, body, str, UUID_RE } from "@/lib/http";
import { normalizeCalendarUrl } from "@/lib/safeFetch";
import { loadGarage, readAd, recheckAd } from "@/lib/garageDb";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * { url?, text? } → what could be read from an ad (link and/or the text copied from it), to check before saving.
 * { adId } → read a saved ad's page again and store a new price; returns the garage.
 */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  if (b.adId !== undefined) {
    const id = str(b.adId, 40);
    if (!UUID_RE.test(id)) return bad("Unknown ad.");
    const r = await recheckAd(u.id, id);
    return Response.json({ ...r, garage: await loadGarage(u.id) });
  }
  const url = str(b.url, 1000);
  const text = str(b.text, 20_000);
  if (!url && !text) return bad("Paste a link or the ad's text.");
  if (url && !normalizeCalendarUrl(url)) return bad("The link must start with https://.");
  return Response.json(await readAd({ url: url || undefined, text: text || undefined }));
}
