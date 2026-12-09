/** Bleed Agent run lifecycle: create (idempotent per org per day), execute (QUEUED -> RUNNING -> DONE/FAILED), read. */
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { logAudit } from "@/server/audit";
import { emitNotification } from "@/server/notifications/emit";
import { generateStructured } from "@/server/ai/client";
import { hardBudgetCap } from "@/server/rules/evaluate";
import { addDays, type DayMetrics } from "@/server/rules/conditions";
import { formatNumberIndian } from "@/lib/format";
import { buildCards } from "./detectors";
import { ensureDemoWaste } from "./demo-waste";
import { applyPhrasing, templateText, type Phrased } from "./phrase";
import { getPrefs, resolveRoasTarget } from "./prefs";
import type { AgentPrefs, CampaignFacts, Card, DetectInput, ProductFacts } from "./types";

export const istDay = (now = new Date()) => new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
const STALE_RUNNING_MS = 10 * 60_000;

export interface RunProgress { pct: number; step: string }
export interface RunResultMeta {
  progress: RunProgress;
  asOf?: string;
  roasTarget?: { value: number; source: string };
  count?: number;
  totalSavings?: number;
  ai?: { mode: "AI" | "TEMPLATE"; configured: boolean; rejected: number; note?: string };
  notes?: string[];
}

async function setProgress(runId: string, progress: RunProgress, extra: Partial<RunResultMeta> = {}) {
  const cur = await db.agentRun.findUnique({ where: { id: runId }, select: { result: true } });
  const prev = (cur?.result && typeof cur.result === "object" ? cur.result : {}) as Record<string, unknown>;
  await db.agentRun.update({ where: { id: runId }, data: { result: { ...prev, ...extra, progress } as unknown as Prisma.InputJsonValue } });
}

/** Creates a QUEUED run. Returns the existing run for today unless `force`. */
export async function createRun(o: { orgId: string; userId: string; force?: boolean; now?: Date }): Promise<{ run: { id: string; status: string }; reused: boolean }> {
  const forDate = new Date(`${istDay(o.now)}T00:00:00.000Z`);
  if (!o.force) {
    const existing = await db.agentRun.findFirst({
      where: { orgId: o.orgId, kind: "BLEED", forDate, status: { in: ["QUEUED", "RUNNING", "DONE"] } },
      orderBy: { startedAt: { sort: "desc", nulls: "first" } }, select: { id: true, status: true },
    });
    if (existing) return { run: existing, reused: true };
  } else {
    const busy = await db.agentRun.findFirst({ where: { orgId: o.orgId, kind: "BLEED", status: { in: ["QUEUED", "RUNNING"] } }, select: { id: true, status: true } });
    if (busy) return { run: busy, reused: true };
  }
  const prefs = await getPrefs(o.orgId);
  const run = await db.agentRun.create({
    data: {
      orgId: o.orgId, kind: "BLEED", status: "QUEUED", forDate, createdByUserId: o.userId,
      input: { prefs, force: !!o.force } as unknown as Prisma.InputJsonValue,
      result: { progress: { pct: 0, step: "Waiting to start" }, queuedAt: Date.now() } as unknown as Prisma.InputJsonValue,
    },
    select: { id: true, status: true },
  });
  await logAudit({ orgId: o.orgId, userId: o.userId, action: "agent.run.requested", entity: "agentRun", entityId: run.id, after: { forced: !!o.force } });
  return { run, reused: false };
}

