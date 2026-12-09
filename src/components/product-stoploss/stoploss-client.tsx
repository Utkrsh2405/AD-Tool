"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Play } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { RuleShell } from "@/components/rules/rule-shell";
import { formatInr, timeAgo } from "@/lib/format";
import {
  duplicateStoplossRule, exportStoplossLog, previewStoplossRule, ruleHistory, runStoplossRule, setExclusionCap, toggleStoplossRule, type Preview,
} from "@/server/product-stoploss/actions";
import { statusText } from "@/server/product-stoploss/pure";
import type { PageData, RuleView } from "@/server/product-stoploss/queries";
import { AddProductDialog, ApprovalsPanel, ExcludedPanel, ExemptionsPanel, HistoryPanel } from "./panels";
import { PreviewResult } from "./preview-result";
import { RuleDialog } from "./rule-dialog";

type Tab = "rules" | "approvals" | "removed" | "never" | "history";

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card className="p-3">
      <p className="text-xs text-muted">{label}</p>
      <p className="text-lg font-semibold text-fg">{value}</p>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </Card>
  );
}

function CapDialog({ open, pct, canAdmin, onClose }: { open: boolean; pct: number; canAdmin: boolean; onClose: () => void }) {
  const router = useRouter();
  const [v, setV] = useState(String(pct));
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setV(String(pct)); }, [open, pct]);
  async function save() {
    const n = Number(v);
    if (v.trim() === "" || !Number.isFinite(n)) return toast.error("Enter a number between 0 and 100.");
    setBusy(true);
    const r = await setExclusionCap(n).catch(() => null);
    setBusy(false);
    if (!r) return toast.error("Could not save. Please try again.");
    if (!r.ok) return toast.error(r.error);
    toast.success("Exclusion cap saved."); router.refresh(); onClose();
  }
  return (
    <Dialog open={open} onClose={onClose} title="Exclusion cap" description="The most products, as a share of the products you advertise, that stoploss may keep out of your ads at the same time. A safety net against removing too much.">
      <div className="space-y-3">
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-fg">Cap, in percent</span>
          <Input type="number" inputMode="decimal" min={0} max={100} step="any" value={v} onChange={(e) => setV(e.target.value)} disabled={!canAdmin} />
        </label>
        {!canAdmin && <p className="text-xs text-muted">Only an Admin can change this.</p>}
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={!canAdmin || busy}>Save cap</Button></div>
      </div>
    </Dialog>
  );
}

