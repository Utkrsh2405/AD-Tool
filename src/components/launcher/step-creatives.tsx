"use client";
import { useState } from "react";
import type { CreativeSpec } from "@/lib/campaigns/types";
import { AssetThumb } from "@/components/creatives/asset-thumb";
import { Input } from "@/components/ui/input";
import { AssetPicker } from "./asset-picker";
import { Counter, Field, Section, Select, Textarea } from "./fields";
import { emptyCreative, errorsUnder } from "./state";
import { usePatch, useWizard } from "./wizard-context";

const CTAS = [
  ["SHOP_NOW", "Shop now"], ["BUY_NOW", "Buy now"], ["ORDER_NOW", "Order now"], ["LEARN_MORE", "Learn more"],
  ["GET_OFFER", "Get offer"], ["SIGN_UP", "Sign up"],
] as const;
const COPY_KEYS = ["primaryText", "headline", "description", "cta", "landingUrl"] as const;

export function StepCreatives() {
  const { state, options } = useWizard();
  const patch = usePatch();
  const [same, setSame] = useState(true);
  const { meta, google } = state.spec;
  const list = meta?.creatives ?? [];

  const setCreatives = (fn: (c: CreativeSpec[]) => CreativeSpec[]) =>
    patch((s) => (s.meta ? { ...s, meta: { ...s.meta, creatives: fn(s.meta.creatives) } } : s));

  const toggleMeta = (id: string) =>
    setCreatives((cs) => {
      if (cs.some((c) => c.assetId === id)) return cs.filter((c) => c.assetId !== id);
      const first = cs[0];
      return [...cs, first && same ? { ...first, assetId: id, name: undefined } : emptyCreative(id)];
    });

  const edit = (i: number, p: Partial<CreativeSpec>) =>
    setCreatives((cs) => cs.map((c, j) => {
      if (j === i) return { ...c, ...p };
      // "Same copy for all": mirror shared text fields onto every other creative.
      if (same) { const shared = Object.fromEntries(Object.entries(p).filter(([k]) => (COPY_KEYS as readonly string[]).includes(k))); return { ...c, ...shared }; }
      return c;
    }));

  const togglePmaxImage = (id: string) =>
    patch((s) => {
      const pm = s.google?.pmax;
      if (!s.google || !pm) return s;
      const ids = pm.imageAssetIds.includes(id) ? pm.imageAssetIds.filter((x) => x !== id) : [...pm.imageAssetIds, id];
      return { ...s, google: { ...s.google, pmax: { ...pm, imageAssetIds: ids } } };
    });

  return (
    <div className="space-y-6">
      {meta && (
        <Section title="Meta ads">
          <p className="text-xs text-muted">Pick the images or videos to run. Each one becomes its own ad.</p>
          <AssetPicker selected={list.map((c) => c.assetId)} onToggle={toggleMeta} />
          {errorsUnder(state.errors, "meta.creatives").length > 0 && list.length === 0 && (
            <p role="alert" className="text-xs text-danger">{errorsUnder(state.errors, "meta.creatives")[0]?.message}</p>
          )}
          {list.length > 1 && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={same} onChange={(e) => setSame(e.target.checked)} />
              Use the same text for every ad
            </label>
          )}
          {list.map((c, i) => {
            const a = options.assets.find((x) => x.id === c.assetId);
            return (
              <div key={c.assetId} className="grid gap-3 rounded-xl border border-border p-3 sm:grid-cols-[96px_1fr]">
                {a && <AssetThumb kind={a.kind} url={a.url} name={a.name} className="aspect-square w-24 rounded-lg" />}
                <div className="space-y-3">
                  <Field label="Main text" path={`meta.creatives.${i}.primaryText`}>
                    <Textarea rows={3} value={c.primaryText} onChange={(e) => edit(i, { primaryText: e.target.value })} />
                    <span className="flex justify-end"><Counter value={c.primaryText} max={125} /></span>
                  </Field>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Headline" path={`meta.creatives.${i}.headline`}>
                      <Input value={c.headline} onChange={(e) => edit(i, { headline: e.target.value })} />
                      <span className="flex justify-end"><Counter value={c.headline} max={40} /></span>
                    </Field>
                    <Field label="Description (optional)" path={`meta.creatives.${i}.description`}>
                      <Input value={c.description ?? ""} onChange={(e) => edit(i, { description: e.target.value })} />
                    </Field>
                    <Field label="Button">
                      <Select value={c.cta} onChange={(e) => edit(i, { cta: e.target.value })}>
                        {CTAS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </Select>
                    </Field>
                    <Field label="Page people land on" path={`meta.creatives.${i}.landingUrl`}>
                      <Input type="url" placeholder="https://" value={c.landingUrl} onChange={(e) => edit(i, { landingUrl: e.target.value })} />
                    </Field>
                  </div>
                </div>
              </div>
            );
          })}
        </Section>
      )}
      {google?.kind === "PMAX" && google.pmax && (
        <Section title="Google Performance Max images">
          <p className="text-xs text-muted">Pick at least one landscape (1.91:1) and one square (1:1) image. Videos are not used here.</p>
          <AssetPicker imagesOnly selected={google.pmax.imageAssetIds} onToggle={togglePmaxImage} />
          {errorsUnder(state.errors, "google.pmax.imageAssetIds").length > 0 && (
            <p role="alert" className="text-xs text-danger">{errorsUnder(state.errors, "google.pmax.imageAssetIds")[0]?.message}</p>
          )}
        </Section>
      )}
      {!meta && !(google?.kind === "PMAX") && (
        <p className="text-sm text-muted">Nothing to add here. Your Google campaign uses text only. Continue to the next step.</p>
      )}
    </div>
  );
}
