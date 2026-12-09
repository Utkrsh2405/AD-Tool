/**
 * Behaviour tests for the product rule runner against an in-memory fake database (injected through the db singleton).
 * Covers: dry run has no side effects, approval path, cap enforced inside the transaction, exemptions, cooldown.
 */
import test from "node:test";
import assert from "node:assert/strict";

const NOW = new Date("2026-12-07T06:00:00Z");
const TODAY = "2026-12-06"; // yesterday (IST) is the newest complete day
const dayAgo = (d: number) => new Date(new Date("2026-12-07T00:00:00Z").getTime() - d * 86_400_000);

interface Row { [k: string]: unknown }
function makeFake() {
  const writes: string[] = [];
  const t = {
    products: [] as Row[], insights: [] as Row[], sets: [] as Row[], members: [] as Row[], exemptions: [] as Row[], runs: [] as Row[],
    rules: [] as Row[], notifications: [] as Row[], audits: [] as Row[],
  };
  let n = 0;
  const id = (p: string) => `${p}${++n}`;
  const w = (name: string) => writes.push(name);
  const matchRun = (r: Row, where: Row) => {
    if (where.ruleId && r.ruleId !== where.ruleId) return false;
    const st = where.status as unknown;
    if (typeof st === "string" && r.status !== st) return false;
    if (st && typeof st === "object" && !(st as { in: string[] }).in.includes(r.status as string)) return false;
    const ca = where.createdAt as { gte?: Date } | undefined;
    if (ca?.gte && (r.createdAt as Date) < ca.gte) return false;
    const ee = where.entityExtId as { in?: string[] } | undefined;
    if (ee?.in && !ee.in.includes(r.entityExtId as string)) return false;
    return true;
  };
  const db = {
    product: {
      findMany: async () => t.products.map((p) => ({ id: p.id, title: p.title, totalInventory: p.stock })),
      count: async () => t.products.length,
    },
    productInsightDaily: { findMany: async () => t.insights },
    stoplossExemption: { findMany: async () => t.exemptions },
    productSet: {
      findFirst: async () => t.sets[0] ?? null,
      create: async ({ data }: { data: Row }) => { w("productSet.create"); const r = { id: id("set"), ...data }; t.sets.push(r); return r; },
      update: async () => { w("productSet.update"); return {}; },
      findUnique: async () => null, // pushSet then returns [] (nothing to push in tests)
    },
    productSetMember: {
      findMany: async () => t.members.map((m) => ({ productId: m.productId })),
      count: async () => t.members.length,
      createMany: async ({ data }: { data: Row[] }) => { w("member.createMany"); for (const d of data) if (!t.members.some((m) => m.productId === d.productId)) t.members.push(d); return { count: data.length }; },
      deleteMany: async ({ where }: { where: { productId: { in: string[] } } }) => { w("member.deleteMany"); t.members = t.members.filter((m) => !where.productId.in.includes(m.productId as string)); return {}; },
    },
    catalog: { findMany: async () => [] },
    ruleRun: {
      findMany: async ({ where }: { where: Row }) => t.runs.filter((r) => matchRun(r, where)),
      create: async ({ data }: { data: Row }) => { w("ruleRun.create"); const r = { id: id("run"), createdAt: new Date(NOW), approvedById: null, appliedAt: null, ...data }; t.runs.push(r); return r; },
      update: async ({ where, data }: { where: { id: string }; data: Row }) => { w("ruleRun.update"); const r = t.runs.find((x) => x.id === where.id)!; Object.assign(r, data); return r; },
    },
    automationRule: { update: async () => { w("rule.update"); return {}; } },
    notification: { findUnique: async () => null, create: async ({ data }: { data: Row }) => { w("notification.create"); t.notifications.push(data); return { id: id("n") }; } },
    auditLog: { create: async ({ data }: { data: Row }) => { w("audit.create"); t.audits.push(data); return {}; } },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(db),
  };
  return { db, t, writes };
}

const fake = makeFake();
(globalThis as unknown as { prisma: unknown }).prisma = fake.db;

function rule(over: Record<string, unknown> = {}) {
  return {
    id: "rule1", orgId: "org1", name: "No-sales products", isEnabled: true, requireApproval: true, platform: null, scope: { minSpend: 0, runEveryHours: 24 },
    conditions: [{ metric: "spend", op: "gt", value: 1000, windowDays: 7 }, { metric: "orders", op: "eq", value: 0, windowDays: 7 }],
    actionType: "PAUSE", actionValue: null, maxBudgetCap: null, cooldownHours: 24, notifyEmails: [], entityType: "PRODUCT", exemptions: [],
    exclusionCapPct: 20, managedKey: null, lastRunAt: null, createdAt: NOW, ...over,
  } as never;
}

