"use client";
import { useState } from "react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { useRun } from "@/components/settings/use-run";
import { STAGE_LABEL, type FunnelMatch, type FunnelPreview, type Stage } from "@/lib/campaign-manager/funnel";
import {
  applyFunnelAction, deleteFunnelRuleAction, moveFunnelRuleAction, previewFunnelAction,
  saveFunnelRuleAction, setCampaignStageAction, toggleFunnelRuleAction,
} from "@/server/campaign-manager/funnel/actions";

export interface FunnelRuleRow { id: string; name: string; isEnabled: boolean; stage: Stage; match: FunnelMatch }
export interface FunnelCampaignRow { id: string; name: string; stage: Stage; manual: boolean }

function describe(m: FunnelMatch): string {
  const p: string[] = [];
  if (m.nameContains) p.push(`name contains "${m.nameContains}"`);
  if (m.objective) p.push(`objective is ${m.objective}`);
  if (m.category) p.push(`type is ${m.category.toLowerCase()}`);
  if (m.tag) p.push(`tagged "${m.tag}"`);
  return p.join(" and ") || "no conditions";
}

export function FunnelRules({ rules, campaigns, canAdmin, canMark }: { rules: FunnelRuleRow[]; campaigns: FunnelCampaignRow[]; canAdmin: boolean; canMark: boolean }) {
  const { pending, run } = useRun();
  const [form, setForm] = useState({ name: "", stage: "TOP", nameContains: "", objective: "", category: "", tag: "" });
  const [preview, setPreview] = useState<FunnelPreview | null>(null);
  const [del, setDel] = useState<FunnelRuleRow | null>(null);
  const [confirmApply, setConfirmApply] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Sort campaigns into the buying journey: Top (people who have not heard of you), Middle (comparing options), Bottom (ready to buy).
        Rules run from the top of the list. The first rule that fits a campaign wins. This only labels campaigns in AdPilot.
      </p>

      {rules.length === 0 ? (
        <p className="rounded-md border border-dashed border-border p-4 text-sm text-muted">No rules yet. Add one below, for example: name contains &quot;retarget&quot; goes to Bottom.</p>
      ) : (
        <ol className="space-y-1.5" aria-label="Funnel rules in priority order">
          {rules.map((r, i) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm">
              <div className="min-w-0">
                <p className="font-medium">{i + 1}. {r.name} <Badge>{STAGE_LABEL[r.stage]}</Badge>{!r.isEnabled && <Badge tone="warning" className="ml-1">Off</Badge>}</p>
                <p className="text-xs text-muted">When {describe(r.match)}</p>
              </div>
              {canAdmin && (
                <div className="flex items-center gap-1">
                  <Switch checked={r.isEnabled} label={`Turn ${r.name} ${r.isEnabled ? "off" : "on"}`} onChange={(v) => run(() => toggleFunnelRuleAction(r.id, v))} />
                  <Button variant="ghost" aria-label={`Move ${r.name} up`} disabled={pending || i === 0} onClick={() => run(() => moveFunnelRuleAction(r.id, "up"))}><ArrowUp className="h-4 w-4" /></Button>
                  <Button variant="ghost" aria-label={`Move ${r.name} down`} disabled={pending || i === rules.length - 1} onClick={() => run(() => moveFunnelRuleAction(r.id, "down"))}><ArrowDown className="h-4 w-4" /></Button>
                  <Button variant="ghost" aria-label={`Delete rule ${r.name}`} onClick={() => setDel(r)}><Trash2 className="h-4 w-4" /></Button>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}

      {canAdmin && (
        <Card className="space-y-3 p-4">
          <p className="text-sm font-medium">Add a rule</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="flex flex-col gap-1 text-sm">Rule name<Input value={form.name} maxLength={60} onChange={set("name")} placeholder="Retargeting is bottom" /></label>
            <label className="flex flex-col gap-1 text-sm">Put in stage
              <Select value={form.stage} onChange={set("stage")}>
                <option value="TOP">{STAGE_LABEL.TOP}</option><option value="MID">{STAGE_LABEL.MID}</option><option value="BOTTOM">{STAGE_LABEL.BOTTOM}</option>
              </Select>
            </label>
            <label className="flex flex-col gap-1 text-sm">Name contains<Input value={form.nameContains} maxLength={80} onChange={set("nameContains")} placeholder="retarget" /></label>
            <label className="flex flex-col gap-1 text-sm">Objective is<Input value={form.objective} maxLength={60} onChange={set("objective")} placeholder="OUTCOME_SALES" /></label>
            <label className="flex flex-col gap-1 text-sm">Campaign type is
              <Select value={form.category} onChange={set("category")}>
                <option value="">Any</option><option value="PERFORMANCE">Performance</option><option value="BRANDING">Branding</option><option value="RETENTION">Retention</option>
              </Select>
            </label>
            <label className="flex flex-col gap-1 text-sm">Has tag<Input value={form.tag} maxLength={40} onChange={set("tag")} placeholder="Tag name" /></label>
          </div>
          <Button disabled={pending || !form.name.trim()} onClick={() => run(() => saveFunnelRuleAction(null, form), () => setForm({ name: "", stage: "TOP", nameContains: "", objective: "", category: "", tag: "" }))}>Add rule</Button>
        </Card>
      )}

      <Card className="space-y-3 p-4">
        <p className="text-sm font-medium">Check and apply</p>
        <p className="text-sm text-muted">Preview shows what would change. Nothing is saved until you apply. Campaigns you set by hand are never changed by rules.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={pending || !canMark || rules.length === 0} onClick={() => run(async () => { const r = await previewFunnelAction(); setPreview(r.ok ? r.preview : null); return r; })}>Preview changes</Button>
          {canAdmin && <Button disabled={pending || !preview || preview.willChange === 0} onClick={() => setConfirmApply(true)}>Apply to campaigns</Button>}
        </div>
        {preview && (
          <div className="rounded-md border border-border bg-surface2 p-3 text-sm" aria-live="polite">
            <p><strong>{preview.willChange}</strong> of {preview.total} campaigns would change. {preview.unmatched} match no rule, {preview.skippedManual} set by hand (kept).</p>
            <p className="text-muted">After applying: Top {preview.byStage.TOP}, Middle {preview.byStage.MID}, Bottom {preview.byStage.BOTTOM} (among matched).</p>
            {preview.changes.length > 0 && (
              <ul className="mt-2 max-h-40 list-disc space-y-0.5 overflow-auto pl-5 text-muted">
                {preview.changes.slice(0, 15).map((c) => <li key={c.id}>{c.name}: {STAGE_LABEL[c.from]} to {STAGE_LABEL[c.to]}</li>)}
                {preview.changes.length > 15 && <li>and {preview.changes.length - 15} more</li>}
              </ul>
            )}
          </div>
        )}
      </Card>

      {campaigns.length > 0 && (
        <details className="rounded-lg border border-border bg-card">
          <summary className="cursor-pointer px-3 py-2 text-sm font-medium">Set a stage by hand ({campaigns.filter((c) => c.manual).length} set by hand)</summary>
          <ul className="max-h-72 divide-y divide-border overflow-auto">
            {campaigns.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                <span className="min-w-0 truncate">{c.name}{c.manual && <Badge className="ml-2">Set by hand</Badge>}</span>
                <Select className="w-auto" disabled={pending || !canMark} aria-label={`Funnel stage for ${c.name}`} value={c.manual ? c.stage : c.stage === "UNSET" ? "UNSET" : `AUTO-${c.stage}`}
                  onChange={(e) => { const v = e.target.value; if (v === "TOP" || v === "MID" || v === "BOTTOM") run(() => setCampaignStageAction(c.id, v)); else if (v === "AUTO") run(() => setCampaignStageAction(c.id, "AUTO")); }}>
                  {!c.manual && <option value={c.stage === "UNSET" ? "UNSET" : `AUTO-${c.stage}`} disabled>{c.stage === "UNSET" ? "Not set" : `${STAGE_LABEL[c.stage]} (by rules)`}</option>}
                  <option value="TOP">{STAGE_LABEL.TOP}</option><option value="MID">{STAGE_LABEL.MID}</option><option value="BOTTOM">{STAGE_LABEL.BOTTOM}</option>
                  {c.manual && <option value="AUTO">Hand back to rules</option>}
                </Select>
              </li>
            ))}
          </ul>
        </details>
      )}

      <ConfirmDialog open={!!del} onClose={() => setDel(null)} danger confirmLabel="Delete rule" busy={pending} title={`Delete "${del?.name ?? ""}"?`}
        description="Campaigns keep their current stage." onConfirm={() => { const id = del?.id; setDel(null); if (id) run(() => deleteFunnelRuleAction(id)); }} />
      <ConfirmDialog open={confirmApply} onClose={() => setConfirmApply(false)} busy={pending} confirmLabel={`Update ${preview?.willChange ?? 0} campaigns`} title="Apply funnel rules?"
        description="This changes the funnel label on these campaigns inside AdPilot. Nothing is changed on Meta or Google. Campaigns you set by hand are kept."
        onConfirm={() => { setConfirmApply(false); run(() => applyFunnelAction(), () => setPreview(null)); }} />
    </div>
  );
}
