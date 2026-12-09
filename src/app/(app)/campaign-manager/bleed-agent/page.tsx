import { requireOrgContext } from "@/server/session";
import { db } from "@/server/db";
import { hasRole } from "@/server/rbac";
import { orgHasDemoData } from "@/server/demo/guard";
import { getPrefs, resolveRoasTarget } from "@/server/agent/prefs";
import { loadRunDto } from "@/server/agent/http";
import { PageHeader } from "@/components/ui/page-header";
import { DemoBadge } from "@/components/demo/demo-badge";
import { BleedAgent } from "@/components/agent/bleed-agent";

export const dynamic = "force-dynamic";
export const metadata = { title: "Bleed Agent | Campaign Manager" };

export default async function BleedAgentPage() {
  const ctx = await requireOrgContext();
  const now = new Date();
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [prefs, run, total, demo] = await Promise.all([
    getPrefs(ctx.orgId),
    loadRunDto(ctx.orgId, { latest: true }),
    db.target.findFirst({ where: { orgId: ctx.orgId, month, platform: null } }),
    orgHasDemoData(ctx.orgId).catch(() => false),
  ]);
  const roas = await resolveRoasTarget(ctx.orgId, prefs, now);
  const roasLabel = `${roas.value}x (${roas.source === "AGENT" ? "set here" : roas.source === "TARGETS" ? "from your targets" : "default, because none is set"})`;
  return (
    <div>
      <PageHeader
        title="Bleed Agent"
        description="What to change today, and what it saves. It finds spend that is not earning its keep. You approve every change."
        actions={demo ? <DemoBadge /> : undefined}
      />
      <BleedAgent
        initialRun={run}
        prefs={prefs}
        targets={{
          month: month.toISOString().slice(0, 7),
          spendBudget: total?.spendBudget != null ? String(Number(total.spendBudget)) : "",
          revenueTarget: total?.revenueTarget != null ? String(Number(total.revenueTarget)) : "",
          roasTarget: total?.roasTarget != null ? String(Number(total.roasTarget)) : "",
        }}
        roasLabel={roasLabel}
        canRun={hasRole(ctx.role, "MARKETER")}
        canEditTargets={hasRole(ctx.role, "ADMIN")}
        canEditPrefs={hasRole(ctx.role, "MARKETER")}
        isAdmin={hasRole(ctx.role, "ADMIN")}
      />
    </div>
  );
}
