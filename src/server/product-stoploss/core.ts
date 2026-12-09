/** Server-side building blocks for product stoploss (no "use server": shared by actions, page loader and demo seed). */
import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import {
  addDays, capCount, evaluateProduct, istToday, planWithinCap, type DayRow, type Evaluation, type ProductData, type StoplossConfig,
} from "./pure";

export const DEFAULT_CAP_PCT = 10;
export const SYSTEM_SET_NAME = "Stoploss excluded";
const DAYS_BACK = 30;

export interface Dataset {
  today: string;
  products: (ProductData & { imageUrl: string | null })[];
  /** Products that spent anything in the last 30 days: the base for the exclusion cap. */
  advertised: number;
  hasInsights: boolean;
}

export async function loadDataset(orgId: string, now = new Date(), opts: { website?: boolean } = {}): Promise<Dataset> {
  const today = istToday(now);
  const since = new Date(`${addDays(today, -DAYS_BACK)}T00:00:00Z`);
  const [products, facts] = await Promise.all([
    db.product.findMany({ where: { store: { orgId }, status: "ACTIVE" }, select: { id: true, title: true, totalInventory: true, imageUrl: true } }),
    db.productInsightDaily.findMany({
      where: { orgId, productId: { not: null }, date: { gte: since } },
      select: { productId: true, date: true, spend: true, purchases: true, purchaseValue: true },
    }),
  ]);
  const byProd = new Map<string, Map<string, DayRow>>();
  for (const f of facts) {
    if (!f.productId) continue;
    const date = f.date.toISOString().slice(0, 10);
    const m = byProd.get(f.productId) ?? new Map<string, DayRow>();
    const r = m.get(date) ?? { date, spend: 0, revenue: 0, orders: 0, site: 0 };
    r.spend += Number(f.spend); r.revenue += Number(f.purchaseValue); r.orders += f.purchases;
    m.set(date, r); byProd.set(f.productId, m);
  }
  if (opts.website) {
    const cfgRow = await db.orgSettings.findUnique({ where: { orgId }, select: { config: true } });
    const cm = ((cfgRow?.config ?? {}) as { campaignManager?: { orders?: { excludedSalesChannels?: unknown } } | null }).campaignManager;
    const ec = cm?.orders?.excludedSalesChannels ?? (cm as { excludedSalesChannels?: unknown } | null | undefined)?.excludedSalesChannels;
    const excludedChannels = Array.isArray(ec) ? ec.filter((x): x is string => typeof x === "string") : [];
    const lines = await db.orderLineItem.findMany({
      where: {
        productId: { not: null },
        order: { store: { orgId }, orderDateIst: { gte: since }, isExcluded: false, cancelledAt: null, ...(excludedChannels.length ? { OR: [{ salesChannel: null }, { salesChannel: { notIn: excludedChannels } }] } : {}) },
      },
      select: { productId: true, quantity: true, price: true, discount: true, order: { select: { orderDateIst: true } } },
    });
    for (const l of lines) {
      if (!l.productId) continue;
      const date = l.order.orderDateIst.toISOString().slice(0, 10);
      const m = byProd.get(l.productId) ?? new Map<string, DayRow>();
      const r = m.get(date) ?? { date, spend: 0, revenue: 0, orders: 0, site: 0 };
      r.site += Math.max(0, Number(l.price) * l.quantity - Number(l.discount));
      m.set(date, r); byProd.set(l.productId, m);
    }
  }
  let advertised = 0;
  const out = products.map((p) => {
    const days = [...(byProd.get(p.id)?.values() ?? [])];
    if (days.some((d) => d.spend > 0)) advertised++;
    return { id: p.id, title: p.title, stock: p.totalInventory, imageUrl: p.imageUrl, days };
  });
  return { today, products: out, advertised, hasInsights: facts.length > 0 };
}

export interface SystemSet { id: string; capPct: number }

