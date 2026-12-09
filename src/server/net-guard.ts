import { isIP } from "node:net";

/** True when an IP literal is loopback, private, link-local, CGNAT, multicast, reserved or unspecified. */
export function isBlockedIp(ip: string): boolean {
  let addr = ip.trim().toLowerCase();
  if (addr.startsWith("[") && addr.endsWith("]")) addr = addr.slice(1, -1);
  const zone = addr.indexOf("%");
  if (zone >= 0) addr = addr.slice(0, zone);
  const kind = isIP(addr);
  if (kind === 4) return isBlockedV4(addr);
  if (kind === 6) return isBlockedV6(addr);
  return true; // not a valid IP: refuse
}

function isBlockedV4(a: string): boolean {
  const [p, q] = a.split(".").map(Number) as [number, number];
  return (
    p === 0 ||
    p === 10 ||
    p === 127 ||
    (p === 100 && q >= 64 && q <= 127) ||
    (p === 169 && q === 254) ||
    (p === 172 && q >= 16 && q <= 31) ||
    (p === 192 && q === 0) ||
    (p === 192 && q === 168) ||
    (p === 198 && (q === 18 || q === 19)) ||
    p >= 224
  );
}

/** Expands an IPv6 literal to 8 numeric groups (null if malformed). */
function expandV6(a: string): number[] | null {
  let addr = a.toLowerCase();
  const v4 = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(addr);
  if (v4) {
    const o = v4.slice(1).map(Number);
    addr = addr.slice(0, v4.index) + ((o[0]! << 8) | o[1]!).toString(16) + ":" + ((o[2]! << 8) | o[3]!).toString(16);
  }
  const halves = addr.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const fill = halves.length === 2 ? 8 - left.length - right.length : 0;
  if (fill < 0 || (halves.length === 1 && left.length !== 8)) return null;
  const all = [...left, ...Array<string>(fill).fill("0"), ...right].map((x) => parseInt(x || "0", 16));
  return all.length === 8 && all.every((n) => Number.isFinite(n)) ? all : null;
}

function isBlockedV6(a: string): boolean {
  if (a === "::" || a === "::1") return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a);
  if (mapped?.[1]) return isBlockedV4(mapped[1]);
  const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(a);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1]!, 16);
    const lo = parseInt(mappedHex[2]!, 16);
    return isBlockedV4(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  const g = expandV6(a);
  if (g) {
    const v4 = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
    // Whole ::/8 (unspecified, loopback, IPv4-compatible, reserved) is blocked.
    if ((g[0]! & 0xff00) === 0) return true;
    // 64:ff9b::/96 NAT64
    if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return isBlockedV4(v4(g[6]!, g[7]!));
    // 2002::/16 6to4 embeds the IPv4 in groups 1-2
    if (g[0] === 0x2002) return isBlockedV4(v4(g[1]!, g[2]!));
  }
  const first = parseInt(a.split(":")[0] || "0", 16);
  return (
    (first & 0xfe00) === 0xfc00 || // fc00::/7 unique local
    (first & 0xffc0) === 0xfe80 || // fe80::/10 link-local
    (first & 0xffc0) === 0xfec0 || // site-local
    (first & 0xff00) === 0xff00 // multicast
  );
}

/** Pure host check: rejects localhost-style names and blocked IP literals. DNS results are checked separately. */
export function isBlockedHostname(host: string): boolean {
  const h = host.trim().toLowerCase().replace(/\.$/, "");
  if (!h) return true;
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return true;
  const bare = h.startsWith("[") ? h.slice(1, -1) : h;
  if (isIP(bare)) return isBlockedIp(bare);
  return false;
}
