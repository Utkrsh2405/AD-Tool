import { requireOrgContext } from "@/server/session";
import { db } from "@/server/db";
import { hasRole } from "@/server/rbac";
import { ExclusionRules } from "@/components/settings/exclusion-rules";
import { CategoryRules } from "@/components/settings/category-rules";
import { CampaignTable } from "@/components/settings/campaign-table";
import { FiltersTabs } from "@/components/settings/filters-tabs";
import { PageHeader } from "@/components/ui/page-header";

export const dynamic = "force-dynamic";

export default async function DataFiltersPage() {
  const ctx = await requireOrgContext();
  const canEdit = hasRole(ctx.role, "ADMIN");
  const org = await db.organization.findUniqueOrThrow({ where: { id: ctx.orgId }, select: { timezone: true } });
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: org.timezone }).format(new Date(Date.now() - 30 * 86_400_000));
  const since = new Date(`${day}T00:00:00.000Z`);

  const [rules, views, catRules, campaigns, spend] = await Promise.all([
    db.exclusionRule.findMany({ where: { orgId: ctx.orgId }, orderBy: [{ isSystemDefault: "desc" }, { createdAt: "asc" }] }),
    db.dashboard.findMany({ where: { orgId: ctx.orgId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.spendCategoryRule.findMany({ where: { orgId: ctx.orgId }, orderBy: [{ priority: "asc" }, { id: "asc" }] }),
    db.campaign.findMany({
      where: { adAccount: { orgId: ctx.orgId } },
      select: { id: true, platform: true, name: true, externalId: true, spendCategory: true, categorySource: true },
    }),
    db.insightDaily.groupBy({
      by: ["entityExtId"],
      where: { orgId: ctx.orgId, level: "CAMPAIGN", date: { gte: since } },
      _sum: { spend: true },
    }),
  ]);
  const spendBy = new Map(spend.map((s) => [s.entityExtId, Number(s._sum.spend ?? 0)]));

  const orders = (
    <section className="space-y-3" aria-labelledby="excl-h">
      <div>
        <h2 id="excl-h" className="text-base font-semibold">Orders to leave out</h2>
        <p className="text-sm text-muted">Test orders, staff orders and similar are not real sales. Turn a rule on and they stop counting. Use the preview to check before you save.</p>
      </div>
      <ExclusionRules
        canEdit={canEdit}
        views={views}
        rules={rules.map((r) => ({
          id: r.id, name: r.name, field: r.field, op: r.op, value: r.value, isGlobal: r.isGlobal,
          isEnabled: r.isEnabled, isSystemDefault: r.isSystemDefault, viewCount: r.viewIds.length,
        }))}
      />
    </section>
  );
  const buckets = (
    <section className="space-y-3" aria-labelledby="cat-h">
      <h2 id="cat-h" className="text-base font-semibold">Ad spend buckets</h2>
      <CategoryRules
        canEdit={canEdit}
        rules={catRules.map((r) => ({ id: r.id, pattern: r.pattern, isRegex: r.isRegex, category: r.category, platform: r.platform, isEnabled: r.isEnabled }))}
      />
      <h3 className="pt-4 text-sm font-semibold">Your campaigns</h3>
      <CampaignTable
        canEdit={canEdit}
        rows={campaigns.map((c) => ({
          id: c.id, platform: c.platform, name: c.name, spend30: spendBy.get(c.externalId) ?? 0,
          category: c.spendCategory, manual: c.categorySource === "MANUAL",
        }))}
      />
    </section>
  );

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Clean up your numbers" description="Leave out orders that are not real sales, and sort ad spend into buckets so your ROAS is honest." />
      <FiltersTabs orders={orders} buckets={buckets} orderCount={rules.length} bucketCount={campaigns.length} />
    </div>
  );
}
