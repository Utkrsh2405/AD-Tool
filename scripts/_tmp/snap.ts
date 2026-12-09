import { PrismaClient } from "@prisma/client";
const p = new PrismaClient();
(async () => {
  const org = await p.organization.findFirst({ where: { memberships: { some: { user: { email: "demo@ranger.in" } } } } });
  const orgId = org!.id;
  const rules = await p.automationRule.findMany({ where: { orgId }, select: { id: true } });
  const ids = rules.map(r => r.id);
  const sys = await p.productSet.findFirst({ where: { orgId, isSystemStoploss: true } });
  const out: any = {
    rules: rules.length,
    ruleRuns: await p.ruleRun.count({ where: { ruleId: { in: ids } } }),
    pending: await p.ruleRun.count({ where: { ruleId: { in: ids }, status: "PENDING_APPROVAL" as any } }),
    notif: await p.notification.count({ where: { orgId } }),
    audit: await p.auditLog.count({ where: { orgId } }),
    sysMembers: sys ? await p.productSetMember.count({ where: { productSetId: sys.id } }) : null,
    syncs: sys ? await p.productSetSync.count({ where: { productSetId: sys.id } }) : null,
    exemptions: await p.stoplossExemption.count({ where: { orgId } }),
  };
  console.log(JSON.stringify(out));
  await p.$disconnect();
})();
