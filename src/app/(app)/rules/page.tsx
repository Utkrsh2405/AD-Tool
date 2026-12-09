import { requireOrgContext } from "@/server/session";
import { db } from "@/server/db";
import { hasRole } from "@/server/rbac";
import { parseConditions, parseScope } from "@/server/rules/conditions";
import { RULE_TEMPLATES, type RuleDraft } from "@/server/rules/templates";
import { RulesClient, type RuleView, type RunView } from "@/components/rules/rules-client";
import { PageHeader } from "@/components/ui/page-header";

export const dynamic = "force-dynamic";

export default async function RulesPage() {
  const ctx = await requireOrgContext();
  const [rules, runs] = await Promise.all([
    db.automationRule.findMany({ where: { orgId: ctx.orgId, entityType: { in: ["CAMPAIGN", "ADSET"] } }, orderBy: { createdAt: "desc" } }),
    db.ruleRun.findMany({
      where: { rule: { orgId: ctx.orgId, entityType: { in: ["CAMPAIGN", "ADSET"] } }, status: { not: "EVALUATED_NO_MATCH" } },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { rule: { select: { name: true } } },
    }),
  ]);

  const ruleViews: RuleView[] = rules.map((r) => ({
    id: r.id,
    isEnabled: r.isEnabled,
    draft: {
      name: r.name,
      platform: r.platform === "META" || r.platform === "GOOGLE" ? r.platform : null,
      scope: parseScope(r.scope),
      conditions: parseConditions(r.conditions),
      actionType: r.actionType,
      actionValue: r.actionValue == null ? null : Number(r.actionValue),
      maxBudgetCap: r.maxBudgetCap == null ? null : Number(r.maxBudgetCap),
      cooldownHours: r.cooldownHours,
      notifyEmails: r.notifyEmails,
      requireApproval: r.requireApproval,
    } satisfies RuleDraft,
  }));

  const runViews: RunView[] = runs.map((r) => {
    const snap = (r.snapshot ?? {}) as { conditions?: { text: string; actual: number | null }[]; budget?: { current: number; proposed: number } };
    return {
      id: r.id,
      ruleName: r.rule.name,
      entityName: r.entityName ?? r.entityExtId,
      status: r.status,
      message: r.message,
      createdAt: r.createdAt.toISOString(),
      conditions: snap.conditions ?? [],
      budget: snap.budget ?? null,
    };
  });

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Rules"
        description="Let AdPilot watch your campaigns and act on your behalf. By default it asks you first, and it never touches the same item twice within the cooldown."
      />
      <RulesClient
        rules={ruleViews}
        runs={runViews}
        templates={RULE_TEMPLATES}
        canEdit={hasRole(ctx.role, "MARKETER")}
        isAdmin={hasRole(ctx.role, "ADMIN")}
      />
    </div>
  );
}
