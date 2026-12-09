"use client";
import type { UtmTemplateSpec } from "@/lib/campaigns/types";
import { appendUtm, DEFAULT_UTM, metaUrlTags, resolveUtm } from "@/lib/campaigns/utm";
import { Input } from "@/components/ui/input";
import { Field } from "./fields";
import { usePatch, useWizard } from "./wizard-context";

const TOKENS = ["{platform}", "{campaign_name}", "{adset_name}", "{ad_name}", "{date}"];

export function StepUtm() {
  const { state } = useWizard();
  const patch = usePatch();
  const { spec } = state;
  const u = spec.utm;
  const set = (p: Partial<UtmTemplateSpec>) => patch((s) => ({ ...s, utm: { ...s.utm, ...p } }));
  const base = spec.meta?.creatives[0]?.landingUrl || spec.google?.pmax?.finalUrl || spec.google?.search?.finalUrl || "https://yourstore.in/products/example";
  const name = spec.name || "My campaign";
  const date = new Date().toISOString().slice(0, 10);

  const example = (platform: "meta" | "google") => {
    const r = resolveUtm(u, { platform, campaignName: name, adsetName: "Broad India", adName: "Video 1", date });
    return { url: appendUtm(base, r), tags: platform === "meta" ? metaUrlTags(r) : null };
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-base font-semibold">Tracking links (UTMs)</h2>
        <p className="text-sm text-muted">These tags are added to your links automatically so Shopify and Google Analytics can tell which ad brought each order.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Source" hint="Where the click came from"><Input value={u.source} onChange={(e) => set({ source: e.target.value })} /></Field>
        <Field label="Medium" hint="Type of traffic, usually paid"><Input value={u.medium} onChange={(e) => set({ medium: e.target.value })} /></Field>
        <Field label="Campaign"><Input value={u.campaign} onChange={(e) => set({ campaign: e.target.value })} /></Field>
        <Field label="Content" hint="Tells ads apart inside a campaign"><Input value={u.content} onChange={(e) => set({ content: e.target.value })} /></Field>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <span>You can use:</span>
        {TOKENS.map((t) => <code key={t} className="rounded bg-border/50 px-1.5 py-0.5">{t}</code>)}
        <button type="button" className="ml-auto text-accent hover:underline" onClick={() => patch((s) => ({ ...s, utm: { ...DEFAULT_UTM } }))}>Reset to default</button>
      </div>
      <div className="space-y-3 rounded-xl border border-border p-3">
        <p className="text-sm font-medium">What your links will look like</p>
        {([["meta", "Meta"], ["google", "Google"]] as const).filter(([p]) => spec[p]).map(([p, label]) => {
          const ex = example(p);
          return (
            <div key={p} className="space-y-1 text-xs">
              <p className="font-medium">{label}</p>
              <p className="break-all rounded bg-border/30 p-2 font-mono">{ex.url}</p>
              {ex.tags && <p className="break-all text-muted">Meta fills in the names itself: <span className="font-mono">{ex.tags}</span></p>}
            </div>
          );
        })}
        {!spec.meta && !spec.google && <p className="text-xs text-muted">Choose a platform to see examples.</p>}
      </div>
    </div>
  );
}
