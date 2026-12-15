import { COOKIE, sessionToken } from "@/lib/auth";

export async function POST(req: Request) {
  const password = process.env.APP_PASSWORD;
  const form = await req.formData();
  const given = String(form.get("password") ?? "");
  const url = new URL(req.url);
  if (!password || given !== password) {
    return Response.redirect(new URL("/login?napaka=1", url), 303);
  }
  const headers = new Headers({ Location: "/" });
  headers.append(
    "Set-Cookie",
    `${COOKIE}=${await sessionToken(password)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${60 * 60 * 24 * 180}`,
  );
  return new Response(null, { status: 303, headers });
}
