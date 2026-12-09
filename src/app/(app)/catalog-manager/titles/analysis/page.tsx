import Link from "next/link";
import { requireOrgContext } from "@/server/session";
import { db } from "@/server/db";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { buttonClass } from "@/components/ui/button";
import { formatInr, formatNumberIndian } from "@/lib/format";
import { productIdsForGroup } from "@/server/catalog-manager/titles/groups";
import { loadAnalysis, type PerfAgg } from "@/server/catalog-manager/titles/review-data";

export const dynamic = "force-dynamic";
export const metadata = { title: "Title analysis | Catalog Manager" };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const pct = (n: number | null) => (n == null ? "No data" : `${(n * 100).toFixed(2)}%`);

function Perf({ label, a }: { label: string; a: PerfAgg }) {
  return (
    <Card>
      <h3 className="text-sm font-semibold">{label}</h3>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
        <dt className="text-muted">Products with data</dt><dd className="tabular-nums">{formatNumberIndian(a.products)}</dd>
        <dt className="text-muted">Spend</dt><dd className="tabular-nums">{formatInr(a.spend)}</dd>
        <dt className="text-muted">Click rate</dt><dd className="tabular-nums">{pct(a.ctr)}</dd>
        <dt className="text-muted">Return on ad spend</dt><dd className="tabular-nums">{a.roas == null ? "No data" : `${a.roas.toFixed(2)}x`}</dd>
      </dl>
    </Card>
  );
}

export default async function TitleAnalysisPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const ctx = await requireOrgContext();
  const groupId = first(sp.group) ?? null;
  const group = groupId ? await db.feedAssetGroup.findFirst({ where: { id: groupId, orgId: ctx.orgId }, select: { name: true } }) : null;
  const scope = groupId ? await productIdsForGroup(ctx.orgId, groupId) : null;
  const data = await loadAnalysis(ctx.orgId, scope ? scope.ids : null);
  const back = <Link href="/catalog-manager/titles" className={buttonClass("secondary")}>Back to AI Titles</Link>;
  const title = group ? `Title analysis: ${group.name}` : "Title analysis";

  if (data.applied === 0) {
    return (
      <div>
        <PageHeader title={title} actions={back} />
        <EmptyState title="No AI titles applied yet" description="Once you approve and apply titles, you will see how they compare here." />
      </div>
    );
  }
  const cov = [["Brand", "brand"], ["Product type", "type"], ["Size or colour", "variant"]] as const;
  return (
    <div className="space-y-6">
      <PageHeader title={title} description={`${formatNumberIndian(data.applied)} ${data.applied === 1 ? "product has" : "products have"} an applied AI title.`} actions={back} />
      <Card>
        <h2 className="text-base font-semibold">Before and after</h2>
        <p className="mt-2 text-sm">Average title length: <strong>{data.avgLenBefore}</strong> characters before, <strong>{data.avgLenAfter}</strong> after.</p>
        <table className="mt-3 w-full max-w-md text-left text-sm">
          <caption className="sr-only">Share of titles that include each attribute</caption>
          <thead className="text-xs text-muted"><tr><th scope="col" className="py-1 font-medium">Titles that include</th><th scope="col" className="py-1 font-medium">Before</th><th scope="col" className="py-1 font-medium">After</th></tr></thead>
          <tbody>{cov.map(([l, k]) => <tr key={k} className="border-t border-border"><th scope="row" className="py-1.5 font-normal">{l}</th><td className="tabular-nums">{data.coverageBefore[k]}%</td><td className="tabular-nums">{data.coverageAfter[k]}%</td></tr>)}</tbody>
        </table>
      </Card>
      <section aria-labelledby="perf-h" className="space-y-3">
        <h2 id="perf-h" className="text-base font-semibold">Ad performance, last {data.perf?.days ?? 30} days</h2>
        {data.perf ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Perf label="Products with an AI title" a={data.perf.applied} />
              <Perf label="Other products" a={data.perf.others} />
            </div>
            <p role="note" className="text-xs text-muted">This is a comparison of two groups, not proof. Products with new titles may differ in other ways (price, season, budget), so do not read the gap as the effect of the title.</p>
          </>
        ) : (
          <EmptyState title="No product ad data yet" description="Performance by product appears here once your ad accounts have synced product-level results." />
        )}
      </section>
    </div>
  );
}
