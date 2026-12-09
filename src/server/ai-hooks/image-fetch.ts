import { promises as dns } from "node:dns";
import { isBlockedHostname, isBlockedIp } from "@/server/net-guard";
import type { ImageData } from "./tagger";

const MAX_BYTES = 5 * 1024 * 1024; // Anthropic's per-image limit is 5 MB
const MAX_REDIRECTS = 3;
const TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;

/** Throws when the URL could reach an internal address. Every hop (including redirects) goes through this. */
export async function assertPublicHttpUrl(raw: string): Promise<URL> {
  const u = new URL(raw);
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("blocked: protocol");
  if (u.username || u.password) throw new Error("blocked: credentials in URL");
  if (isBlockedHostname(u.hostname)) throw new Error("blocked: host");
  const addrs = await dns.lookup(u.hostname.replace(/^\[|\]$/g, ""), { all: true });
  if (!addrs.length || addrs.some((a) => isBlockedIp(a.address))) throw new Error("blocked: address");
  return u;
}

/** SSRF-safe image download: public hosts only, manual redirects re-checked, size and type limited. Returns null on any problem. */
export async function fetchImageSafe(url: string): Promise<ImageData | null> {
  try {
    let current = url;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const u = await assertPublicHttpUrl(current);
      const res = await fetch(u, { redirect: "manual", signal: AbortSignal.timeout(15_000), headers: { accept: "image/*" } });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc) return null;
        current = new URL(loc, u).toString();
        continue;
      }
      if (!res.ok) return null;
      const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
      if (!(TYPES as readonly string[]).includes(type)) return null;
      const declared = Number(res.headers.get("content-length") ?? 0);
      if (declared > MAX_BYTES) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length === 0 || buf.length > MAX_BYTES) return null;
      return { mediaType: type as ImageData["mediaType"], base64: buf.toString("base64") };
    }
    return null;
  } catch {
    return null;
  }
}
