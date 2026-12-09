/** Read models for the Product stoploss page. No "use server". */
import { db } from "@/server/db";
import { orgHasDemoData } from "@/server/demo/guard";
import { ensureDemoStoploss } from "./demo";
import { advertisedCount, ensureSystemSet } from "./core";
import { capCount, describeRule, parseConfig, type LogRow, type StoplossConfig } from "./pure";

export interface RuleView { id: string; name: string; isEnabled: boolean; requireApproval: boolean; summary: string; config: StoplossConfig; lastRunAt: string | null }
export interface ExcludedView { productId: string; title: string; imageUrl: string | null; stock: number; addedAt: string; spend7d: number | null }
export interface ExemptionView { productId: string; title: string; note: string | null; createdAt: string }
export interface PendingView {
  id: string; ruleName: string; productId: string; productName: string; createdAt: string;
  reasons: string[]; savedEstimate: number | null; exempt: boolean;
}
export interface HistoryView { id: string; ruleId: string; ruleName: string; productName: string; status: string; message: string | null; createdAt: string; savedEstimate: number | null }
export interface PageData {
  rules: RuleView[];
  excluded: ExcludedView[];
  exemptions: ExemptionView[];
  pending: PendingView[];
  history: HistoryView[];
  capPct: number; capCount: number; advertised: number;
  isDemo: boolean; hasProducts: boolean;
  /** Product to pre-fill from ?product=<id>. */
  focus: { id: string; title: string; excluded: boolean; exempt: boolean } | null;
}

const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);
const snap = (s: unknown): { reasons: string[]; saved: number | null } => {
  const o = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
  return { reasons: Array.isArray(o.reasons) ? o.reasons.filter((r): r is string => typeof r === "string") : [], saved: num(o.savedEstimate) };
};

export async function loadLog(orgId: string, ruleId?: string, take = 1000): Promise<LogRow[]> {
  const runs = await db.ruleRun.findMany({
    where: { rule: { orgId, entityType: "PRODUCT", ...(ruleId ? { id: ruleId } : {}) } },
    orderBy: { createdAt: "desc" }, take, include: { rule: { select: { name: true } } },
  });
  return runs.map((r) => {
    const s = snap(r.snapshot);
    return { at: r.createdAt, rule: r.rule.name, product: r.entityName ?? "", status: r.status, message: r.message ?? "", savedEstimate: s.saved, reasons: s.reasons.join("; ") };
  });
}

export async function loadPage(orgId: string, productParam?: string): Promise<PageData> {
  const isDemo = await orgHasDemoData(orgId);
  if (isDemo) await ensureDemoStoploss(orgId).catch((e) => console.error("[stoploss] demo seed failed", e instanceof Error ? e.message : e));
  const set = await ensureSystemSet(orgId);
  const [rules, members, exempt, pending, history, advertised, productCount] = await Promise.all([
    db.automationRule.findMany({ where: { orgId, entityType: "PRODUCT" }, orderBy: { createdAt: "asc" } }),
    db.productSetMember.findMany({ where: { productSetId: set.id }, include: { product: { select: { title: true, imageUrl: true, totalInventory: true } } }, orderBy: { addedAt: "desc" } }),
    db.stoplossExemption.findMany({ where: { orgId }, include: { product: { select: { title: true } } }, orderBy: { createdAt: "desc" } }),
    db.ruleRun.findMany({ where: { status: "PENDING_APPROVAL", rule: { orgId, entityType: "PRODUCT" } }, orderBy: { createdAt: "desc" }, take: 100, include: { rule: { select: { name: true } } } }),
    db.ruleRun.findMany({ where: { rule: { orgId, entityType: "PRODUCT" } }, orderBy: { createdAt: "desc" }, take: 100, include: { rule: { select: { name: true } } } }),
    advertisedCount(orgId),
    db.product.count({ where: { store: { orgId }, status: "ACTIVE" } }),
  ]);
  const exemptIds = new Set(exempt.map((e) => e.productId));
  const memberIds = new Set(members.map((m) => m.productId));
  let focus: PageData["focus"] = null;
  if (productParam && /^[a-z0-9_-]{8,64}$/i.test(productParam)) {
    const p = await db.product.findFirst({ where: { id: productParam, store: { orgId } }, select: { id: true, title: true } });
    if (p) focus = { id: p.id, title: p.title, excluded: memberIds.has(p.id), exempt: exemptIds.has(p.id) };
  }
  return {
    rules: rules.map((r) => {
      const config = parseConfig(r.conditions);
      return { id: r.id, name: r.name, isEnabled: r.isEnabled, requireApproval: r.requireApproval, summary: describeRule(config), config, lastRunAt: r.lastRunAt?.toISOString() ?? null };
    }),
    excluded: members.map((m) => ({ productId: m.productId, title: m.product.title, imageUrl: m.product.imageUrl, stock: m.product.totalInventory, addedAt: m.addedAt.toISOString(), spend7d: null })),
    exemptions: exempt.map((e) => ({ productId: e.productId, title: e.product.title, note: e.note, createdAt: e.createdAt.toISOString() })),
    pending: pending.map((p) => {
      const s = snap(p.snapshot);
      return { id: p.id, ruleName: p.rule.name, productId: p.entityExtId, productName: p.entityName ?? "Product", createdAt: p.createdAt.toISOString(), reasons: s.reasons, savedEstimate: s.saved, exempt: exemptIds.has(p.entityExtId) };
    }),
    history: history.map((h) => ({ id: h.id, ruleId: h.ruleId, ruleName: h.rule.name, productName: h.entityName ?? "", status: h.status, message: h.message, createdAt: h.createdAt.toISOString(), savedEstimate: snap(h.snapshot).saved })),
    capPct: set.capPct, capCount: capCount(set.capPct, advertised), advertised, isDemo, hasProducts: productCount > 0, focus,
  };
}
