"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Clock, History, Inbox, XCircle, MinusCircle, AlertTriangle } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { toast } from "@/components/ui/toast";
import { approveRun, dismissRun } from "@/server/rules/actions";
import { formatInr, timeAgo } from "@/lib/format";
import { deferWithUndo } from "./defer";

export interface RunView {
  id: string;
  ruleName: string;
  entityName: string;
  status: string;
  message: string | null;
  createdAt: string;
  conditions: { text: string; actual: number | null }[];
  budget: { current: number; proposed: number } | null;
}

const STATUS: Record<string, { tone: "neutral" | "success" | "warning" | "danger"; label: string; icon: typeof Clock }> = {
  PENDING_APPROVAL: { tone: "warning", label: "Waiting for you", icon: Clock },
  APPLIED: { tone: "success", label: "Done", icon: CheckCircle2 },
  FAILED: { tone: "danger", label: "Failed", icon: AlertTriangle },
  SKIPPED: { tone: "neutral", label: "Skipped", icon: MinusCircle },
  EVALUATED_NO_MATCH: { tone: "neutral", label: "No match", icon: XCircle },
};
const DOT: Record<string, string> = { success: "bg-success", warning: "bg-warning", danger: "bg-danger", neutral: "bg-muted" };

export function ApprovalInbox({ runs, canEdit }: { runs: RunView[]; canEdit: boolean }) {
  const router = useRouter();
  const [hidden, setHidden] = useState<string[]>([]);
  const visible = runs.filter((r) => !hidden.includes(r.id));

  const hide = (id: string) => setHidden((h) => [...h, id]);
  const unhide = (id: string) => setHidden((h) => h.filter((x) => x !== id));

  async function commit(r: RunView, kind: "approve" | "dismiss") {
    const res = kind === "approve" ? await approveRun(r.id) : await dismissRun(r.id);
    if (res.ok) {
      toast.success(kind === "approve" ? `Done: ${r.entityName}. ${"message" in res ? res.message : ""}`.trim() : `Dismissed. Nothing was changed on ${r.entityName}.`);
    } else {
      unhide(r.id);
      toast.error(res.error);
    }
    router.refresh();
  }
  const go = (r: RunView, kind: "approve" | "dismiss") => {
    hide(r.id);
    deferWithUndo(
      kind === "approve" ? `Approving "${r.entityName}" in 5 seconds…` : `Dismissing "${r.entityName}"…`,
      () => void commit(r, kind),
      () => unhide(r.id),
    );
  };

  return (
    <section aria-labelledby="inbox" className="space-y-3">
      <div className="flex items-center gap-2">
        <Inbox size={16} className="text-warning" />
        <h2 id="inbox" className="text-base font-semibold">Waiting for your OK</h2>
        <Badge tone="warning">{visible.length}</Badge>
      </div>
      {visible.length === 0 ? (
        <EmptyState icon={CheckCircle2} title="All caught up" description="Nothing is waiting for your approval right now." className="py-8" />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {visible.map((r) => (
            <Card key={r.id} className="flex flex-col gap-3 border-warning/30 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate font-medium">{r.entityName}</div>
                  <div className="text-xs text-muted">{r.ruleName} · {timeAgo(r.createdAt)}</div>
                </div>
                {r.budget && (
                  <Badge tone="neutral" className="shrink-0">{formatInr(r.budget.current)} → {formatInr(r.budget.proposed)}</Badge>
                )}
              </div>
              <ul className="space-y-1 text-sm text-muted">
                {r.conditions.map((c, i) => (
                  <li key={i} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-warning" />
                    <span>{c.text}{c.actual != null ? ` (now ${Math.round(c.actual * 100) / 100})` : ""}</span></li>
                ))}
              </ul>
              {canEdit && (
                <div className="mt-auto flex gap-2">
                  <Button className="flex-1" onClick={() => go(r, "approve")}>Approve</Button>
                  <Button variant="secondary" className="flex-1" onClick={() => go(r, "dismiss")}>Dismiss</Button>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}

export function HistoryTable({ runs }: { runs: RunView[] }) {
  const [shown, setShown] = useState(8);
  return (
    <section aria-labelledby="hist" className="space-y-3">
      <div className="flex items-center gap-2">
        <History size={16} className="text-muted" />
        <h2 id="hist" className="text-base font-semibold">What happened</h2>
      </div>
      {runs.length === 0 ? (
        <EmptyState icon={History} title="Nothing yet" description="When a rule acts or you approve something, it shows up here." className="py-8" />
      ) : (
        <>
          <ol className="relative space-y-4 border-l border-border pl-5">
            {runs.slice(0, shown).map((r) => {
              const s = STATUS[r.status] ?? STATUS.SKIPPED!;
              const Icon = s.icon;
              return (
                <li key={r.id} className="relative">
                  <span className={`absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-bg ${DOT[s.tone]}`} />
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    <span className="font-medium">{r.entityName}</span>
                    <Badge tone={s.tone}><Icon size={12} className="mr-1" />{s.label}</Badge>
                    <span className="text-xs text-muted">{r.ruleName} · {timeAgo(r.createdAt)}</span>
                  </div>
                  {r.message && <p className="mt-0.5 text-xs text-muted">{r.message}</p>}
                </li>
              );
            })}
          </ol>
          {runs.length > shown && <Button variant="ghost" onClick={() => setShown((n) => n + 10)}>Show more ({runs.length - shown})</Button>}
        </>
      )}
    </section>
  );
}
