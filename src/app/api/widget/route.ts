import { keyFromRequest } from "@/lib/widget";
import { userForWidgetKey, widgetData } from "@/lib/widgetDb";

export const dynamic = "force-dynamic";

/** The data for the home-screen widgets. Answers to the widget key (Authorization: Bearer oosw_…), not a session. */
export async function GET(req: Request) {
  const key = keyFromRequest(req);
  const u = key ? await userForWidgetKey(key) : null;
  if (!u)
    return Response.json(
      { error: "This widget key doesn't work any more. Make a new one in Settings → Widgets." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  return Response.json(await widgetData(u), { headers: { "Cache-Control": "private, no-store" } });
}
