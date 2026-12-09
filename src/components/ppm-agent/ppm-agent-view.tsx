"use client";
import { useState, useTransition } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { SampleBadge } from "@/components/demo/demo-badge";
import { formatInr } from "@/lib/format";
import { runPpmAgentAction, type PpmResult } from "@/server/ppm-agent/actions";

const TONE = { PUSH: "success", PAUSE: "danger", WATCH: "warning" } as const;
const LABEL = { PUSH: "Push", PAUSE: "Pause", WATCH: "Watch" } as const;

export function PpmAgentView() {
  const [pending, start] = useTransition();
  const [res, setRes] = useState<PpmResult | null>(null);
  const run = () => start(async () => { setRes(await runPpmAgentAction().catch(() => ({ ok: false as const, error: "Something went wrong. Please try again." }))); });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={run} disabled={pending}><Sparkles className="h-4 w-4" /> {pending ? "Reviewing..." : res ? "Review again" : "Review my products"}</Button>
        <p className="text-xs text-muted">Looks at your last 30 days. It only suggests. Nothing is changed on Meta or Google.</p>
      </div>
      <div aria-live="polite">
        {pending && <p className="text-sm text-muted">Reading your product numbers...</p>}
        {res && !res.ok && <p role="alert" className="text-sm text-danger">{res.error}</p>}
      </div>
      {res?.ok && (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            {res.isSample && <SampleBadge />}
            <span>{res.rowsUsed} products reviewed, {res.range.from} to {res.range.to}. Figures come from your own data.</span>
          </div>
          {res.note && <p role="status" className="text-xs text-warning">{res.note}</p>}
          {res.items.length === 0 ? (
            <EmptyState title="Nothing stands out" description="No product needs a push or a pause right now." />
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {res.items.map((it) => (
                <li key={it.id}>
                  <Card className="h-full space-y-2 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-semibold">{it.name}</h3>
                      <Badge tone={TONE[it.action]}>{LABEL[it.action]}</Badge>
                    </div>
                    <p className="text-sm">{it.reason}</p>
                    <p className="text-xs text-muted">Spent {formatInr(it.spend)}, earned {formatInr(it.revenue)}, {it.orders} orders{it.roas !== null ? `, ${it.roas.toFixed(1)}x return` : ""}</p>
                  </Card>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
