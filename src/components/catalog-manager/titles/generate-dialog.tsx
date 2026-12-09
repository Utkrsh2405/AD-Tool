"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { toast } from "@/components/ui/toast";
import { AiNotConfigured } from "@/components/ai/ai-not-configured";
import { formatInr, formatNumberIndian } from "@/lib/format";
import { DEFAULT_STYLE, type TitleStyle } from "@/lib/catalog-manager/titles/sample";
import { PLATFORM_MAX } from "@/lib/catalog-manager/titles/constraints";
import { getRunPlanAction, getRunProgressAction, startTitleRunAction, type RunPlan } from "@/server/catalog-manager/titles/actions";

export interface GroupOption { id: string; name: string; platforms: string[] }

const STYLE_LABELS: [keyof TitleStyle, string][] = [
  ["brand", "Brand name"],
  ["productType", "Product type"],
  ["attributes", "Key attributes (from your tags)"],
  ["sizeColour", "Size and colour"],
];

export function GenerateDialog({ groups, canRun, initialGroupId }: { groups: GroupOption[]; canRun: boolean; initialGroupId?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [groupId, setGroupId] = useState(initialGroupId ?? "");
  const [platforms, setPlatforms] = useState<string[]>(["GOOGLE", "META"]);
  const [style, setStyle] = useState<TitleStyle>(DEFAULT_STYLE);
  const [plan, setPlan] = useState<RunPlan | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, start] = useTransition();
  const [run, setRun] = useState<{ runId: string; startedAt: string; total: number; at: number } | null>(null);
  const [prog, setProg] = useState({ created: 0, flagged: 0 });

  useEffect(() => {
    if (!open || run || platforms.length === 0) return;
    let live = true;
    setLoading(true);
    setErr(null);
    getRunPlanAction({ groupId: groupId || null, platforms })
      .then((r) => { if (!live) return; if (r.ok) setPlan(r.plan); else { setPlan(null); setErr(r.error); } })
      .catch(() => live && setErr("Could not work out the cost. Please try again."))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [open, groupId, platforms, run]);

  useEffect(() => {
    if (!run) return;
    const t = setInterval(async () => {
      const r = await getRunProgressAction({ runId: run.runId, startedAt: run.startedAt }).catch(() => null);
      if (!r || !r.ok) return;
      setProg({ created: r.created, flagged: r.flagged });
      if (r.done) {
        clearInterval(t);
        if (r.stopped) toast.error(r.message ?? "The AI run stopped early.");
        else toast.success("Suggestions are ready to review below. Nothing is published yet.");
        setRun(null);
        setOpen(false);
        router.refresh();
      }
    }, 3000);
    return () => clearInterval(t);
  }, [run, router]);

  function toggleP(p: string) {
    setPlatforms((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));
  }
  function go() {
    start(async () => {
      const r = await startTitleRunAction({ groupId: groupId || null, platforms, style });
      if (!r.ok) return void toast.error(r.error);
      setProg({ created: 0, flagged: 0 });
      setRun({ runId: r.runId, startedAt: r.startedAt, total: r.total, at: Date.now() });
    });
  }
  const done = prog.created + prog.flagged;
  const slow = run ? Date.now() - run.at > 90_000 : false;

  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={!canRun} title={canRun ? undefined : "Marketer access is needed"}>
        <Sparkles size={16} aria-hidden /> Generate new AI asset
      </Button>
      <Dialog open={open} onClose={() => { if (!run) setOpen(false); }} title="Generate AI titles" description="The AI suggests better product titles. Nothing changes in your ads until you approve it.">
        {run ? (
          <div className="space-y-3" role="status" aria-live="polite">
            <Progress value={Math.min(100, Math.round((done / Math.max(1, run.total)) * 100))} />
            <p className="text-sm">Working on {formatNumberIndian(run.total)} products. {formatNumberIndian(done)} done so far.</p>
            {slow && <p className="text-xs text-muted">This is taking longer than usual. It keeps running in the background; you can close this and come back.</p>}
            <div className="flex justify-end"><Button variant="secondary" onClick={() => { setRun(null); setOpen(false); }}>Close</Button></div>
          </div>
        ) : (
          <div className="space-y-4">
            {plan && !plan.configured && <AiNotConfigured />}
            <label className="block text-sm">
              <span className="mb-1 block font-medium">Which products?</span>
              <Select value={groupId} onChange={(e) => setGroupId(e.target.value)} aria-label="Asset group">
                <option value="">All active products</option>
                {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </Select>
            </label>
            <fieldset>
              <legend className="mb-1 text-sm font-medium">Where will these titles be used?</legend>
              <div className="flex flex-wrap gap-4 text-sm">
                {(["GOOGLE", "META"] as const).map((p) => (
                  <label key={p} className="flex items-center gap-2">
                    <input type="checkbox" checked={platforms.includes(p)} onChange={() => toggleP(p)} />
                    {p === "GOOGLE" ? "Google" : "Meta"} (up to {PLATFORM_MAX[p]} characters)
                  </label>
                ))}
              </div>
              {platforms.length === 0 && <p className="mt-1 text-xs text-danger">Pick at least one platform.</p>}
              {platforms.length > 1 && <p className="mt-1 text-xs text-muted">With both, titles stay within the shorter limit of {PLATFORM_MAX.GOOGLE} characters.</p>}
            </fieldset>
            <fieldset>
              <legend className="mb-1 text-sm font-medium">What should the title include?</legend>
              <div className="grid gap-2 text-sm sm:grid-cols-2">
                {STYLE_LABELS.map(([k, label]) => (
                  <label key={k} className="flex items-center gap-2">
                    <input type="checkbox" checked={style[k]} onChange={(e) => setStyle((s) => ({ ...s, [k]: e.target.checked }))} />
                    {label}
                  </label>
                ))}
              </div>
              <p className="mt-1 text-xs text-muted">Only words already in your product data are used. No offers, prices or claims are added.</p>
            </fieldset>
            <div className="rounded-lg border border-border bg-surface2 p-3 text-sm" aria-live="polite">
              {loading && <span className="text-muted">Working out the cost...</span>}
              {err && <span className="text-danger">{err}</span>}
              {plan && !loading && (
                <div className="space-y-1">
                  <p><strong>{formatNumberIndian(plan.estimate.products)}</strong> products in {formatNumberIndian(plan.estimate.batches)} batches{plan.capped ? ` (the first ${formatNumberIndian(plan.estimate.products)} of ${formatNumberIndian(plan.totalMatching)}; run again for the rest)` : ""}.</p>
                  <p>
                    Estimated cost: <strong>{plan.configured ? formatInr(plan.estimate.costInr) : "free (sample mode)"}</strong>
                    {plan.configured && <span className="text-muted"> (about {formatNumberIndian(plan.estimate.inputTokens + plan.estimate.outputTokens)} tokens, an estimate)</span>}
                  </p>
                  <p className="text-muted">Monthly AI budget: {formatInr(plan.estimate.spentInr)} used of {formatInr(plan.estimate.capInr)}.</p>
                  {plan.configured && !plan.estimate.withinCap && <p className="text-danger">This could go over your budget. Choose fewer products.</p>}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
              <Button onClick={go} disabled={busy || loading || !plan || plan.estimate.products === 0 || platforms.length === 0 || (plan.configured && !plan.estimate.withinCap)}>
                {busy ? "Starting..." : plan && !plan.configured ? "Generate sample titles" : "Generate titles"}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </>
  );
}
