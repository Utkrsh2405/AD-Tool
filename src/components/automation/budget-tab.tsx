"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/toast";
import { RuleShell } from "@/components/rules/rule-shell";
import { formatInr, timeAgo } from "@/lib/format";
import { BUDGET_PRESETS, type BudgetRuleForm } from "@/server/automation/model";
import { duplicateBudgetRule, getBudgetRuleHistory, saveBudgetRule, toggleBudgetRule, type HistoryRow } from "@/server/automation/actions";

export interface BudgetRuleView { id: string; form: BudgetRuleForm; isEnabled: boolean }

const label = "block text-xs font-medium text-muted";
const CATS = [
  { key: "PERFORMANCE", label: "Performance" },
  { key: "BRANDING", label: "Branding" },
  { key: "RETENTION", label: "Retention" },
] as const;

export function summarize(f: BudgetRuleForm): string {
  const plat = f.platform === "META" ? "Meta " : f.platform === "GOOGLE" ? "Google " : "";
  const verb = f.direction === "INCREASE" ? `raise budget ${f.changePct}%` : `lower budget ${f.changePct}%`;
  const cap = f.direction === "INCREASE" && f.maxBudget ? `, up to ${formatInr(f.maxBudget)}/day` : f.minBudget ? `, down to ${formatInr(f.minBudget)}/day` : "";
  return `${plat}campaigns with ROAS ${f.roasOp === ">" ? "above" : "below"} ${f.roasValue} over ${f.windowDays} days: ${verb}${cap}.`;
}

export function BudgetTab({ rules, canEdit, isAdmin, hardCap }: { rules: BudgetRuleView[]; canEdit: boolean; isAdmin: boolean; hardCap: number }) {
  const router = useRouter();
  const [editing, setEditing] = useState<{ id?: string; form: BudgetRuleForm } | null>(null);
  const [history, setHistory] = useState<{ name: string; rows: HistoryRow[] | null; error?: string } | null>(null);

  async function guard<T extends { ok: boolean; error?: string }>(p: Promise<T>): Promise<T> {
    const r = await p;
    if (!r.ok) throw new Error((r as { error?: string }).error ?? "Something went wrong.");
    router.refresh();
    return r;
  }
  async function openHistory(id: string) {
    const r = rules.find((x) => x.id === id);
    setHistory({ name: r?.form.name ?? "Rule", rows: null });
    const x = await getBudgetRuleHistory(id);
    setHistory({ name: r?.form.name ?? "Rule", rows: x.ok ? x.rows : [], error: x.ok ? undefined : x.error });
  }
  const blank = BUDGET_PRESETS[0]!.form;

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3 rounded-xl border border-border bg-card p-4 text-sm">
        <ShieldCheck size={18} className="mt-0.5 shrink-0 text-success" aria-hidden />
        <p className="text-muted"><span className="font-medium text-fg">You stay in control.</span> Budget rules only suggest changes until you approve them in Rules. Raises are capped by your maximum and by the account limit of {formatInr(hardCap)} a day, and a single raise above 50% always needs a maximum.</p>
      </div>

      <section aria-label="Ready-made rules" className="space-y-2">
        <h2 className="flex items-center gap-2 text-sm font-medium"><Sparkles size={14} aria-hidden /> Start from a template</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {BUDGET_PRESETS.map((p) => (
            <Card key={p.key} className="flex flex-col justify-between gap-3 p-4">
              <div><p className="text-sm font-medium">{p.title}</p><p className="mt-1 text-sm text-muted">{p.description}</p></div>
              {canEdit && <div><Button variant="secondary" onClick={() => setEditing({ form: p.form })}>Use this template</Button></div>}
            </Card>
          ))}
        </div>
      </section>

      <RuleShell
        entityType="CAMPAIGN"
        rules={rules.map((r) => ({ id: r.id, name: r.form.name, isEnabled: r.isEnabled, summary: summarize(r.form) }))}
        onAdd={() => (canEdit ? setEditing({ form: blank }) : toast.error("You need Marketer access to add rules."))}
        onEdit={(id) => { const r = rules.find((x) => x.id === id); if (r && canEdit) setEditing({ id, form: r.form }); else toast.error("You need Marketer access to edit rules."); }}
        onHistory={(id) => void openHistory(id)}
        onDuplicate={async (id) => { try { await guard(duplicateBudgetRule(id)); toast.success("Copied. The copy is switched off."); } catch (e) { toast.error((e as Error).message); } }}
        onToggle={async (id, on) => { await guard(toggleBudgetRule(id, on)); toast.success(`Rule is now ${on ? "on" : "off"}.`); }}
      />

      {editing && (
        <Editor key={editing.id ?? "new"} initial={editing.form} id={editing.id} isAdmin={isAdmin} hardCap={hardCap}
          onClose={() => setEditing(null)} onSaved={() => { setEditing(null); toast.success("Rule saved."); router.refresh(); }} />
      )}

      <Dialog open={!!history} onClose={() => setHistory(null)} title={`History: ${history?.name ?? ""}`} description="Latest suggestions and actions from this rule." className="max-w-lg">
        {history?.rows == null ? <p className="text-sm text-muted" aria-busy="true">Loading history...</p>
          : history.error ? <p role="alert" className="text-sm text-danger">{history.error}</p>
          : history.rows.length === 0 ? <p className="text-sm text-muted">Nothing yet. This rule has not found a campaign to act on.</p>
          : <ul className="max-h-80 space-y-2 overflow-y-auto">{history.rows.map((h) => (
              <li key={h.id} className="rounded-lg border border-border p-2 text-sm">
                <div className="flex items-center justify-between gap-2"><span className="truncate font-medium">{h.entity}</span><Badge>{h.status === "PENDING_APPROVAL" ? "Waiting for you" : h.status === "APPLIED" ? "Done" : h.status.toLowerCase()}</Badge></div>
                {h.message && <p className="text-xs text-muted">{h.message}</p>}<p className="text-xs text-muted">{timeAgo(h.at)}</p>
              </li>))}</ul>}
      </Dialog>
    </div>
  );
}

