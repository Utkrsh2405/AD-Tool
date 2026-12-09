/**
 * Demo workspace only: adds three small demo campaigns with believable waste (and one strong, budget-capped campaign) so the
 * Bleed Agent has something real to find. Rows are tagged extra.agentDemo = true. Idempotent. Never runs for real workspaces.
 */
import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { orgHasDemoData } from "@/server/demo/guard";
import { addDays } from "@/server/rules/conditions";

interface Seed { ext: string; name: string; budget: number; daily: { spend: number; purchases: number; value: number; freq: number } }

const SEEDS: Seed[] = [
  { ext: "demo-agent-winter-test", name: "Prospecting | Lookalike 1% | Winter Test", budget: 2500, daily: { spend: 2050, purchases: 0, value: 0, freq: 1.6 } },
  { ext: "demo-agent-festive-acc", name: "Prospecting | Interest | Festive Accessories", budget: 3000, daily: { spend: 2800, purchases: 3, value: 3300, freq: 2.1 } },
  { ext: "demo-agent-reels-sale", name: "Reels | Broad | Ethnic Wear Sale", budget: 1500, daily: { spend: 1480, purchases: 9, value: 7700, freq: 1.4 } },
];

export async function ensureDemoWaste(orgId: string): Promise<void> {
  if (!(await orgHasDemoData(orgId))) return;
  const account = await db.adAccount.findFirst({ where: { orgId, platform: "META", isEnabled: true, connection: { externalId: { startsWith: "demo-" } } }, select: { id: true } });
  const latest = await db.insightDaily.findFirst({ where: { orgId, level: "CAMPAIGN" }, orderBy: { date: "desc" }, select: { date: true } });
  if (!account || !latest) return;
  const end = latest.date.toISOString().slice(0, 10);
  for (const s of SEEDS) {
    const camp = await db.campaign.upsert({
      where: { adAccountId_externalId: { adAccountId: account.id, externalId: s.ext } },
      create: { adAccountId: account.id, platform: "META", externalId: s.ext, name: s.name, objective: "OUTCOME_SALES", status: "ACTIVE", budgetType: "DAILY", budget: s.budget, budgetLevel: "CAMPAIGN", spendCategory: "PERFORMANCE" },
      update: {},
      select: { externalId: true, status: true },
    });
    if (camp.status !== "ACTIVE") continue;
    const data = Array.from({ length: 10 }, (_, i) => {
      const wobble = 1 + (((i * 7) % 5) - 2) * 0.03; // small, deterministic day-to-day variation
      const spend = Math.round(s.daily.spend * wobble);
      const purchases = Math.round(s.daily.purchases * wobble);
      const clicks = Math.round(spend / 11);
      return {
        orgId, platform: "META" as const, adAccountId: account.id, level: "CAMPAIGN" as const, entityExtId: s.ext, campaignExtId: s.ext,
        date: new Date(`${addDays(end, -i)}T00:00:00.000Z`), spend, spendInrGst: Math.round(spend * 1.18), impressions: BigInt(Math.round(spend * 38)), reach: BigInt(Math.round(spend * 24)),
        clicks: BigInt(clicks), linkClicks: BigInt(Math.round(clicks * 0.8)), purchases, purchaseValue: Math.round(s.daily.value * wobble), addToCart: purchases * 3, initiateCheckout: purchases * 2,
        frequency: s.daily.freq, extra: { agentDemo: true } as Prisma.InputJsonValue,
      };
    });
    await db.insightDaily.createMany({ data, skipDuplicates: true });
  }
}
