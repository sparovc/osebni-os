import { cookies } from "next/headers";
import { requireUser } from "@/lib/auth";
import { connect, OneDriveError, STATE_COOKIE } from "@/lib/onedrive";

/** Microsoft sends the user back here after sign-in. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const back = (status: string) => Response.redirect(new URL(`/?onedrive=${status}#markets`, url.origin));
  const jar = await cookies();
  const saved = jar.get(STATE_COOKIE)?.value ?? "";
  jar.delete({ name: STATE_COOKIE, path: "/api/onedrive" });
  const u = await requireUser();
  if (u instanceof Response) return Response.redirect(new URL("/login", url.origin));
  const [state, verifier, uid] = saved.split(".");
  const code = url.searchParams.get("code");
  if (url.searchParams.get("error")) return back("cancelled");
  if (!code || !state || state !== url.searchParams.get("state") || uid !== u.id) return back("failed");
  try {
    await connect(u.id, code, verifier, url.origin);
    return back("connected");
  } catch (e) {
    console.error("onedrive connect", e instanceof OneDriveError ? e.message : e);
    return back("failed");
  }
}