async function loadInputs(orgId: string, prefs: AgentPrefs, notes: string[]): Promise<DetectInput | null> {
  const latest = await db.insightDaily.findFirst({ where: { orgId, level: "CAMPAIGN" }, orderBy: { date: "desc" }, select: { date: true } });
  if (!latest) return null;
  const asOf = latest.date.toISOString().slice(0, 10);
  if (asOf < addDays(istDay(), -3)) notes.push(`Your latest campaign numbers are from ${asOf}, so this report uses the days up to then.`);
  const since = new Date(`${addDays(asOf, -(Math.max(prefs.windowDays, 7) + 1))}T00:00:00Z`);

  const campaigns = await db.campaign.findMany({
    where: { adAccount: { orgId, isEnabled: true }, status: "ACTIVE" },
    select: { platform: true, externalId: true, name: true, budgetType: true, budget: true, spendCategory: true },
  });
  const rows = await db.insightDaily.findMany({
    where: { orgId, level: "CAMPAIGN", date: { gte: since }, entityExtId: { in: campaigns.map((c) => c.externalId) } },
    select: { platform: true, entityExtId: true, date: true, spend: true, impressions: true, clicks: true, purchases: true, purchaseValue: true, frequency: true },
  });
  const byKey = new Map<string, DayMetrics[]>();
  for (const r of rows) {
    const k = `${r.platform}:${r.entityExtId}`;
    const d: DayMetrics = {
      date: r.date.toISOString().slice(0, 10), spend: Number(r.spend), impressions: Number(r.impressions), clicks: Number(r.clicks),
      purchases: Number(r.purchases), purchaseValue: Number(r.purchaseValue), frequency: r.frequency == null ? null : Number(r.frequency),
    };
    const l = byKey.get(k);
    if (l) l.push(d); else byKey.set(k, [d]);
  }
  const campaignFacts: CampaignFacts[] = campaigns
    .filter((c) => c.platform === "META" || c.platform === "GOOGLE")
    .map((c) => ({
      platform: c.platform as "META" | "GOOGLE", externalId: c.externalId, name: c.name,
      dailyBudget: c.budgetType === "DAILY" && c.budget ? Number(c.budget) : null, category: c.spendCategory,
      days: byKey.get(`${c.platform}:${c.externalId}`) ?? [],
    }));

  // Products: only those still in ads (not already in the stoploss set).
  const [prodRows, products, excluded] = await Promise.all([
    db.productInsightDaily.findMany({
      where: { orgId, productId: { not: null }, date: { gte: since } },
      select: { productId: true, date: true, spend: true, purchases: true, purchaseValue: true },
    }),
    db.product.findMany({ where: { store: { orgId }, status: "ACTIVE" }, select: { id: true, title: true, totalInventory: true } }),
    db.productSetMember.findMany({ where: { productSet: { orgId, isSystemStoploss: true } }, select: { productId: true } }),
  ]);
  const skip = new Set(excluded.map((e) => e.productId));
  const info = new Map(products.map((p) => [p.id, p]));
  const pdays = new Map<string, Map<string, { date: string; spend: number; purchases: number; revenue: number }>>();
  for (const r of prodRows) {
    if (!r.productId || skip.has(r.productId) || !info.has(r.productId)) continue;
    const date = r.date.toISOString().slice(0, 10);
    const m = pdays.get(r.productId) ?? new Map();
    const cur = m.get(date) ?? { date, spend: 0, purchases: 0, revenue: 0 };
    cur.spend += Number(r.spend); cur.purchases += r.purchases; cur.revenue += Number(r.purchaseValue);
    m.set(date, cur); pdays.set(r.productId, m);
  }
  const productFacts: ProductFacts[] = [...pdays.entries()].map(([id, m]) => ({ productId: id, title: info.get(id)!.title, inventory: info.get(id)!.totalInventory, days: [...m.values()] }));

  const rt = await resolveRoasTarget(orgId, prefs);
  notes.push(rt.source === "DEFAULT" ? `No ROAS target is set, so ${rt.value}x was used. Set yours under Configure targets.` : `ROAS target used: ${rt.value}x.`);
  return { asOf, prefs, roasTarget: rt.value, maxDailyBudget: hardBudgetCap(), campaigns: campaignFacts, products: productFacts };
}

const phraseSchema = z.object({ items: z.array(z.object({ key: z.string(), title: z.string(), explanation: z.string() })).max(30) });

async function phrase(orgId: string, cards: Card[]): Promise<{ phrased: Phrased[] | null; mode: "AI" | "TEMPLATE"; configured: boolean; note?: string }> {
  if (cards.length === 0) return { phrased: null, mode: "TEMPLATE", configured: true };
  const facts = cards.map((c) => ({
    key: c.key, kind: c.kind, name: c.entity.name, change: c.change, estimatedSavingInr: c.savings,
    window: c.evidence.window, facts: c.evidence.facts, perDay: c.evidence.rows.map((r) => ({ date: r.label, spend: r.spend, sales: r.purchases, revenue: r.revenue })),
  }));
  const res = await generateStructured({
    orgId, feature: "bleed-agent", schema: phraseSchema, maxTokens: 2500,
    system: "You write short, plain-English notes for an Indian D2C founder about ad spend suggestions. You only rephrase the facts you are given. Never invent, convert, add up or round numbers: use only numbers that appear in the facts, exactly as given (write rupee amounts like Rs 4,500). Do not promise results. Title: at most 14 words. Explanation: at most 2 short sentences. Reply as JSON: {\"items\":[{\"key\",\"title\",\"explanation\"}]} with one item per card key.",
    user: `Facts (JSON):\n${JSON.stringify(facts)}`,
    sampleFactory: () => ({ items: cards.map((c) => ({ key: c.key, ...templateText(c) })) }),
  });
  if (res.ok && !res.isSample) return { phrased: res.data.items, mode: "AI", configured: true };
  if (res.ok) return { phrased: null, mode: "TEMPLATE", configured: false, note: res.note };
  return { phrased: null, mode: "TEMPLATE", configured: true, note: res.message };
}

