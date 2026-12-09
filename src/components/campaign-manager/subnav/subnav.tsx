"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

const TOP = [
  { href: "/campaign-manager", label: "Overview", exact: true },
  { href: "/campaign-manager/reports", label: "Reports" },
  { href: "/campaign-manager/performance/platform", label: "Performance", match: "/campaign-manager/performance" },
  { href: "/campaign-manager/google/campaigns", label: "Google analysis", match: "/campaign-manager/google" },
  { href: "/campaign-manager/meta", label: "Meta analysis", match: "/campaign-manager/meta" },
  { href: "/campaign-manager/tags", label: "Tags" },
  { href: "/campaign-manager/automation", label: "Automation" },
  { href: "/campaign-manager/ad-text", label: "Ad text" },
  { href: "/campaign-manager/config", label: "Settings" },
];

const PERFORMANCE = [
  { href: "/campaign-manager/performance/platform", label: "Platform" },
  { href: "/campaign-manager/performance/campaign", label: "Campaign" },
  { href: "/campaign-manager/performance/adset", label: "Ad set" },
  { href: "/campaign-manager/performance/ad", label: "Ad" },
  { href: "/campaign-manager/performance/creative", label: "Creative" },
  { href: "/campaign-manager/performance/region", label: "Region" },
  { href: "/campaign-manager/performance/organic-vs-paid", label: "Organic vs paid" },
];

const GOOGLE = [
  { href: "/campaign-manager/google/campaigns", label: "Campaigns" },
  { href: "/campaign-manager/google/ads", label: "Ads" },
  { href: "/campaign-manager/google/channels", label: "Channels" },
  { href: "/campaign-manager/google/keywords", label: "Keywords" },
  { href: "/campaign-manager/google/search-terms", label: "Search terms" },
];

type Item = { href: string; label: string; exact?: boolean; match?: string };

function Row({ items, label, path, qs, small }: { items: Item[]; label: string; path: string; qs: string; small?: boolean }) {
  return (
    <nav aria-label={label} className={cn("-mx-1 overflow-x-auto", small ? "border-b border-border/60" : "border-b border-border")}>
      <ul className="flex min-w-max gap-1 px-1">
        {items.map((i) => {
          const base = i.match ?? i.href;
          const active = i.exact ? path === i.href : path === i.href || path.startsWith(`${base}/`) || path === base;
          return (
            <li key={i.href}>
              <Link
                href={qs ? `${i.href}?${qs}` : i.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "block whitespace-nowrap border-b-2 px-3 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
                  small ? "py-2 text-xs" : "py-2.5",
                  active ? "border-accent font-medium text-fg" : "border-transparent text-muted hover:text-fg",
                )}
              >
                {i.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Campaign Manager sub-navigation. Keeps the date range and platform choice when you move between pages. */
export function CampaignManagerSubnav() {
  const path = usePathname();
  const sp = useSearchParams();
  const keep = new URLSearchParams();
  for (const k of ["from", "to", "preset", "platform"]) { const v = sp.get(k); if (v) keep.set(k, v); }
  const qs = keep.toString();
  const second = path.startsWith("/campaign-manager/performance") ? { items: PERFORMANCE, label: "Performance analysis sections" }
    : path.startsWith("/campaign-manager/google") ? { items: GOOGLE, label: "Google analysis sections" } : null;
  return (
    <div className="mb-4 space-y-0">
      <Row items={TOP} label="Campaign Manager sections" path={path} qs={qs} />
      {second && <Row items={second.items} label={second.label} path={path} qs={qs} small />}
    </div>
  );
}
