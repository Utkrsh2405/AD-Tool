"use client";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { resetLayout, saveLayout } from "@/app/(app)/overview/actions";
import type { KpiItem } from "./kpi-card";

const GROUP_LABEL: Record<string, string> = {
  sales: "Sales",
  spend: "Ad spend",
  efficiency: "Efficiency",
  customers: "Customers",
  india: "India",
  custom: "Your custom metrics",
};

interface Props {
  items: KpiItem[];
  keys: string[];
  defaultKeys: string[];
  canEdit: boolean;
  onClose: () => void;
  onApply: (keys: string[]) => void;
}

export function CustomizeDrawer({ items, keys: initial, defaultKeys, canEdit, onClose, onApply }: Props) {
  const [keys, setKeys] = useState(initial);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const dragFrom = useRef<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const focusables = () =>
      panel ? [...panel.querySelectorAll<HTMLElement>("button:not([disabled]), input, [href], select, textarea")] : [];
    focusables()[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); onClose(); return; }
      if (e.key !== "Tab") return;
      const f = focusables();
      if (!f.length) return;
      const first = f[0] as HTMLElement;
      const last = f[f.length - 1] as HTMLElement;
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); opener?.focus(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on mount; onClose is stable enough for the drawer's lifetime
  }, []);
  const label = useMemo(() => new Map(items.map((i) => [i.key, i.label])), [items]);

  const groups = useMemo(() => {
    const m = new Map<string, KpiItem[]>();
    for (const it of items) {
      if (q && !it.label.toLowerCase().includes(q.toLowerCase())) continue;
      const g = it.custom ? "custom" : it.group;
      m.set(g, [...(m.get(g) ?? []), it]);
    }
    return [...m.entries()];
  }, [items, q]);

  const toggle = (k: string) => setKeys((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));
  const move = (from: number, to: number) =>
    setKeys((cur) => {
      if (to < 0 || to >= cur.length || from === to) return cur;
      const next = [...cur];
      const [m] = next.splice(from, 1);
      next.splice(to, 0, m as string);
      return next;
    });

  const persist = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>, after: () => void) => {
    setError(null);
    start(async () => {
      const r = await fn();
      if (r.ok) {
        after();
        onClose();
      } else setError(r.error);
    });
  };
  const save = () => {
    if (keys.length === 0) return setError("Pick at least one number to show.");
    if (!canEdit) {
      onApply(keys);
      return onClose();
    }
    persist(() => saveLayout({ keys }), () => onApply(keys));
  };
  const reset = () => {
    if (!canEdit) {
      setKeys(defaultKeys);
      return;
    }
    persist(() => resetLayout(), () => onApply(defaultKeys));
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="Customize key numbers">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div ref={panelRef} className="relative flex h-full w-full max-w-md flex-col border-l border-border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-border p-4">
          <h2 className="text-sm font-semibold">Customize key numbers</h2>
          <Button variant="ghost" className="px-2 py-1" onClick={onClose} aria-label="Close drawer">✕</Button>
        </div>
        <div className="flex-1 space-y-5 overflow-y-auto p-4">
          <section aria-label="Order on dashboard">
            <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">On your dashboard ({keys.length})</h3>
            <ul className="space-y-1">
              {keys.map((k, i) => (
                <li
                  key={k}
                  draggable
                  onDragStart={() => (dragFrom.current = i)}
                  onDragOver={(e) => { e.preventDefault(); setOverIdx(i); }}
                  onDragEnd={() => { dragFrom.current = null; setOverIdx(null); }}
                  onDrop={() => { if (dragFrom.current !== null) move(dragFrom.current, i); dragFrom.current = null; setOverIdx(null); }}
                  className={cn("flex items-center gap-2 rounded-lg border border-border bg-bg px-2 py-1.5 text-sm", overIdx === i && "border-accent")}
                >
                  <span aria-hidden="true" className="cursor-grab select-none text-muted">⋮⋮</span>
                  <span className="flex-1 truncate">{label.get(k) ?? k}</span>
                  <button type="button" aria-label={`Move ${label.get(k) ?? k} up`} disabled={i === 0} onClick={() => move(i, i - 1)} className="px-1 text-muted hover:text-fg disabled:opacity-30">↑</button>
                  <button type="button" aria-label={`Move ${label.get(k) ?? k} down`} disabled={i === keys.length - 1} onClick={() => move(i, i + 1)} className="px-1 text-muted hover:text-fg disabled:opacity-30">↓</button>
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-muted">Drag to reorder, or use the arrows.</p>
          </section>
          <section aria-label="Choose numbers">
            <Input placeholder="Search numbers" aria-label="Search numbers" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="mt-3 space-y-4">
              {groups.map(([g, list]) => (
                <fieldset key={g}>
                  <legend className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">{GROUP_LABEL[g] ?? g}</legend>
                  {list.map((it) => (
                    <label key={it.key} className="flex items-center gap-2 py-1 text-sm">
                      <input type="checkbox" checked={keys.includes(it.key)} onChange={() => toggle(it.key)} className="accent-[hsl(var(--accent))]" />
                      {it.label}
                    </label>
                  ))}
                </fieldset>
              ))}
              {groups.length === 0 && <p className="text-sm text-muted">Nothing matches that search.</p>}
            </div>
          </section>
        </div>
        <div className="space-y-2 border-t border-border p-4">
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          {!canEdit && <p className="text-xs text-muted">Your role cannot save changes, so this applies to this visit only.</p>}
          <div className="flex justify-between gap-2">
            <Button variant="ghost" onClick={reset} disabled={pending}>Reset to default</Button>
            <Button onClick={save} disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
          </div>
        </div>
      </div>
    </div>
  );
}