function seed(nProducts: number, losers: string[]) {
  fake.t.products = Array.from({ length: nProducts }, (_, i) => ({ id: `p${i}`, title: `Product ${i}`, stock: 5 }));
  fake.t.insights = [];
  for (const pid of losers) {
    for (let d = 1; d <= 7; d++) {
      const date = dayAgo(d);
      fake.t.insights.push({ productId: pid, date, spend: 300, impressions: 1000, clicks: 20, purchases: 0, purchaseValue: 0 });
    }
  }
  fake.t.sets = []; fake.t.members = []; fake.t.exemptions = []; fake.t.runs = []; fake.t.notifications = []; fake.t.audits = [];
  fake.writes.length = 0;
}

test("dry run: lists products and estimated saved spend with zero writes", async () => {
  seed(20, ["p1", "p2"]);
  const { dryRunProductRule } = await import("./product-rules");
  const r = await dryRunProductRule(rule(), NOW);
  assert.equal(r.dryRun, true);
  assert.deepEqual(r.items.map((i) => i.productId).sort(), ["p1", "p2"]);
  assert.equal(r.estSavedSpend, 4200); // 2 x (300/day x 7)
  assert.match(r.note, /estimate/i);
  assert.deepEqual(fake.writes, [], "dry run must not write anything");
  assert.equal(fake.t.sets.length, 0);
});

test("requires approval: live run creates pending per-product rows and does not change the set", async () => {
  seed(20, ["p1", "p2"]);
  const { runProductRule } = await import("./product-rules");
  const r = await runProductRule(rule(), { now: NOW });
  assert.equal(r.created, 2);
  assert.equal(r.pending, 2);
  assert.equal(r.applied, 0);
  assert.deepEqual(fake.t.runs.map((x) => [x.entityExtId, x.status]).sort(), [["p1", "PENDING_APPROVAL"], ["p2", "PENDING_APPROVAL"]]);
  assert.equal(fake.t.members.length, 0);
  assert.ok(fake.t.notifications.some((n) => /waiting for your OK/.test(n.title as string)));
});

test("approval path: approving a pending run excludes the product, writes audit, marks APPLIED", async () => {
  seed(20, ["p1"]);
  const { runProductRule, executeProductRun } = await import("./product-rules");
  await runProductRule(rule(), { now: NOW });
  const run = fake.t.runs[0]!;
  const res = await executeProductRun(rule(), run as never, "user1");
  assert.equal(res.status, "APPLIED");
  assert.deepEqual(fake.t.members.map((m) => m.productId), ["p1"]);
  assert.equal(fake.t.sets[0]?.isSystemStoploss, true);
  assert.ok(fake.t.audits.some((a) => a.action === "stoploss.excluded"));
});

test("auto-apply rule (approval off) excludes immediately and logs per product", async () => {
  seed(20, ["p1", "p2"]);
  const { runProductRule } = await import("./product-rules");
  const r = await runProductRule(rule({ requireApproval: false }), { now: NOW });
  assert.equal(r.applied, 2);
  assert.equal(fake.t.members.length, 2);
  assert.equal(fake.t.runs.filter((x) => x.status === "APPLIED").length, 2);
});

