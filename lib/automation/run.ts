import { Platform, Prisma, RuleAction, RuleRunStatus } from "@prisma/client";
import {
  dayKeys,
  evaluateCampaignRule,
  requiresBudgetChange,
  ruleDefinitionSchema,
  type DailyPerformance,
  type RuleDefinition,
} from "@/lib/automation/rules";
import { scaleCampaignDailyBudget, setCampaignStatus } from "@/lib/integrations/campaign-control";
import { prisma } from "@/lib/prisma";

const adPlatforms: Platform[] = [Platform.META, Platform.GOOGLE_ADS];

type RuleRecord = { id: string; workspaceId: string; action: RuleAction; definition: Prisma.JsonValue };

function startOfUtcDay(date: Date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

/**
 * Insights are stored under the ad account's local date at UTC midnight, so a day is complete only once
 * the account's own clock has passed it. Without a known timezone, assume the latest one (UTC-12).
 */
export function accountDayStart(now: Date, timeZone: string | null) {
  if (timeZone) {
    try {
      const local = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
      return new Date(`${local}T00:00:00.000Z`);
    } catch {
      // Unknown timezone names fall through to the conservative default.
    }
  }
  return startOfUtcDay(new Date(now.getTime() - 12 * 3_600_000));
}

async function loadCampaigns(workspaceId: string, definition: RuleDefinition) {
  const platforms = definition.scope.platform === "ALL" ? adPlatforms : [definition.scope.platform];
  const campaigns = await prisma.adCampaign.findMany({
    where: {
      workspaceId,
      platform: { in: platforms },
    },
    select: {
      id: true,
      platform: true,
      externalId: true,
      name: true,
      status: true,
      classifications: { select: { category: true } },
      adAccount: { select: { externalId: true, integrationId: true, currency: true, timezone: true } },
    },
  });
  // Filtered in memory so "%" and "_" in the name filter are matched literally, not as SQL wildcards.
  const nameFilter = definition.scope.nameContains.toLowerCase();
  return campaigns.filter((campaign) =>
    (!nameFilter || campaign.name.toLowerCase().includes(nameFilter)) &&
    (definition.scope.category === "ALL" ||
      (campaign.classifications[0]?.category ?? "UNCLASSIFIED") === definition.scope.category),
  );
}

async function loadDailyPerformance(
  workspaceId: string,
  campaigns: { platform: Platform; externalId: string }[],
  start: Date,
  endExclusive: Date,
) {
  const byCampaign = new Map<string, DailyPerformance[]>();
  if (!campaigns.length) return byCampaign;
  const rows = await prisma.adInsight.groupBy({
    by: ["platform", "entityExternalId", "date"],
    where: {
      workspaceId,
      entityLevel: "CAMPAIGN",
      date: { gte: start, lt: endExclusive },
      OR: adPlatforms.map((platform) => ({
        platform,
        entityExternalId: {
          in: campaigns.filter((campaign) => campaign.platform === platform).map((campaign) => campaign.externalId),
        },
      })),
    },
    _sum: { spend: true, impressions: true, clicks: true, conversions: true, conversionValue: true },
  });
  for (const row of rows) {
    const key = `${row.platform}:${row.entityExternalId}`;
    const list = byCampaign.get(key) ?? [];
    list.push({
      date: row.date.toISOString().slice(0, 10),
      spend: Number(row._sum.spend ?? 0),
      impressions: Number(row._sum.impressions ?? 0),
      clicks: Number(row._sum.clicks ?? 0),
      conversions: Number(row._sum.conversions ?? 0),
      conversionValue: Number(row._sum.conversionValue ?? 0),
    });
    byCampaign.set(key, list);
  }
  return byCampaign;
}

function isAlreadyInState(action: RuleAction, status: string | null) {
  const normalized = status?.toUpperCase();
  if (action === RuleAction.PAUSE) return normalized === "PAUSED";
  if (action === RuleAction.ACTIVATE) return normalized === "ACTIVE" || normalized === "ENABLED";
  return false;
}

function budgetLimits(action: RuleAction, definition: RuleDefinition) {
  if (!definition.budgetLimit) return {};
  return action === RuleAction.INCREASE_BUDGET
    ? { cap: definition.budgetLimit }
    : { floor: definition.budgetLimit };
}

type ExecutionKey = { workspaceId: string; automationRuleId: string; campaignId: string };

/**
 * Records an execution only if the campaign is not cooling down, under a per rule+campaign advisory lock,
 * so overlapping runs (hourly job and "Run now") cannot both act on the same campaign.
 */
async function claimExecution(
  key: ExecutionKey,
  cooldownStart: Date,
  data: { evaluatedData: Prisma.InputJsonValue; resultMessage: string },
) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${key.automationRuleId}:${key.campaignId}`}))`;
    const cooling = await tx.ruleExecution.findFirst({
      where: {
        automationRuleId: key.automationRuleId,
        campaignId: key.campaignId,
        status: { in: [RuleRunStatus.ACTIONED, RuleRunStatus.EVALUATED] },
        evaluatedAt: { gte: cooldownStart },
      },
      select: { id: true },
    });
    if (cooling) return null;
    const created = await tx.ruleExecution.create({
      data: { ...key, status: RuleRunStatus.EVALUATED, ...data },
      select: { id: true },
    });
    return created.id;
  });
}

export type RuleRunSummary = { matched: number; actioned: number; skipped: number; failed: number };

