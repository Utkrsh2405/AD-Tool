import { cn } from "@/lib/utils";

export type SizeTier = "TOO_NARROW" | "IDEAL" | "BROAD";
/** Tier from an audience size. Defaults suit India: under 50k is narrow, over 20 million is very broad. */
export function sizeTier(size: number, narrowBelow = 50_000, broadAbove = 20_000_000): SizeTier {
  return size < narrowBelow ? "TOO_NARROW" : size > broadAbove ? "BROAD" : "IDEAL";
}
const COPY: Record<SizeTier, { label: string; hint: string; tone: string; fill: string; now: number }> = {
  TOO_NARROW: { label: "Too small", hint: "Very few people. Ads may barely show. Widen it.", tone: "text-warning", fill: "w-1/6 bg-warning", now: 0 },
  IDEAL: { label: "Good size", hint: "Big enough to learn, focused enough to matter.", tone: "text-success", fill: "w-1/2 bg-success", now: 1 },
  BROAD: { label: "Very broad", hint: "Lots of people. Fine for discovery, less focused.", tone: "text-muted", fill: "w-full bg-accent", now: 2 },
};
const fmt = (n: number) => new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 }).format(n);

export function SizeMeter({ tier, lower, upper, className }: { tier: SizeTier; lower?: number; upper?: number; className?: string }) {
  const c = COPY[tier];
  const range = lower !== undefined && upper !== undefined ? `about ${fmt(lower)} to ${fmt(upper)} people` : "";
  return (
    <div className={cn("space-y-1.5", className)}>
      <div role="meter" aria-label="Audience size" aria-valuetext={`${c.label}${range ? ", " + range : ""}`} aria-valuemin={0} aria-valuemax={2} aria-valuenow={c.now} className="h-1.5 overflow-hidden rounded-full bg-surface2">
        <div className={cn("h-full rounded-full transition-all", c.fill)} />
      </div>
      <p className="text-xs">
        <span className={cn("font-medium", c.tone)}>{c.label}</span>
        {range && <span className="text-fg"> · {range}</span>}
        <span className="text-muted"> · {c.hint}</span>
      </p>
    </div>
  );
}
