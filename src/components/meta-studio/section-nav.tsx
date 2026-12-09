"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpen, LayoutGrid, Megaphone, PackageSearch, Users } from "lucide-react";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/meta-ads", label: "Overview", icon: LayoutGrid, exact: true },
  { href: "/meta-ads/campaign", label: "Campaign builder", icon: Megaphone },
  { href: "/meta-ads/audiences", label: "Audiences", icon: Users },
  { href: "/meta-ads/catalogs", label: "Catalogs & products", icon: PackageSearch },
  { href: "/meta-ads/targeting", label: "Targeting library", icon: BookOpen },
];

export function SectionNav() {
  const path = usePathname();
  return (
    <nav aria-label="Meta Ads Studio sections" className="-mx-1 overflow-x-auto px-1">
      <ul className="flex min-w-max gap-1">
        {TABS.map((t) => {
          const on = t.exact ? path === t.href : path.startsWith(t.href);
          return (
            <li key={t.href}>
              <Link href={t.href} aria-current={on ? "page" : undefined}
                className={cn("flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
                  on ? "bg-accent text-accentFg shadow-sm" : "text-muted hover:bg-surface2 hover:text-fg")}>
                <t.icon size={15} aria-hidden /> {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