export async function runAutomationRule(rule: RuleRecord, now = new Date()): Promise<RuleRunSummary> {
  const summary: RuleRunSummary = { matched: 0, actioned: 0, skipped: 0, failed: 0 };
  const parsed = ruleDefinitionSchema.safeParse(rule.definition);
  if (!parsed.success) {
    await prisma.ruleExecution.create({
      data: {
        workspaceId: rule.workspaceId,
        automationRuleId: rule.id,
        status: RuleRunStatus.FAILED,
        resultMessage: "Rule definition is invalid; edit and save the rule again.",
      },
    });
    summary.failed += 1;
    return summary;
  }
  const definition = parsed.data;
  // Only days the account has finished are evaluated so partial "today" data cannot trigger actions.
  const campaigns = await loadCampaigns(rule.workspaceId, definition);
  const windows = new Map(campaigns.map((campaign) => {
    const endExclusive = accountDayStart(now, campaign.adAccount.timezone);
    const start = new Date(`${dayKeys(endExclusive, definition.lookbackDays)[0]}T00:00:00.000Z`);
    return [campaign.id, { start, endExclusive }];
  }));
  const ranges = [...windows.values()];
  const performance = ranges.length
    ? await loadDailyPerformance(
      rule.workspaceId,
      campaigns,
      new Date(Math.min(...ranges.map((range) => range.start.getTime()))),
      new Date(Math.max(...ranges.map((range) => range.endExclusive.getTime()))),
    )
    : new Map<string, DailyPerformance[]>();
  const cooldownStart = new Date(now.getTime() - definition.cooldownHours * 3_600_000);
  const recent = await prisma.ruleExecution.findMany({
    where: {
      automationRuleId: rule.id,
      status: { in: [RuleRunStatus.ACTIONED, RuleRunStatus.EVALUATED] },
      evaluatedAt: { gte: cooldownStart },
      campaignId: { not: null },
    },
    select: { campaignId: true },
  });
  const coolingDown = new Set(recent.map((execution) => execution.campaignId));

  for (const campaign of campaigns) {
    const { start, endExclusive } = windows.get(campaign.id)!;
    const { matched, metrics } = evaluateCampaignRule(
      performance.get(`${campaign.platform}:${campaign.externalId}`) ?? [],
      definition,
      endExclusive,
    );
    if (!matched || coolingDown.has(campaign.id)) continue;
    summary.matched += 1;

    const evaluatedData = {
      campaign: campaign.name,
      platform: campaign.platform,
      window: { start: start.toISOString().slice(0, 10), endExclusive: endExclusive.toISOString().slice(0, 10) },
      metrics,
    } satisfies Prisma.InputJsonValue;
    const base = {
      workspaceId: rule.workspaceId,
      automationRuleId: rule.id,
      campaignId: campaign.id,
    };

    if (isAlreadyInState(rule.action, campaign.status)) {
      summary.skipped += 1;
      await prisma.ruleExecution.create({
        data: { ...base, status: RuleRunStatus.SKIPPED, evaluatedData, resultMessage: `Campaign is already ${campaign.status}.` },
      });
      continue;
    }

    if (definition.dryRun || rule.action === RuleAction.SEND_ALERT) {
      const message = rule.action === RuleAction.SEND_ALERT
        ? `Alert: "${campaign.name}" matched the rule conditions.`
        : `Dry run: would ${rule.action.toLowerCase().replaceAll("_", " ")} "${campaign.name}".`;
      if (!(await claimExecution(base, cooldownStart, { evaluatedData, resultMessage: message }))) summary.matched -= 1;
      continue;
    }

    const executionId = await claimExecution(base, cooldownStart, { evaluatedData, resultMessage: "Applying action…" });
    if (!executionId) {
      summary.matched -= 1;
      continue;
    }

    const controlled = {
      platform: campaign.platform,
      externalId: campaign.externalId,
      accountExternalId: campaign.adAccount.externalId,
      integrationId: campaign.adAccount.integrationId,
      currency: campaign.adAccount.currency ?? "USD",
    };
    try {
      let message: string;
      if (requiresBudgetChange(rule.action)) {
        const percent = definition.budgetChangePercent ?? 10;
        const multiplier = rule.action === RuleAction.INCREASE_BUDGET ? 1 + percent / 100 : 1 - percent / 100;
        const change = await scaleCampaignDailyBudget(controlled, multiplier, budgetLimits(rule.action, definition));
        await prisma.adCampaign.update({ where: { id: campaign.id }, data: { dailyBudget: change.next } });
        message = `Daily budget changed from ${change.previous.toFixed(2)} to ${change.next.toFixed(2)} ${controlled.currency}.`;
      } else {
        const status = await setCampaignStatus(controlled, rule.action === RuleAction.ACTIVATE);
        await prisma.adCampaign.update({ where: { id: campaign.id }, data: { status } });
        message = `Campaign status set to ${status}.`;
      }
      summary.actioned += 1;
      await prisma.ruleExecution.update({
        where: { id: executionId },
        data: { status: RuleRunStatus.ACTIONED, actionedAt: new Date(), resultMessage: message },
      });
    } catch (error) {
      summary.failed += 1;
      await prisma.ruleExecution.update({
        where: { id: executionId },
        data: {
          status: RuleRunStatus.FAILED,
          resultMessage: error instanceof Error ? error.message.slice(0, 2000) : "Unknown action error.",
        },
      });
    }
  }
  return summary;
}

export async function runAutomationRules(ruleId?: string) {
  const rules = await prisma.automationRule.findMany({
    where: ruleId ? { id: ruleId } : { enabled: true },
    select: { id: true, workspaceId: true, action: true, definition: true },
  });
  const results: Record<string, RuleRunSummary> = {};
  for (const rule of rules) results[rule.id] = await runAutomationRule(rule);
  return results;
}
