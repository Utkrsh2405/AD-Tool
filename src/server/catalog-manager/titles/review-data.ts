import { db } from "@/server/db";
import { attributeCoverage, validateTitle } from "@/lib/catalog-manager/titles/constraints";

export interface ReviewRow {
  id: string;
  productId: string;
  original: string;
  suggested: string;
  status: string;
  isSample: boolean;
  problems: string[];
  createdAt: string;
}

export async function listReviewRows(orgId: string, limit = 300): Promise<{ rows: ReviewRow[]; counts: Record<string, number> }> {
  const [rows, grouped] = await Promise.all([
    db.generatedTitle.findMany({ where: { orgId }, orderBy: { createdAt: "desc" }, take: limit }),
    db.generatedTitle.groupBy({ by: ["status"], where: { orgId }, _count: true }),
  ]);
  const prods = await db.product.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.productId))] }, store: { orgId } },
    select: { id: true, title: true, productType: true, vendor: true, tags: true, variants: { select: { title: true }, take: 12 } },
  });
  const src = new Map(prods.map((p) => [p.id, { title: p.title, productType: p.productType, vendor: p.vendor, tags: p.tags, variantTitles: p.variants.map((v) => v.title ?? "").filter(Boolean) }]));
  const out = rows.map((r): ReviewRow => {
    const s = src.get(r.productId);
    const problems = r.status === "REJECTED" && s ? validateTitle(r.suggested, s, 150) : [];
    return { id: r.id, productId: r.productId, original: r.original, suggested: r.suggested, status: r.status, isSample: r.isSample, problems, createdAt: r.createdAt.toISOString() };
  });
  return { rows: out, counts: Object.fromEntries(grouped.map((g) => [g.status, g._count])) };
}

export interface AnalysisData {
  applied: number;
  avgLenBefore: number;
  avgLenAfter: number;
  coverageBefore: { brand: number; type: number; variant: number };
  coverageAfter: { brand: number; type: number; variant: number };
  perf: null | { days: number; applied: PerfAgg; others: PerfAgg };
}
export interface PerfAgg { products: number; spend: number; impressions: number; clicks: number; purchases: number; purchaseValue: number; ctr: number | null; roas: number | null }

const agg = (rows: { spend: unknown; impressions: number; clicks: number; purchases: number; purchaseValue: unknown }[], products: number): PerfAgg => {
  const spend = rows.reduce((n, r) => n + Number(r.spend), 0);
  const impressions = rows.reduce((n, r) => n + r.impressions, 0);
  const clicks = rows.reduce((n, r) => n + r.clicks, 0);
  const purchases = rows.reduce((n, r) => n + r.purchases, 0);
  const purchaseValue = rows.reduce((n, r) => n + Number(r.purchaseValue), 0);
  return { products, spend, impressions, clicks, purchases, purchaseValue, ctr: impressions ? clicks / impressions : null, roas: spend ? purchaseValue / spend : null };
};

export async function loadAnalysis(orgId: string, groupProductIds: string[] | null): Promise<AnalysisData> {
  const published = await db.generatedTitle.findMany({
    where: { orgId, status: "PUBLISHED", ...(groupProductIds ? { productId: { in: groupProductIds } } : {}) },
    orderBy: { createdAt: "desc" },
  });
  const latest = new Map<string, (typeof published)[number]>();
  for (const r of published) if (!latest.has(r.productId)) latest.set(r.productId, r);
  const ids = [...latest.keys()];
  const prods = await db.product.findMany({
    where: { id: { in: ids }, store: { orgId } },
    select: { id: true, title: true, productType: true, vendor: true, tags: true, variants: { select: { title: true }, take: 12 } },
  });
  const n = prods.length || 1;
  const cb = { brand: 0, type: 0, variant: 0 };
  const ca = { brand: 0, type: 0, variant: 0 };
  let lb = 0;
  let la = 0;
  for (const p of prods) {
    const s = { title: p.title, productType: p.productType, vendor: p.vendor, tags: p.tags, variantTitles: p.variants.map((v) => v.title ?? "").filter(Boolean) };
    const after = latest.get(p.id)!.suggested;
    const before = latest.get(p.id)!.original;
    lb += before.length;
    la += after.length;
    const b = attributeCoverage(before, s);
    const a = attributeCoverage(after, s);
    for (const k of ["brand", "type", "variant"] as const) {
      if (b[k]) cb[k]++;
      if (a[k]) ca[k]++;
    }
  }
  const pct = (o: typeof cb) => ({ brand: Math.round((o.brand / n) * 100), type: Math.round((o.type / n) * 100), variant: Math.round((o.variant / n) * 100) });

  let perf: AnalysisData["perf"] = null;
  if (ids.length) {
    const days = 30;
    const since = new Date(Date.now() - days * 86400_000);
    const insight = await db.productInsightDaily.findMany({
      where: { orgId, date: { gte: since }, productId: { not: null } },
      select: { productId: true, spend: true, impressions: true, clicks: true, purchases: true, purchaseValue: true },
    });
    if (insight.length) {
      const set = new Set(ids);
      const a = insight.filter((r) => r.productId && set.has(r.productId));
      const o = insight.filter((r) => r.productId && !set.has(r.productId) && (!groupProductIds || groupProductIds.includes(r.productId)));
      perf = { days, applied: agg(a, new Set(a.map((r) => r.productId)).size), others: agg(o, new Set(o.map((r) => r.productId)).size) };
    }
  }
  return { applied: prods.length, avgLenBefore: Math.round(lb / n), avgLenAfter: Math.round(la / n), coverageBefore: pct(cb), coverageAfter: pct(ca), perf };
}
