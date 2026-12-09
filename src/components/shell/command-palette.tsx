"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CornerDownLeft, Download, FlaskConical, Moon, Plus, Search, type LucideIcon } from "lucide-react";
import { Kbd } from "@/components/ui/kbd";
import { ALL_NAV } from "./nav";
import { setTheme } from "@/components/theme-toggle";
import { cn } from "@/lib/utils";

interface Cmd { id: string; label: string; hint?: string; icon: LucideIcon; run: () => void; keys?: string }

/** Loose subsequence match, scored so tighter matches rank first. Returns -1 for no match. */
function score(q: string, text: string): number {
  if (!q) return 0;
  const t = text.toLowerCase();
  const direct = t.indexOf(q);
  if (direct >= 0) return 1000 - direct;
  let i = 0, gaps = 0;
  for (const ch of q) {
    const n = t.indexOf(ch, i);
    if (n < 0) return -1;
    gaps += n - i;
    i = n + 1;
  }
  return 500 - gaps;
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);

  const cmds = useMemo<Cmd[]>(() => {
    const go = (href: string) => () => router.push(href);
    return [
      ...ALL_NAV.map((n) => ({ id: n.href, label: n.label, hint: "Go to", icon: n.icon, run: go(n.href), keys: n.keys ? `g ${n.keys}` : undefined })),
      { id: "new-campaign", label: "New campaign", icon: Plus, run: go("/campaigns/new") },
      { id: "new-set", label: "New product set", icon: Plus, run: go("/catalog/new") },
      { id: "new-rule", label: "New rule", icon: Plus, run: go("/rules#new") },
      { id: "dsr", label: "Download DSR (daily sales report)", icon: Download, run: go("/reports#dsr") },
      { id: "c-shopify", label: "Connect Shopify", icon: Plus, run: go("/settings/connections?connect=shopify") },
      { id: "c-meta", label: "Connect Meta ads", icon: Plus, run: go("/settings/connections?connect=meta") },
      { id: "c-google", label: "Connect Google Ads", icon: Plus, run: go("/settings/connections?connect=google") },
      { id: "demo", label: "Load demo data", icon: FlaskConical, run: go("/settings/setup#demo") },
      {
        id: "theme", label: "Toggle theme", icon: Moon,
        run: () => setTheme(document.documentElement.classList.contains("dark") ? "light" : "dark"),
      },
    ];
  }, [router]);

  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    return cmds
      .map((c) => ({ c, s: score(s, c.label) }))
      .filter((r) => r.s >= 0)
      .sort((a, b) => b.s - a.s)
      .map((r) => r.c);
  }, [cmds, q]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) { setQ(""); setSel(0); d.showModal(); }
    if (!open && d.open) d.close();
  }, [open]);

  useEffect(() => { setSel(0); }, [q]);

  function run(c?: Cmd) {
    if (!c) return;
    onClose();
    c.run();
  }
  function onKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(s + 1, results.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); run(results[sel]); }
  }

  return (
    <dialog
      ref={ref}
      aria-label="Command palette"
      onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className="mt-[12vh] w-[calc(100%-2rem)] max-w-lg animate-fade-in overflow-hidden rounded-xl border border-border bg-card p-0 text-fg shadow-xl"
    >
      {open && (
        <div onKeyDown={onKey}>
          <div className="flex items-center gap-2 border-b border-border px-4">
            <Search size={16} className="text-muted" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Type a page or action…"
              aria-label="Search pages and actions"
              role="combobox"
              aria-expanded
              aria-controls="palette-list"
              className="h-12 w-full bg-transparent text-sm text-fg outline-none placeholder:text-muted"
            />
            <Kbd>Esc</Kbd>
          </div>
          <ul id="palette-list" role="listbox" className="max-h-80 overflow-y-auto p-1.5">
            {results.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted">Nothing matches &ldquo;{q}&rdquo;.</li>}
            {results.map((c, i) => (
              <li
                key={c.id}
                role="option"
                aria-selected={i === sel}
                ref={(el) => { if (i === sel) el?.scrollIntoView({ block: "nearest" }); }}
                onMouseMove={() => setSel(i)}
                onClick={() => run(c)}
                className={cn("flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm", i === sel && "bg-surface2")}
              >
                <c.icon size={16} className="text-muted" />
                <span className="flex-1 truncate">{c.hint ? <span className="text-muted">{c.hint} </span> : null}{c.label}</span>
                {c.keys && <span className="flex gap-1">{c.keys.split(" ").map((k, ki) => <Kbd key={`${ki}-${k}`}>{k}</Kbd>)}</span>}
                {i === sel && <CornerDownLeft size={14} className="text-muted" />}
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-3 border-t border-border px-4 py-2 text-xs text-muted">
            <span><Kbd>↑</Kbd> <Kbd>↓</Kbd> to move</span><span><Kbd>Enter</Kbd> to open</span><span className="ml-auto"><Kbd>?</Kbd> shortcuts</span>
          </div>
        </div>
      )}
    </dialog>
  );
}
