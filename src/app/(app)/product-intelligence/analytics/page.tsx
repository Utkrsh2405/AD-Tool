import Link from "next/link";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { db } from "@/server/db";
import { parseDateRange } from "@/lib/data/date-range";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { parseAnalyticsParams, CANNED_VIEWS } from "@/server/product-intel/params";
import { dataReadiness, loadAnalytics } from "@/server/product-intel/query";
import { AnalyticsView, type SavedReportView } from "@/components/product-intel/analytics-view";
import { NoProductData } from "@/components/product-intel/empty-data";

export const dynamic = "force-dynamic";
type SP = Record<string, string | string[] | undefined>;

function toQuery(config: unknown): Record<string, string> {
  const c = (config ?? {}) as Record<string, unknown>;
  const f = (c.filters ?? {}) as Record<string, unknown>;
  const q: Record<string, string> = {};
  const put = (k: string, v: unknown) => { if (typeof v === "string" || typeof v === "number") q[k] = String(v); };
  put("view", c.viewId); put("by", c.analyzeBy); put("from", c.from); put("to", c.to);
  for (const k of ["q", "platform", "status", "stock", "quadrant", "minSpend", "maxSpend", "minRoas", "maxRoas", "sort", "dir"]) put(k, f[k]);
  return q;
}

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requireOrgContext();
  const sp = await searchParams;
  const range = parseDateRange({ get: (k) => (typeof sp[k] === "string" ? (sp[k] as string) : null) });
  const params = parseAnalyticsParams(sp);
  const ready = await dataReadiness(ctx.orgId);
  const view = CANNED_VIEWS.find((v) => v.id === params.view) ?? CANNED_VIEWS[0];

  const header = (
    <PageHeader
      title="Product analytics"
      description="See which products and categories make money from your ads, and which only burn spend."
      actions={<Link href="/product-intelligence/groups" className="text-sm text-accent hover:underline">Product groups</Link>}
    />
  );
  if (!ready.hasInsights) {
    return <div className="space-y-5">{header}<NoProductData products={ready.products} hasConnections={ready.hasConnections} /></div>;
  }

  const [result, savedRows] = await Promise.all([
    loadAnalytics(ctx.orgId, range, params),
    db.reportDefinition.findMany({ where: { orgId: ctx.orgId, kind: "PRODUCT_ANALYTICS" }, orderBy: { createdAt: "desc" }, take: 50, select: { id: true, name: true, config: true } }),
  ]);
  const saved: SavedReportView[] = savedRows.map((r) => ({ id: r.id, name: r.name, query: toQuery(r.config) }));

  return (
    <div className="space-y-5">
      {header}
      <p className="text-sm text-muted">{view.blurb}</p>
      <AnalyticsView
        rows={result.rows} totals={result.totals} rowCount={result.rowCount} page={result.page} pageSize={result.pageSize}
        params={params} from={range.from} to={range.to} mayDoubleCount={result.mayDoubleCount} hasEstimated={result.hasEstimated}
        saved={saved} canSave={hasRole(ctx.role, "MARKETER")} canDelete={hasRole(ctx.role, "MARKETER")}
      />
      <Card className="text-xs text-muted">Revenue and orders are the sales your ads are credited with. Dates are in IST.</Card>
    </div>
  );
}
