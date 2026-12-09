"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { saveTargetAction } from "@/server/settings/targets";
import type { AgentPrefs, Aggressiveness } from "@/server/agent/types";
import { cn } from "@/lib/utils";

export interface TargetsDto { month: string; spendBudget: string; revenueTarget: string; roasTarget: string }

const LEVELS: { id: Aggressiveness; label: string; help: string }[] = [
  { id: "careful", label: "Careful", help: "Only clear problems. Small budget changes (about 20%)." },
  { id: "balanced", label: "Balanced", help: "A sensible middle. Budget changes of about 30%." },
  { id: "bold", label: "Bold", help: "Acts early on weaker signals. Budget changes up to about 40%." },
];

const ALLOW: { key: keyof AgentPrefs["allow"]; label: string; help: string }[] = [
  { key: "budgetShifts", label: "Budget changes", help: "Lower budgets that miss your target, raise budgets that are doing well." },
  { key: "pauses", label: "Pausing campaigns", help: "Campaigns that spend and sell nothing." },
  { key: "creativeSwaps", label: "Creative refresh tips", help: "Ads people have seen too many times." },
  { key: "productExclusions", label: "Taking products out of ads", help: "Out-of-stock or non-selling products." },
];

export function ConfigureTargets({ initialPrefs, targets, canEditTargets, canEditPrefs, isAdmin, roasSource }: {
  initialPrefs: AgentPrefs; targets: TargetsDto; canEditTargets: boolean; canEditPrefs: boolean; isAdmin: boolean; roasSource: string;
}) {
  const [prefs, setPrefs] = useState(initialPrefs);
  const [t, setT] = useState(targets);
  const [savingT, setSavingT] = useState(false);
  const [savingP, setSavingP] = useState(false);
  const [roasText, setRoasText] = useState(initialPrefs.roasTarget == null ? "" : String(initialPrefs.roasTarget));
  const [minText, setMinText] = useState(String(initialPrefs.minSpendInr));

  async function saveTargets() {
    setSavingT(true);
    try {
      const r = await saveTargetAction({ month: t.month, platform: "TOTAL", spendBudget: t.spendBudget, revenueTarget: t.revenueTarget, roasTarget: t.roasTarget });
      if (r.ok) toast.success("Targets saved."); else toast.error(r.message || "Could not save targets.");
    } catch { toast.error("Could not save targets. Please try again."); } finally { setSavingT(false); }
  }

  async function savePrefs() {
    const roas = roasText.trim() === "" ? null : Number(roasText.replace(/[,\s]/g, ""));
    const min = Number(minText.replace(/[,\s₹]/g, ""));
    if (roas !== null && !(roas >= 0.1 && roas <= 100)) { toast.error("ROAS should be between 0.1 and 100."); return; }
    if (!Number.isFinite(min) || min < 0) { toast.error("Enter the minimum spend in rupees."); return; }
    setSavingP(true);
    try {
      const res = await fetch("/api/agent/prefs", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...prefs, roasTarget: roas, minSpendInr: min }) });
      const body = (await res.json().catch(() => ({}))) as { error?: string; prefs?: AgentPrefs };
      if (!res.ok) { toast.error(body.error ?? "Could not save."); return; }
      if (body.prefs) setPrefs(body.prefs);
      toast.success("Agent settings saved. They apply to your next report.");
    } catch { toast.error("Could not save. Please try again."); } finally { setSavingP(false); }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="space-y-4">
        <div>
          <h2 className="text-base font-semibold">Your targets this month</h2>
          <p className="mt-0.5 text-sm text-muted">The same numbers as Settings &gt; Targets. The agent compares your campaigns with your ROAS target.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="mb-1 block font-medium">Monthly ad spend (₹)</span>
            <Input inputMode="decimal" value={t.spendBudget} onChange={(e) => setT({ ...t, spendBudget: e.target.value })} disabled={!canEditTargets} placeholder="e.g. 500000" />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">ROAS target (x)</span>
            <Input inputMode="decimal" value={t.roasTarget} onChange={(e) => setT({ ...t, roasTarget: e.target.value })} disabled={!canEditTargets} placeholder="e.g. 3" />
            <span className="mt-1 block text-xs text-muted">ROAS = sales you get for every ₹1 of ads.</span>
          </label>
        </div>
        {canEditTargets
          ? <Button onClick={saveTargets} disabled={savingT}>{savingT ? "Saving..." : "Save targets"}</Button>
          : <p className="text-xs text-muted">Only an Admin can change targets.</p>}
      </Card>

      <Card className="space-y-4">
        <div>
          <h2 className="text-base font-semibold">How the agent should behave</h2>
          <p className="mt-0.5 text-sm text-muted">Currently using a ROAS target of {roasSource}.</p>
        </div>
        <fieldset disabled={!canEditPrefs} className="space-y-2">
          <legend className="mb-1 text-sm font-medium">How bold should it be?</legend>
          <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="How bold should the agent be">
            {LEVELS.map((l) => (
              <button
                key={l.id} type="button" role="radio" aria-checked={prefs.aggressiveness === l.id} onClick={() => setPrefs({ ...prefs, aggressiveness: l.id })}
                className={cn("rounded-lg border px-3 py-2 text-left text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60", prefs.aggressiveness === l.id ? "border-accent bg-accent/10" : "border-border hover:bg-surface2")}
              >
                <span className="block font-medium">{l.label}</span>
                <span className="block text-xs text-muted">{l.help}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <div className="space-y-2">
          <p className="text-sm font-medium">What may it suggest?</p>
          {ALLOW.map((a) => (
            <div key={a.key} className="flex items-center justify-between gap-3">
              <div className="min-w-0 text-sm"><span className="block">{a.label}</span><span className="block text-xs text-muted">{a.help}</span></div>
              <Switch checked={prefs.allow[a.key]} onChange={(v) => setPrefs({ ...prefs, allow: { ...prefs.allow, [a.key]: v } })} label={a.label} disabled={!canEditPrefs} />
            </div>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block text-sm">
            <span className="mb-1 block font-medium">Minimum spend to judge (₹)</span>
            <Input inputMode="decimal" value={minText} onChange={(e) => setMinText(e.target.value)} disabled={!canEditPrefs} />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">Days to look back</span>
            <Input type="number" min={3} max={14} value={prefs.windowDays} onChange={(e) => setPrefs({ ...prefs, windowDays: Math.min(14, Math.max(3, Math.round(Number(e.target.value) || 5))) })} disabled={!canEditPrefs} />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">Agent ROAS target (x)</span>
            <Input inputMode="decimal" value={roasText} onChange={(e) => setRoasText(e.target.value)} placeholder="Use my target" disabled={!canEditPrefs} />
          </label>
        </div>
        <p className="text-xs text-muted">Items that spent less than the minimum in the look-back window are left alone, so small numbers do not trigger advice.</p>
        <div className="flex items-start justify-between gap-3 rounded-lg bg-surface2 px-3 py-2">
          <div className="text-sm">
            <span className="block font-medium">Ask me before anything changes</span>
            <span className="block text-xs text-muted">Recommended. Every change waits in Rules for your approval. Only an Admin can turn this off.</span>
          </div>
          <Switch checked={prefs.requireApproval} onChange={(v) => setPrefs({ ...prefs, requireApproval: v })} label="Ask me before anything changes" disabled={!canEditPrefs || !isAdmin} />
        </div>
        {canEditPrefs
          ? <Button onClick={savePrefs} disabled={savingP}>{savingP ? "Saving..." : "Save agent settings"}</Button>
          : <p className="text-xs text-muted">You need Marketer access to change these settings.</p>}
      </Card>
    </div>
  );
}