function Editor({ initial, id, isAdmin, hardCap, onClose, onSaved }: { initial: BudgetRuleForm; id?: string; isAdmin: boolean; hardCap: number; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<BudgetRuleForm>(initial);
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const set = <K extends keyof BudgetRuleForm>(k: K, v: BudgetRuleForm[K]) => setF((x) => ({ ...x, [k]: v }));
  const num = (v: string) => (v.trim() === "" ? null : Number(v));
  const inc = f.direction === "INCREASE";
  const submit = () => start(async () => {
    setError(null);
    const r = await saveBudgetRule(f, id, confirm);
    if (r.ok) onSaved(); else setError(r.error);
  });
  return (
    <Dialog open onClose={onClose} title={id ? "Edit budget rule" : "New budget rule"} description="Changes your daily budgets based on how a campaign is performing." className="max-w-lg">
      <div className="space-y-3">
        <div><label className={label} htmlFor="br-name">Rule name</label><Input id="br-name" value={f.name} maxLength={80} onChange={(e) => set("name", e.target.value)} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className={label} htmlFor="br-dir">What to do</label>
            <Select id="br-dir" value={f.direction} onChange={(e) => { const d = e.target.value as BudgetRuleForm["direction"]; setF((x) => ({ ...x, direction: d, roasOp: d === "INCREASE" ? ">" : "<", maxBudget: d === "INCREASE" ? x.maxBudget ?? 10000 : null })); }}>
              <option value="INCREASE">Raise budget</option><option value="DECREASE">Lower budget</option></Select></div>
          <div><label className={label} htmlFor="br-pct">By (%)</label><Input id="br-pct" type="number" min={1} max={inc ? 500 : 99} value={f.changePct} onChange={(e) => set("changePct", Number(e.target.value))} /></div>
          <div><label className={label} htmlFor="br-op">When ROAS is</label>
            <Select id="br-op" value={f.roasOp} onChange={(e) => set("roasOp", e.target.value as ">" | "<")}><option value=">">above</option><option value="<">below</option></Select></div>
          <div><label className={label} htmlFor="br-roas">ROAS value</label><Input id="br-roas" type="number" step="0.1" min={0.1} value={f.roasValue} onChange={(e) => set("roasValue", Number(e.target.value))} /></div>
          <div><label className={label} htmlFor="br-days">Over the last (days)</label><Input id="br-days" type="number" min={1} max={30} value={f.windowDays} onChange={(e) => set("windowDays", Number(e.target.value))} /></div>
          <div><label className={label} htmlFor="br-plat">Platform</label>
            <Select id="br-plat" value={f.platform ?? ""} onChange={(e) => set("platform", (e.target.value || null) as BudgetRuleForm["platform"])}>
              <option value="">Meta and Google</option><option value="META">Meta only</option><option value="GOOGLE">Google only</option></Select></div>
          <div><label className={label} htmlFor="br-max">Maximum daily budget (Rs){inc ? "" : " (optional)"}</label><Input id="br-max" type="number" min={1} max={hardCap} value={f.maxBudget ?? ""} onChange={(e) => set("maxBudget", num(e.target.value))} /></div>
          <div><label className={label} htmlFor="br-min">Minimum daily budget (Rs)</label><Input id="br-min" type="number" min={0} value={f.minBudget ?? ""} onChange={(e) => set("minBudget", num(e.target.value))} /></div>
        </div>
        <p className="text-xs text-muted">A cut never takes a daily budget below the minimum. A raise never goes above the maximum or the account limit.</p>
        <fieldset><legend className={label}>Campaign types</legend>
          <div className="mt-1 flex flex-wrap gap-3">{CATS.map((c) => (
            <label key={c.key} className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={f.categories.includes(c.key)}
              onChange={(e) => set("categories", e.target.checked ? [...f.categories, c.key] : f.categories.filter((x) => x !== c.key))} />{c.label}</label>))}</div>
          <p className="mt-1 text-xs text-muted">Leave all unticked to include every campaign type.</p></fieldset>
        <div><label className={label} htmlFor="br-name-c">Only campaigns whose name contains (optional)</label><Input id="br-name-c" value={f.nameContains} maxLength={80} onChange={(e) => set("nameContains", e.target.value)} /></div>

        <div className="rounded-lg border border-border bg-surface2 p-3 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={f.requireApproval} disabled={!isAdmin && f.requireApproval} onChange={(e) => set("requireApproval", e.target.checked)} />
            <span className="font-medium">Needs your approval</span></label>
          <p className="mt-1 text-xs text-muted">{f.requireApproval ? "The rule suggests; nothing changes until you approve." : "This rule will change live budgets by itself."}</p>
          {!f.requireApproval && <div className="mt-2"><label className={label} htmlFor="br-confirm">Type NO APPROVAL to confirm</label><Input id="br-confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></div>}
          {!isAdmin && <p className="mt-1 text-xs text-muted">Only an Admin can turn approval off.</p>}
        </div>
        {error && <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={submit} disabled={busy}>{busy ? "Saving..." : "Save rule"}</Button></div>
      </div>
    </Dialog>
  );
}
