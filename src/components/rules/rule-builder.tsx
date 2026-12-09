"use client";
import { useState, useTransition, type ReactNode } from "react";
import { ArrowLeft, Plus, X, ShieldCheck, AlertTriangle } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { saveRule } from "@/server/rules/actions";
import type { RuleCondition } from "@/server/rules/conditions";
import type { RuleDraft } from "@/server/rules/templates";
import { describeRule } from "./rule-sentence";
import type { RuleEntityType } from "@/lib/rules/catalogues";
import type { EntityRuleDraft } from "@/lib/rules/entity-templates";
import { EntityRuleBuilder } from "./entity-rule-builder";

const METRICS: [string, string][] = [
  ["spend", "spend (₹)"], ["roas", "ROAS"], ["cpa", "cost per purchase (₹)"], ["ctr", "CTR (%)"],
  ["purchases", "purchases"], ["impressions", "impressions"], ["frequency", "frequency"],
];
const ACTIONS: [string, string][] = [
  ["PAUSE", "pause it"], ["BUDGET_INCREASE_PCT", "raise daily budget by"], ["BUDGET_DECREASE_PCT", "lower daily budget by"],
  ["ENABLE", "turn it back on"], ["NOTIFY_ONLY", "just notify me"],
];
const inline = "!w-auto";

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

type BuilderProps = { initial: RuleDraft; ruleId?: string; isAdmin: boolean; onDone: () => void; onCancel: () => void };

/**
 * Rule form. Without `entityType` (or with CAMPAIGN / ADSET) it is the campaign rule form, unchanged.
 * With PRODUCT / CREATIVE / AD it renders the catalogue-driven form (pass `entityInitial` to edit).
 */
export function RuleBuilder(p: Omit<BuilderProps, "initial"> & { initial?: RuleDraft; entityType?: RuleEntityType; entityInitial?: EntityRuleDraft }) {
  if (p.entityType && p.entityType !== "CAMPAIGN") {
    return <EntityRuleBuilder entityType={p.entityType} initial={p.entityInitial} ruleId={p.ruleId} isAdmin={p.isAdmin} onDone={p.onDone} onCancel={p.onCancel} />;
  }
  if (!p.initial) return null;
  return <CampaignRuleBuilder {...(p as BuilderProps)} />;
}

