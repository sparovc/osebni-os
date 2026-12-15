import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/** Calendar links come from users, so the server must not be tricked into reading its own network. */
export function privateAddress(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v === "::1" || v === "::") return true;
    if (v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe8") || v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb")) return true;
    const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return privateAddress(mapped[1]);
    const hex = v.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hex) {
      const hi = parseInt(hex[1], 16), lo = parseInt(hex[2], 16);
      return privateAddress(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    return false;
  }
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
  );
}

export function normalizeCalendarUrl(raw: string): URL | null {
  const s = raw.trim().replace(/^webcals?:\/\//i, "https://");
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" && !(u.protocol === "http:" && allowPrivate())) return null;
    if (u.username || u.password) return null;
    return u;
  } catch {
    return null;
  }
}

const allowPrivate = () => process.env.ALLOW_PRIVATE_CALENDARS === "1" && process.env.NODE_ENV !== "production";

async function assertPublic(u: URL) {
  if (allowPrivate()) return;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => privateAddress(a.address))) throw new Error("naslov ni dovoljen");
}

const MAX_BYTES = 5 * 1024 * 1024;

/** Fetch a public calendar: https only, no private addresses, max 3 redirects, 10 s, 5 MB. */
export async function fetchCalendarText(raw: string): Promise<string> {
  let url = normalizeCalendarUrl(raw);
  if (!url) throw new Error("neveljavna povezava");
  for (let hop = 0; hop < 4; hop++) {
    await assertPublic(url);
    const res = await fetch(url, {
      redirect: "manual",
      headers: { "User-Agent": "osebni-os", Accept: "text/calendar,*/*" },
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      const next = normalizeCalendarUrl(new URL(res.headers.get("location")!, url).toString());
      if (!next) throw new Error("neveljavna preusmeritev");
      url = next;
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const len = Number(res.headers.get("content-length") || 0);
    if (len > MAX_BYTES) throw new Error("koledar je prevelik");
    const reader = res.body?.getReader();
    if (!reader) return "";
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BYTES) {
        await reader.cancel();
        throw new Error("koledar je prevelik");
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks).toString("utf8");
  }
  throw new Error("preveč preusmeritev");
}