/** The internal "Stoploss excluded" product set. Created lazily; members are the products currently removed from ads. */
export async function ensureSystemSet(orgId: string): Promise<SystemSet> {
  let set = await db.productSet.findFirst({ where: { orgId, isSystemStoploss: true }, orderBy: { createdAt: "asc" }, select: { id: true, ruleTree: true } });
  const catalogs = await db.catalog.findMany({ where: { connection: { orgId } }, select: { id: true, platform: true } });
  const syncData = (c: { id: string; platform: string }) => ({
    catalogId: c.id,
    ...(c.platform === "GOOGLE" ? { googleCustomLabel: "custom_label_4", googleLabelValue: "stoploss_excluded" } : {}),
  });
  if (!set) {
    const store = await db.store.findFirst({ where: { orgId }, select: { id: true } });
    set = await db.productSet.create({
      data: {
        orgId, storeId: store?.id ?? null, name: SYSTEM_SET_NAME, status: "ACTIVE", autoRefresh: false, isSystemStoploss: true,
        description: "Products AdPilot Stoploss has removed from your ads. Managed on the Product stoploss page.",
        ruleTree: { op: "AND", rules: [], stoplossCapPct: DEFAULT_CAP_PCT },
        syncs: { create: catalogs.map(syncData) },
      },
      select: { id: true, ruleTree: true },
    });
  }
  else {
    // A set created earlier (or by an older version) may lack syncs for some catalogs; without them nothing reaches the platforms.
    const have = new Set((await db.productSetSync.findMany({ where: { productSetId: set.id }, select: { catalogId: true } })).map((x) => x.catalogId));
    const missing = catalogs.filter((c) => !have.has(c.id));
    if (missing.length) await db.productSetSync.createMany({ data: missing.map((c) => ({ productSetId: set!.id, ...syncData(c) })), skipDuplicates: true });
  }
  const t = (set.ruleTree ?? {}) as { stoplossCapPct?: unknown };
  const capPct = typeof t.stoplossCapPct === "number" && t.stoplossCapPct >= 0 && t.stoplossCapPct <= 100 ? t.stoplossCapPct : DEFAULT_CAP_PCT;
  return { id: set.id, capPct };
}

export async function setCapPct(orgId: string, pct: number): Promise<void> {
  const set = await ensureSystemSet(orgId);
  await db.productSet.update({ where: { id: set.id }, data: { ruleTree: { op: "AND", rules: [], stoplossCapPct: pct } } });
  await db.automationRule.updateMany({ where: { orgId, entityType: "PRODUCT" }, data: { exclusionCapPct: pct } });
}

export async function advertisedCount(orgId: string, now = new Date()): Promise<number> {
  const since = new Date(`${addDays(istToday(now), -DAYS_BACK)}T00:00:00Z`);
  const rows = await db.productInsightDaily.groupBy({ by: ["productId"], where: { orgId, productId: { not: null }, date: { gte: since }, spend: { gt: 0 } } });
  return rows.length;
}

export type Applied = { ok: true } | { ok: false; reason: "cap" | "exempt" | "already" };

/** Adds one product to the excluded set. The cap and exemption are re-checked inside the transaction. */
export async function applyExclusion(orgId: string, setId: string, productId: string, opts: { capPct: number | null; advertised: number }): Promise<Applied> {
  return db.$transaction(async (tx) => {
    if (await tx.stoplossExemption.findUnique({ where: { orgId_productId: { orgId, productId } }, select: { id: true } })) return { ok: false, reason: "exempt" } as const;
    if (await tx.productSetMember.findUnique({ where: { productSetId_productId: { productSetId: setId, productId } }, select: { productId: true } })) return { ok: false, reason: "already" } as const;
    if (opts.capPct !== null) {
      const n = await tx.productSetMember.count({ where: { productSetId: setId } });
      if (n >= capCount(opts.capPct, opts.advertised)) return { ok: false, reason: "cap" } as const;
    }
    await tx.productSetMember.create({ data: { productSetId: setId, productId } });
    await tx.productSet.update({ where: { id: setId }, data: { memberCount: await tx.productSetMember.count({ where: { productSetId: setId } }) } });
    return { ok: true } as const;
  });
}

