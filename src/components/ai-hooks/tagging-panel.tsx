"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { AiNotConfigured } from "@/components/ai/ai-not-configured";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { toast } from "@/components/ui/toast";
import { formatInr } from "@/lib/format";
import type { TaggingState } from "@/server/ai-hooks/config";
import type { TaggingPlan } from "@/server/ai-hooks/runner";
import { getTaggingPlanAction, getTaggingProgressAction, startTaggingAction } from "@/server/ai-hooks/actions";

export function TaggingPanel({ initial, configured, canRun }: { initial: TaggingState; configured: boolean; canRun: boolean }) {
  const router = useRouter();
  const [state, setState] = useState(initial);
  const [plan, setPlan] = useState<TaggingPlan | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, start] = useTransition();
  const running = state.status === "RUNNING" || state.status === "QUEUED";

  useEffect(() => {
    if (!running) return;
    const t = setInterval(async () => {
      const r = await getTaggingProgressAction();
      if (!r.ok) return;
      setState(r.state);
      if (r.state.status !== "RUNNING" && r.state.status !== "QUEUED") {
        clearInterval(t);
        router.refresh();
      }
    }, 4000);
    return () => clearInterval(t);
  }, [running, router]);

  function review() {
    start(async () => {
      const r = await getTaggingPlanAction();
      if (!r.ok) return void toast.error(r.error);
      if (r.plan.pendingCreatives === 0) return void toast.info("Every creative is already tagged. Nothing to run.");
      setPlan(r.plan);
      setOpen(true);
    });
  }
  function run() {
    start(async () => {
      const r = await startTaggingAction();
      setOpen(false);
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.mode === "QUEUED" ? "Tagging started. You can leave this page." : `Tagged ${r.tagged ?? 0} creatives. Run again for the rest.`);
      const p = await getTaggingProgressAction();
      if (p.ok) setState(p.state);
      router.refresh();
    });
  }

  const pct = state.total ? Math.round((state.done / state.total) * 100) : 0;
  const overCap = plan ? plan.spentInr + plan.estimatedCostInr > plan.capInr : false;

  return (
    <div className="space-y-3">
      {!configured && <AiNotConfigured />}
      <Card className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Tag my creatives</h2>
            <p className="text-sm text-muted">The AI looks at each picture and its text once. Results are saved, so each creative is only ever paid for once. Videos are tagged from their thumbnail and ad text only.</p>
          </div>
          <Button type="button" onClick={review} disabled={!canRun || running || busy} title={!canRun ? "You need Marketer access" : undefined}>
            <Sparkles size={16} aria-hidden /> {running ? "Tagging..." : "Run tagging"}
          </Button>
        </div>
        {running && (
          <div role="status" aria-live="polite">
            <Progress value={state.status === "QUEUED" ? 0 : pct} />
            <p className="mt-1 text-xs text-muted">
              {state.status === "QUEUED" ? "Waiting to start. If this stays here for a few minutes, tell your admin the background worker may be off." : `${state.done} of ${state.total} creatives done`}
            </p>
          </div>
        )}
        {!running && state.status !== "IDLE" && (
          <p className="text-sm text-muted" role="status">
            Last run: {state.done - state.failed - state.skipped} tagged, {state.failed} failed, {state.skipped} skipped. Cost about {formatInr(state.costInr)}.
            {state.message ? ` ${state.message}` : ""}
          </p>
        )}
      </Card>
      <ConfirmDialog
        open={open} onClose={() => setOpen(false)} onConfirm={run} busy={busy || !configured} confirmLabel="Start tagging"
        title="Start tagging?"
        description={plan && (
          <span className="block space-y-2 text-sm">
            <span className="block">{plan.pendingCreatives} creatives {configured ? "will be" : "would be"} sent to Anthropic, covering {plan.dimensions} dimensions each. Creatives tagged before are skipped.</span>
            <span className="block font-medium text-fg">Estimated cost: about {formatInr(plan.estimatedCostInr)}</span>
            <span className="block text-muted">This is an estimate. You have used {formatInr(plan.spentInr)} of your {formatInr(plan.capInr)} monthly AI budget. The run stops by itself if the budget is reached.</span>
            {!configured && <span role="alert" className="block text-warning">AI is not set up yet, so nothing will be sent and nothing will be charged. Add an Anthropic key first.</span>}
            {overCap && <span role="alert" className="block text-warning">This is likely to hit your monthly budget. Part of the run may be left for next time.</span>}
          </span>
        )}
      />
    </div>
  );
}
