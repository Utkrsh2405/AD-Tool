import { z } from "zod";

export const IMAGE_MODES = ["fill", "zoom"] as const;
export const imageConfigSchema = z.object({
  width: z.number().int().min(100).max(4000).default(600),
  height: z.number().int().min(100).max(4000).default(600),
  /** fill = fit the whole picture and fill the gaps with a plain background; zoom = enlarge until the frame is full (edges are cropped). */
  mode: z.enum(IMAGE_MODES).default("fill"),
});
export type ImageConfig = z.infer<typeof imageConfigSchema>;
export const IMAGE_PRESETS = [
  { id: "square", label: "Square 600 x 600", width: 600, height: 600 },
  { id: "portrait", label: "Portrait 4:5 (800 x 1000)", width: 800, height: 1000 },
  { id: "story", label: "Tall 9:16 (720 x 1280)", width: 720, height: 1280 },
  { id: "wide", label: "Wide 1.91:1 (1200 x 628)", width: 1200, height: 628 },
] as const;

export function parseImageConfig(raw: unknown): ImageConfig {
  const r = imageConfigSchema.safeParse(raw ?? {});
  return r.success ? r.data : imageConfigSchema.parse({});
}

/** Geometry of the image inside the frame (px). Used by the preview and, later, the real resizer. */
export function placeImage(src: { w: number; h: number }, frame: { w: number; h: number }, mode: "fill" | "zoom") {
  const s = mode === "zoom" ? Math.max(frame.w / src.w, frame.h / src.h) : Math.min(frame.w / src.w, frame.h / src.h);
  const w = Math.round(src.w * s);
  const h = Math.round(src.h * s);
  return { w, h, x: Math.round((frame.w - w) / 2), y: Math.round((frame.h - h) / 2), cropped: mode === "zoom" && (w > frame.w || h > frame.h) };
}
