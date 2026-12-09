import { requireOrgContext } from "@/server/session";
import { db } from "@/server/db";
import { hasRole } from "@/server/rbac";
import { hardBudgetCap } from "@/server/rules/evaluate";
import { getOrgSettings } from "@/server/org-settings";
import { resolveEmailProvider } from "@/server/settings/store";
import { ensureDemoSeed, getExtras, DAILY_REPORT_NAME } from "@/server/automation/store";
import { ruleToForm } from "@/server/automation/budget-rule";
import { PageHeader } from "@/components/ui/page-header";
import { CampaignAutomation } from "@/components/automation/campaign-automation";

export const dynamic = "force-dynamic";
export const metadata = { title: "Automation | Campaign Manager" };

export default async function CampaignAutomationPage() {
  const ctx = await requireOrgContext();
  await ensureDemoSeed(ctx.orgId).catch(() => undefined);
  const [rules, extras, settings, def, tags, email] = await Promise.all([
    db.automationRule.findMany({ where: { orgId: ctx.orgId, entityType: "CAMPAIGN", actionType: { in: ["BUDGET_INCREASE_PCT", "BUDGET_DECREASE_PCT"] } }, orderBy: { createdAt: "asc" } }),
    getExtras(ctx.orgId),
    getOrgSettings(ctx.orgId),
    db.reportDefinition.findFirst({ where: { orgId: ctx.orgId, kind: "DSR", name: DAILY_REPORT_NAME }, include: { schedules: true } }),
    db.campaignTag.findMany({ where: { orgId: ctx.orgId, kind: "OWNERSHIP" }, orderBy: { name: "asc" }, select: { name: true }, take: 100 }),
    resolveEmailProvider().catch(() => null),
  ]);
  const sched = def?.schedules[0];
  return (
    <div>
      <PageHeader title="Automation" description="Let AdPilot watch your campaigns and send reports for you. You approve anything that changes your ad accounts." />
      <CampaignAutomation
        rules={rules.map((r) => ({ id: r.id, isEnabled: r.isEnabled, form: ruleToForm(r) }))}
        canEdit={hasRole(ctx.role, "MARKETER")}
        isAdmin={hasRole(ctx.role, "ADMIN")}
        hardCap={hardBudgetCap()}
        report={{ enabled: sched?.isEnabled ?? false, recipients: sched?.recipients ?? extras.dailyReport.recipients, emailConfigured: !!email }}
        whatsapp={extras.whatsapp}
        groups={tags.map((t) => t.name)}
        currency={settings.reportCurrency}
      />
    </div>
  );
}
