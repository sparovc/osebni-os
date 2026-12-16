import { cookies } from "next/headers";
import { randomBytes } from "node:crypto";
import { requireUser } from "@/lib/auth";
import { authorizeUrl, configured, pkce, STATE_COOKIE } from "@/lib/onedrive";

/** Starts Microsoft sign-in for the read-only OneDrive link. */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return Response.redirect(new URL("/login", req.url));
  if (!configured()) return Response.redirect(new URL("/?onedrive=setup#markets", req.url));
  const origin = new URL(req.url).origin;
  const state = randomBytes(16).toString("base64url");
  const { verifier, challenge } = pkce();
  (await cookies()).set(STATE_COOKIE, `${state}.${verifier}.${u.id}`, {
    httpOnly: true,
    secure: origin.startsWith("https:"),
    sameSite: "lax",
    path: "/api/onedrive",
    maxAge: 600,
  });
  return Response.redirect(authorizeUrl(origin, state, challenge));
}
