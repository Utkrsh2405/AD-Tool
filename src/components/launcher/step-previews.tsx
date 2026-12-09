"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { GoogleCardMock, GoogleSearchMock, MetaFeedMock, MetaStoryMock } from "./preview-mocks";
import { officialPreviewAction } from "./actions";
import { Section } from "./fields";
import { useWizard } from "./wizard-context";

export function StepPreviews() {
  const { state, options } = useWizard();
  const { meta, google, name } = state.spec;
  const brand = google?.pmax?.businessName || name || "Your brand";
  const [busy, setBusy] = useState(false);
  const [official, setOfficial] = useState<{ format: string; src: string }[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const asset = (id: string) => options.assets.find((a) => a.id === id);
  const first = meta?.creatives[0];

  const loadOfficial = async () => {
    if (!meta || !first) return;
    setBusy(true); setErr(null);
    const r = await officialPreviewAction(first, meta.adAccountId);
    setBusy(false);
    setOfficial(r.previews);
    if (!r.ok) setErr(r.error ?? "Preview unavailable.");
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold">Preview your ads</h2>
        <p className="text-sm text-muted">Quick mock-ups using your real images and text. Final look can differ slightly on each platform.</p>
      </div>
      {meta && (
        <Section title="Meta">
          {meta.creatives.length === 0 && <p className="text-sm text-muted">Add a creative in step 3 to see it here.</p>}
          <div className="flex flex-wrap gap-4">
            {meta.creatives.slice(0, 3).map((c) => (
              <div key={c.assetId} className="flex flex-wrap gap-4">
                <MetaFeedMock c={c} asset={asset(c.assetId)} brand={brand} />
                <MetaStoryMock c={c} asset={asset(c.assetId)} brand={brand} />
              </div>
            ))}
          </div>
          {first && (
            <div className="space-y-2">
              <Button variant="secondary" onClick={() => void loadOfficial()} disabled={busy}>{busy ? "Asking Meta..." : "Show official Meta preview"}</Button>
              {err && <p role="alert" className="text-xs text-warning">{err}</p>}
              <div className="flex flex-wrap gap-3">
                {official.map((p) => (
                  <iframe key={p.format} src={p.src} title={`Meta preview ${p.format}`} sandbox="allow-scripts allow-same-origin" className="h-[480px] w-[340px] max-w-full rounded-lg border border-border" />
                ))}
              </div>
            </div>
          )}
        </Section>
      )}
      {google && (
        <Section title="Google">
          {google.kind === "SEARCH" && google.search && <GoogleSearchMock url={google.search.finalUrl} headlines={google.search.headlines} descriptions={google.search.descriptions} />}
          {google.kind === "PMAX" && google.pmax && (
            <div className="flex flex-wrap gap-4">
              <GoogleSearchMock url={google.pmax.finalUrl} headlines={google.pmax.headlines} descriptions={google.pmax.descriptions} />
              {google.pmax.imageAssetIds.slice(0, 2).map((id) => <GoogleCardMock key={id} title={google.pmax?.longHeadlines[0] ?? ""} asset={asset(id)} business={google.pmax?.businessName ?? ""} />)}
            </div>
          )}
          {google.kind === "SHOPPING" && <GoogleCardMock title="" business={brand} />}
          {google.kind === "SHOPPING" && <p className="text-xs text-muted">Shopping ads use titles, prices and images from your Merchant Center feed.</p>}
        </Section>
      )}
    </div>
  );
}
