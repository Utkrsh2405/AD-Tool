import { requireOrgContext } from "@/server/session";
import { db } from "@/server/db";
import { hasRole } from "@/server/rbac";
import { getCmConfig } from "@/server/campaign-manager/config/settings";
import { PageHeader } from "@/components/ui/page-header";
import { ConfigForm, type AudienceRow, type ChannelRow, type GeoRow, type UtmRow } from "@/components/campaign-manager/config/config-form";
import { FunnelRules, type FunnelRuleRow, type FunnelCampaignRow } from "@/components/campaign-manager/config/funnel-rules";
import type { FunnelMatch, Stage } from "@/lib/campaign-manager/funnel";

export const dynamic = "force-dynamic";

export default async function ConfigPage() {
  const ctx = await requireOrgContext();
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [cfg, audiences, utm, channels, geo, rules, campaigns] = await Promise.all([
    getCmConfig(ctx.orgId),
    db.audienceDef.findMany({ where: { orgId: ctx.orgId }, orderBy: { createdAt: "desc" }, take: 200, select: { id: true, name: true, platform: true, kind: true, simulated: true } }),
    db.utmTemplate.findMany({ where: { orgId: ctx.orgId }, orderBy: { name: "asc" }, select: { id: true, name: true, platform: true, source: true, medium: true, campaign: true, isDefault: true } }),
    db.order.groupBy({ by: ["salesChannel"], where: { store: { orgId: ctx.orgId } }, _count: { _all: true }, _sum: { netSales: true } }),
    db.order.groupBy({ by: ["shipState"], where: { store: { orgId: ctx.orgId }, orderDateIst: { gte: since }, isExcluded: false }, _count: { _all: true }, _sum: { netSales: true }, orderBy: { _sum: { netSales: "desc" } }, take: 15 }),
    db.funnelRule.findMany({ where: { orgId: ctx.orgId }, orderBy: [{ priority: "asc" }, { createdAt: "asc" }] }),
    db.campaign.findMany({ where: { adAccount: { orgId: ctx.orgId } }, orderBy: { name: "asc" }, take: 500, select: { id: true, name: true, funnelStage: true } }),
  ]);
  const channelRows: ChannelRow[] = channels
    .filter((c) => c.salesChannel)
    .map((c) => ({ key: c.salesChannel as string, orders: c._count._all, revenue: Number(c._sum.netSales ?? 0) }));
  const geoRows: GeoRow[] = geo.filter((g) => g.shipState).map((g) => ({ state: g.shipState as string, orders: g._count._all, revenue: Number(g._sum.netSales ?? 0) }));
  const audienceRows: AudienceRow[] = audiences.map((a) => ({ id: a.id, name: a.name, platform: a.platform, kind: a.kind, simulated: a.simulated }));
  const utmRows: UtmRow[] = utm.map((u) => ({ id: u.id, name: u.name, platform: u.platform, source: u.source, medium: u.medium, campaign: u.campaign, isDefault: u.isDefault }));
  const ruleRows: FunnelRuleRow[] = rules.map((r) => ({ id: r.id, name: r.name, isEnabled: r.isEnabled, stage: r.stage as Stage, match: (r.match ?? {}) as FunnelMatch }));
  const campRows: FunnelCampaignRow[] = campaigns.map((c) => ({ id: c.id, name: c.name, stage: c.funnelStage as Stage, manual: cfg.funnelManualIds.includes(c.id) }));

  return (
    <div>
      <PageHeader title="Campaign settings" description="Defaults that shape how campaigns are created, labelled and reported. Changes are saved to your activity log." />
      <ConfigForm
        cfg={cfg} canEdit={hasRole(ctx.role, "ADMIN")} audiences={audienceRows} utm={utmRows} channels={channelRows} geo={geoRows}
        funnel={<FunnelRules rules={ruleRows} campaigns={campRows} canAdmin={hasRole(ctx.role, "ADMIN")} canMark={hasRole(ctx.role, "MARKETER")} />}
      />
    </div>
  );
}
