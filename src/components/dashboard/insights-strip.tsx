import Link from "next/link";
import { AlertTriangle, ArrowRight, Info, TrendingUp } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Insight } from "./insights";

const ICON = { good: TrendingUp, bad: AlertTriangle, info: Info } as const;
const TONE = { good: "text-success bg-success/10", bad: "text-danger bg-danger/10", info: "text-accent bg-accent/10" } as const;

/** Up to three plain-English highlights; sits above the key numbers. */
export function InsightsStrip({ items }: { items: Insight[] }) {
  if (!items.length) return null;
  return (
    <section aria-label="What stands out" className="grid gap-3 md:grid-cols-3">
      {items.map((i) => {
        const Icon = ICON[i.tone];
        const body = (
          <div className="flex h-full items-start gap-3 rounded-xl border border-border bg-card p-3.5 shadow-sm transition-colors group-hover:bg-surface2">
            <span className={cn("mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full", TONE[i.tone])}><Icon size={15} aria-hidden /></span>
            <p className="min-w-0 flex-1 text-sm leading-snug">{i.text}</p>
            {i.href && <ArrowRight size={14} className="mt-1 shrink-0 text-muted" aria-hidden />}
          </div>
        );
        return i.href ? <Link key={i.id} href={i.href} className="group block">{body}</Link> : <div key={i.id} className="group">{body}</div>;
      })}
    </section>
  );
}
