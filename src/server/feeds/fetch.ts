import { lookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { request as httpRequest } from "node:http";
import { isIP } from "node:net";
import { isBlockedHostname, isBlockedIp } from "@/server/net-guard";
import { decodeBytes } from "@/lib/feeds/parse";

export const MAX_FETCH_BYTES = 10 * 1024 * 1024;
export const FETCH_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;

const ALLOWED_TYPES = [
  "text/csv", "text/tab-separated-values", "text/plain", "application/csv", "application/vnd.ms-excel",
  "application/xml", "text/xml", "application/rss+xml", "application/atom+xml", "application/json", "text/json",
  "application/octet-stream", "binary/octet-stream",
];

export type FetchResult =
  | { ok: true; text: string; contentType: string; bytes: number; finalUrl: string; status: number }
  | { ok: false; error: string; status?: number };

/** Validates a user URL (scheme, credentials, port, hostname). Returns the parsed URL or an error message. */
export function checkFeedUrl(raw: string): { ok: true; url: URL } | { ok: false; error: string } {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return { ok: false, error: "That does not look like a web address. Start it with https://" }; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return { ok: false, error: "Only http and https addresses are allowed." };
  if (u.username || u.password) return { ok: false, error: "Addresses with a username or password are not allowed." };
  if (u.port && u.port !== "80" && u.port !== "443") return { ok: false, error: "Only the standard web ports (80 and 443) are allowed." };
  if (isBlockedHostname(u.hostname)) return { ok: false, error: "That address is not allowed." };
  return { ok: true, url: u };
}

interface Hop { status: number; headers: Record<string, string | string[] | undefined>; body: Buffer; tooBig: boolean; contentTypeBad?: string }

function once(u: URL, allowHtml: boolean, maxBytes: number, timeoutMs: number, addr: { address: string; family: number }): Promise<Hop> {
  return new Promise((resolve, reject) => {
    const isHttps = u.protocol === "https:";
    const req = (isHttps ? httpsRequest : httpRequest)(
      {
        hostname: u.hostname.replace(/^\[|\]$/g, ""),
        port: u.port || (isHttps ? 443 : 80),
        path: `${u.pathname}${u.search}`,
        method: "GET",
        headers: { "user-agent": "AdPilotFeedReader/1.0", accept: "text/csv,application/xml,application/json,text/xml,text/plain,*/*;q=0.1", "accept-encoding": "identity" },
        servername: isHttps && !isIP(u.hostname) ? u.hostname : undefined,
        // Connect to the vetted IP only; no second DNS lookup can swap in a private address.
        lookup: ((_h: string, o: { all?: boolean } | undefined, cb: (...a: unknown[]) => void) =>
          o?.all ? cb(null, [{ address: addr.address, family: addr.family }]) : cb(null, addr.address, addr.family)) as never,
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const headers = res.headers as Hop["headers"];
        if (status >= 300 && status < 400) { res.resume(); resolve({ status, headers, body: Buffer.alloc(0), tooBig: false }); return; }
        const ct = String(headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
        const okType = !ct || ALLOWED_TYPES.includes(ct) || (allowHtml && (ct === "text/html" || ct === "application/xhtml+xml"));
        if (!okType) { res.resume(); resolve({ status, headers, body: Buffer.alloc(0), tooBig: false, contentTypeBad: ct }); return; }
        const declared = Number(headers["content-length"] ?? 0);
        if (declared > maxBytes) { res.destroy(); resolve({ status, headers, body: Buffer.alloc(0), tooBig: true }); return; }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > maxBytes) { res.destroy(); resolve({ status, headers, body: Buffer.alloc(0), tooBig: true }); return; }
          chunks.push(c);
        });
        res.on("end", () => resolve({ status, headers, body: Buffer.concat(chunks), tooBig: false }));
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(Object.assign(new Error("timeout"), { name: "TimeoutError" })));
    req.on("error", reject);
    req.end();
  });
}

/**
 * SSRF-safe GET: blocks private/loopback/link-local/metadata addresses (also after every redirect), pins DNS,
 * caps size (10 MB) and time, and only accepts feed-like content types.
 */
export async function safeFetchFeed(raw: string, opts: { allowHtml?: boolean; maxBytes?: number; timeoutMs?: number } = {}): Promise<FetchResult> {
  const maxBytes = opts.maxBytes ?? MAX_FETCH_BYTES;
  const timeoutMs = opts.timeoutMs ?? FETCH_TIMEOUT_MS;
  const started = Date.now();
  let current = checkFeedUrl(raw);
  if (!current.ok) return { ok: false, error: current.error };
  let url = current.url;
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const left = timeoutMs - (Date.now() - started);
      if (left <= 0) return { ok: false, error: "The server took too long to answer (over 15 seconds)." };
      const addrs = isIP(url.hostname.replace(/^\[|\]$/g, "")) ? [{ address: url.hostname.replace(/^\[|\]$/g, ""), family: isIP(url.hostname.replace(/^\[|\]$/g, "")) }] : await lookup(url.hostname, { all: true });
      if (addrs.length === 0 || addrs.some((a) => isBlockedIp(a.address))) return { ok: false, error: "That address is not allowed." };
      const r = await once(url, !!opts.allowHtml, maxBytes, left, addrs[0]!);
      if (r.status >= 300 && r.status < 400) {
        const loc = r.headers.location;
        if (!loc || typeof loc !== "string") return { ok: false, error: "The link redirects to nowhere.", status: r.status };
        if (hop === MAX_REDIRECTS) return { ok: false, error: "The link redirects too many times." };
        let next: URL;
        try { next = new URL(loc, url); } catch { return { ok: false, error: "The link redirects to an invalid address." }; }
        current = checkFeedUrl(next.toString());
        if (!current.ok) return { ok: false, error: "The link redirects to an address that is not allowed." };
        url = current.url;
        continue;
      }
      if (r.contentTypeBad !== undefined) return { ok: false, error: `This link returns "${r.contentTypeBad}", which is not a product feed. Use a CSV, XML or JSON link.`, status: r.status };
      if (r.tooBig) return { ok: false, error: "The file is bigger than 10 MB. Filter it down or split it into smaller files.", status: r.status };
      if (r.status < 200 || r.status >= 300) return { ok: false, error: r.status === 401 || r.status === 403 ? "The server says this feed is private (access denied)." : r.status === 404 ? "Nothing was found at that address (404)." : `The server answered with an error (${r.status}).`, status: r.status };
      return { ok: true, text: decodeBytes(r.body), contentType: String(r.headers["content-type"] ?? ""), bytes: r.body.length, finalUrl: url.toString(), status: r.status };
    }
    return { ok: false, error: "The link redirects too many times." };
  } catch (e) {
    const name = (e as Error).name;
    if (name === "TimeoutError") return { ok: false, error: "The server took too long to answer (over 15 seconds)." };
    return { ok: false, error: "We could not reach that address. Check the link and try again." };
  }
}