function RuleHistoryDialog({ rule, onClose }: { rule: RuleView | null; onClose: () => void }) {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof ruleHistory>> | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!rule) return;
    setRows(null); setFailed(false);
    ruleHistory(rule.id).then(setRows).catch(() => setFailed(true));
  }, [rule]);
  async function download() {
    if (!rule) return;
    const r = await exportStoplossLog(rule.id).catch(() => null);
    if (!r || !r.ok) return toast.error("Could not prepare the file.");
    const url = URL.createObjectURL(new Blob([r.csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = r.filename; a.click(); URL.revokeObjectURL(url);
  }
  return (
    <Dialog open={!!rule} onClose={onClose} title={rule ? `History: ${rule.name}` : "History"} className="max-w-xl">
      {failed ? <p role="alert" className="text-sm text-danger">Could not load the history. Please try again.</p>
        : !rows ? <p className="text-sm text-muted" aria-busy="true">Loading…</p>
        : !rows.ok ? <p role="alert" className="text-sm text-danger">{rows.error}</p>
        : rows.rows.length === 0 ? <p className="text-sm text-muted">This rule has not run yet.</p>
        : (
          <ul className="max-h-80 divide-y divide-border overflow-auto rounded-lg border border-border">
            {rows.rows.map((r) => (
              <li key={r.id} className="px-3 py-2 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2"><span className="min-w-0 truncate font-medium text-fg">{r.productName}</span><Badge tone={r.status === "APPLIED" ? "success" : r.status === "PENDING_APPROVAL" ? "warning" : "neutral"}>{statusText(r.status)}</Badge></div>
                <p className="text-xs text-muted">{timeAgo(r.createdAt)}{r.savedEstimate !== null ? ` · est. saving ${formatInr(r.savedEstimate)} / 7 days` : ""}{r.message ? ` · ${r.message}` : ""}</p>
              </li>
            ))}
          </ul>
        )}
      <div className="mt-4 flex justify-end gap-2"><Button variant="secondary" onClick={download}><Download size={14} aria-hidden /> Download CSV</Button><Button variant="ghost" onClick={onClose}>Close</Button></div>
    </Dialog>
  );
}

export function StoplossClient({ data, canEdit, canAdmin }: { data: PageData; canEdit: boolean; canAdmin: boolean }) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>(data.focus ? "never" : data.pending.length ? "approvals" : "rules");
  const [editing, setEditing] = useState<RuleView | null>(null);
  const [ruleOpen, setRuleOpen] = useState(false);
  const [capOpen, setCapOpen] = useState(false);
  const [histRule, setHistRule] = useState<RuleView | null>(null);
  const [prod, setProd] = useState<{ mode: "exempt" | "exclude"; open: boolean }>({ mode: "exempt", open: !!data.focus });
  const [preview, setPreview] = useState<{ name: string; p: Preview } | null>(null);
  const [busyRule, setBusyRule] = useState<string | null>(null);
  const [runConfirm, setRunConfirm] = useState<RuleView | null>(null);

  async function toggle(id: string, on: boolean) {
    const r = await toggleStoplossRule(id, on);
    if (!r.ok) { toast.error(r.error); throw new Error(r.error); }
    toast.success(on ? "Rule turned on." : "Rule turned off.");
    router.refresh();
  }
  async function duplicate(id: string) {
    const r = await duplicateStoplossRule(id).catch(() => null);
    if (!r || !r.ok) { toast.error(r && !r.ok ? r.error : "Could not duplicate the rule."); return; }
    toast.success("Copied. The copy is switched off and asks for approval.");
    router.refresh();
  }
  async function dry(rule: RuleView) {
    setBusyRule(rule.id);
    const r = await previewStoplossRule({ ruleId: rule.id }).catch(() => null);
    setBusyRule(null);
    if (!r) return toast.error("Could not check right now. Please try again.");
    if (!r.ok) return toast.error(r.error);
    setPreview({ name: rule.name, p: r.preview });
  }
  async function run(rule: RuleView) {
    setBusyRule(rule.id);
    const r = await runStoplossRule(rule.id).catch(() => null);
    setBusyRule(null); setRunConfirm(null);
    if (!r) return toast.error("Could not run the rule. Please try again.");
    if (!r.ok) return toast.error(r.error);
    toast.success(r.message);
    if (r.queued) setTab("approvals");
    router.refresh();
  }

  const pendingN = data.pending.length;
  const items = [
    { id: "rules", label: "Rules" },
    { id: "approvals", label: <span className="inline-flex items-center gap-1.5">Approvals {pendingN > 0 && <Badge tone="warning">{pendingN}</Badge>}</span> },
    { id: "removed", label: `Removed (${data.excluded.length})` },
    { id: "never", label: `Never remove (${data.exemptions.length})` },
    { id: "history", label: "History" },
  ];

  return (
    <div className="space-y-5">
      {data.isDemo && <p className="rounded-lg border border-border bg-surface2 px-3 py-2 text-xs text-muted">Demo workspace: sample rules and history. Removing a product here never touches a real ad account.</p>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Removed from ads now" value={`${data.excluded.length} of ${data.capCount}`} hint={`Cap: ${data.capPct}% of ${data.advertised} advertised products`} />
        <Stat label="Waiting for approval" value={String(pendingN)} />
        <Stat label="Never-remove list" value={String(data.exemptions.length)} />
        <Card className="flex flex-col justify-between gap-2 p-3">
          <div><p className="text-xs text-muted">Exclusion cap</p><p className="text-lg font-semibold text-fg">{data.capPct}%</p></div>
          <Button variant="secondary" onClick={() => setCapOpen(true)} aria-label="Change the exclusion cap">Change cap</Button>
        </Card>
      </div>

      <Tabs items={items} value={tab} onChange={(t) => setTab(t as Tab)} label="Stoploss sections" />
      <div role="tabpanel" aria-labelledby={`tab-${tab}`} className="space-y-4">
        {tab === "rules" && (
          <>
            {!data.hasProducts && <p className="rounded-lg border border-border bg-surface2 px-3 py-2 text-sm text-muted">Connect your store so AdPilot can see your products. Rules need product data to work.</p>}
            <RuleShell
              entityType="PRODUCT" rules={data.rules.map((r) => ({ id: r.id, name: r.name, isEnabled: r.isEnabled, summary: r.summary }))}
              onAdd={() => { setEditing(null); setRuleOpen(true); }}
              onEdit={(id) => { setEditing(data.rules.find((r) => r.id === id) ?? null); setRuleOpen(true); }}
              onHistory={(id) => setHistRule(data.rules.find((r) => r.id === id) ?? null)}
              onDuplicate={duplicate} onToggle={toggle}
            />
            {data.rules.length > 0 && (
              <ul className="space-y-2" aria-label="Check or run a rule">
                {data.rules.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm">
                    <span className="min-w-0 truncate text-fg">{r.name} {!r.requireApproval && <Badge tone="danger">Acts without approval</Badge>}</span>
                    <span className="flex gap-2">
                      <Button variant="secondary" disabled={busyRule === r.id} onClick={() => dry(r)} aria-label={`Preview (dry run) for ${r.name}`}>Preview (dry run)</Button>
                      <Button disabled={!canEdit || !r.isEnabled || busyRule === r.id} onClick={() => setRunConfirm(r)} aria-label={`Run ${r.name} now`}><Play size={14} aria-hidden /> Run now</Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        {tab === "approvals" && <ApprovalsPanel pending={data.pending} canEdit={canEdit} />}
        {tab === "removed" && <ExcludedPanel rows={data.excluded} canEdit={canEdit} onAdd={() => setProd({ mode: "exclude", open: true })} />}
        {tab === "never" && <ExemptionsPanel rows={data.exemptions} canEdit={canEdit} onAdd={() => setProd({ mode: "exempt", open: true })} />}
        {tab === "history" && <HistoryPanel rows={data.history} />}
      </div>

      <RuleDialog open={ruleOpen} rule={editing} canAdmin={canAdmin} onClose={() => setRuleOpen(false)} onSaved={() => router.refresh()} />
      <CapDialog open={capOpen} pct={data.capPct} canAdmin={canAdmin} onClose={() => setCapOpen(false)} />
      <RuleHistoryDialog rule={histRule} onClose={() => setHistRule(null)} />
      <AddProductDialog open={prod.open} mode={prod.mode} initial={data.focus ? { id: data.focus.id, title: data.focus.title } : null} onClose={() => setProd((p) => ({ ...p, open: false }))} />
      <Dialog open={!!preview} onClose={() => setPreview(null)} title={preview ? `Dry run: ${preview.name}` : "Dry run"} description="This only shows what would happen. Nothing is changed." className="max-w-xl">
        {preview && <PreviewResult preview={preview.p} />}
        <div className="mt-4 flex justify-end"><Button variant="ghost" onClick={() => setPreview(null)}>Close</Button></div>
      </Dialog>
      <Dialog open={!!runConfirm} onClose={() => setRunConfirm(null)} title="Run this rule now?"
        description={runConfirm?.requireApproval ? "Matching products will be added to your Approvals tab. Nothing is removed until you approve." : "This rule does not ask first. Matching products will be removed from your ads right away, within the cap."}>
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setRunConfirm(null)}>Cancel</Button><Button onClick={() => runConfirm && void run(runConfirm)} disabled={!!busyRule}>{busyRule ? "Running…" : "Run now"}</Button></div>
      </Dialog>
    </div>
  );
}
