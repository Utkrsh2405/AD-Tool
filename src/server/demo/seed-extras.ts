import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { evaluateSet } from "@/server/productsets/members";
import { SET_TEMPLATES } from "@/server/productsets/templates";
import { RULE_TEMPLATES } from "@/server/rules/templates";
import { evaluateOrgRules } from "@/server/rules/evaluate";
import type { GenProduct } from "./generators";
import type { AdsSeed } from "./seed-ads";
import type { ShopSeed } from "./seed-shop";

/** Marks demo-only rows that have no Connection to cascade from. */
export const DEMO_MARK = "demo";

export async function seedCatalogItems(products: GenProduct[], shop: ShopSeed, ads: AdsSeed) {
  const rows = products.filter((p) => p.status === "ACTIVE").flatMap((p) =>
    p.variants.flatMap((v) => [ads.metaCatalogId, ads.googleCatalogId].map((catalogId) => ({
      catalogId, productId: shop.productIds[p.idx], variantExtId: v.shopifyId, retailerId: v.sku, externalItemId: `demo-item-${v.sku}`, groupId: p.shopifyId,
    }))),
  );
  for (let i = 0; i < rows.length; i += 1000) await db.catalogItemMap.createMany({ data: rows.slice(i, i + 1000), skipDuplicates: true });
}

export async function seedProductSets(orgId: string, shop: ShopSeed, ads: AdsSeed) {
  for (const key of ["bestsellers-in-stock", "new-arrivals"]) {
    const t = SET_TEMPLATES.find((x) => x.key === key);
    if (!t) continue;
    const set = await db.productSet.create({
      data: { orgId, storeId: shop.storeId, name: t.name, description: t.description, status: "ACTIVE", ruleTree: t.tree as unknown as Prisma.InputJsonValue, autoRefresh: true },
    });
    const { memberCount } = await evaluateSet(set.id);
    const now = new Date();
    await db.productSetSync.createMany({
      data: [
        { productSetId: set.id, catalogId: ads.metaCatalogId, externalSetId: `demo-set-${set.id.slice(-6)}`, lastPushedAt: now, lastStatus: "SUCCESS" as const, pushedCount: memberCount, memberHash: `demo-${memberCount}` },
        { productSetId: set.id, catalogId: ads.googleCatalogId, googleCustomLabel: "custom_label_1", googleLabelValue: t.suggestedGoogleLabel, lastPushedAt: now, lastStatus: "SUCCESS" as const, pushedCount: memberCount, memberHash: `demo-${memberCount}` },
      ],
    });
  }
}

/** Two approval-required rules; evaluating them leaves pending suggestions on the Automations page. */
export async function seedRules(orgId: string) {
  for (const key of ["pause-losers", "scale-winners"]) {
    const t = RULE_TEMPLATES.find((x) => x.key === key);
    if (!t) continue;
    const d = t.draft;
    await db.automationRule.create({
      data: {
        orgId, name: d.name, isEnabled: true, requireApproval: true, platform: d.platform,
        scope: { ...d.scope, demo: true } as unknown as Prisma.InputJsonValue, conditions: d.conditions as unknown as Prisma.InputJsonValue,
        actionType: d.actionType, actionValue: d.actionValue, maxBudgetCap: d.maxBudgetCap, cooldownHours: d.cooldownHours, notifyEmails: [],
      },
    });
  }
  await evaluateOrgRules(orgId, { dryRun: false });
}

export async function seedMisc(orgId: string, adsSeed: AdsSeed, shop: ShopSeed, today: string) {
  const metrics = [
    { key: "poas", label: "POAS", formula: "(net_of_rto_sales - cogs - ad_spend) / ad_spend", format: "multiplier", description: "Profit earned for every Rs 1 spent on ads, after returns and product cost." },
    { key: "true_mer", label: "True MER", formula: "net_of_rto_sales / ad_spend", format: "multiplier", description: "Sales you actually keep (after returns) per Rs 1 of total ad spend." },
    { key: "net_of_rto_roas", label: "Net-of-RTO ROAS", formula: "net_of_rto_sales / performance_spend", format: "multiplier", description: "Return on performance ads after removing orders that came back." },
  ];
  for (const m of metrics) {
    const exists = await db.customMetric.findUnique({ where: { orgId_key: { orgId, key: m.key } }, select: { id: true } });
    if (!exists) await db.customMetric.create({ data: { orgId, ...m, isPinned: true, createdById: DEMO_MARK } });
  }
  for (const [name, kind] of [["Daily sales report (demo)", "DSR"], ["Month-on-month summary (demo)", "MOM_EXECUTIVE"]] as const) {
    await db.reportDefinition.create({ data: { orgId, name, kind, config: { demo: true } } });
  }
  const month = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  const targets = [
    { platform: null, spendBudget: 900000, revenueTarget: 3500000, roasTarget: 3.5 },
    { platform: "META" as const, spendBudget: 600000, revenueTarget: 2000000, roasTarget: 3.3 },
    { platform: "GOOGLE" as const, spendBudget: 300000, revenueTarget: 1200000, roasTarget: 4 },
  ];
  for (const t of targets) {
    const ex = await db.target.findFirst({ where: { orgId, month, platform: t.platform }, select: { id: true } });
    if (!ex) await db.target.create({ data: { orgId, month, ...t } });
  }
  const rule = await db.exclusionRule.findFirst({ where: { orgId, name: "Internal staff orders (demo)" }, select: { id: true } });
  if (!rule) await db.exclusionRule.create({ data: { orgId, name: "Internal staff orders (demo)", field: "ORDER_NOTE", op: "CONTAINS", value: "internal" } });

  const fin = new Date(Date.now() - 18 * 60_000);
  const mk = (platform: "SHOPIFY" | "META" | "GOOGLE", connectionId: string, kind: "BACKFILL" | "NIGHTLY" | "INTRADAY", ago: number, rows: number) => ({
    orgId, platform, connectionId, kind, status: "SUCCESS" as const, rowsUpserted: rows, progressPct: 100,
    startedAt: new Date(fin.getTime() - ago - 90_000), finishedAt: new Date(fin.getTime() - ago),
  });
  await db.syncRun.createMany({
    data: [
      mk("SHOPIFY", shop.connectionId, "BACKFILL", 3 * 86_400_000, 5400), mk("SHOPIFY", shop.connectionId, "INTRADAY", 0, 38),
      mk("META", adsSeed.metaConnectionId, "BACKFILL", 3 * 86_400_000, 6100), mk("META", adsSeed.metaConnectionId, "NIGHTLY", 4 * 3_600_000, 420),
      mk("GOOGLE", adsSeed.googleConnectionId, "BACKFILL", 3 * 86_400_000, 3400), mk("GOOGLE", adsSeed.googleConnectionId, "NIGHTLY", 4 * 3_600_000, 190),
    ],
  });
  await db.organization.update({ where: { id: orgId }, data: { onboardingDone: true } });
}
