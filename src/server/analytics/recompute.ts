import type { ExclusionField, ExclusionOp, Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { loadExclusionEvaluator, type ExcludableOrder } from "@/server/exclusions";
import { loadCategoryClassifier } from "@/server/spend-category";
import { buildSafeRegex, safeTest } from "@/server/safe-regex";
import { addDays, dayToDate, todayIn } from "./filters";

const CHUNK = 500;

const orderInclude = {
  lineItems: { select: { sku: true } },
  customer: { select: { tags: true } },
} satisfies Prisma.OrderInclude;
type OrderWithRels = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

function toExcludable(o: OrderWithRels): ExcludableOrder {
  return {
    note: o.note,
    tags: o.tags,
    salesChannel: o.salesChannel,
    discountCodes: o.discountCodes,
    paymentGateway: o.paymentGateway,
    paymentMode: o.paymentMode,
    isTest: o.isTest,
    isDraftOrigin: o.isDraftOrigin,
    cancelledAt: o.cancelledAt,
    skus: o.lineItems.map((l) => l.sku).filter((s): s is string => !!s),
    customerTags: o.customer?.tags ?? [],
  };
}

/** Re-evaluates every order of the org's stores against enabled global rules; only changed rows are written. */
export async function recomputeExclusions(orgId: string): Promise<{ updated: number }> {
  const stores = await db.store.findMany({ where: { orgId }, select: { id: true } });
  const storeIds = stores.map((s) => s.id);
  if (!storeIds.length) return { updated: 0 };
  const evaluate = await loadExclusionEvaluator(orgId);
  let updated = 0;
  let cursor: string | undefined;
  for (;;) {
    const batch = await db.order.findMany({
      where: { storeId: { in: storeIds } },
      include: orderInclude,
      orderBy: { id: "asc" },
      take: CHUNK,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (!batch.length) break;
    cursor = batch[batch.length - 1].id;
    const clear: string[] = [];
    const byReason = new Map<string, string[]>();
    for (const o of batch) {
      const r = evaluate(toExcludable(o));
      if (r.excluded) {
        const reason = r.reason ?? "Excluded";
        if (!o.isExcluded || o.excludedReason !== reason) byReason.set(reason, [...(byReason.get(reason) ?? []), o.id]);
      } else if (o.isExcluded || o.excludedReason) {
        clear.push(o.id);
      }
    }
    const ops: Prisma.PrismaPromise<{ count: number }>[] = [];
    if (clear.length) ops.push(db.order.updateMany({ where: { id: { in: clear } }, data: { isExcluded: false, excludedReason: null } }));
    for (const [reason, ids] of byReason) {
      ops.push(db.order.updateMany({ where: { id: { in: ids } }, data: { isExcluded: true, excludedReason: reason } }));
    }
    if (ops.length) {
      const res = await db.$transaction(ops);
      updated += res.reduce((a, r) => a + r.count, 0);
    }
    if (batch.length < CHUNK) break;
  }
  return { updated };
}

/** Re-runs the name-rule classifier; campaigns with categorySource MANUAL are never touched. */
export async function recategorizeCampaigns(orgId: string): Promise<{ updated: number }> {
  const classify = await loadCategoryClassifier(orgId);
  const campaigns = await db.campaign.findMany({
    where: { adAccount: { orgId }, categorySource: { not: "MANUAL" } },
    select: { id: true, name: true, platform: true, spendCategory: true },
  });
  const byCat = new Map<string, string[]>();
  for (const c of campaigns) {
    const cat = classify(c.name, c.platform);
    if (cat !== c.spendCategory) byCat.set(cat, [...(byCat.get(cat) ?? []), c.id]);
  }
  let updated = 0;
  for (const [cat, ids] of byCat) {
    for (let i = 0; i < ids.length; i += CHUNK) {
      const res = await db.campaign.updateMany({
        where: { id: { in: ids.slice(i, i + CHUNK) }, adAccount: { orgId }, categorySource: { not: "MANUAL" } },
        data: { spendCategory: cat as Prisma.CampaignUpdateManyMutationInput["spendCategory"] },
      });
      updated += res.count;
    }
  }
  return { updated };
}

function fieldValues(f: ExclusionField, o: ExcludableOrder): string[] {
  switch (f) {
    case "ORDER_NOTE": return o.note ? [o.note] : [];
    case "ORDER_TAG": return o.tags;
    case "SALES_CHANNEL": return o.salesChannel ? [o.salesChannel] : [];
    case "DISCOUNT_CODE": return o.discountCodes;
    case "PAYMENT_GATEWAY": return o.paymentGateway ? [o.paymentGateway] : [];
    case "PAYMENT_MODE": return [o.paymentMode];
    case "CUSTOMER_TAG": return o.customerTags;
    case "SKU": return o.skus;
    default: return [];
  }
}

/** Mirrors the matching semantics in src/server/exclusions.ts for one ad-hoc (unsaved) rule. */
function ruleMatches(rule: { field: ExclusionField; op: ExclusionOp; value: string | null }, o: ExcludableOrder): boolean {
  if (rule.field === "IS_TEST") return o.isTest;
  if (rule.field === "IS_DRAFT") return o.isDraftOrigin;
  if (rule.field === "IS_CANCELLED") return !!o.cancelledAt;
  const vals = fieldValues(rule.field, o);
  if (rule.op === "IS_TRUE") return vals.length > 0;
  const needle = (rule.value ?? "").toLowerCase();
  let re: RegExp | null = null;
  if (rule.op === "REGEX" && rule.value) {
    const built = buildSafeRegex(rule.value);
    re = built.ok ? built.re : null;
  }
  return vals.some((v) => {
    const s = v.toLowerCase();
    switch (rule.op) {
      case "CONTAINS": return needle !== "" && s.includes(needle);
      case "EQUALS": return s === needle;
      case "STARTS_WITH": return needle !== "" && s.startsWith(needle);
      case "REGEX": return !!re && safeTest(re, v);
      default: return false;
    }
  });
}

/** Dry run over the last 90 days (org tz), ignoring existing isExcluded flags. Scans at most 20k orders. */
export async function previewExclusion(
  orgId: string,
  rule: { field: ExclusionField; op: ExclusionOp; value: string | null },
): Promise<{ matchedOrders: number; matchedNetSales: number; sample: { name: string; note: string | null }[] }> {
  const org = await db.organization.findUnique({ where: { id: orgId }, select: { timezone: true } });
  const today = todayIn(org?.timezone ?? "Asia/Kolkata");
  const stores = await db.store.findMany({ where: { orgId }, select: { id: true } });
  const storeIds = stores.map((s) => s.id);
  const result = { matchedOrders: 0, matchedNetSales: 0, sample: [] as { name: string; note: string | null }[] };
  if (!storeIds.length) return result;
  const since = dayToDate(addDays(today, -90));
  let cursor: string | undefined;
  let scanned = 0;
  while (scanned < 20000) {
    const batch = await db.order.findMany({
      where: { storeId: { in: storeIds }, orderDateIst: { gte: since } },
      include: orderInclude,
      orderBy: { id: "asc" },
      take: CHUNK,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (!batch.length) break;
    scanned += batch.length;
    cursor = batch[batch.length - 1].id;
    for (const o of batch) {
      if (!ruleMatches(rule, toExcludable(o))) continue;
      result.matchedOrders += 1;
      result.matchedNetSales += Number(o.netSales);
      if (result.sample.length < 5) result.sample.push({ name: o.name, note: o.note });
    }
    if (batch.length < CHUNK) break;
  }
  result.matchedNetSales = Math.round(result.matchedNetSales * 100) / 100;
  return result;
}
