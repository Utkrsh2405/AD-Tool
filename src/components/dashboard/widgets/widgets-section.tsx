import Link from "next/link";
import { AlertTriangle, Package } from "lucide-react";
import { loadOverview } from "@/components/dashboard/load";
import { EmptyState } from "@/components/ui/empty-state";
import { buttonClass } from "@/components/ui/button";
import { parseFilters } from "@/lib/metrics/registry";
import type { MetricValues, OverviewData } from "@/lib/metrics/types";
import { loadDashboardWidgets, loadSyncStatus, type WidgetData } from "@/server/analytics/dashboard-widgets";
import { SplitKpiCard, type SplitKpi } from "./split-kpi-card";
import { StopLossWidget } from "./stop-loss-widget";
import { StockWidget } from "./stock-widget";
import { QuadrantsWidget } from "./quadrants-widget";
import { ProductMiniTable } from "./product-tables";
import { SyncStatus } from "./sync-status";

const n = (v: MetricValues | undefined, k: string): number | null => {
  const x = v?.[k];
  return typeof x === "number" && Number.isFinite(x) ? x : null;
};
const sum = (a: number | null, b: number | null): number | null => (a === null && b === null ? null : (a ?? 0) + (b ?? 0));
const mul = (a: number | null, b: number | null): number | null => (a === null || b === null ? null : a * b);

export function buildSplitKpis(o: OverviewData, w: WidgetData | null): SplitKpi[] {
  const c = o.current, p = o.previous;
  const sp = (f: (v: MetricValues) => number | null) => o.series.map((s) => f(s.values));
  const out: SplitKpi[] = [];
  if (w) {
    out.push({
      key: "catalog_spend", label: "Catalog ad spend", format: "inr", higherIsBetter: false,
      description: "Spend on ads tied to individual products: catalog and dynamic ads on Meta, Shopping and Performance Max product ads on Google.",
      value: w.catalog.total, previous: w.catalog.previous, meta: w.catalog.meta, google: w.catalog.google, spark: w.catalog.spark,
      note: w.hasEstimated ? "Some Meta product spend is estimated (shared out across products)." : undefined,
    });
  }
  out.push(
    {
      key: "ad_spend", label: "Total ad spend", format: "inr", higherIsBetter: false, description: "All ad spend on Meta and Google in this period.",
      value: n(c, "ad_spend"), previous: n(p, "ad_spend"), meta: n(c, "meta_spend"), google: n(c, "google_spend"), spark: sp((v) => n(v, "ad_spend")),
    },
    {
      key: "mer", label: "Blended ROAS", format: "multiplier", higherIsBetter: true, description: "Store sales divided by total ad spend. Split shows each platform's own reported ROAS.",
      value: n(c, "mer"), previous: n(p, "mer"), meta: n(c, "meta_roas"), google: n(c, "google_roas"), metaLabel: "Meta reported", googleLabel: "Google reported", spark: sp((v) => n(v, "mer")),
    },
    {
      key: "purchases", label: "Total purchases", format: "number", higherIsBetter: true, description: "Purchases the ad platforms say came from your ads (Meta + Google).",
      value: sum(n(c, "meta_purchases"), n(c, "google_purchases")), previous: p ? sum(n(p, "meta_purchases"), n(p, "google_purchases")) : null,
      meta: n(c, "meta_purchases"), google: n(c, "google_purchases"), spark: sp((v) => sum(n(v, "meta_purchases"), n(v, "google_purchases"))),
    },
    {
      key: "net_sales", label: "Website revenue", format: "inr", higherIsBetter: true, description: "Net sales from your store. The split shows the sales each platform claims for itself, so it can overlap.",
      value: n(c, "net_sales"), previous: n(p, "net_sales"), meta: mul(n(c, "meta_roas"), n(c, "meta_spend")), google: mul(n(c, "google_roas"), n(c, "google_spend")),
      metaLabel: "Meta claims", googleLabel: "Google claims", spark: sp((v) => n(v, "net_sales")),
    },
  );
  return out;
}

