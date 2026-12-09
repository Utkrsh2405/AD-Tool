"use client";
import { useEffect, useState, type ReactNode } from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "@/lib/utils";

type Kind = "success" | "error" | "info";
export interface ToastOpts { duration?: number; action?: { label: string; onClick: () => void } }
interface Item extends ToastOpts { id: number; kind: Kind; message: string }

let items: Item[] = [];
let nextId = 1;
const listeners = new Set<(i: Item[]) => void>();
const emit = () => listeners.forEach((l) => l(items));

function dismiss(id: number) {
  items = items.filter((t) => t.id !== id);
  emit();
}
function push(kind: Kind, message: string, opts: ToastOpts = {}): number {
  const id = nextId++;
  items = [...items.slice(-3), { id, kind, message, ...opts }];
  emit();
  const ms = opts.duration ?? (kind === "error" ? 7000 : 4000);
  if (ms > 0 && typeof window !== "undefined") window.setTimeout(() => dismiss(id), ms);
  return id;
}

export const toast = {
  success: (m: string, o?: ToastOpts) => push("success", m, o),
  error: (m: string, o?: ToastOpts) => push("error", m, o),
  info: (m: string, o?: ToastOpts) => push("info", m, o),
  dismiss,
  /** Shows a loading info toast, then replaces it with success or error. */
  async promise<T>(p: Promise<T>, msgs: { loading: string; success: string; error: string }): Promise<T> {
    const id = push("info", msgs.loading, { duration: 0 });
    try {
      const r = await p;
      dismiss(id);
      push("success", msgs.success);
      return r;
    } catch (e) {
      dismiss(id);
      push("error", msgs.error);
      throw e;
    }
  },
};

const ICON = { success: CheckCircle2, error: AlertCircle, info: Info } as const;
const TONE: Record<Kind, string> = { success: "text-success", error: "text-danger", info: "text-accent" };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Item[]>([]);
  useEffect(() => {
    listeners.add(setList);
    setList(items);
    return () => { listeners.delete(setList); };
  }, []);
  return (
    <>
      {children}
      <div aria-live="polite" role="status" className="pointer-events-none fixed inset-x-0 bottom-0 z-[100] flex flex-col items-center gap-2 p-4 pb-24 sm:items-end">
        {list.map((t) => {
          const Icon = ICON[t.kind];
          return (
            <div key={t.id} className="pointer-events-auto flex w-full max-w-sm animate-slide-up items-start gap-3 rounded-xl border border-border bg-card p-3 text-sm shadow-lg">
              <Icon size={18} className={cn("mt-0.5 shrink-0", TONE[t.kind])} />
              <div className="min-w-0 flex-1">{t.message}</div>
              {t.action && (
                <button onClick={() => { t.action?.onClick(); dismiss(t.id); }} className="shrink-0 font-medium text-accent hover:underline">
                  {t.action.label}
                </button>
              )}
              <button aria-label="Dismiss" onClick={() => dismiss(t.id)} className="shrink-0 text-muted hover:text-fg">
                <X size={14} />
              </button>
            </div>
          );
        })}
      </div>
    </>
  );
}
