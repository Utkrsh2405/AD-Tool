"use client";
import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { Download, Info, Lock } from "lucide-react";
import { Button, buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { CUSTOM_TEXT_MAX, TEMPLATES, templateById, textFor, type Estimate, type Ledger, type Position, type ProductFacts, type TemplateId } from "@/lib/overlays/core";
import { estimateOverlayAction, generateOverlayAction } from "@/server/overlays/actions";
import { OverlayPreview } from "./overlay-preview";

export interface RunView { id: string; at: string; label: string; count: number; credits: number }

const POSITIONS: { id: Position; label: string }[] = [
  { id: "TOP_LEFT", label: "Top left" }, { id: "TOP_RIGHT", label: "Top right" },
  { id: "BOTTOM_LEFT", label: "Bottom left" }, { id: "BOTTOM_RIGHT", label: "Bottom right" }, { id: "BOTTOM_BAR", label: "Bottom strip" },
];
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });

export function OverlayStudio({ products, ledger, runs, canRun }: { products: ProductFacts[]; ledger: Ledger; runs: RunView[]; canRun: boolean }) {
  const [template, setTemplate] = useState<TemplateId>("SALE_BADGE");
  const [customText, setCustomText] = useState("");
  const def = templateById(template)!;
  const [position, setPosition] = useState<Position>(def.position);
  const [pid, setPid] = useState(products[0]?.id ?? "");
  const [est, setEst] = useState<{ estimate: Estimate; noImage: number; notEligible: number } | null>(null);
  const [estErr, setEstErr] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const [balance, setBalance] = useState(ledger.balance);
  const [fresh, setFresh] = useState<RunView[]>([]);

  const product = products.find((p) => p.id === pid) ?? null;
  const previewText = useMemo(() => (product ? textFor({ template, customText }, product) : null), [product, template, customText]);

  function pick(t: TemplateId) { setTemplate(t); setPosition(templateById(t)!.position); }

  useEffect(() => {
    let live = true;
    setEstErr(null);
    const h = setTimeout(async () => {
      const r = await estimateOverlayAction({ template, customText, position, tone: def.tone }).catch(() => null);
      if (!live) return;
      if (!r) { setEstErr("Could not work out the cost. Try again."); setEst(null); }
      else if (!r.ok) { setEstErr(r.error); setEst(null); }
      else setEst({ estimate: r.estimate, noImage: r.skippedNoImage, notEligible: r.skippedNotEligible });
    }, 350);
    return () => { live = false; clearTimeout(h); };
  }, [template, customText, position, def.tone, balance]);

  const canGenerate = canRun && !!est && est.estimate.affordable && !busy;
  function generate() {
    start(async () => {
      const r = await generateOverlayAction({ template, customText, position, tone: def.tone });
      if (!r.ok) { toast.error(r.error); return; }
      setBalance(r.balance);
      setFresh((f) => [{ id: r.runId, at: new Date().toISOString(), label: def.label, count: r.count, credits: r.credits }, ...f]);
      toast.success(`Saved a plan for ${r.count} products. ${r.credits} credits used.`);
    });
  }

  const allRuns = [...fresh, ...runs.filter((r) => !fresh.some((f) => f.id === r.id))];

  return (
    <div className="space-y-6">
      <div role="note" className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
        <p><strong>Coming soon: image rendering and sending to your ads.</strong> Today you can design the overlay, see a preview, and download a plan (a CSV listing each product image and its overlay). No new images are created yet.</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Card>
          <h2 className="text-base font-semibold">1. Pick an overlay</h2>
          <div role="radiogroup" aria-label="Overlay template" className="mt-3 grid gap-2 sm:grid-cols-2">
            {TEMPLATES.map((t) => (
              <button key={t.id} type="button" role="radio" aria-checked={template === t.id} onClick={() => pick(t.id)}
                className={cn("rounded-lg border p-3 text-left text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring", template === t.id ? "border-accent bg-accent/10" : "border-border hover:bg-surface2")}>
                <span className="font-medium">{t.label}</span>
                <span className="mt-0.5 block text-xs text-muted">{t.blurb}</span>
              </button>
            ))}
          </div>
          {template === "CUSTOM" && (
            <div className="mt-4">
              <label htmlFor="ov-text" className="text-sm font-medium">Your text</label>
              <input id="ov-text" value={customText} maxLength={CUSTOM_TEXT_MAX} onChange={(e) => setCustomText(e.target.value)} placeholder="Diwali offer"
                className="mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" />
              <p className="mt-1 text-xs text-muted">{customText.length}/{CUSTOM_TEXT_MAX} characters</p>
            </div>
          )}
          <div className="mt-4">
            <label htmlFor="ov-pos" className="text-sm font-medium">Where on the image</label>
            <select id="ov-pos" value={position} onChange={(e) => setPosition(e.target.value as Position)}
              className="mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring sm:w-60">
              {POSITIONS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </div>

          <h2 className="mt-6 text-base font-semibold">2. Preview on your product</h2>
          {products.length === 0 ? (
            <EmptyState className="mt-3" title="No products yet" description="Connect your store to see your own product images here." actions={<Link href="/settings/connections?connect=shopify" className={buttonClass("secondary")}>Connect your store</Link>} />
          ) : (
            <div className="mt-3 grid gap-4 sm:grid-cols-[1fr_16rem]">
              <div>
                <label htmlFor="ov-prod" className="text-sm font-medium">Product</label>
                <select id="ov-prod" value={pid} onChange={(e) => setPid(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                  {products.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                </select>
                {!previewText && <p className="mt-2 text-xs text-muted">This product does not qualify for this overlay, so nothing is shown on it.</p>}
              </div>
              <OverlayPreview imageUrl={product?.imageUrl ?? null} alt={product ? `Preview of ${product.title}` : "Product preview"} text={previewText} position={position} tone={def.tone} />
            </div>
          )}
        </Card>

        <div className="space-y-4">
          <Card>
            <h2 className="text-base font-semibold">3. Make the plan</h2>
            <p className="mt-1 text-sm text-muted">Credits left: <strong className="text-fg">{balance}</strong>. Each product image uses 1 credit. Every new workspace starts with 100 free credits.</p>
            <div className="mt-3 text-sm" aria-live="polite">
              {estErr ? <p className="text-danger">{estErr}</p> : !est ? <p className="text-muted">Working out the cost...</p> : (
                <>
                  <p>{est.estimate.eligible} products qualify. This run would use <strong>{est.estimate.eligible > 0 ? Math.min(est.estimate.eligible, 300) : 0} credits</strong>.</p>
                  {est.noImage + est.notEligible > 0 && <p className="mt-1 text-xs text-muted">Skipped: {est.notEligible} do not qualify, {est.noImage} have no image.</p>}
                  {est.estimate.capped && <p className="mt-1 text-xs text-muted">A single run covers up to 300 products.</p>}
                  {est.estimate.eligible > 0 && !est.estimate.affordable && <p className="mt-1 text-danger">Not enough credits for this run. You have {est.estimate.balance}.</p>}
                </>
              )}
            </div>
            <Button className="mt-3 w-full" onClick={generate} disabled={!canGenerate} aria-busy={busy}>{busy ? "Saving..." : "Generate plan"}</Button>
            {!canRun && <p className="mt-2 text-xs text-muted">You need Marketer access to run this.</p>}
          </Card>
          <Card>
            <h2 className="flex items-center gap-2 text-base font-semibold"><Lock className="h-4 w-4 text-muted" aria-hidden /> Coming soon</h2>
            <ul className="mt-2 space-y-1 text-sm text-muted">
              <li>Rendering the finished images</li>
              <li>Sending them to Meta and Google ads</li>
              <li>AI image creator</li>
            </ul>
          </Card>
        </div>
      </div>

      <Card>
        <h2 className="text-base font-semibold">Runs and credit use</h2>
        {allRuns.length === 0 ? <p className="mt-2 text-sm text-muted">No runs yet. Your first plan will show up here with a download link.</p> : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[30rem] text-sm">
              <caption className="sr-only">Overlay runs</caption>
              <thead className="text-left text-xs text-muted"><tr><th className="py-1 pr-3 font-medium">When</th><th className="pr-3 font-medium">Overlay</th><th className="pr-3 font-medium">Products</th><th className="pr-3 font-medium">Credits</th><th className="font-medium"><span className="sr-only">Download</span></th></tr></thead>
              <tbody>
                {allRuns.map((r) => (
                  <tr key={r.id} className="border-t border-border">
                    <td className="py-2 pr-3">{when(r.at)}</td><td className="pr-3">{r.label}</td><td className="pr-3">{r.count}</td><td className="pr-3">{r.credits}</td>
                    <td><a href={`/catalog-manager/automation/manifest/${r.id}`} className={buttonClass("ghost", "px-2 py-1")} aria-label={`Download plan CSV for ${r.label} run`}><Download className="h-4 w-4" aria-hidden /> CSV</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <h3 className="mt-5 text-sm font-semibold">Credit ledger</h3>
        <ul className="mt-2 space-y-1 text-sm">
          {ledger.entries.slice(0, 12).map((e) => (
            <li key={e.id} className="flex justify-between gap-3 border-t border-border pt-1 first:border-0 first:pt-0">
              <span className="text-muted">{e.note}</span>
              <span className={e.kind === "GRANT" ? "text-success" : ""}>{e.kind === "GRANT" ? "+" : "-"}{e.credits}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