function CampaignRuleBuilder(p: BuilderProps) {
  const [d, setD] = useState<RuleDraft>(p.initial);
  const [emails, setEmails] = useState(p.initial.notifyEmails.join(", "));
  const [confirm, setConfirm] = useState("");
  const [busy, start] = useTransition();
  const set = <K extends keyof RuleDraft>(k: K, v: RuleDraft[K]) => setD((x) => ({ ...x, [k]: v }));
  const setCond = (i: number, c: Partial<RuleCondition>) => set("conditions", d.conditions.map((x, j) => (j === i ? { ...x, ...c } : x)));
  const budgetAction = ["BUDGET_INCREASE_PCT", "BUDGET_DECREASE_PCT"].includes(d.actionType);
  const cats = d.scope.categories ?? [];

  const submit = () =>
    start(async () => {
      if (!d.name.trim()) { toast.error("Give your rule a name first."); return; }
      const r = await saveRule({
        ...d, id: p.ruleId, confirmText: confirm,
        notifyEmails: emails.split(",").map((s) => s.trim()).filter(Boolean),
        scope: { ...d.scope, nameContains: d.scope.nameContains || undefined },
      });
      if (r.ok) p.onDone(); else toast.error(r.error);
    });

  return (
    <div className="space-y-4">
      <Button variant="ghost" onClick={p.onCancel}><ArrowLeft size={14} />Back to rules</Button>
      <Card className="space-y-6">
        <div>
          <h2 className="text-lg font-semibold">{p.ruleId ? "Edit rule" : "New rule"}</h2>
          <p className="text-sm text-muted">Fill in the sentence below. The summary updates as you go.</p>
        </div>
        <Field label="Rule name"><Input value={d.name} maxLength={80} onChange={(e) => set("name", e.target.value)} /></Field>

        <section className="space-y-3" aria-label="Condition and action">
          <div className="rounded-xl border border-border bg-surface2 p-4 text-sm">
            <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">In plain English</p>
            <p aria-live="polite">{describeRule(d)}</p>
          </div>

          <div className="space-y-2">
            <div className="text-sm font-semibold">1. When</div>
            {d.conditions.map((c, i) => {
              const w = c.window.replace("consecutive_", "");
              const consecutive = c.window.startsWith("consecutive_") || c.consecutive === true;
              return (
                <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-2 text-sm">
                  {i > 0 && <span className="text-xs font-medium text-muted">AND</span>}
                  <Select aria-label="Metric" className={inline} value={c.metric} onChange={(e) => setCond(i, { metric: e.target.value as RuleCondition["metric"] })}>
                    {METRICS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </Select>
                  <Select aria-label="Comparison" className={inline} value={c.op} onChange={(e) => setCond(i, { op: e.target.value as RuleCondition["op"] })}>
                    <option value=">">is above</option><option value="<">is below</option>
                  </Select>
                  <Input aria-label="Value" type="number" min={0} step="any" className="!w-24" value={c.value} onChange={(e) => setCond(i, { value: Number(e.target.value) })} />
                  <Select aria-label="Time pattern" className={inline} value={consecutive ? "streak" : "total"}
                    onChange={(e) => setCond(i, { window: `${e.target.value === "streak" ? "consecutive_" : ""}${w}`, consecutive: undefined })}>
                    <option value="total">over the last</option><option value="streak">every day for</option>
                  </Select>
                  <Input aria-label="Days" type="number" min={1} max={30} className="!w-16" value={Number.parseInt(w, 10) || 1}
                    onChange={(e) => setCond(i, { window: `${consecutive ? "consecutive_" : ""}${Math.min(30, Math.max(1, Number(e.target.value) || 1))}d`, consecutive: undefined })} />
                  <span className="text-muted">days</span>
                  {d.conditions.length > 1 && (
                    <Button variant="ghost" className="ml-auto !px-2" aria-label="Remove condition" onClick={() => set("conditions", d.conditions.filter((_, j) => j !== i))}><X size={14} /></Button>
                  )}
                </div>
              );
            })}
            {d.conditions.length < 5 && (
              <Button variant="ghost" onClick={() => set("conditions", [...d.conditions, { metric: "spend", op: ">", value: 1000, window: "3d" }])}>
                <Plus size={14} />Add another condition (all must be true)
              </Button>
            )}
          </div>

          <div className="space-y-2">
            <div className="text-sm font-semibold">2. Look at</div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Select aria-label="Level" className={inline} value={d.scope.level} onChange={(e) => set("scope", { ...d.scope, level: e.target.value as "CAMPAIGN" | "ADSET" })}>
                <option value="ADSET">ad sets</option><option value="CAMPAIGN">campaigns</option>
              </Select>
              <span className="text-muted">on</span>
              <Select aria-label="Platform" className={inline} value={d.platform ?? ""} onChange={(e) => set("platform", (e.target.value || null) as RuleDraft["platform"])}>
                <option value="">Meta and Google</option><option value="META">Meta</option><option value="GOOGLE">Google</option>
              </Select>
              <span className="text-muted">in</span>
              {(["PERFORMANCE", "BRANDING", "RETENTION"] as const).map((c) => {
                const on = cats.includes(c);
                return (
                  <button key={c} type="button" aria-pressed={on}
                    onClick={() => set("scope", { ...d.scope, categories: on ? cats.filter((x) => x !== c) : [...cats, c] })}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${on ? "border-accent bg-accent/10 text-accent" : "border-border text-muted hover:text-fg"}`}>
                    {c[0] + c.slice(1).toLowerCase()}
                  </button>
                );
              })}
              <Input aria-label="Name contains" className="!w-48" placeholder="name contains (optional)" value={d.scope.nameContains ?? ""} onChange={(e) => set("scope", { ...d.scope, nameContains: e.target.value })} />
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-sm font-semibold">3. Then</div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Select aria-label="Action" className={inline} value={d.actionType} onChange={(e) => set("actionType", e.target.value as RuleDraft["actionType"])}>
                {ACTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </Select>
              {budgetAction && (
                <>
                  <Input aria-label="Percent" type="number" min={1} max={d.actionType === "BUDGET_DECREASE_PCT" ? 99 : 500} className="!w-20" value={d.actionValue ?? ""} onChange={(e) => set("actionValue", e.target.value === "" ? null : Number(e.target.value))} />
                  <span className="text-muted">%</span>
                </>
              )}
            </div>
          </div>
        </section>

        <section className="space-y-3" aria-labelledby="guard">
          <div className="flex items-center gap-2"><ShieldCheck size={16} className="text-success" /><h3 id="guard" className="text-sm font-semibold">Safety limits</h3></div>
          <p className="text-xs text-muted">These stop a rule from doing anything drastic. The defaults are sensible for most brands.</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Highest daily budget (₹)" hint="A rule will never raise a budget above this. Needed to raise budgets by more than 50%.">
              <Input type="number" min={0} value={d.maxBudgetCap ?? ""} onChange={(e) => set("maxBudgetCap", e.target.value === "" ? null : Number(e.target.value))} />
            </Field>
            <Field label="Wait between actions (hours)" hint="Stops it from acting on the same item again and again.">
              <Input type="number" min={1} max={720} value={d.cooldownHours} onChange={(e) => set("cooldownHours", Math.max(1, Number(e.target.value) || 24))} />
            </Field>
            <Field label="Ignore small spenders (₹)" hint="Skips items that spent less than this, so tiny tests are left alone.">
              <Input type="number" min={0} value={d.scope.minSpend ?? 0} onChange={(e) => set("scope", { ...d.scope, minSpend: Number(e.target.value) || 0 })} />
            </Field>
            {d.actionType === "BUDGET_DECREASE_PCT" && (
              <Field label="Lowest daily budget (₹)" hint="A rule will never lower a budget below this.">
                <Input type="number" min={0} value={d.scope.minBudget ?? ""} onChange={(e) => set("scope", { ...d.scope, minBudget: e.target.value === "" ? undefined : Number(e.target.value) })} />
              </Field>
            )}
          </div>
          <Field label="Email me about this rule" hint="Separate several addresses with commas."><Input value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="you@brand.com" /></Field>

          <div className="space-y-2 rounded-xl border border-border p-4 text-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-medium">Ask me before acting</div>
                <p className="text-xs text-muted">Recommended. The rule suggests, you press Approve.</p>
              </div>
              <Switch checked={d.requireApproval} label="Ask me before acting" disabled={!p.isAdmin && !d.requireApproval} onChange={(v) => set("requireApproval", v)} />
            </div>
            {!d.requireApproval && (
              <div className="space-y-2 rounded-lg bg-warning/10 p-3">
                <p className="flex items-start gap-2 text-warning"><AlertTriangle size={16} className="mt-0.5 shrink-0" />This rule will change your live campaigns on its own, without asking.</p>
                {!p.isAdmin ? <p className="text-danger">Only an Admin can do this.</p> : (
                  <Field label='Type "NO APPROVAL" to confirm'><Input value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
                )}
              </div>
            )}
            {d.requireApproval && !p.isAdmin && <p className="text-xs text-muted">Only Admins can switch this off.</p>}
          </div>
        </section>

        <div className="flex gap-2">
          <Button disabled={busy} onClick={submit}>{busy ? "Saving…" : "Save rule"}</Button>
          <Button variant="ghost" onClick={p.onCancel}>Cancel</Button>
        </div>
      </Card>
    </div>
  );
}
