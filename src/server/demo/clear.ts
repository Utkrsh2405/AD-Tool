import { db } from "@/server/db";
import { isDemoConnection } from "./guard";
import { DEMO_MARK } from "./seed-extras";
import { clearProductInsightsForDemo } from "./generators-product";

/** Removes ONLY demo rows. Real connections and everything under them stay untouched. */
export async function clearDemoDataForOrg(orgId: string): Promise<{ removed: boolean }> {
  const all = await db.connection.findMany({ where: { orgId }, select: { id: true, config: true } });
  const demo = all.filter((c) => isDemoConnection(c));
  const connIds = demo.map((c) => c.id);
  const hasReal = all.length > demo.length;
  const [accounts, stores] = await Promise.all([
    db.adAccount.findMany({ where: { connectionId: { in: connIds } }, select: { id: true } }),
    db.store.findMany({ where: { connectionId: { in: connIds } }, select: { id: true } }),
  ]);
  await clearProductInsightsForDemo(orgId); // product insights reference products that are deleted below
  const accIds = accounts.map((a) => a.id);
  const storeIds = stores.map((s) => s.id);
  await db.$transaction(
    async (tx) => {
      await tx.insightDaily.deleteMany({ where: { orgId, adAccountId: { in: accIds } } });
      await tx.adCreative.deleteMany({ where: { adAccountId: { in: accIds } } });
      await tx.productSet.deleteMany({ where: { orgId, storeId: { in: storeIds } } });
      await tx.automationRule.deleteMany({ where: { orgId, scope: { path: ["demo"], equals: true } } });
      await tx.reportDefinition.deleteMany({ where: { orgId, config: { path: ["demo"], equals: true } } });
      await tx.customMetric.deleteMany({ where: { orgId, createdById: DEMO_MARK } });
      await tx.exclusionRule.deleteMany({ where: { orgId, name: { endsWith: "(demo)" } } });
      await tx.syncRun.deleteMany({ where: { orgId, connectionId: { in: connIds } } });
      if (!hasReal) await tx.target.deleteMany({ where: { orgId } });
      await tx.connection.deleteMany({ where: { orgId, id: { in: connIds } } });
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
  return { removed: connIds.length > 0 };
}
