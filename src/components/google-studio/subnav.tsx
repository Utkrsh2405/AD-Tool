"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/google-ads", label: "Overview", exact: true },
  { href: "/google-ads/search", label: "Search campaign" },
  { href: "/google-ads/shopping", label: "Shopping & Performance Max" },
  { href: "/google-ads/keywords", label: "Keywords & negatives" },
  { href: "/google-ads/audiences", label: "Audiences" },
  { href: "/google-ads/merchant", label: "Merchant products" },
];

/** Google Ads studio sub-navigation: scrolls sideways on phones. */
export function GoogleSubnav() {
  const path = usePathname();
  return (
    <nav aria-label="Google Ads sections" className="-mx-1 mb-6 overflow-x-auto border-b border-border">
      <ul className="flex min-w-max gap-1 px-1">
        {ITEMS.map((i) => {
          const active = i.exact ? path === i.href : path.startsWith(i.href);
          return (
            <li key={i.href}>
              <Link href={i.href} aria-current={active ? "page" : undefined}
                className={cn("block whitespace-nowrap border-b-2 px-3 py-2.5 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
                  active ? "border-accent font-medium text-fg" : "border-transparent text-muted hover:text-fg")}>
                {i.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
