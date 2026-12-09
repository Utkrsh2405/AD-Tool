"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronRight, FlaskConical, HelpCircle, LifeBuoy, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Kbd } from "@/components/ui/kbd";
import { DropdownMenu, MenuItem, MenuLabel, MenuSeparator } from "@/components/ui/dropdown-menu";
import { ThemeToggle } from "@/components/theme-toggle";
import { SidebarContent } from "./sidebar";
import { CommandPalette } from "./command-palette";
import { Shortcuts } from "./shortcuts";
import { crumbsFor } from "./nav";
import { DateRangeProvider } from "./date-range-provider";
import { HeaderDateRange, usesGlobalRange } from "./header-date-range";
import { CreateFab } from "./create-fab";
import { NotificationBell } from "@/components/notifications/bell";

interface Props {
  orgName: string;
  userLabel: string;
  demo: boolean;
  tz?: string;
  unread?: number;
  signOutAction: () => Promise<void>;
  banner?: ReactNode;
  children: ReactNode;
}

export function AppShell({ orgName, userLabel, demo, tz = "Asia/Kolkata", unread = 0, signOutAction, banner, children }: Props) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [palette, setPalette] = useState(false);
  const drawerRef = useRef<HTMLDialogElement>(null);
  const openPalette = useCallback(() => setPalette(true), []);

  useEffect(() => {
    try { setCollapsed(localStorage.getItem("sidebar") === "collapsed"); } catch { /* ignore */ }
  }, []);
  useEffect(() => { setDrawer(false); }, [pathname]);
  useEffect(() => {
    const d = drawerRef.current;
    if (!d) return;
    if (drawer && !d.open) d.showModal();
    if (!drawer && d.open) d.close();
  }, [drawer]);

  function toggleCollapsed() {
    setCollapsed((c) => {
      try { localStorage.setItem("sidebar", c ? "open" : "collapsed"); } catch { /* ignore */ }
      return !c;
    });
  }
  const crumbs = crumbsFor(pathname);
  const initial = (orgName.trim()[0] ?? "A").toUpperCase();

  return (
    <DateRangeProvider tz={tz}>
    <div className="flex min-h-screen">
      <a href="#main" className="sr-only z-[200] rounded-lg bg-accent px-3 py-2 text-accentFg focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Skip to content</a>

      <aside className={cn("sticky top-0 hidden h-screen shrink-0 flex-col border-r border-border bg-card p-3 transition-[width] duration-200 md:flex", collapsed ? "w-[68px]" : "w-60")}>
        <div className="min-h-0 flex-1"><SidebarContent collapsed={collapsed} /></div>
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className={cn("mt-2 flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm text-muted transition-colors hover:bg-surface2 hover:text-fg", collapsed && "justify-center")}
        >
          {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          {!collapsed && <span>Collapse</span>}
        </button>
      </aside>

      <dialog
        ref={drawerRef}
        aria-label="Navigation"
        onClose={() => setDrawer(false)}
        onClick={(e) => { if (e.target === drawerRef.current) setDrawer(false); }}
        className="m-0 h-full max-h-full w-72 max-w-[85vw] animate-slide-right border-r border-border bg-card p-3 text-fg shadow-xl md:hidden"
      >
        {drawer && (
          <div className="flex h-full flex-col">
            <button aria-label="Close menu" onClick={() => setDrawer(false)} className="absolute right-3 top-3 rounded p-1 text-muted hover:bg-surface2"><X size={18} /></button>
            <SidebarContent onNavigate={() => setDrawer(false)} />
          </div>
        )}
      </dialog>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-bg/85 px-3 backdrop-blur sm:px-6">
          <button aria-label="Open menu" onClick={() => setDrawer(true)} className="rounded-lg p-2 text-muted hover:bg-surface2 hover:text-fg md:hidden"><Menu size={20} /></button>
          <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1 whitespace-nowrap text-sm sm:flex [&>span]:min-w-0 [&>span]:truncate [&>span:last-child]:shrink-0">
            {crumbs.map((c, i) => (
              <span key={i} className="flex items-center gap-1">
                {i > 0 && <ChevronRight size={14} className="text-muted" />}
                {c.href ? <Link href={c.href} className="text-muted hover:text-fg">{c.label}</Link> : <span className={i === crumbs.length - 1 ? "font-medium" : "text-muted"}>{c.label}</span>}
              </span>
            ))}
          </nav>
          <span className="truncate text-sm font-medium sm:hidden">{crumbs[crumbs.length - 1]?.label ?? "AdPilot India"}</span>
          <div className="ml-auto flex items-center gap-2">
            {demo && (
              <span className="hidden shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-warning/30 bg-warning/10 py-1 pl-2.5 pr-1.5 text-xs font-medium text-warning sm:inline-flex">
                <FlaskConical size={12} aria-hidden /> <span className="hidden xl:inline">Demo mode</span><span className="sr-only xl:hidden">Demo mode</span>
                <Link href="/settings/connections" className="hidden rounded-full bg-warning/15 px-2 py-0.5 hover:bg-warning/25 xl:inline"><span>Switch to real data</span></Link>
              </span>
            )}
            <div className="hidden sm:block"><HeaderDateRange /></div>
            <button
              onClick={openPalette}
              aria-label="Search and jump to anything"
              className="flex items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm text-muted shadow-sm transition-colors hover:text-fg"
            >
              <Search size={14} />
              <span className="hidden xl:inline">Search…</span>
              <span className="hidden gap-1 xl:flex"><Kbd>Ctrl</Kbd><Kbd>K</Kbd></span>
            </button>
            <NotificationBell initial={unread} />
            <DropdownMenu
              label="Account menu"
              trigger={
                <span className="flex items-center gap-2 p-1 pr-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accentFg">{initial}</span>
                  <span className="hidden max-w-[10rem] truncate text-sm font-medium sm:inline">{orgName}</span>
                </span>
              }
            >
              <MenuLabel>{userLabel}</MenuLabel>
              <div className="px-2.5 py-1.5" onClick={(e) => e.stopPropagation()}>
                <div className="mb-1 text-xs text-muted">Theme</div>
                <ThemeToggle />
              </div>
              <MenuSeparator />
              <MenuItem href="/settings/setup"><LifeBuoy size={16} /> Health & demo</MenuItem>
              <MenuItem onClick={() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "?" }))}><HelpCircle size={16} /> Keyboard shortcuts</MenuItem>
              <MenuSeparator />
              <form action={signOutAction} onClick={(e) => e.stopPropagation()}>
                <button type="submit" role="menuitem" className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-fg transition-colors hover:bg-surface2 focus:bg-surface2 focus:outline-none">
                  <LogOut size={16} /> Sign out
                </button>
              </form>
            </DropdownMenu>
          </div>
        </header>
        {demo && (
          <div className="border-b border-warning/20 bg-warning/10 px-4 py-1.5 text-center text-xs text-warning sm:hidden">
            Demo mode &middot; <Link href="/settings/connections" className="font-medium underline">Switch to real data</Link>
          </div>
        )}
        {usesGlobalRange(pathname) && <div className="flex justify-end border-b border-border px-3 py-2 sm:hidden"><HeaderDateRange /></div>}
        {banner}
        <main id="main" className="mx-auto w-full max-w-6xl flex-1 animate-fade-in p-4 pb-24 sm:p-6 sm:pb-24">{children}</main>
      </div>

      <CommandPalette open={palette} onClose={() => setPalette(false)} />
      <Shortcuts onPalette={openPalette} />
      <CreateFab />
    </div>
    </DateRangeProvider>
  );
}
