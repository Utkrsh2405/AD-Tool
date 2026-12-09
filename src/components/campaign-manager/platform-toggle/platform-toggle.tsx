"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

/** Pages that read the ?platform= choice. Others are fixed to one platform or cover both. */
const USES_TOGGLE = [
  "/campaign-manager/reports",
  "/campaign-manager/performance/campaign",
  "/campaign-manager/performance/adset",
  "/campaign-manager/performance/ad",
  "/campaign-manager/performance/creative",
];

/** Meta / Google switch for the whole Campaign Manager module (URL param platform=META|GOOGLE, default META). */
export function PlatformToggle() {
  const path = usePathname();
  const sp = useSearchParams();
  const router = useRouter();
  if (!USES_TOGGLE.some((p) => path === p || path.startsWith(`${p}/`))) return null;
  const current = sp.get("platform") === "GOOGLE" ? "GOOGLE" : "META";
  function pick(p: "META" | "GOOGLE") {
    const next = new URLSearchParams(sp.toString());
    if (p === "META") next.delete("platform"); else next.set("platform", p);
    next.delete("type");
    const qs = next.toString();
    router.replace(qs ? `${path}?${qs}` : path, { scroll: false });
  }
  const opt = (id: "META" | "GOOGLE", label: string) => (
    <button
      type="button" role="radio" aria-checked={current === id} onClick={() => pick(id)}
      className={cn("px-3 py-1.5 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring", current === id ? "bg-accent text-accentFg" : "text-muted hover:text-fg")}
    >
      {label}
    </button>
  );
  return (
    <div role="radiogroup" aria-label="Ad platform" className="mb-4 inline-flex overflow-hidden rounded-lg border border-border">
      {opt("META", "Meta")}
      {opt("GOOGLE", "Google")}
    </div>
  );
}
