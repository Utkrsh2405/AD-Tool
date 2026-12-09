"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/catalog-manager/products", label: "Products" },
  { href: "/catalog-manager/configuration", label: "Catalog Configuration" },
  { href: "/catalog-manager/feeds", label: "Feed Management" },
  { href: "/catalog-manager/titles", label: "Title Optimisation" },
  { href: "/catalog-manager/mapping", label: "Source Mapping" },
  { href: "/catalog-manager/debugger", label: "Debugger" },
  { href: "/catalog-manager/automation", label: "Automation" },
];

/** Sub-navigation for Catalog Manager. Keeps the chosen date range (from, to, preset) when moving between pages. */
export function CatalogSubnav() {
  const path = usePathname();
  const sp = useSearchParams();
  const keep = new URLSearchParams();
  for (const k of ["from", "to", "preset"]) { const v = sp.get(k); if (v) keep.set(k, v); }
  const qs = keep.toString();
  const isActive = (href: string) => {
    return path === href || path.startsWith(`${href}/`);
  };
  return (
    <nav aria-label="Catalog Manager sections" className="-mx-1 mb-5 overflow-x-auto border-b border-border">
      <ul className="flex min-w-max gap-1 px-1">
        {ITEMS.map((i) => {
          const on = isActive(i.href);
          return (
            <li key={i.href}>
              <Link
                href={qs ? `${i.href}?${qs}` : i.href}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "-mb-px block whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
                  on ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg",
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