test("cap is enforced end to end: 10 matches in a 20-product catalogue at 20% excludes only 4", async () => {
  seed(20, ["p0", "p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "p9"]);
  const { runProductRule } = await import("./product-rules");
  const r = await runProductRule(rule({ requireApproval: false }), { now: NOW });
  assert.equal(fake.t.members.length, 4);
  assert.equal(r.capHit, true);
  assert.equal(fake.t.runs.filter((x) => x.status === "SKIPPED").length, 6);
});

test("cap is re-asserted inside the transaction when approvals pile up", async () => {
  seed(20, ["p0", "p1"]);
  const { applyProductRuns } = await import("./product-rules");
  // 5 members already present (25% > 20% cap): a stale pending approval must not push the set higher.
  fake.t.sets = [{ id: "set0", isSystemStoploss: true }];
  fake.t.members = ["m1", "m2", "m3", "m4"].map((productId) => ({ productId })); // 4/20 = 20%: at the limit
  const mk = (pid: string) => ({ id: `r-${pid}`, ruleId: "rule1", entityExtId: pid, status: "PENDING_APPROVAL", createdAt: NOW, snapshot: { kind: "PRODUCT", productAction: "EXCLUDE", productId: pid, conditions: [], estSavedSpend: 100 } });
  fake.t.runs = [mk("p0"), mk("p1")];
  const out = await applyProductRuns(rule(), fake.t.runs as never, "user1");
  assert.deepEqual(out.map((o) => o.status), ["SKIPPED", "SKIPPED"]);
  assert.equal(fake.t.members.length, 4, "membership unchanged");
  assert.match(out[0]!.message, /limit/i);
});

test("exemption added after suggestion: approving it does not exclude the product", async () => {
  seed(20, ["p1"]);
  const { runProductRule, executeProductRun } = await import("./product-rules");
  await runProductRule(rule(), { now: NOW });
  fake.t.exemptions = [{ productId: "p1" }];
  const res = await executeProductRun(rule(), fake.t.runs[0] as never, "user1");
  assert.equal(res.status, "SKIPPED");
  assert.equal(fake.t.members.length, 0);
});

test("exempt products never appear in a run, even with approval off", async () => {
  seed(20, ["p1", "p2"]);
  fake.t.exemptions = [{ productId: "p1" }];
  const { runProductRule } = await import("./product-rules");
  await runProductRule(rule({ requireApproval: false }), { now: NOW });
  assert.deepEqual(fake.t.members.map((m) => m.productId), ["p2"]);
});

test("rule-specific exemptions list is honoured too", async () => {
  seed(20, ["p1", "p2"]);
  const { dryRunProductRule } = await import("./product-rules");
  const r = await dryRunProductRule(rule({ exemptions: ["p2"] }), NOW);
  assert.deepEqual(r.items.map((i) => i.productId), ["p1"]);
  assert.equal(r.blocked[0]?.reason, "exempt");
});

test("cooldown: a second run within the cooldown does not act on the same product again", async () => {
  seed(20, ["p1"]);
  const { runProductRule } = await import("./product-rules");
  await runProductRule(rule({ requireApproval: false }), { now: NOW });
  fake.t.members = []; // pretend it was put back by hand
  const again = await runProductRule(rule({ requireApproval: false }), { now: new Date(NOW.getTime() + 3_600_000) });
  assert.equal(again.created, 0);
  assert.equal(again.blocked[0]?.reason, "cooldown");
});

test("revenue protection: a product earning at least Y is not excluded", async () => {
  seed(20, []);
  for (let d = 1; d <= 7; d++) fake.t.insights.push({ productId: "p3", date: dayAgo(d), spend: 300, impressions: 1, clicks: 1, purchases: 0, purchaseValue: 1000 });
  const { dryRunProductRule } = await import("./product-rules");
  const r = await dryRunProductRule(rule({ scope: { protectRevenue: { value: 5000, windowDays: 7 } } }), NOW);
  assert.equal(r.items.length, 0);
  assert.equal(r.blocked[0]?.reason, "protected_revenue");
});

test("stale product data: nothing is checked or changed", async () => {
  seed(20, []);
  fake.t.insights = [{ productId: "p1", date: new Date("2026-11-01T00:00:00Z"), spend: 300, impressions: 1, clicks: 1, purchases: 0, purchaseValue: 0 }];
  const { runProductRule } = await import("./product-rules");
  const r = await runProductRule(rule({ requireApproval: false }), { now: NOW });
  assert.equal(r.items.length, 0);
  assert.match(r.note, /not synced/);
  assert.deepEqual(fake.writes, []);
});

test("auto re-include puts back a product once its conditions clear", async () => {
  seed(20, ["p1"]);
  const { runProductRule } = await import("./product-rules");
  const sc = { autoReinclude: true };
  await runProductRule(rule({ requireApproval: false, scope: sc }), { now: NOW });
  assert.equal(fake.t.members.length, 1);
  // Later: the product starts selling (history now has orders) and the cooldown has passed.
  for (const i of fake.t.insights) { i.purchases = 2; i.purchaseValue = 2000; }
  const later = new Date(NOW.getTime() + 30 * 3_600_000);
  fake.t.insights = fake.t.insights.map((i) => ({ ...i, date: new Date((i.date as Date).getTime() + 86_400_000) })); // data rolls forward a day
  const r = await runProductRule(rule({ requireApproval: false, scope: sc }), { now: later });
  assert.equal(r.items.some((i) => i.action === "INCLUDE" && i.productId === "p1"), true);
  assert.equal(fake.t.members.length, 0);
  void TODAY;
});
