import { requireUser } from "@/lib/auth";
import { bad } from "@/lib/http";
import { AVALANCHE_URL, CAM_ID, camFrames, camPlaces, closures, isHigh, snowStations } from "@/lib/hillsWx";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** The mountains now: cameras from 700 m up, snow by station, closed paths · ?cam=<id>&dir=NE → one camera's pictures. */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const q = new URL(req.url).searchParams;
  const cam = q.get("cam");
  if (cam) {
    const dir = q.get("dir") ?? "";
    if (!CAM_ID.test(cam) || !/^[NESW]{1,2}$/.test(dir)) return bad("Unknown camera.");
    try {
      return Response.json({ frames: await camFrames(cam, dir) });
    } catch {
      return bad("The camera isn't answering.", 502);
    }
  }
  const [cams, snow, closed] = await Promise.allSettled([camPlaces(), snowStations(), closures()]);
  return Response.json({
    cams: cams.status === "fulfilled" ? cams.value.filter(isHigh).sort((a, b) => (b.ele ?? 0) - (a.ele ?? 0)) : [],
    snow: snow.status === "fulfilled" ? snow.value.filter((s) => s.cm > 0 && s.ele >= 500).sort((a, b) => b.ele - a.ele) : [],
    closed: closed.status === "fulfilled" ? closed.value : null,
    avalanche: AVALANCHE_URL,
    home: [u.lat, u.lon],
  });
}
