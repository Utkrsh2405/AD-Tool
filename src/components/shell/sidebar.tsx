"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Rocket, Settings } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { NAV_GROUPS, SETTINGS_ITEMS, isHrefActive, type NavItem } from "./nav";

const BADGE_TEXT = { beta: "Beta", soon: "Soon", locked: "Locked" } as const;
const OPEN_KEY = "nav-open";

function ItemBadge({ item }: { item: NavItem }) {
  if (!item.badge) return null;
  return <Badge tone={item.badge} className="ml-1.5 inline-block px-1.5 py-0 align-middle text-[10px]">{BADGE_TEXT[item.badge]}</Badge>;
}

function NavLink({ item, collapsed, onNavigate, nested }: { item: NavItem; collapsed: boolean; onNavigate?: () => void; nested?: boolean }) {
  const pathname = usePathname();
  const active = !item.href.includes("?") && isHrefActive(pathname, item.href);
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      title={collapsed ? item.label : undefined}
      aria-label={collapsed ? item.label : undefined}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors duration-150",
        nested && !collapsed && "ml-3 py-1.5",
        collapsed && "justify-center",
        active ? "bg-accent/10 text-accent" : "text-muted hover:bg-surface2 hover:text-fg",
      )}
    >
      <item.icon size={nested ? 16 : 18} className="shrink-0" />
      {!collapsed && <span className="min-w-0 flex-1 leading-tight">{item.label}<ItemBadge item={item} /></span>}
    </Link>
  );
}

/** Parent item with children: inline accordion when expanded, flyout panel when the rail is collapsed. */
function NavGroupItem({ item, collapsed, onNavigate, open, onToggle }: { item: NavItem; collapsed: boolean; onNavigate?: () => void; open: boolean; onToggle: () => void }) {
  const pathname = usePathname();
  const kids = item.children ?? [];
  const inside = kids.some((k) => !k.href.includes("?") && isHrefActive(pathname, k.href)) || isHrefActive(pathname, item.href);
  const [fly, setFly] = useState<{ top: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);

  useEffect(() => { setFly(null); }, [pathname, collapsed]);
  useEffect(() => {
    if (!fly) return;
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setFly(null); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setFly(null); btn.current?.focus(); } };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [fly]);

  if (collapsed) {
    return (
      <div ref={root} className="relative">
        <button
          ref={btn}
          type="button"
          aria-label={item.label}
          title={item.label}
          aria-haspopup="menu"
          aria-expanded={!!fly}
          onClick={() => setFly((f) => (f ? null : { top: btn.current?.getBoundingClientRect().top ?? 0 }))}
          className={cn("flex w-full items-center justify-center rounded-lg px-2.5 py-2 transition-colors", inside ? "bg-accent/10 text-accent" : "text-muted hover:bg-surface2 hover:text-fg")}
        >
          <item.icon size={18} />
        </button>
        {fly && (
          <div role="menu" aria-label={item.label} style={{ top: fly.top }} className="fixed left-[76px] z-50 w-56 animate-fade-in rounded-xl border border-border bg-card p-1.5 shadow-lg">
            <Link href={item.href} onClick={onNavigate} className="flex items-center gap-2 px-2.5 py-1.5 text-xs font-semibold uppercase tracking-wider text-fg/70 hover:text-fg">
              {item.label}
            </Link>
            {kids.map((k) => <NavLink key={k.href} item={k} collapsed={false} onNavigate={onNavigate} />)}
          </div>
        )}
      </div>
    );
  }

  const show = open || inside;
  return (
    <div className="space-y-0.5">
      <div className={cn("flex items-center rounded-lg transition-colors", inside ? "bg-accent/10 text-accent" : "text-muted hover:bg-surface2 hover:text-fg")}>
        <Link href={item.href} onClick={onNavigate} aria-current={pathname === item.href ? "page" : undefined} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium">
          <item.icon size={18} className="shrink-0" />
          <span className="min-w-0 flex-1 leading-tight">{item.label}<ItemBadge item={item} /></span>
        </Link>
        <button type="button" aria-label={`${show ? "Hide" : "Show"} ${item.label} pages`} aria-expanded={show} onClick={onToggle} className="mr-1 rounded p-1.5 hover:bg-surface2">
          <ChevronDown size={14} className={cn("transition-transform duration-150", show && "rotate-180")} />
        </button>
      </div>
      {show && kids.map((k) => <NavLink key={k.href} item={k} collapsed={false} onNavigate={onNavigate} nested />)}
    </div>
  );
}

export function SidebarContent({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const inSettings = SETTINGS_ITEMS.some((i) => !i.href.includes("?") && isHrefActive(pathname, i.href));
  const [open, setOpen] = useState<string[]>([]);
  useEffect(() => {
    try { setOpen(JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]")); } catch { /* ignore */ }
  }, []);
  const toggle = (key: string) => setOpen((o) => {
    const n = o.includes(key) ? o.filter((k) => k !== key) : [...o, key];
    try { localStorage.setItem(OPEN_KEY, JSON.stringify(n)); } catch { /* ignore */ }
    return n;
  });
  const showSettings = open.includes("settings") || inSettings;

  return (
    <div className="flex h-full flex-col">
      <Link href="/overview" onClick={onNavigate} className={cn("mb-5 flex items-center gap-2.5 px-2.5 pt-1", collapsed && "justify-center")}>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accentFg">
          <Rocket size={16} />
        </span>
        {!collapsed && <span className="text-sm font-semibold tracking-tight">AdPilot India</span>}
      </Link>
      <nav aria-label="Main" className="flex-1 space-y-4 overflow-y-auto">
        {NAV_GROUPS.map((g, i) => (
          <div key={i} className="space-y-0.5">
            {g.label && !collapsed && <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-fg/70">{g.label}</div>}
            {g.items.map((it) =>
              it.children
                ? <NavGroupItem key={it.href} item={it} collapsed={collapsed} onNavigate={onNavigate} open={open.includes(it.href)} onToggle={() => toggle(it.href)} />
                : <NavLink key={it.href} item={it} collapsed={collapsed} onNavigate={onNavigate} />,
            )}
          </div>
        ))}
        <div className="space-y-0.5">
          {collapsed ? (
            <NavGroupItem
              item={{ href: "/settings/connections", label: "Integrations & settings", icon: Settings, children: SETTINGS_ITEMS }}
              collapsed onNavigate={onNavigate} open={false} onToggle={() => {}}
            />
          ) : (
            <>
              <button
                type="button"
                aria-expanded={showSettings}
                onClick={() => toggle("settings")}
                className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium text-muted transition-colors hover:bg-surface2 hover:text-fg"
              >
                <Settings size={18} className="shrink-0" />
                <span className="flex-1 text-left">Integrations & settings</span>
                <ChevronDown size={14} className={cn("transition-transform duration-150", showSettings && "rotate-180")} />
              </button>
              {showSettings && SETTINGS_ITEMS.map((it) => <NavLink key={it.href} item={it} collapsed={false} onNavigate={onNavigate} nested />)}
            </>
          )}
        </div>
      </nav>
    </div>
  );
}