function Failed({ what }: { what: string }) {
  return (
    <EmptyState icon={AlertTriangle} title={`We could not load ${what}`} description="This is on our side. Please refresh in a moment. Your data is safe." actions={<Link href="/overview" className={buttonClass("secondary")}>Try again</Link>} />
  );
}

interface Props { orgId: string; tz: string; qs: string; indian: boolean }

/** All Overview product widgets. Reads the same URL range (qs) as the rest of the page. */
export async function WidgetsSection({ orgId, tz, qs, indian }: Props) {
  const filters = parseFilters(Object.fromEntries(new URLSearchParams(qs)), tz);
  const range = { from: filters.from, to: filters.to };
  const [ov, wd] = await Promise.allSettled([loadOverview(orgId, tz, qs), loadDashboardWidgets(orgId, range)]);
  const o = ov.status === "fulfilled" ? ov.value : null;
  const w = wd.status === "fulfilled" ? wd.value : null;
  if (!o && !w) return <Failed what="your product numbers" />;
  const kpis = o ? buildSplitKpis(o, w) : [];
  const hasCompare = !!o?.previous;
  return (
    <div className="space-y-4">
      {kpis.length > 0 && (
        <section aria-label="Ad spend and sales by platform" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {kpis.map((k) => <SplitKpiCard key={k.key} item={k} indian={indian} hasCompare={hasCompare && (k.key !== "catalog_spend" || k.previous !== null)} />)}
        </section>
      )}
      {!w ? (
        <Failed what="your product widgets" />
      ) : !w.hasProductData && w.stock.total === 0 ? (
        <EmptyState icon={Package} title="No product data yet" description="Connect your store and ads, or look around with sample data, to see which products make and waste money." actions={<Link href="/settings/connections" className={buttonClass("primary")}>View connections</Link>} />
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <StopLossWidget data={w.stopLoss} indian={indian} hasSpend={w.hasProductData} />
            <StockWidget data={w.stock} indian={indian} />
          </div>
          <QuadrantsWidget data={w.quadrants} qs={qs} indian={indian} />
          <div className="grid gap-4 lg:grid-cols-3">
            <ProductMiniTable title="Hero products" blurb="Your best earners that beat the ROAS target." empty="No hero products in this period yet." table={w.hero} indian={indian} qs={qs} href={`/product-intelligence/analytics?minRoas=${w.quadrants.roasTarget}&sort=revenue&dir=desc&${qs}`} />
            <ProductMiniTable title="High growth potential" blurb="Small spend, strong returns. Worth more budget." empty="No products in this group right now." table={w.highGrowth} indian={indian} qs={qs} quadrant="HIGH_GROWTH_POTENTIAL" />
            <ProductMiniTable title="Zero revenue" blurb="Advertised but never bought in this period." empty={w.hasProductData ? "Every advertised product made at least one sale." : "No product ad spend in this period."} table={w.zero} indian={indian} qs={qs} stopLoss />
          </div>
        </>
      )}
    </div>
  );
}

/** Header slot: catalog sync popover. Renders nothing if the lookup fails. */
export async function SyncStatusSlot({ orgId }: { orgId: string }) {
  try {
    return <SyncStatus data={await loadSyncStatus(orgId)} />;
  } catch {
    return null;
  }
}

export function WidgetsSkeleton() {
  const box = "skeleton border border-border";
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading product widgets">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">{Array.from({ length: 5 }).map((_, i) => <div key={i} className={`${box} h-[148px]`} />)}</div>
      <div className="grid gap-4 lg:grid-cols-2"><div className={`${box} h-56`} /><div className={`${box} h-56`} /></div>
      <div className={`${box} h-80`} />
      <div className="grid gap-4 lg:grid-cols-3">{Array.from({ length: 3 }).map((_, i) => <div key={i} className={`${box} h-64`} />)}</div>
    </div>
  );
}
