"use client";
import { useState } from "react";
import { Download, Plus, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { useRun } from "@/components/settings/use-run";
import { toast } from "@/components/ui/toast";
import {
  LIMITS, MAX_VARIANTS, TEST_DAYS_MAX, TEST_DAYS_MIN, rotationCsv, rotationShares, validateSet,
  type AdPlatform, type Frequency, type RotationDef, type Strategy, type Variant,
} from "@/lib/ad-text/core";
import { deleteRotationAction, saveRotationAction, suggestAdTextAction } from "@/server/ad-text/actions";

interface Camp { platform: AdPlatform; externalId: string; name: string }
type Stored = RotationDef & { id: string; updatedAt: string };

export function AdTextStudio({ campaigns, rotations, canEdit }: { campaigns: Camp[]; rotations: Stored[]; canEdit: boolean }) {
  const { pending, run } = useRun();
  const [sel, setSel] = useState("");
  const [variants, setVariants] = useState<Variant[]>([{ headline: "", body: "" }, { headline: "", body: "" }]);
  const [strategy, setStrategy] = useState<Strategy>("EVEN");
  const [frequency, setFrequency] = useState<Frequency>("WEEKLY");
  const [testDays, setTestDays] = useState(7);
  const [weights, setWeights] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [sampleNote, setSampleNote] = useState<string | null>(null);

  const camp = campaigns.find((c) => `${c.platform}:${c.externalId}` === sel);
  const platform: AdPlatform = camp?.platform ?? "META";
  const L = LIMITS[platform];
  const check = validateSet(platform, variants);
  const w = strategy === "WEIGHTED" ? variants.map((_, i) => weights[i] ?? 1) : [];
  const shares = rotationShares(strategy, variants.length, w);

  function load(id: string) {
    const r = rotations.find((x) => x.id === id || `${x.platform}:${x.campaignExtId}` === id);
    setSel(r ? `${r.platform}:${r.campaignExtId}` : id);
    if (r) { setVariants(r.variants); setStrategy(r.strategy); setFrequency(r.frequency); setTestDays(r.testDays); setWeights(r.weights); }
  }
  const setV = (i: number, p: Partial<Variant>) => setVariants((v) => v.map((x, j) => (j === i ? { ...x, ...p } : x)));

  async function suggest() {
    if (!camp) return;
    setBusy(true);
    const r = await suggestAdTextAction({ platform, campaignName: camp.name, count: 3 }).catch(() => null);
    setBusy(false);
    if (!r || !r.ok) { toast.error(r && !r.ok ? r.error : "Could not get suggestions."); return; }
    setVariants((v) => [...v.filter((x) => x.headline || x.body), ...r.variants].slice(0, MAX_VARIANTS));
    setSampleNote(r.isSample ? "These are sample suggestions, not written from your data. Edit them before use." : null);
  }

  function download() {
    if (!camp) return;
    const def: RotationDef = { platform, campaignExtId: camp.externalId, campaignName: camp.name, variants, strategy, frequency, testDays, weights: w };
    const blob = new Blob([rotationCsv(def)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "ad-text-plan.csv"; a.click();
    URL.revokeObjectURL(a.href);
  }

  if (!campaigns.length) {
    return <EmptyState title="No campaigns yet" description="Connect a Meta or Google account and sync your campaigns, then plan ad text here." actions={<a className="text-accent underline" href="/settings/connections">Connect an account</a>} />;
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
      <Card className="space-y-4 p-4">
        <label className="block text-sm font-medium" htmlFor="adtext-camp">Campaign
          <Select id="adtext-camp" className="mt-1 w-full" value={sel} onChange={(e) => load(e.target.value)}>
            <option value="">Choose a campaign</option>
            {campaigns.map((c) => <option key={`${c.platform}:${c.externalId}`} value={`${c.platform}:${c.externalId}`}>{c.name} ({c.platform === "META" ? "Meta" : "Google"})</option>)}
          </Select>
        </label>
        {camp && (
          <>
            {variants.map((v, i) => (
              <fieldset key={i} className="space-y-2 rounded-lg border border-border p-3">
                <legend className="px-1 text-sm font-medium">Version {i + 1} <Badge className="ml-1">{shares[i] ?? 0}% of the time</Badge></legend>
                <Input aria-label={`Version ${i + 1} ${L.headlineLabel.toLowerCase()}`} placeholder={L.headlineLabel} value={v.headline} onChange={(e) => setV(i, { headline: e.target.value })} disabled={!canEdit} />
                <p className="text-xs text-muted">{v.headline.length}/{L.headline} characters</p>
                <textarea aria-label={`Version ${i + 1} ${L.bodyLabel.toLowerCase()}`} placeholder={L.bodyLabel} value={v.body} onChange={(e) => setV(i, { body: e.target.value })} disabled={!canEdit} rows={3} className="w-full rounded-md border border-border bg-card px-3 py-2 text-sm" />
                <p className="text-xs text-muted">{v.body.length}/{L.body} characters</p>
                {check.perVariant[i]?.map((x, k) => <p key={k} className={x.level === "error" ? "text-xs text-danger" : "text-xs text-warning"}>{x.message}</p>)}
                {strategy === "WEIGHTED" && (
                  <label className="block text-xs">Weight
                    <Input type="number" min={0} className="mt-1 w-24" value={weights[i] ?? 1} onChange={(e) => setWeights((ws) => { const n = variants.map((_, j) => ws[j] ?? 1); n[i] = Math.max(0, Number(e.target.value) || 0); return n; })} />
                  </label>
                )}
                {canEdit && variants.length > 2 && <Button variant="ghost" onClick={() => setVariants((vs) => vs.filter((_, j) => j !== i))} aria-label={`Remove version ${i + 1}`}><Trash2 className="h-4 w-4" /> Remove</Button>}
              </fieldset>
            ))}
            {sampleNote && <p className="text-xs text-warning" role="status">{sampleNote}</p>}
            <div className="flex flex-wrap gap-2">
              {canEdit && variants.length < MAX_VARIANTS && <Button variant="secondary" onClick={() => setVariants((v) => [...v, { headline: "", body: "" }])}><Plus className="h-4 w-4" /> Add version</Button>}
              {canEdit && <Button variant="secondary" onClick={suggest} disabled={busy}><Sparkles className="h-4 w-4" /> {busy ? "Writing..." : "Suggest versions"}</Button>}
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="text-sm">How to rotate
                <Select className="mt-1 w-full" value={strategy} onChange={(e) => setStrategy(e.target.value as Strategy)} disabled={!canEdit}>
                  <option value="EVEN">Show all equally</option><option value="WEIGHTED">Show some more</option><option value="TEST_THEN_PICK">Test, then keep the best</option>
                </Select>
              </label>
              <label className="text-sm">Switch
                <Select className="mt-1 w-full" value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)} disabled={!canEdit}>
                  <option value="DAILY">Daily</option><option value="WEEKLY">Weekly</option><option value="FORTNIGHTLY">Every two weeks</option>
                </Select>
              </label>
              {strategy === "TEST_THEN_PICK" && (
                <label className="text-sm">Test days
                  <Input type="number" min={TEST_DAYS_MIN} max={TEST_DAYS_MAX} className="mt-1" value={testDays} onChange={(e) => setTestDays(Math.min(TEST_DAYS_MAX, Math.max(TEST_DAYS_MIN, Number(e.target.value) || TEST_DAYS_MIN)))} disabled={!canEdit} />
                </label>
              )}
            </div>
            {check.errors.length > 0 && <p className="text-sm text-danger" role="alert">{check.errors[0]}</p>}
            <div className="flex flex-wrap gap-2">
              {canEdit && <Button disabled={pending || !check.ok} onClick={() => run(async () => {
                const r = await saveRotationAction({ platform, campaignExtId: camp.externalId, variants, strategy, frequency, testDays, weights: w });
                return r.ok ? { ok: true, message: "Plan saved." } : { ok: false, message: r.error };
              })}>Save plan</Button>}
              <Button variant="secondary" onClick={download} disabled={!check.ok}><Download className="h-4 w-4" /> Download CSV</Button>
            </div>
            {!canEdit && <p className="text-xs text-muted">You have view-only access.</p>}
          </>
        )}
      </Card>
      <Card className="p-4">
        <h2 className="text-sm font-semibold">Saved plans</h2>
        {rotations.length === 0 ? <p className="mt-2 text-sm text-muted">No saved plans yet.</p> : (
          <ul className="mt-2 space-y-2">
            {rotations.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2 text-sm">
                <button type="button" className="truncate text-left text-accent underline" onClick={() => load(r.id)}>{r.campaignName}</button>
                {canEdit && <Button variant="ghost" aria-label={`Delete plan for ${r.campaignName}`} disabled={pending} onClick={() => { if (!window.confirm(`Delete the plan for ${r.campaignName}? This cannot be undone.`)) return; run(async () => { const x = await deleteRotationAction(r.id); return { ok: x.ok, message: x.ok ? "Plan deleted." : x.error ?? "" }; }); }}><Trash2 className="h-4 w-4" /></Button>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
