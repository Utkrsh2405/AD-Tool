import type { CreativeSpec } from "@/lib/campaigns/types";
import { AssetThumb } from "@/components/creatives/asset-thumb";
import type { AssetView } from "./state";

const ctaLabel = (c: string) => c.split("_").map((w) => w[0] + w.slice(1).toLowerCase()).join(" ");
const host = (u: string) => { try { return new URL(u).hostname; } catch { return "yourstore.in"; } };

export function MetaFeedMock({ c, asset, brand }: { c: CreativeSpec; asset?: AssetView; brand: string }) {
  return (
    <div className="w-full max-w-[320px] overflow-hidden rounded-xl border border-border bg-card text-xs">
      <div className="flex items-center gap-2 p-2.5"><span className="h-7 w-7 rounded-full bg-accent/20" /><div><p className="font-semibold">{brand}</p><p className="text-[10px] text-muted">Sponsored</p></div></div>
      <p className="whitespace-pre-line px-2.5 pb-2">{c.primaryText || "Your main text appears here."}</p>
      {asset && <AssetThumb kind={asset.kind} url={asset.url} name={asset.name} className="aspect-square w-full" />}
      <div className="flex items-center justify-between gap-2 bg-border/30 p-2.5">
        <div className="min-w-0"><p className="truncate text-[10px] uppercase text-muted">{host(c.landingUrl)}</p><p className="truncate font-semibold">{c.headline || "Your headline"}</p></div>
        <span className="shrink-0 rounded bg-border px-2 py-1 font-medium">{ctaLabel(c.cta)}</span>
      </div>
    </div>
  );
}

export function MetaStoryMock({ c, asset, brand }: { c: CreativeSpec; asset?: AssetView; brand: string }) {
  return (
    <div className="relative aspect-[9/16] w-full max-w-[200px] overflow-hidden rounded-2xl border border-border bg-black text-white">
      {asset && <AssetThumb kind={asset.kind} url={asset.url} name={asset.name} className="absolute inset-0 h-full w-full" />}
      <div className="absolute inset-x-0 top-0 bg-gradient-to-b from-black/60 to-transparent p-2 text-[10px]"><b>{brand}</b> · Sponsored</div>
      <div className="absolute inset-x-0 bottom-0 space-y-1.5 bg-gradient-to-t from-black/70 to-transparent p-2.5 text-[11px]">
        <p className="line-clamp-2 font-semibold">{c.headline || "Your headline"}</p>
        <span className="block rounded-full bg-card py-1 text-center font-medium text-fg">{ctaLabel(c.cta)}</span>
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 border-t border-dashed border-white/40" title="Buttons can cover this area" />
    </div>
  );
}

export function GoogleSearchMock({ url, headlines, descriptions }: { url: string; headlines: string[]; descriptions: string[] }) {
  const h = headlines.filter(Boolean).slice(0, 3);
  return (
    <div className="w-full max-w-[420px] rounded-xl border border-border bg-card p-3 text-xs">
      <p className="text-[11px]"><b>Sponsored</b> · {host(url)}</p>
      <p className="mt-0.5 text-sm font-medium text-accent">{h.length ? h.join(" | ") : "Headline 1 | Headline 2 | Headline 3"}</p>
      <p className="mt-0.5 text-muted">{descriptions.filter(Boolean).slice(0, 2).join(" ") || "Your descriptions appear here."}</p>
    </div>
  );
}

export function GoogleCardMock({ title, price, asset, business }: { title: string; price?: string; asset?: AssetView; business: string }) {
  return (
    <div className="w-full max-w-[200px] overflow-hidden rounded-xl border border-border bg-card text-xs">
      {asset ? <AssetThumb kind={asset.kind} url={asset.url} name={asset.name} className="aspect-square w-full" /> : <div className="aspect-square bg-border/40" />}
      <div className="space-y-0.5 p-2.5"><p className="line-clamp-2 font-medium">{title || "Product title from your feed"}</p>{price && <p className="font-semibold">{price}</p>}<p className="text-[10px] text-muted">Sponsored · {business || "Your store"}</p></div>
    </div>
  );
}
