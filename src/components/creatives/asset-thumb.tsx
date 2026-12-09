import { cn } from "@/lib/utils";

export function AssetThumb({ kind, url, name, className }: { kind: "IMAGE" | "VIDEO"; url: string; name: string; className?: string }) {
  return kind === "VIDEO" ? (
    <video src={url} muted preload="metadata" aria-label={name} className={cn("bg-surface2 object-cover", className)} />
  ) : (
    // eslint-disable-next-line @next/next/no-img-element -- user-uploaded asset served from our own storage route
    <img src={url} alt={name} loading="lazy" className={cn("bg-surface2 object-cover", className)} />
  );
}
