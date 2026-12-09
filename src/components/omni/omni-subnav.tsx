"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/omni-analytics/overview", label: "Overview" },
  { href: "/omni-analytics/capi", label: "Conversions API" },
  { href: "/omni-analytics/media-mix", label: "Media Mix" },
  { href: "/omni-analytics/store-report", label: "Store Report" },
  { href: "/omni-analytics/offline-audiences", label: "Offline Audiences" },
];

export function OmniSubnav() {
  const path = usePathname();
  const sp = useSearchParams();
  const keep = new URLSearchParams();
  for (const k of ["from", "to", "preset"]) { const v = sp.get(k); if (v) keep.set(k, v); }
  const qs = keep.toString();
  return (
    <nav aria-label="Omni Analytics sections" className="-mx-1 mb-5 overflow-x-auto border-b border-border">
      <ul className="flex min-w-max gap-1 px-1">
        {ITEMS.map((i) => {
          const on = path === i.href;
          return (
            <li key={i.href}>
              <Link href={qs ? `${i.href}?${qs}` : i.href} aria-current={on ? "page" : undefined}
                className={cn("-mb-px block whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring", on ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg")}>
                {i.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
