"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2, Play, RefreshCw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { formatInr } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { RecDto, RunDto } from "@/server/agent/http";
import type { AgentPrefs } from "@/server/agent/types";
import { RecommendationCard } from "./recommendation-card";
import { ConfigureTargets, type TargetsDto } from "./configure-targets";
import { shortDate } from "./format";

type Tab = "report" | "configure";
const POLL_MS = 1500;

interface Meta { progress?: { pct: number; step: string }; asOf?: string; ai?: { mode: "AI" | "TEMPLATE"; configured: boolean; rejected: number }; notes?: string[] }

export function BleedAgent(p: {
  initialRun: RunDto | null; prefs: AgentPrefs; targets: TargetsDto; roasLabel: string;
  canRun: boolean; canEditTargets: boolean; canEditPrefs: boolean; isAdmin: boolean;
}) {
  const [tab, setTab] = useState<Tab>("report");
  const [run, setRun] = useState<RunDto | null>(p.initialRun);
  const [starting, setStarting] = useState(false);
  const [pollError, setPollError] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const active = run && (run.status === "QUEUED" || run.status === "RUNNING");

  const poll = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/agent/runs/${id}`, { cache: "no-store" });
      if (!res.ok) throw new Error("bad");
      const { run: next } = (await res.json()) as { run: RunDto };
      setRun(next);
      setPollError(false);
      if (next.status === "QUEUED" || next.status === "RUNNING") timer.current = setTimeout(() => poll(id), POLL_MS);
      else if (next.status === "DONE") toast.success(next.recommendations.length ? `Your report is ready: ${next.recommendations.length} suggestions.` : "Your report is ready. Nothing needs fixing today.");
      else toast.error("The report could not be finished.");
    } catch {
      setPollError(true);
      timer.current = setTimeout(() => poll(id), POLL_MS * 3);
    }
  }, []);

  useEffect(() => {
    if (p.initialRun && (p.initialRun.status === "QUEUED" || p.initialRun.status === "RUNNING")) void poll(p.initialRun.id);
    return () => { if (timer.current) clearTimeout(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function start(force: boolean) {
    setStarting(true);
    try {
      const res = await fetch("/api/agent/runs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ force }) });
      const body = (await res.json().catch(() => ({}))) as { id?: string; reused?: boolean; error?: string };
      if (!res.ok || !body.id) { toast.error(body.error ?? "Could not start the report. Please try again."); return; }
      if (body.reused) toast.info("Today's report already exists. Use Run again for a fresh one.");
      setRun(null);
      if (timer.current) clearTimeout(timer.current);
      void poll(body.id);
    } catch {
      toast.error("We could not reach the server. Please try again.");
    } finally {
      setStarting(false);
    }
  }

  const patchRec = useCallback((id: string, patch: Partial<RecDto>) => {
    setRun((r) => r ? { ...r, recommendations: r.recommendations.map((x) => (x.id === id ? { ...x, ...patch } : x)) } : r);
  }, []);

  const meta = (run?.meta ?? {}) as Meta;
  const recs = run?.recommendations ?? [];
  const open = recs.filter((r) => r.status !== "DISMISSED");
  const total = Math.round(open.filter((r) => r.status === "PENDING").reduce((a, r) => a + r.savings, 0) * 100) / 100;

  return (
    <div>
      <nav aria-label="Bleed Agent sections" className="mb-5 flex gap-1 border-b border-border">
        {([["report", "Today's report"], ["configure", "Configure targets"]] as const).map(([id, label]) => (
          <button
            key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}
            className={cn("-mb-px border-b-2 px-3 py-2 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring", tab === id ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg")}
          >{label}</button>
        ))}
      </nav>
      <p role="status" aria-live="polite" className="sr-only">{active ? "The report is being prepared." : run?.status === "DONE" ? "The report is ready." : run?.status === "FAILED" ? "The report could not be completed." : ""}</p>

      {tab === "configure" && (
        <ConfigureTargets initialPrefs={p.prefs} targets={p.targets} canEditTargets={p.canEditTargets} canEditPrefs={p.canEditPrefs} isAdmin={p.isAdmin} roasSource={p.roasLabel} />
      )}

      {tab === "report" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">The agent looks for wasted ad spend and tells you what to change today. All amounts are estimates from your own numbers.</p>
            {p.canRun ? (
              <div className="flex gap-2">
                {run?.status === "DONE" || run?.status === "FAILED"
                  ? <Button variant="secondary" onClick={() => start(true)} disabled={starting}><RefreshCw size={15} aria-hidden /> Run again</Button>
                  : !active && <Button onClick={() => start(false)} disabled={starting}><Play size={15} aria-hidden /> {starting ? "Starting..." : "Run today's report"}</Button>}
              </div>
            ) : <p className="text-xs text-muted">You need Marketer access to run the report.</p>}
          </div>

          {active && (
            <Card role="status" className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-medium"><Loader2 size={16} className="animate-spin" aria-hidden /> {meta.progress?.step ?? "Starting"}...</div>
              <Progress value={meta.progress?.pct ?? 5} />
              <p className="text-xs text-muted">{run?.status === "QUEUED" ? "Waiting for a free worker. " : ""}You can leave this page. We will send you a notification when it is ready.</p>
              {pollError && <p className="text-xs text-warning">Having trouble checking progress. Still trying.</p>}
            </Card>
          )}

          {!run && !starting && (
            <EmptyState
              icon={Sparkles} title="No report yet today"
              description="Run today's report to see which campaigns and products are wasting money, and what to change. Nothing is changed on your ad accounts until you approve it."
              actions={p.canRun ? <Button onClick={() => start(false)}><Play size={15} aria-hidden /> Run today&apos;s report</Button> : undefined}
            />
          )}
          {!run && starting && <div className="space-y-3"><Skeleton className="h-24 w-full" /><Skeleton className="h-40 w-full" /></div>}

          {run?.status === "FAILED" && (
            <Card className="flex items-start gap-3 border-danger/40" role="alert">
              <AlertTriangle size={18} className="mt-0.5 text-danger" aria-hidden />
              <div className="text-sm"><p className="font-medium">The report did not finish</p><p className="text-muted">{run.error ?? "Something went wrong. Nothing was changed."}</p></div>
            </Card>
          )}

          {run?.status === "DONE" && (
            <>
              <Card className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm text-muted">Possible waste found {meta.asOf ? `up to ${shortDate(meta.asOf)}` : ""}</p>
                  <p className="text-2xl font-semibold tabular-nums">{formatInr(total)} <span className="text-sm font-normal text-muted">estimate</span></p>
                </div>
                <p className="text-sm text-muted">{open.length} suggestion{open.length === 1 ? "" : "s"}</p>
              </Card>
              {meta.ai && !meta.ai.configured && (
                <p className="text-xs text-muted" role="note">Wording is written from templates because AI is not set up. Every number is calculated from your data either way.</p>
              )}
              {meta.ai?.mode === "AI" && <p className="text-xs text-muted" role="note">Wording written by AI. Every number was checked against your data{meta.ai.rejected ? `; ${meta.ai.rejected} wording${meta.ai.rejected > 1 ? "s were" : " was"} replaced with plain text` : ""}.</p>}
              {(meta.notes ?? []).map((n) => <p key={n} className="text-xs text-muted">{n}</p>)}
              {recs.length === 0 ? (
                <EmptyState icon={Sparkles} title="Nothing needs fixing" description="No campaign or product crossed your thresholds. You can lower the minimum spend or choose Bold under Configure targets to be stricter." />
              ) : (
                <div className="space-y-3">
                  {recs.map((r) => <RecommendationCard key={r.id} rec={r} canAct={p.canRun} onChange={patchRec} />)}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
