"use client";
import { useMemo, useState, useTransition, type ReactNode } from "react";
import { AlertTriangle, ArrowLeft, Plus, ShieldCheck, X } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { ENTITY_LABELS, OPERATORS, getMetric, getMetrics, type Condition, type Operator, type RuleEntityType } from "@/lib/rules/catalogues";
import { ENTITY_TEMPLATES, RUN_FREQUENCIES, type EntityRuleDraft } from "@/lib/rules/entity-templates";
import { describeEntityRule } from "@/lib/rules/entity-sentence";
import { saveRule } from "@/server/rules/api";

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

export function emptyEntityDraft(entityType: Exclude<RuleEntityType, "CAMPAIGN" | "ADSET">): EntityRuleDraft {
  const t = ENTITY_TEMPLATES[entityType as "PRODUCT" | "CREATIVE" | "AD"][0];
  return t ? structuredClone(t.draft) : {
    name: "", entityType, conditions: [], actionType: "PAUSE", requireApproval: true, cooldownHours: 24, notifyEmails: [], platform: null,
    exclusionCapPct: null, exemptions: [], settings: { runEveryHours: 24 },
  };
}

/** Rule form for PRODUCT / CREATIVE / AD rules. Conditions come from the metric catalogue for the entity type. */
export function EntityRuleBuilder(p: {
  entityType: Exclude<RuleEntityType, "CAMPAIGN" | "ADSET">;
  initial?: EntityRuleDraft;
  ruleId?: string;
  isAdmin: boolean;
  onDone: () => void;
  onCancel: () => void;
}) {
  const label = ENTITY_LABELS[p.entityType];
  const metrics = useMemo(() => getMetrics(p.entityType), [p.entityType]);
  const templates = ENTITY_TEMPLATES[p.entityType as "PRODUCT" | "CREATIVE" | "AD"];
  const [d, setD] = useState<EntityRuleDraft>(p.initial ?? emptyEntityDraft(p.entityType));
  const [confirm, setConfirm] = useState("");
  const [busy, start] = useTransition();
  const set = <K extends keyof EntityRuleDraft>(k: K, v: EntityRuleDraft[K]) => setD((x) => ({ ...x, [k]: v }));
  const setSettings = (v: Partial<EntityRuleDraft["settings"]>) => setD((x) => ({ ...x, settings: { ...x.settings, ...v } }));
  const setCond = (i: number, c: Partial<Condition>) => set("conditions", d.conditions.map((x, j) => (j === i ? { ...x, ...c } : x)));
  const isProduct = p.entityType === "PRODUCT";

  const changeMetric = (i: number, key: string) => {
    const m = getMetric(p.entityType, key);
    setCond(i, { metric: key, windowDays: m && m.windows.length ? (m.windows.includes(7) ? 7 : m.windows[0]) : undefined });
  };

  const actions: [string, string][] = isProduct
    ? [["PAUSE", "keep it out of ads"], ["ENABLE", "put it back into ads"], ["NOTIFY_ONLY", "just alert me"]]
    : [["PAUSE", "pause it"], ["NOTIFY_ONLY", "just alert me"]];

  const submit = () =>
    start(async () => {
      if (!d.name.trim()) { toast.error("Give your rule a name first."); return; }
      const r = await saveRule({ ...d, id: p.ruleId, confirmText: confirm });
      if (r.ok) p.onDone(); else toast.error(r.error);
    });

  const protect = d.settings.protectRevenue;
  return (
    <div className="space-y-4">
      <Button variant="ghost" onClick={p.onCancel}><ArrowLeft size={14} />Back to rules</Button>
      <Card className="space-y-6">
        <div>
          <h2 className="text-lg font-semibold">{p.ruleId ? "Edit rule" : "New rule"}</h2>
          <p className="text-sm text-muted">Fill in the sentence below. The summary updates as you go.</p>
        </div>

        {!p.ruleId && templates && (
          <Field label="Start from a ready-made rule">
            <Select aria-label="Template" value="" onChange={(e) => { const t = templates.find((x) => x.key === e.target.value); if (t) setD(structuredClone(t.draft)); }}>
              <option value="">Pick one (optional)</option>
              {templates.map((t) => <option key={t.key} value={t.key}>{t.title}</option>)}
            </Select>
          </Field>
        )}

        <Field label="Rule name"><Input value={d.name} maxLength={80} onChange={(e) => set("name", e.target.value)} /></Field>

        <section className="space-y-3" aria-label="Condition and action">
          <div className="rounded-xl border border-border bg-surface2 p-4 text-sm">
            <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">In plain English</p>
            <p aria-live="polite">{describeEntityRule(d)}</p>
          </div>

          <div className="space-y-2">
            <div className="text-sm font-semibold">1. When a {label.singular}</div>
            {d.conditions.map((c, i) => {
              const m = getMetric(p.entityType, c.metric);
              return (
                <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-2 text-sm">
                  {i > 0 && <span className="text-xs font-medium text-muted">AND</span>}
                  <Select aria-label="Metric" className={inline} value={c.metric} onChange={(e) => changeMetric(i, e.target.value)}>
                    {metrics.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
                  </Select>
                  {m && m.windows.length > 0 && (
                    <>
                      <span className="text-muted">over the last</span>
                      <Select aria-label="Days to look back" className={inline} value={c.windowDays ?? 7} onChange={(e) => setCond(i, { windowDays: Number(e.target.value) })}>
                        {m.windows.map((w) => <option key={w} value={w}>{w} day{w > 1 ? "s" : ""}</option>)}
                      </Select>
                    </>
                  )}
                  <Select aria-label="Comparison" className={inline} value={c.op} onChange={(e) => setCond(i, { op: e.target.value as Operator })}>
                    {OPERATORS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                  </Select>
                  <Input aria-label="Value" type="number" min={0} step="any" className="!w-28" value={c.value} onChange={(e) => setCond(i, { value: Number(e.target.value) })} />
                  {m && <span className="text-xs text-muted">{m.unit === "inr" ? "₹" : m.unit === "percent" ? "%" : m.unit === "ratio" && m.key === "roas" ? "x" : ""}</span>}
                  {d.conditions.length > 1 && (
                    <Button variant="ghost" className="ml-auto !px-2" aria-label="Remove condition" onClick={() => set("conditions", d.conditions.filter((_, j) => j !== i))}><X size={14} /></Button>
                  )}
                  {m && <p className="w-full text-xs text-muted">{m.help}</p>}
                </div>
              );
            })}
            {d.conditions.length < 5 && (
              <Button variant="ghost" onClick={() => set("conditions", [...d.conditions, { metric: metrics[0]!.key, op: "gt", value: 0, windowDays: metrics[0]!.windows.includes(7) ? 7 : undefined }])}>
                <Plus size={14} />Add another condition (all must be true)
              </Button>
            )}
          </div>

          <div className="space-y-2">
            <div className="text-sm font-semibold">2. Then</div>
            <Select aria-label="Action" className={inline} value={d.actionType} onChange={(e) => set("actionType", e.target.value as EntityRuleDraft["actionType"])}>
              {actions.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </Select>
          </div>
        </section>

        <section className="space-y-3" aria-labelledby="guard">
          <div className="flex items-center gap-2"><ShieldCheck size={16} className="text-success" /><h3 id="guard" className="text-sm font-semibold">Safety limits</h3></div>
          <p className="text-xs text-muted">These stop a rule from doing anything drastic. The defaults suit most brands.</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="How often to check" hint="Not more often than needed; once a day is enough for most rules.">
              <Select value={d.settings.runEveryHours ?? 24} onChange={(e) => setSettings({ runEveryHours: Number(e.target.value) })}>
                {RUN_FREQUENCIES.map((f) => <option key={f.hours} value={f.hours}>{f.label}</option>)}
              </Select>
            </Field>
            <Field label="Wait between actions (hours)" hint="Stops it from acting on the same item again and again.">
              <Input type="number" min={1} max={720} value={d.cooldownHours} onChange={(e) => set("cooldownHours", Math.max(1, Number(e.target.value) || 24))} />
            </Field>
            <Field label="Ignore small spenders (₹)" hint="Skips items that spent less than this, so tiny tests are left alone.">
              <Input type="number" min={0} value={d.settings.minSpend ?? 0} onChange={(e) => setSettings({ minSpend: Number(e.target.value) || 0 })} />
            </Field>
          </div>

          {isProduct && d.actionType === "PAUSE" && (
            <div className="space-y-3 rounded-xl border border-border p-4 text-sm">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Most of my catalogue to keep out of ads (%)" hint="A rule will never exclude more than this share of your products. Default 20%.">
                  <Input type="number" min={1} max={100} disabled={!p.isAdmin} value={d.exclusionCapPct ?? 20} onChange={(e) => set("exclusionCapPct", Math.min(100, Math.max(1, Number(e.target.value) || 20)))} />
                </Field>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-medium">Put products back automatically</div>
                    <p className="text-xs text-muted">When a product stops matching, it returns to ads.</p>
                  </div>
                  <Switch checked={!!d.settings.autoReinclude} label="Put products back automatically" onChange={(v) => setSettings({ autoReinclude: v })} />
                </div>
              </div>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-medium">Never exclude products that earn well</div>
                  <p className="text-xs text-muted">Skip any product whose revenue reaches the amount below.</p>
                </div>
                <Switch checked={!!protect} label="Protect products that earn well" onChange={(v) => setSettings({ protectRevenue: v ? { value: 5000, windowDays: 30 } : undefined })} />
              </div>
              {protect && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-muted">Revenue is at least ₹</span>
                  <Input aria-label="Protected revenue" type="number" min={1} className="!w-28" value={protect.value} onChange={(e) => setSettings({ protectRevenue: { ...protect, value: Math.max(1, Number(e.target.value) || 1) } })} />
                  <span className="text-muted">in the last</span>
                  <Select aria-label="Revenue window" className={inline} value={protect.windowDays} onChange={(e) => setSettings({ protectRevenue: { ...protect, windowDays: Number(e.target.value) } })}>
                    {[7, 14, 30].map((w) => <option key={w} value={w}>{w} days</option>)}
                  </Select>
                </div>
              )}
              <p className="text-xs text-muted">Products on your never-exclude list are always left alone.</p>
            </div>
          )}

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
                <p className="flex items-start gap-2 text-warning"><AlertTriangle size={16} className="mt-0.5 shrink-0" />This rule will change your live ads on its own, without asking.</p>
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
