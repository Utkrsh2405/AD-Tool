"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ShieldCheck } from "lucide-react";
import type { PublishResult } from "@/lib/campaigns/types";
import { formatInr } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { cleanupAction, estimateAction, publishAction } from "./actions";
import { Section } from "./fields";
import { usePatch, useWizard } from "./wizard-context";

type Est = Awaited<ReturnType<typeof estimateAction>>;
const pname = (p: string) => (p === "META" ? "Meta" : "Google");

export function StepReview({ flush }: { flush: () => Promise<string | null> }) {
  const { state, canPublish } = useWizard();
  const patch = usePatch();
  const { spec } = state;
  const [est, setEst] = useState<Est | null>(null);
  const [typed, setTyped] = useState("");
  const [askLive, setAskLive] = useState(false);
  const [askClean, setAskClean] = useState(false);
  const [busy, setBusy] = useState<"launch" | "cleanup" | null>(null);
  const [results, setResults] = useState<PublishResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { void estimateAction(spec).then(setEst).catch(() => setEst(null)); }, [spec]);

  const worst = est ? (est.total ?? est.perDay) : 0;
  const needsTyped = !spec.startPaused;
  const typedOk = !needsTyped || typed.trim().toUpperCase() === "LAUNCH" || (worst > 0 && Number(typed.replace(/[^0-9.]/g, "")) === Math.round(worst));
  const ready = !!est && canPublish && busy === null;
  const allOk = !!results && results.length > 0 && results.every((r) => r.ok);

  const launch = async () => {
    setAskLive(false); setBusy("launch"); setError(null);
    const id = await flush();
    if (!id) { setBusy(null); setError("Please fix the highlighted problems in the earlier steps first."); toast.error("Some earlier steps still need attention."); return; }
    const r = await publishAction(id, worst, needsTyped && typedOk ? "LAUNCH" : undefined);
    setBusy(null);
    setResults(r.results);
    if (r.error) { setError(r.error); toast.error(r.error); }
    else if (r.results.length && r.results.every((x) => x.ok)) toast.success(spec.startPaused ? "Campaign created and paused." : "Campaign launched.");
    else toast.error("Part of the launch did not work. See the details below.");
  };
  const onLaunchClick = () => (needsTyped ? setAskLive(true) : void launch());
  const cleanup = async () => {
    setAskClean(false);
    if (!state.draftId) return;
    setBusy("cleanup");
    const r = await cleanupAction(state.draftId);
    setBusy(null);
    setError(r.ok ? null : r.error ?? null);
    if (r.ok) { setResults(null); toast.success("Everything created for this draft was removed."); } else toast.error(r.error ?? "Clean-up did not finish.");
  };

  if (allOk) {
    return (
      <div className="animate-fade-in space-y-5 py-4 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-success/15 text-success"><CheckCircle2 size={30} /></div>
        <div>
          <h2 className="text-xl font-semibold">{spec.startPaused ? "Your campaign is ready (paused)" : "Your campaign is live"}</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted">
            {spec.startPaused ? "Nothing is spending yet. Switch it on from the Campaigns page when you are happy." : "It can take a few minutes to start delivering."}
          </p>
        </div>
        <ul className="mx-auto flex max-w-sm flex-col gap-1.5 text-left text-sm">
          {results!.map((r) => <li key={r.platform} className="flex items-center justify-between rounded-lg border border-border px-3 py-2"><span className="font-medium">{pname(r.platform)}</span><Badge tone="success">{spec.startPaused ? "Created (paused)" : "Live"}</Badge></li>)}
        </ul>
        <div className="mx-auto max-w-sm rounded-xl bg-surface2 p-4 text-left text-sm">
          <p className="mb-1 font-medium">What happens next</p>
          <ol className="list-decimal space-y-1 pl-5 text-muted"><li>Find it on the Campaigns page.</li><li>Check the budget and switch it on.</li><li>Come back in a day to see the first results.</li></ol>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <Link href="/campaigns" className={buttonClass("primary")}>Go to campaigns</Link>
          <a href="/campaigns/new" className={buttonClass("secondary")}>Create another</a>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold">Review and launch</h2>
        <p className="text-sm text-muted">One last look. Nothing is created until you press the button at the bottom.</p>
      </div>
      <Section title="Summary">
        <dl className="grid gap-x-6 gap-y-3 rounded-xl border border-border p-4 text-sm sm:grid-cols-2">
          <div><dt className="text-xs text-muted">Campaign</dt><dd className="font-medium">{spec.name}</dd></div>
          <div><dt className="text-xs text-muted">Platforms</dt><dd className="font-medium">{[spec.meta && "Meta", spec.google && "Google"].filter(Boolean).join(" + ")}</dd></div>
          {spec.meta && <div><dt className="text-xs text-muted">Meta budget</dt><dd className="font-medium">{formatInr(spec.meta.budget.amount)} {spec.meta.budget.type === "DAILY" ? "per day" : "in total"}</dd></div>}
          {spec.google && <div><dt className="text-xs text-muted">Google budget</dt><dd className="font-medium">{formatInr(spec.google.budgetDaily)} per day</dd></div>}
          {spec.meta && <div><dt className="text-xs text-muted">Meta dates</dt><dd className="font-medium">{spec.meta.startTime ? new Date(spec.meta.startTime).toLocaleString("en-IN") : "When switched on"} to {spec.meta.endTime ? new Date(spec.meta.endTime).toLocaleString("en-IN") : "no end date"}</dd></div>}
          {spec.google && <div><dt className="text-xs text-muted">Google dates</dt><dd className="font-medium">{spec.google.startDate ?? "When switched on"} to {spec.google.endDate ?? "no end date"}</dd></div>}
        </dl>
      </Section>
      <div className="flex gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm">
        <AlertTriangle size={18} className="mt-0.5 shrink-0 text-warning" />
        <div>
          <p className="text-xs uppercase tracking-wide text-muted">Most you could spend</p>
          <p className="text-lg font-semibold tabular-nums">{est ? (est.total != null ? formatInr(est.total) : `${formatInr(est.perDay)} per day`) : "Calculating..."}</p>
          {est && <p className="mt-0.5 text-xs text-muted">{est.total == null ? "There is no end date, so this repeats every day until you pause. " : ""}{est.note}</p>}
        </div>
      </div>
      <div className="flex items-start justify-between gap-4 rounded-xl border border-border p-4">
        <div className="flex gap-3">
          <ShieldCheck size={18} className="mt-0.5 shrink-0 text-success" />
          <div><p className="text-sm font-medium">Start paused (recommended)</p><p className="text-xs text-muted">Everything is created switched off. You turn it on from the Campaigns page when you are ready.</p></div>
        </div>
        <Switch checked={spec.startPaused} disabled={!!results} label="Start paused" onChange={(v) => { patch((s) => ({ ...s, startPaused: v })); setTyped(""); }} />
      </div>
      {!canPublish && <p className="text-sm text-warning">Your role can save drafts but not launch. Ask a marketer or admin to launch this one.</p>}
      {error && <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
      {results && (
        <ul className="space-y-2" aria-live="polite">
          {results.map((r) => (
            <li key={r.platform} className="rounded-lg border border-border p-3 text-sm">
              <div className="flex items-center gap-2"><span className="font-medium">{pname(r.platform)}</span><Badge tone={r.ok ? "success" : "danger"}>{r.ok ? (spec.startPaused ? "Created (paused)" : "Live") : "Needs attention"}</Badge></div>
              {!r.ok && <p className="mt-1 text-xs text-muted">{r.created.campaignId ? "Part of this campaign was created." : "Nothing was created yet."} You can retry to create only what is missing, or clean up.</p>}
              {r.error && <details className="mt-1 text-xs text-muted"><summary className="cursor-pointer">Details</summary><p className="mt-1 break-words">{r.error}</p></details>}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <Button onClick={onLaunchClick} disabled={!ready}>
          {busy === "launch" ? "Working..." : results ? "Retry missing items" : spec.startPaused ? "Create paused campaign" : "Launch now"}
        </Button>
        {results && <Button variant="danger" onClick={() => setAskClean(true)} disabled={busy !== null}>Clean up</Button>}
      </div>

      <Dialog open={askLive} onClose={() => setAskLive(false)} title="This will spend real money" description={`Your ads go live straight away. The most you could spend is ${worst > 0 ? formatInr(worst) : "unlimited"}.`}>
        <label htmlFor="confirm-typed" className="block text-sm">Type <strong>LAUNCH</strong>{worst > 0 ? <> or <strong>{Math.round(worst)}</strong></> : null} to confirm</label>
        <Input id="confirm-typed" className="mt-1" autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" onKeyDown={(e) => { if (e.key === "Enter" && typedOk) void launch(); }} />
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setAskLive(false)}>Cancel</Button>
          <Button variant="danger" disabled={!typedOk} onClick={() => void launch()}>Launch now</Button>
        </div>
      </Dialog>
      <ConfirmDialog open={askClean} onClose={() => setAskClean(false)} onConfirm={() => void cleanup()} danger title="Remove what was created?" description="This removes everything created on Meta and Google for this draft. It cannot be undone." confirmLabel="Yes, remove it" />
    </div>
  );
}