export async function removeFromSet(setId: string, productId: string): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const r = await tx.productSetMember.deleteMany({ where: { productSetId: setId, productId } });
    if (r.count > 0) await tx.productSet.update({ where: { id: setId }, data: { memberCount: await tx.productSetMember.count({ where: { productSetId: setId } }) } });
    return r.count > 0;
  });
}

export type PlanStatus = "WOULD_EXCLUDE" | "OVER_CAP" | "EXEMPT" | "ALREADY_EXCLUDED" | "ALREADY_PENDING" | "KEPT_BY_RULE";
export interface PlanItem { productId: string; title: string; status: PlanStatus; ev: Evaluation }
export interface Plan { items: PlanItem[]; checked: number; cap: number; excludedNow: number; capPct: number; today: string }

/** What would this rule do right now? Read-only. */
export async function planRule(orgId: string, cfg: StoplossConfig, opts: { ruleId?: string; now?: Date } = {}): Promise<Plan> {
  const needSite = [...cfg.exclude, ...cfg.keep].some((c) => c.metric === "websiteRevenue");
  const [ds, set] = await Promise.all([loadDataset(orgId, opts.now, { website: needSite }), ensureSystemSet(orgId)]);
  const [exempt, members, pending] = await Promise.all([
    db.stoplossExemption.findMany({ where: { orgId }, select: { productId: true } }),
    db.productSetMember.findMany({ where: { productSetId: set.id }, select: { productId: true } }),
    db.ruleRun.findMany({ where: { status: "PENDING_APPROVAL", rule: { orgId, entityType: "PRODUCT" } }, select: { entityExtId: true } }),
  ]);
  const ex = new Set(exempt.map((e) => e.productId)), inSet = new Set(members.map((m) => m.productId)), pend = new Set(pending.map((p) => p.entityExtId));
  const items: PlanItem[] = [];
  const cands: (PlanItem & { productId: string; spend7d: number; savedEstimate: number })[] = [];
  for (const p of ds.products) {
    const ev = evaluateProduct(cfg, p, ds.today);
    if (!ev.match && !ev.keptBy) continue;
    const base = { productId: p.id, title: p.title, ev };
    if (ev.keptBy) { items.push({ ...base, status: "KEPT_BY_RULE" }); continue; }
    if (ex.has(p.id)) { items.push({ ...base, status: "EXEMPT" }); continue; }
    if (inSet.has(p.id)) { items.push({ ...base, status: "ALREADY_EXCLUDED" }); continue; }
    if (pend.has(p.id)) { items.push({ ...base, status: "ALREADY_PENDING" }); continue; }
    cands.push({ ...base, status: "WOULD_EXCLUDE", spend7d: ev.spend7d, savedEstimate: ev.savedEstimate });
  }
  const cap = capCount(set.capPct, ds.advertised);
  const { take, blocked } = planWithinCap(cands, inSet.size + pend.size, cap);
  for (const t of take) items.push(t);
  for (const b of blocked) items.push({ productId: b.productId, title: b.title, ev: b.ev, status: "OVER_CAP" });
  return { items, checked: ds.products.length, cap, excludedNow: inSet.size, capPct: set.capPct, today: ds.today };
}

let dbUtf8: Promise<boolean> | null = null;
/** Some local Postgres installs are WIN1252, which cannot store the rupee sign. Probe once and degrade to "Rs " there. */
function dbIsUtf8(): Promise<boolean> {
  dbUtf8 ??= db.$queryRaw<{ server_encoding: string }[]>`show server_encoding`.then((r) => String(r[0]?.server_encoding).toUpperCase() === "UTF8").catch(() => true);
  return dbUtf8;
}

export async function snapshotOf(item: PlanItem, extra: Record<string, unknown> = {}): Promise<Prisma.InputJsonValue> {
  const utf8 = await dbIsUtf8();
  const reasons = utf8 ? item.ev.reasons : item.ev.reasons.map((r) => r.replaceAll("₹", "Rs "));
  return { kind: "stoploss", productId: item.productId, reasons, savedEstimate: item.ev.savedEstimate, spend7d: Math.round(item.ev.spend7d), isEstimate: true, ...extra } as Prisma.InputJsonValue;
}
