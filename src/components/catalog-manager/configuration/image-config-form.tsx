"use client";
import { useState, useTransition } from "react";
import { Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { IMAGE_PRESETS, placeImage, type ImageConfig } from "@/lib/catalog-manager/overrides/image-config";
import { saveImageConfig } from "@/server/catalog-manager/configuration/actions";
import { cn } from "@/lib/utils";

const MODES = [
  { id: "fill", title: "Fill ad with image", body: "Shows the whole picture. Any spare space is filled with a plain background. Nothing is cut off." },
  { id: "zoom", title: "Zoom in to fill", body: "Enlarges the picture until the frame is full. Edges may be trimmed." },
] as const;

export function ImageConfigForm({ initial, sample, canEdit }: { initial: ImageConfig; sample: { url: string; title: string } | null; canEdit: boolean }) {
  const [cfg, setCfg] = useState<ImageConfig>(initial);
  const [saved, setSaved] = useState<ImageConfig>(initial);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const dirty = cfg.width !== saved.width || cfg.height !== saved.height || cfg.mode !== saved.mode;
  const valid = [cfg.width, cfg.height].every((n) => Number.isInteger(n) && n >= 100 && n <= 4000);
  const preset = IMAGE_PRESETS.find((p) => p.width === cfg.width && p.height === cfg.height)?.id ?? "custom";
  const trimmed = natural && cfg.mode === "zoom" ? placeImage(natural, { w: cfg.width, h: cfg.height }, "zoom").cropped : false;

  function save() {
    setErr(null);
    start(async () => {
      const r = await saveImageConfig(cfg);
      if (!r.ok) { setErr(r.error); return; }
      setSaved(r.config);
      setCfg(r.config);
      toast.success("Picture settings saved");
    });
  }

  const frameStyle = { aspectRatio: `${cfg.width} / ${cfg.height}`, maxHeight: "16rem" };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <section aria-label="Picture settings" className="space-y-5 rounded-xl border border-border bg-card p-5">
        <div>
          <h2 className="text-sm font-semibold">Picture size</h2>
          <div className="mt-2 grid grid-cols-2 gap-3">
            <label className="col-span-2 text-sm">
              <span className="mb-1 block text-xs text-muted">Shape</span>
              <select
                aria-label="Picture shape"
                value={preset}
                disabled={!canEdit}
                onChange={(e) => { const p = IMAGE_PRESETS.find((x) => x.id === e.target.value); if (p) setCfg({ ...cfg, width: p.width, height: p.height }); }}
                className="w-full rounded-lg border border-border bg-card px-3 py-2 pr-8 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-ring/25 disabled:opacity-60"
              >
                {IMAGE_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                <option value="custom">Custom size</option>
              </select>
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-xs text-muted">Width (px)</span>
              <Input type="number" inputMode="numeric" min={100} max={4000} value={cfg.width} disabled={!canEdit} onChange={(e) => setCfg({ ...cfg, width: Number(e.target.value) })} className="w-full" />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-xs text-muted">Height (px)</span>
              <Input type="number" inputMode="numeric" min={100} max={4000} value={cfg.height} disabled={!canEdit} onChange={(e) => setCfg({ ...cfg, height: Number(e.target.value) })} className="w-full" />
            </label>
          </div>
        </div>
        <fieldset>
          <legend className="text-sm font-semibold">When the picture does not fit</legend>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            {MODES.map((m) => (
              <label key={m.id} className={cn("flex cursor-pointer gap-3 rounded-lg border p-3 text-sm transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring", cfg.mode === m.id ? "border-accent bg-accent/5" : "border-border hover:bg-surface2", !canEdit && "cursor-not-allowed opacity-60")}>
                <input type="radio" name="mode" value={m.id} checked={cfg.mode === m.id} disabled={!canEdit} onChange={() => setCfg({ ...cfg, mode: m.id })} className="mt-0.5 accent-[hsl(var(--accent))]" />
                <span><span className="block font-medium">{m.title}</span><span className="mt-0.5 block text-muted">{m.body}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        <p className="flex gap-2 rounded-lg bg-surface2 p-3 text-sm text-muted">
          <Info aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
          <span>These settings are used when your products are sent to Meta and Google. Pictures in your Shopify store are not changed. Until resizing goes live for your account, the preview shows what to expect.</span>
        </p>
        {!valid && <p role="alert" className="text-sm text-danger">Width and height must each be a whole number from 100 to 4000.</p>}
        {err && <p role="alert" className="text-sm text-danger">{err}</p>}
        {canEdit ? (
          <div className="flex gap-2">
            <Button onClick={save} disabled={pending || !dirty || !valid}>{pending ? "Saving..." : "Save settings"}</Button>
            {dirty && <Button variant="ghost" onClick={() => setCfg(saved)} disabled={pending}>Undo changes</Button>}
          </div>
        ) : <p className="text-sm text-muted">Ask a marketer or admin on your team to change these settings.</p>}
      </section>

      <section aria-label="Preview" className="rounded-xl border border-border bg-card p-5">
        <h2 className="text-sm font-semibold">Preview with your own product</h2>
        {sample ? (
          <>
            <p className="mt-1 truncate text-sm text-muted" title={sample.title}>{sample.title}</p>
            <div className="mt-3 grid grid-cols-2 gap-4">
              <figure>
                <div className="flex items-center justify-center rounded-lg border border-border bg-surface2 p-2" style={{ minHeight: "8rem" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={sample.url} alt={`Original picture of ${sample.title}`} onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} className="max-h-60 w-auto max-w-full object-contain" />
                </div>
                <figcaption className="mt-1.5 text-center text-xs text-muted">Before{natural ? ` (${natural.w} x ${natural.h})` : ""}</figcaption>
              </figure>
              <figure>
                <div className="flex items-center justify-center rounded-lg border border-border bg-surface2 p-2">
                  <div className="w-full overflow-hidden rounded border border-border bg-bg" style={frameStyle}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={sample.url} alt={`Picture of ${sample.title} as it will appear, ${cfg.mode === "fill" ? "whole picture shown" : "zoomed in"}`} className={cn("h-full w-full", cfg.mode === "fill" ? "object-contain" : "object-cover")} />
                  </div>
                </div>
                <figcaption className="mt-1.5 text-center text-xs text-muted">After ({cfg.width} x {cfg.height})</figcaption>
              </figure>
            </div>
            <p className="mt-3 text-sm text-muted" aria-live="polite">
              {cfg.mode === "fill" ? "The whole picture is visible." : trimmed ? "Some of the edges are trimmed to fill the frame." : "This picture already fits, so nothing is trimmed."}
            </p>
          </>
        ) : (
          <p className="mt-3 rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted">
            No product picture to preview yet. Once your store products are synced, one of them will show here.
          </p>
        )}
      </section>
    </div>
  );
}
