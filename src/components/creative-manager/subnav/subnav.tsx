"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

type Item = { href: string; label: string; exact?: boolean; match?: string };

const TOP: Item[] = [
  { href: "/creative-manager/ads", label: "Ads" },
  { href: "/creative-manager/hooks/analysis", label: "Hook Analysis", match: "/creative-manager/hooks/analysis" },
  { href: "/creative-manager/hooks/rule-based", label: "Hook Manager", match: "/creative-manager/hooks/rule-based" },
  { href: "/creative-manager/automation", label: "Automation" },
  { href: "/creative-manager/assets", label: "Asset Library" },
  { href: "/creative-manager/agent", label: "Creative Agent" },
];

const HOOKS: Item[] = [
  { href: "/creative-manager/hooks/rule-based", label: "Rule Based" },
  { href: "/creative-manager/hooks/ai", label: "AI Hooks" },
  { href: "/creative-manager/hooks/view", label: "Hook View" },
];

function Row({ items, label, path, qs, small, isActive }: { items: Item[]; label: string; path: string; qs: string; small?: boolean; isActive: (i: Item) => boolean }) {
  return (
    <nav aria-label={label} className={cn("-mx-1 overflow-x-auto", small ? "border-b border-border/60" : "border-b border-border")}>
      <ul className="flex min-w-max gap-1 px-1">
        {items.map((i) => {
          const active = isActive(i);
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

/** Creative Manager sub-navigation. Keeps the date range when you move between pages. */
export function CreativeManagerSubnav() {
  const path = usePathname();
  const sp = useSearchParams();
  const keep = new URLSearchParams();
  for (const k of ["from", "to", "preset"]) { const v = sp.get(k); if (v) keep.set(k, v); }
  const qs = keep.toString();
  const inHooks = path.startsWith("/creative-manager/hooks");
  const topActive = (i: Item) => {
    if (i.label === "Hook Manager") return inHooks && !path.startsWith("/creative-manager/hooks/analysis");
    if (i.label === "Hook Analysis") return path.startsWith("/creative-manager/hooks/analysis");
    return i.exact ? path === i.href : path === i.href || path.startsWith(`${i.href}/`);
  };
  const manager = inHooks && !path.startsWith("/creative-manager/hooks/analysis");
  return (
    <div className="mb-4">
      <Row items={TOP} label="Creative Manager sections" path={path} qs={qs} isActive={topActive} />
      {manager && <Row items={HOOKS} label="Hook Manager sections" path={path} qs={qs} small isActive={(i) => path === i.href || path.startsWith(`${i.href}/`)} />}
    </div>
  );
}
