/** Lazy demo seed for Product stoploss: sample rules, run history, a few removed products and one protected bestseller. */
import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { applyExclusion, ensureSystemSet, loadDataset, snapshotOf, type PlanItem } from "./core";
import { capCount, evaluateProduct, windowTotals, type StoplossConfig } from "./pure";

const KEY = "demo-stoploss-1";
const DAY = 86_400_000;

const RULES: { key: string; name: string; enabled: boolean; cfg: StoplossConfig }[] = [
  {
    key: KEY, name: "Stop products with weak returns", enabled: true,
    cfg: {
      kind: "stoploss", action: "EXCLUDE",
      exclude: [{ metric: "roas", op: "lt", value: 1, windowDays: 14 }, { metric: "spend", op: "gte", value: 2000, windowDays: 14 }],
      keep: [{ metric: "websiteRevenue", op: "gte", value: 50000, windowDays: 14 }],
    },
  },
  {
    key: "demo-stoploss-2", name: "Spent but no sale in 7 days", enabled: true,
    cfg: { kind: "stoploss", action: "EXCLUDE", exclude: [{ metric: "orders", op: "lte", value: 0, windowDays: 7 }, { metric: "spend", op: "gte", value: 1000, windowDays: 7 }], keep: [] },
  },
  {
    key: "demo-stoploss-3", name: "Heavy spend, low return (30 days)", enabled: false,
    cfg: { kind: "stoploss", action: "EXCLUDE", exclude: [{ metric: "roas", op: "lt", value: 1.5, windowDays: 30 }, { metric: "spend", op: "gte", value: 8000, windowDays: 30 }], keep: [] },
  },
];

export async function ensureDemoStoploss(orgId: string): Promise<void> {
  if (await db.automationRule.findFirst({ where: { orgId, managedKey: KEY }, select: { id: true } })) return;
  const set = await ensureSystemSet(orgId);
  const ds = await loadDataset(orgId, new Date(), { website: true });
  if (!ds.hasInsights) return;
  const rules: Record<string, string> = {};
  try {
    for (const r of RULES) {
      const row = await db.automationRule.create({
        data: {
          orgId, name: r.name, entityType: "PRODUCT", managedKey: r.key, isEnabled: r.enabled, requireApproval: true, actionType: "NOTIFY_ONLY", cooldownHours: 24,
          scope: { level: "PRODUCT", stoploss: true, demo: true }, conditions: r.cfg as unknown as Prisma.InputJsonValue, exclusionCapPct: set.capPct,
          lastRunAt: r.enabled ? new Date(Date.now() - DAY) : null,
        },
      });
      rules[r.key] = row.id;
    }
  } catch {
    return; // another request seeded at the same time
  }

  const now = Date.now();
  const used = new Set<string>();
  const pick = (cfg: StoplossConfig, n: number) => {
    const out: PlanItem[] = [];
    const ranked = ds.products
      .map((p) => ({ p, ev: evaluateProduct(cfg, p, ds.today) }))
      .filter((x) => x.ev.match && !used.has(x.p.id))
      .sort((a, b) => b.ev.spend7d - a.ev.spend7d);
    for (const x of ranked.slice(0, n)) { used.add(x.p.id); out.push({ productId: x.p.id, title: x.p.title, status: "WOULD_EXCLUDE", ev: x.ev }); }
    return out;
  };
  const mk = async (ruleKey: string, item: PlanItem, status: "APPLIED" | "PENDING_APPROVAL" | "SKIPPED", ageDays: number, message: string) =>
    db.ruleRun.create({
      data: {
        ruleId: rules[ruleKey], entityExtId: item.productId, entityName: item.title, status, snapshot: await snapshotOf(item, { demo: true }), message,
        createdAt: new Date(now - ageDays * DAY), appliedAt: status === "APPLIED" ? new Date(now - ageDays * DAY + 3_600_000) : null,
      },
    });

  const first = pick(RULES[0].cfg, 5);
  const cap = capCount(set.capPct, ds.advertised);
  let applied = 0;
  for (const [i, item] of first.entries()) {
    if (i < 2 && applied < cap) {
      const res = await applyExclusion(orgId, set.id, item.productId, { capPct: null, advertised: 0 });
      if (res.ok) { applied++; await mk(KEY, item, "APPLIED", i === 0 ? 5 : 3, "Removed from your ads (demo: nothing was sent to your ad accounts)"); continue; }
    }
    if (i < 4) await mk(KEY, item, "PENDING_APPROVAL", 0, "Waiting for approval");
    else await mk(KEY, item, "SKIPPED", 6, "Dismissed by you. Nothing was changed.");
  }
  for (const item of pick(RULES[1].cfg, 2)) await mk("demo-stoploss-2", item, "PENDING_APPROVAL", 0, "Waiting for approval");
  await db.ruleRun.create({
    data: { ruleId: rules["demo-stoploss-2"], entityExtId: "-", entityName: "No products", status: "EVALUATED_NO_MATCH", snapshot: { kind: "stoploss", demo: true }, message: `Checked ${ds.products.length} products. Nothing matched.`, createdAt: new Date(now - 8 * DAY) },
  });

  // Protect the best earner so it can never be removed.
  const best = ds.products.map((p) => ({ p, rev: windowTotals(p.days, ds.today, 30).revenue })).sort((a, b) => b.rev - a.rev)[0];
  if (best && best.rev > 0) {
    await db.stoplossExemption.upsert({
      where: { orgId_productId: { orgId, productId: best.p.id } }, update: {},
      create: { orgId, productId: best.p.id, note: "Bestseller. Always keep in ads." },
    });
  }
}
