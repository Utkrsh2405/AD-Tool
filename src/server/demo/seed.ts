import { db } from "@/server/db";
import { logAudit } from "@/server/audit";
import { recomputeExclusions } from "@/server/analytics";
import { DEMO_DAYS, generateOrders, generateProducts, istDay, mulberry32 } from "./generators";
import { buildAdStructure, utmPool } from "./generators-ads";
import { generateInsights } from "./generators-insights";
import { clearDemoDataForOrg } from "./clear";
import { orgHasDemoData } from "./guard";
import { seedAds } from "./seed-ads";
import { seedCatalogItems, seedMisc, seedProductSets, seedRules } from "./seed-extras";
import { seedShop } from "./seed-shop";

/** Loads the full demo workspace. Idempotent: does nothing when demo data already exists. */
export async function loadDemoDataForOrg(orgId: string, userId: string): Promise<{ ok: boolean; message: string }> {
  if (await orgHasDemoData(orgId)) return { ok: true, message: "Demo data is already loaded." };
  const today = istDay(new Date());
  const products = generateProducts(mulberry32(20260101));
  const specs = buildAdStructure();
  const { orders, customers } = generateOrders(mulberry32(7), products, today, utmPool(specs), DEMO_DAYS);
  const insights = generateInsights(mulberry32(11), specs, today, products, DEMO_DAYS);
  try {
    const shop = await seedShop(orgId, userId, products, customers, orders, today);
    const ads = await seedAds(orgId, userId, specs, insights, today, DEMO_DAYS);
    await seedCatalogItems(products, shop, ads);
    await seedProductSets(orgId, shop, ads);
    await seedMisc(orgId, ads, shop, today);
    await recomputeExclusions(orgId);
    await seedRules(orgId);
    await logAudit({ orgId, userId, action: "demo.loaded", entity: "Organization", entityId: orgId });
    await db.organization.update({ where: { id: orgId }, data: { onboardingDone: true } });
    return { ok: true, message: `Demo data loaded: ${products.length} products, ${orders.length.toLocaleString("en-IN")} orders and ${specs.length} campaigns.` };
  } catch (e) {
    await clearDemoDataForOrg(orgId).catch(() => undefined); // never leave a half-loaded demo behind
    console.error("[demo] load failed", e instanceof Error ? e.message : e);
    return { ok: false, message: "We could not load the demo data. Please try again." };
  }
}
