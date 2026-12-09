"use client";
import { useCallback, useEffect, useState } from "react";
import { Download, Play, ShieldCheck, Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { ENTITY_LABELS, type RuleEntityType } from "@/lib/rules/catalogues";
import { formatInr, timeAgo } from "@/lib/format";
import { approveRun, dismissRun } from "@/server/rules/actions";
import { duplicateRule, exportRunLog, listRules, ruleHistory, runRule, runRuleDry, toggleRule } from "@/server/rules/api";
import type { DryRunOutput, RuleHistoryItem, RuleListItem, RunOutput } from "@/server/rules/api-types";
import { RuleBuilder } from "./rule-builder";
import { RuleShell } from "./rule-shell";
import { StoplossControls } from "./stoploss-controls";

const STATUS: Record<string, { tone: "neutral" | "success" | "warning" | "danger"; label: string }> = {
  PENDING_APPROVAL: { tone: "warning", label: "Waiting for you" }, APPLIED: { tone: "success", label: "Done" },
  FAILED: { tone: "danger", label: "Failed" }, SKIPPED: { tone: "neutral", label: "Skipped" }, EVALUATED_NO_MATCH: { tone: "neutral", label: "No match" },
};

const ymd = (d: Date) => new Date(d.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/**
 * Self-contained rule list for any entity type (PRODUCT, CREATIVE, AD): list, add/edit, on/off, duplicate, history with
 * approvals, preview ("what would happen?"), run now, and run-log CSV download. For PRODUCT it also shows the stop-loss
 * controls (exclusion limit, never-exclude list).
 */
export function EntityRulesPanel(p: { orgId: string; entityType: Exclude<RuleEntityType, "CAMPAIGN" | "ADSET">; canEdit: boolean; isAdmin: boolean; showStoplossControls?: boolean }) {
  const label = ENTITY_LABELS[p.entityType];
  const [rules, setRules] = useState<RuleListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id?: string } | null>(null);
  const [dry, setDry] = useState<{ name: string; out: DryRunOutput } | null>(null);
  const [hist, setHist] = useState<{ id: string; name: string; items: RuleHistoryItem[] | null } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [range, setRange] = useState(() => ({ from: ymd(new Date(Date.now() - 30 * 86_400_000)), to: ymd(new Date()) }));
  const [exporting, setExporting] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const load = useCallback(async () => {
    const r = await listRules(p.orgId, p.entityType);
    if (r.ok) { setRules(r.rules); setError(null); } else setError(r.error);
    setLoading(false);
  }, [p.orgId, p.entityType]);
  useEffect(() => { void load(); }, [load]);
  const reload = async () => { await load(); setRefreshKey((k) => k + 1); };

  async function preview(r: RuleListItem) {
    setBusy(r.id);
    const x = await runRuleDry(r.id);
    setBusy(null);
    if (x.ok) setDry({ name: r.name, out: x.result }); else toast.error(x.error);
  }
  async function runNowLive(r: RuleListItem) {
    setBusy(r.id);
    const x = await runRule(r.id);
    setBusy(null);
    if (!x.ok) { toast.error(x.error); return; }
    const o: RunOutput = x.result;
    toast.success(o.pending > 0 ? `${o.pending} waiting for your approval.` : o.applied > 0 ? `${o.applied} done.` : "Nothing needed action.");
    await reload();
  }
  async function openHistory(id: string) {
    const r = rules.find((x) => x.id === id);
    setHist({ id, name: r?.name ?? "Rule", items: null });
    const x = await ruleHistory(id);
    if (x.ok) setHist({ id, name: r?.name ?? "Rule", items: x.items }); else { toast.error(x.error); setHist(null); }
  }
  async function decide(run: RuleHistoryItem, approve: boolean) {
    const x = approve ? await approveRun(run.id) : await dismissRun(run.id);
    if (x.ok) toast.success(approve ? "Done." : "Dismissed. Nothing was changed."); else toast.error(x.error);
    if (hist) await openHistory(hist.id);
    await reload();
  }
  async function download() {
    setExporting(true);
    const x = await exportRunLog(p.orgId, p.entityType, range);
    setExporting(false);
    if (!x.ok) { toast.error(x.error); return; }
    const url = URL.createObjectURL(new Blob([x.csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = x.filename; document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
    toast.success(x.rowCount === 0 ? "Downloaded. There were no runs in that period." : `Downloaded ${x.rowCount} row${x.rowCount > 1 ? "s" : ""}.`);
  }

  if (editing) {
    const existing = editing.id ? rules.find((r) => r.id === editing.id) : undefined;
    return (
      <RuleBuilder
        key={editing.id ?? "new"} entityType={p.entityType} entityInitial={existing?.draft} ruleId={editing.id} isAdmin={p.isAdmin}
        onDone={() => { toast.success("Rule saved."); setEditing(null); void reload(); }} onCancel={() => setEditing(null)}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3 rounded-xl border border-border bg-card p-4 text-sm">
        <ShieldCheck size={18} className="mt-0.5 shrink-0 text-success" aria-hidden />
        <p className="text-muted"><span className="font-medium text-fg">You stay in control.</span> A rule only suggests until you approve it. Use "What would happen?" to preview without changing anything.</p>
      </div>

      <RuleShell
        entityType={p.entityType} rules={rules.map((r) => ({
          id: r.id, name: r.name, isEnabled: r.isEnabled, summary: r.summary,
          badges: (<>
            <Badge tone={r.requireApproval ? "neutral" : "warning"}>{r.requireApproval ? "Asks first" : "Acts automatically"}</Badge>
            {r.pendingCount > 0 && <Badge tone="warning">{r.pendingCount} waiting</Badge>}
          </>),
        }))}
        loading={loading} error={error} readOnly={!p.canEdit}
        onAdd={() => setEditing({})} onEdit={(id) => setEditing({ id })} onHistory={(id) => void openHistory(id)}
        onDuplicate={async (id) => { const x = await duplicateRule(id); if (x.ok) { toast.success("Copied. The copy is switched off until you turn it on."); await reload(); } else toast.error(x.error); }}
        onToggle={async (id, v) => { const x = await toggleRule(id, v); if (!x.ok) { toast.error(x.error); throw new Error(x.error); } await reload(); }}
        renderExtra={(item) => {
          const r = rules.find((x) => x.id === item.id);
          if (!r || !p.canEdit) return null;
          return (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button variant="secondary" disabled={busy === r.id} onClick={() => void preview(r)} aria-label={`Preview what rule ${r.name} would do`}><Play size={14} aria-hidden />{busy === r.id ? "Checking…" : "What would happen?"}</Button>
              <Button variant="ghost" disabled={busy === r.id || !r.isEnabled} onClick={() => void runNowLive(r)} aria-label={`Run rule ${r.name} now`}><Zap size={14} aria-hidden />Run now</Button>
              <span className="text-xs text-muted">{r.lastRunAt ? `Last checked ${timeAgo(r.lastRunAt)}` : "Not checked yet"}</span>
            </div>
          );
        }}
      />

      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-border p-3 text-sm">
        <label className="flex flex-col gap-1"><span className="text-xs text-muted">From</span><Input type="date" className="!w-40" value={range.from} max={range.to} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} /></label>
        <label className="flex flex-col gap-1"><span className="text-xs text-muted">To</span><Input type="date" className="!w-40" value={range.to} min={range.from} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} /></label>
        <Button variant="secondary" disabled={exporting} onClick={() => void download()}><Download size={14} aria-hidden />{exporting ? "Preparing…" : "Download run log (CSV)"}</Button>
      </div>

      {p.entityType === "PRODUCT" && (p.showStoplossControls ?? true) && <StoplossControls orgId={p.orgId} canEdit={p.canEdit} isAdmin={p.isAdmin} refreshKey={refreshKey} />}

      <Dialog open={!!dry} onClose={() => setDry(null)} title={dry ? `What "${dry.name}" would do now` : ""} description={dry?.out.note} className="max-w-lg">
        {dry && (dry.out.items.length === 0 ? (
          <p className="text-sm text-muted">Nothing needs action right now.</p>
        ) : (
          <ul className="max-h-72 space-y-2 overflow-y-auto">
            {dry.out.items.map((i) => (
              <li key={i.id} className="rounded-lg border border-border p-3 text-sm">
                <div className="font-medium">{i.name}</div>
                <div className="text-xs text-muted">{i.why}</div>
                <div className="mt-1 flex flex-wrap gap-2">
                  <Badge tone="warning">{i.action}</Badge>
                  {i.estSavedSpend != null && i.estSavedSpend > 0 && <Badge tone="neutral">Est. saving {formatInr(i.estSavedSpend)} in 7 days</Badge>}
                </div>
              </li>
            ))}
          </ul>
        ))}
        {dry && dry.out.estSavedSpend > 0 && <p className="mt-2 text-xs text-muted">Estimated total saving: about {formatInr(dry.out.estSavedSpend)} over 7 days. This is an estimate from recent daily spend, not a promise.</p>}
        {dry && dry.out.left.length > 0 && (
          <details className="mt-3 text-sm"><summary className="cursor-pointer text-muted">{dry.out.left.length} {label.plural} left alone</summary>
            <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto text-xs text-muted">{dry.out.left.map((l) => <li key={l.id}>{l.name}: {l.text}</li>)}</ul>
          </details>
        )}
        <div className="mt-4 flex justify-end"><Button variant="secondary" onClick={() => setDry(null)}>Close</Button></div>
      </Dialog>

      <Dialog open={!!hist} onClose={() => setHist(null)} title={hist ? `History of "${hist.name}"` : ""} className="max-w-2xl">
        {hist && (hist.items === null ? (
          <div className="space-y-2" aria-busy="true" aria-label="Loading history"><Skeleton className="h-14 w-full" /><Skeleton className="h-14 w-full" /></div>
        ) : hist.items.length === 0 ? (
          <p className="text-sm text-muted">This rule has not acted yet.</p>
        ) : (
          <ul className="max-h-96 space-y-2 overflow-y-auto">
            {hist.items.map((h) => {
              const st = STATUS[h.status] ?? { tone: "neutral" as const, label: h.status };
              return (
                <li key={h.id} className="rounded-lg border border-border p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{h.entityName}</span>
                    <Badge tone={st.tone}>{st.label}</Badge>
                  </div>
                  {h.triggers.length > 0 && <p className="text-xs text-muted">{h.triggers.join(" and ")}</p>}
                  {h.message && <p className="text-xs text-muted">{h.message}</p>}
                  {h.estSavedSpend != null && <p className="text-xs text-muted">Estimated saving: {formatInr(h.estSavedSpend)} in 7 days (estimate)</p>}
                  <p className="text-xs text-muted">{timeAgo(h.createdAt)}</p>
                  {h.status === "PENDING_APPROVAL" && p.canEdit && (
                    <div className="mt-2 flex gap-2">
                      <Button onClick={() => void decide(h, true)} aria-label={`Approve for ${h.entityName}`}>Approve</Button>
                      <Button variant="ghost" onClick={() => void decide(h, false)} aria-label={`Dismiss for ${h.entityName}`}>Dismiss</Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ))}
        <div className="mt-4 flex justify-end"><Button variant="secondary" onClick={() => setHist(null)}>Close</Button></div>
      </Dialog>
    </div>
  );
}
