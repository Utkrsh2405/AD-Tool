/** Pure header parsers (no sharp). Return null when the buffer is not what it claims. */
export type MediaKind = "IMAGE" | "VIDEO";
export interface Detected {
  kind: MediaKind;
  mime: "image/jpeg" | "image/png" | "image/webp" | "video/mp4" | "video/quicktime";
  ext: string;
  width?: number;
  height?: number;
  durationSec?: number;
}

function pngSize(b: Buffer) {
  return b.length >= 24 ? { width: b.readUInt32BE(16), height: b.readUInt32BE(20) } : null;
}

function jpegSize(b: Buffer) {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = b[i + 1]!;
    if (marker === 0xff) {
      i++;
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    const len = b.readUInt16BE(i + 2);
    // SOF0-SOF15 except DHT(C4), JPG(C8), DAC(CC)
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}

function webpSize(b: Buffer) {
  if (b.length < 30) return null;
  const fmt = b.toString("ascii", 12, 16);
  if (fmt === "VP8X") return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
  if (fmt === "VP8 ") return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  if (fmt === "VP8L") {
    const v = b.readUInt32LE(21);
    return { width: (v & 0x3fff) + 1, height: ((v >> 14) & 0x3fff) + 1 };
  }
  return null;
}

/** Walks ISO-BMFF boxes in [start,end) looking for `type`. */
function findBox(b: Buffer, type: string, start: number, end: number): { start: number; end: number } | null {
  let i = start;
  while (i + 8 <= end) {
    let size = b.readUInt32BE(i);
    const t = b.toString("ascii", i + 4, i + 8);
    let hdr = 8;
    if (size === 1 && i + 16 <= end) {
      size = Number(b.readBigUInt64BE(i + 8));
      hdr = 16;
    } else if (size === 0) size = end - i;
    if (size < hdr || i + size > end) return null;
    if (t === type) return { start: i + hdr, end: i + size };
    i += size;
  }
  return null;
}

function mp4Info(b: Buffer): { width?: number; height?: number; durationSec?: number } {
  const out: { width?: number; height?: number; durationSec?: number } = {};
  try {
    const moov = findBox(b, "moov", 0, b.length);
    if (!moov) return out;
    const mvhd = findBox(b, "mvhd", moov.start, moov.end);
    if (mvhd) {
      const v = b[mvhd.start]!;
      const timescale = v === 1 ? b.readUInt32BE(mvhd.start + 20) : b.readUInt32BE(mvhd.start + 12);
      const dur = v === 1 ? Number(b.readBigUInt64BE(mvhd.start + 24)) : b.readUInt32BE(mvhd.start + 16);
      if (timescale > 0) out.durationSec = Math.round(dur / timescale);
    }
    let cursor = moov.start;
    while (cursor < moov.end) {
      const trak = findBox(b, "trak", cursor, moov.end);
      if (!trak) break;
      const tkhd = findBox(b, "tkhd", trak.start, trak.end);
      if (tkhd) {
        const v = b[tkhd.start]!;
        const off = tkhd.start + (v === 1 ? 88 : 76);
        const w = b.readUInt32BE(off) / 65536;
        const h = b.readUInt32BE(off + 4) / 65536;
        if (w > 0 && h > 0) {
          out.width = Math.round(w);
          out.height = Math.round(h);
          break;
        }
      }
      cursor = trak.end;
    }
  } catch {
    /* best effort */
  }
  return out;
}

/** Detects the real type from magic bytes (never trusts the client's mime). */
export function detectMedia(b: Buffer): Detected | null {
  const d = detectRaw(b);
  if (d && d.kind === "IMAGE" && !(d.width && d.height && d.width <= 20000 && d.height <= 20000)) return null;
  return d;
}

function detectRaw(b: Buffer): Detected | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    const s = jpegSize(b);
    return s ? { kind: "IMAGE", mime: "image/jpeg", ext: "jpg", ...s } : null;
  }
  if (b.toString("hex", 0, 8) === "89504e470d0a1a0a") {
    const s = pngSize(b);
    return s ? { kind: "IMAGE", mime: "image/png", ext: "png", ...s } : null;
  }
  if (b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") {
    const s = webpSize(b);
    return s ? { kind: "IMAGE", mime: "image/webp", ext: "webp", ...s } : null;
  }
  if (b.toString("ascii", 4, 8) === "ftyp") {
    const brand = b.toString("ascii", 8, 12);
    if (!["isom", "iso2", "mp41", "mp42", "avc1", "M4V ", "M4VH", "dash", "qt  "].includes(brand)) return null;
    const isMov = brand === "qt  ";
    return { kind: "VIDEO", mime: isMov ? "video/quicktime" : "video/mp4", ext: isMov ? "mov" : "mp4", ...mp4Info(b) };
  }
  return null;
}

export const ASPECTS: { label: string; ratio: number }[] = [
  { label: "1:1", ratio: 1 },
  { label: "4:5", ratio: 0.8 },
  { label: "9:16", ratio: 9 / 16 },
  { label: "1.91:1", ratio: 1.91 },
];

/** Nearest standard ad aspect ratio, and whether it is within 3%. */
export function aspectInfo(width?: number | null, height?: number | null): { label: string; exact: boolean } | null {
  if (!width || !height) return null;
  const r = width / height;
  let best = ASPECTS[0]!;
  for (const a of ASPECTS) if (Math.abs(a.ratio - r) < Math.abs(best.ratio - r)) best = a;
  return { label: best.label, exact: Math.abs(best.ratio - r) / best.ratio <= 0.03 };
}