/** Runs one queued run. Safe to call from the worker or inline; the atomic claim means it only ever runs once. */
export async function executeAgentRun(runId: string): Promise<{ ok: boolean; claimed: boolean }> {
  const claim = await db.agentRun.updateMany({ where: { id: runId, status: "QUEUED" }, data: { status: "RUNNING", startedAt: new Date() } });
  if (claim.count === 0) return { ok: true, claimed: false };
  const run = await db.agentRun.findUnique({ where: { id: runId } });
  if (!run) return { ok: false, claimed: true };
  const notes: string[] = [];
  try {
    await setProgress(runId, { pct: 10, step: "Reading your settings" });
    const prefs = await getPrefs(run.orgId);
    await ensureDemoWaste(run.orgId).catch(() => undefined);
    await setProgress(runId, { pct: 30, step: "Reading campaign and product numbers" });
    const input = await loadInputs(run.orgId, prefs, notes);
    if (!input) {
      await db.agentRun.update({
        where: { id: runId },
        data: { status: "DONE", finishedAt: new Date(), result: { progress: { pct: 100, step: "Done" }, count: 0, totalSavings: 0, ai: { mode: "TEMPLATE", configured: true, rejected: 0 }, notes: ["No campaign numbers yet. Connect an ad account and let it finish syncing, then run again."] } as unknown as Prisma.InputJsonValue },
      });
      return { ok: true, claimed: true };
    }
    await setProgress(runId, { pct: 55, step: "Looking for wasted spend" }, { asOf: input.asOf });
    const raw = buildCards(input);
    await setProgress(runId, { pct: 75, step: "Writing it up in plain English" });
    const ph = await phrase(run.orgId, raw);
    const done = applyPhrasing(raw, ph.phrased);
    const total = Math.round(done.cards.reduce((a, c) => a + c.savings, 0) * 100) / 100;
    await setProgress(runId, { pct: 92, step: "Saving suggestions" });
    await db.$transaction([
      db.agentRecommendation.deleteMany({ where: { runId } }),
      db.agentRecommendation.createMany({
        data: done.cards.map((c) => ({
          runId, orgId: run.orgId, kind: c.kind, projectedSavings: c.savings,
          entityRef: { key: c.key, ...c.entity, change: c.change, title: c.title, explanation: c.explanation, phrasedBy: c.phrasedBy } as unknown as Prisma.InputJsonValue,
          evidence: c.evidence as unknown as Prisma.InputJsonValue,
        })),
      }),
      db.agentRun.update({
        where: { id: runId },
        data: {
          status: "DONE", finishedAt: new Date(),
          result: {
            progress: { pct: 100, step: "Done" }, asOf: input.asOf, roasTarget: { value: input.roasTarget }, count: done.cards.length, totalSavings: total,
            ai: { mode: ph.mode, configured: ph.configured, rejected: done.rejected, note: ph.note }, notes,
          } as unknown as Prisma.InputJsonValue,
        },
      }),
    ]);
    await logAudit({ orgId: run.orgId, userId: null, action: "agent.run.finished", entity: "agentRun", entityId: runId, after: { count: done.cards.length, totalSavings: total } });
    await emitNotification({
      orgId: run.orgId, type: "ACTIVITY", entityType: "ACCOUNT", entityId: runId,
      title: done.cards.length ? `Your Bleed Agent report is ready: ${done.cards.length} suggestion${done.cards.length > 1 ? "s" : ""}` : "Your Bleed Agent report is ready: nothing needs fixing",
      body: done.cards.length ? `Possible waste found: about Rs ${formatNumberIndian(Math.round(total))} (an estimate). Open Campaign Manager > Bleed Agent to review.` : "We did not find spend that needs changing today.",
      dedupeKey: `bleed-agent:${runId}`, payload: { href: "/campaign-manager/bleed-agent" },
    });
    return { ok: true, claimed: true };
  } catch (e) {
    console.error("[agent] run failed", e instanceof Error ? e.message : "unknown");
    await db.agentRun.update({ where: { id: runId }, data: { status: "FAILED", finishedAt: new Date(), error: "Something went wrong while building your report. Nothing was changed. Please try again." } }).catch(() => undefined);
    return { ok: false, claimed: true };
  }
}

/** Marks runs stuck in RUNNING (server restarted mid-run) as failed so the page does not wait forever. */
export async function reapStale(orgId: string): Promise<void> {
  await db.agentRun.updateMany({
    where: { orgId, status: "RUNNING", startedAt: { lt: new Date(Date.now() - STALE_RUNNING_MS) } },
    data: { status: "FAILED", finishedAt: new Date(), error: "This run stopped unexpectedly. Please run it again." },
  });
}
