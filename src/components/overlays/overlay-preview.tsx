import { cn } from "@/lib/utils";
import type { Position, Tone } from "@/lib/overlays/core";

const TONE: Record<Tone, string> = {
  ACCENT: "bg-accent text-accentFg",
  DANGER: "bg-danger text-accentFg",
  SUCCESS: "bg-success text-accentFg",
  WARNING: "bg-warning text-accentFg",
};
const POS: Record<Position, string> = {
  TOP_LEFT: "left-2 top-2",
  TOP_RIGHT: "right-2 top-2",
  BOTTOM_LEFT: "bottom-2 left-2",
  BOTTOM_RIGHT: "bottom-2 right-2",
  BOTTOM_BAR: "inset-x-0 bottom-0 text-center rounded-none",
};

/** CSS-only preview of an overlay on the product's own image. Nothing is rendered or saved. */
export function OverlayPreview({ imageUrl, alt, text, position, tone }: { imageUrl: string | null; alt: string; text: string | null; position: Position; tone: Tone }) {
  return (
    <div className="relative mx-auto aspect-[4/5] w-full max-w-xs overflow-hidden rounded-xl border border-border bg-surface2">
      {imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imageUrl} alt={alt} className="h-full w-full object-cover" loading="lazy" />
      ) : (
        <div className="flex h-full items-center justify-center p-4 text-center text-sm text-muted">This product has no image yet.</div>
      )}
      {text && (
        <span className={cn("absolute rounded-md px-2.5 py-1 text-sm font-bold shadow-sm", TONE[tone], POS[position])} aria-label={`Overlay text: ${text}`}>
          {text}
        </span>
      )}
    </div>
  );
}
