export const RATIOS = [
  { label: "1:1", value: 1 },
  { label: "4:5", value: 0.8 },
  { label: "9:16", value: 9 / 16 },
  { label: "1.91:1", value: 1.91 },
] as const;

/** Closest standard ratio, or null when the shape is not close to any (more than 6% off). */
export function nearestRatio(w: number | null, h: number | null): string | null {
  if (!w || !h) return null;
  const r = w / h;
  let best: (typeof RATIOS)[number] | null = null;
  for (const x of RATIOS) if (!best || Math.abs(r - x.value) < Math.abs(r - best.value)) best = x;
  return best && Math.abs(r - best.value) / best.value <= 0.06 ? best.label : null;
}

export function aspectWarning(w: number | null, h: number | null, kind: "IMAGE" | "VIDEO"): string | null {
  if (!w || !h) return null;
  if (nearestRatio(w, h) == null) return "Unusual shape. Ads work best at 1:1, 4:5, 9:16 or 1.91:1, so this may get cropped.";
  if (kind === "IMAGE" && Math.min(w, h) < 600) return "Low resolution. Use at least 1080 pixels on the short side for sharp ads.";
  return null;
}

export const ACCEPT = "image/jpeg,image/png,image/webp,video/mp4,video/quicktime";
export const MAX_IMAGE = 30 * 1024 * 1024;
export const MAX_VIDEO = 200 * 1024 * 1024;

export function validateFile(f: File): string | null {
  if (!ACCEPT.split(",").includes(f.type)) return "Use a JPG, PNG, WebP, MP4 or MOV file.";
  if (f.type.startsWith("image/") && f.size > MAX_IMAGE) return "Images must be under 30 MB.";
  if (f.type.startsWith("video/") && f.size > MAX_VIDEO) return "Videos must be under 200 MB.";
  return null;
}
