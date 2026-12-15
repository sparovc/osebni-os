export const COOKIE = "oos_session";

/** Cookie value: SHA-256 of the password with a fixed salt. Works in middleware (Edge) and Node. */
export async function sessionToken(password: string) {
  const data = new TextEncoder().encode(`osebni-os:${password}`);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}
