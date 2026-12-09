import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";

const DEMO_FEED_NAME = "Demo store feed";

/** Seeds one sample feed (Shopify source) with filters, mapping, a rule and logs. Only when the org has no feeds yet. */
export async function ensureDemoFeed(orgId: string): Promise<void> {
  if ((await db.feed.count({ where: { orgId } })) > 0) return;
  const now = Date.now();
  const productCount = await db.variant.count({ where: { product: { store: { orgId } } } }); // one feed row per variant
  const feed = await db.feed.create({
    data: { orgId, name: DEMO_FEED_NAME, sourceKind: "SHOPIFY", status: "ACTIVE", lastFetchAt: new Date(now - 3_600_000), lastRowCount: productCount },
  });
  const json = (v: unknown) => v as Prisma.InputJsonValue;
  await db.feedFilter.create({
    data: { feedId: feed.id, orgId, config: json({ mode: "exclude", tree: { op: "OR", rules: [{ field: "status", cmp: "equals", value: "DRAFT" }, { field: "status", cmp: "equals", value: "ARCHIVED" }] } }) },
  });
  await db.attributeRule.create({
    data: {
      orgId, feedId: feed.id, name: "Kurtas are women's wear", priority: 0, setAttribute: "gender", setValue: "female",
      condition: json({ op: "OR", rules: [{ field: "product_type", cmp: "contains", value: "kurta" }, { field: "title", cmp: "contains", value: "saree" }] }),
    },
  });
  await db.attributeRule.create({
    data: { orgId, feedId: feed.id, name: "Everything is new", priority: 10, setAttribute: "condition", setValue: "new", condition: json({ op: "AND", rules: [] }) },
  });
  const logs: { step: string; level: string; message: string; ago: number }[] = [
    { step: "FETCH", level: "INFO", message: "Feed created from your Shopify store.", ago: 62 },
    { step: "FETCH", level: "INFO", message: `Read ${productCount.toLocaleString("en-IN")} variant rows from your synced Shopify data. Found ${productCount.toLocaleString("en-IN")} rows and 15 columns.`, ago: 61 },
    { step: "FILTER", level: "INFO", message: "Saved 1 filter.", ago: 58 },
    { step: "MAP", level: "INFO", message: "Saved 2 attribute rules.", ago: 55 },
    { step: "MAP", level: "WARN", message: "Product descriptions are empty because Shopify descriptions are not synced yet. Add them in the mapping or a rule.", ago: 54 },
    { step: "PUBLISH", level: "INFO", message: "Prepared Google CSV. This is demo data: nothing was sent to Google.", ago: 50 },
  ];
  await db.feedLog.createMany({ data: logs.map((l) => ({ feedId: feed.id, orgId, step: l.step, level: l.level, message: l.message, createdAt: new Date(now - l.ago * 60_000) })) });
}
