import { CampaignCategory, Platform } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export type DashboardFilters = {
  includeTest: boolean;
  includeCancelled: boolean;
  noteContains: string;
  excludeChannel: string;
  spendCategory: CampaignCategory | "ALL";
};

export type DateRange = {
  start: Date;
  endExclusive: Date;
};

function sum<T>(values: T[], getValue: (item: T) => number): number {
  return values.reduce((total, item) => total + getValue(item), 0);
}

function inRange(range: DateRange) {
  return { gte: range.start, lt: range.endExclusive };
}

export async function getDashboardData(
  workspaceId: string,
  currency: string,
  currentRange: DateRange,
  previousRange: DateRange,
  filters: DashboardFilters,
) {
  const orderWhere = (range: DateRange) => ({
    workspaceId,
    createdAtShopify: inRange(range),
    ...(filters.includeTest ? {} : { test: false }),
    ...(filters.includeCancelled ? {} : { cancelledAt: null }),
    ...((filters.noteContains || filters.excludeChannel)
      ? {
          AND: [
            ...(filters.noteContains
              ? [{
                  OR: [
                    { note: null },
                    { NOT: { note: { contains: filters.noteContains, mode: "insensitive" as const } } },
                  ],
                }]
              : []),
            ...(filters.excludeChannel
              ? [{
                  OR: [
                    { salesChannel: null },
                    { salesChannel: { not: filters.excludeChannel } },
                  ],
                }]
              : []),
          ],
        }
      : {}),
  });
  const insightWhere = (range: DateRange) => ({
    workspaceId,
    entityLevel: "CAMPAIGN" as const,
    date: inRange(range),
  });
  const today = new Date();
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const nextMonthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 1));
  const monthRange = { start: monthStart, endExclusive: nextMonthStart };

  const [
    currentOrders,
    previousOrders,
    currentInsights,
    previousInsights,
    monthInsights,
    monthlyBudget,
    campaigns,
    channels,
    metrics,
  ] =
    await Promise.all([
      prisma.shopifyOrder.findMany({
        where: orderWhere(currentRange),
        select: {
          subtotal: true,
          totalDiscounts: true,
          totalRefunded: true,
          customerType: true,
          currency: true,
          createdAtShopify: true,
        },
      }),
      prisma.shopifyOrder.findMany({
        where: orderWhere(previousRange),
        select: {
          subtotal: true,
          totalDiscounts: true,
          totalRefunded: true,
          currency: true,
        },
      }),
      prisma.adInsight.findMany({
        where: insightWhere(currentRange),
        select: {
          platform: true,
          entityExternalId: true,
          date: true,
          spend: true,
          clicks: true,
          impressions: true,
          conversions: true,
          currency: true,
        },
      }),
      prisma.adInsight.findMany({
        where: insightWhere(previousRange),
        select: {
          platform: true,
          entityExternalId: true,
          spend: true,
          conversions: true,
          currency: true,
        },
      }),
      prisma.adInsight.findMany({
        where: insightWhere(monthRange),
        select: {
          platform: true,
          entityExternalId: true,
          spend: true,
          currency: true,
        },
      }),
      prisma.budgetTarget.findFirst({
        where: {
          workspaceId,
          month: monthStart,
          channel: "ALL",
          category: CampaignCategory.PERFORMANCE,
          currency,
        },
        select: { amount: true },
      }),
      prisma.adCampaign.findMany({
        where: { workspaceId },
        select: {
          id: true,
          name: true,
          platform: true,
          externalId: true,
          classifications: { select: { category: true } },
        },
      }),
      prisma.shopifyOrder.findMany({
        where: { workspaceId, salesChannel: { not: null } },
        distinct: ["salesChannel"],
        select: { salesChannel: true },
      }),
      prisma.metricDefinition.findMany({
        where: { workspaceId },
        orderBy: [{ isPinned: "desc" }, { name: "asc" }],
        select: { id: true, name: true, key: true, formula: true, format: true, isPinned: true },
      }),
    ]);

  const campaignCategories = new Map(
    campaigns.map((campaign) => [
      `${campaign.platform}:${campaign.externalId}`,
      campaign.classifications[0]?.category ?? CampaignCategory.UNCLASSIFIED,
    ]),
  );
  const matchingCurrencyOrders = currentOrders.filter((order) => order.currency === currency);
  const matchingCurrencyPreviousOrders = previousOrders.filter((order) => order.currency === currency);
  const matchingCurrencyInsights = currentInsights.filter((insight) => insight.currency === currency);
  const matchingCurrencyPreviousInsights = previousInsights.filter(
    (insight) => insight.currency === currency,
  );
  const matchingCurrencyMonthInsights = monthInsights.filter(
    (insight) => insight.currency === currency,
  );

  function insightCategory(insight: { platform: Platform; entityExternalId: string }) {
    return campaignCategories.get(`${insight.platform}:${insight.entityExternalId}`) ??
      CampaignCategory.UNCLASSIFIED;
  }
  const selectedInsights = matchingCurrencyInsights.filter(
    (insight) =>
      filters.spendCategory === "ALL" || insightCategory(insight) === filters.spendCategory,
  );
  const selectedPreviousInsights = matchingCurrencyPreviousInsights.filter(
    (insight) =>
      filters.spendCategory === "ALL" || insightCategory(insight) === filters.spendCategory,
  );

  const netSales = sum(matchingCurrencyOrders, (order) =>
    Number(order.subtotal) - Number(order.totalDiscounts) - Number(order.totalRefunded),
  );
  const grossSales = sum(matchingCurrencyOrders, (order) => Number(order.subtotal));
  const discounts = sum(matchingCurrencyOrders, (order) => Number(order.totalDiscounts));
  const refunds = sum(matchingCurrencyOrders, (order) => Number(order.totalRefunded));
  const adSpend = sum(selectedInsights, (insight) => Number(insight.spend));
  const performanceSpend = sum(
    matchingCurrencyInsights.filter((insight) => insightCategory(insight) === "PERFORMANCE"),
    (insight) => Number(insight.spend),
  );
  const monthlyPerformanceSpend = sum(
    matchingCurrencyMonthInsights.filter((insight) => insightCategory(insight) === "PERFORMANCE"),
    (insight) => Number(insight.spend),
  );
  const clicks = sum(selectedInsights, (insight) => Number(insight.clicks));
  const impressions = sum(selectedInsights, (insight) => Number(insight.impressions));
  const conversions = sum(selectedInsights, (insight) => Number(insight.conversions));
  const previousSales = sum(matchingCurrencyPreviousOrders, (order) =>
    Number(order.subtotal) - Number(order.totalDiscounts) - Number(order.totalRefunded),
  );
  const previousSpend = sum(selectedPreviousInsights, (insight) => Number(insight.spend));

  const platformSpend = new Map<Platform, number>();
  const categorySpend = new Map<CampaignCategory, number>();
  for (const insight of selectedInsights) {
    const spend = Number(insight.spend);
    platformSpend.set(insight.platform, (platformSpend.get(insight.platform) ?? 0) + spend);
    const category = insightCategory(insight);
    categorySpend.set(category, (categorySpend.get(category) ?? 0) + spend);
  }
  const trendByDate = new Map<string, { sales: number; spend: number }>();
  for (const order of matchingCurrencyOrders) {
    const date = order.createdAtShopify.toISOString().slice(0, 10);
    const point = trendByDate.get(date) ?? { sales: 0, spend: 0 };
    point.sales += Number(order.subtotal) - Number(order.totalDiscounts) - Number(order.totalRefunded);
    trendByDate.set(date, point);
  }
  for (const insight of selectedInsights) {
    const date = insight.date.toISOString().slice(0, 10);
    const point = trendByDate.get(date) ?? { sales: 0, spend: 0 };
    point.spend += Number(insight.spend);
    trendByDate.set(date, point);
  }
  const dailyTrend: Array<{ date: string; sales: number; spend: number }> = [];
  for (
    let date = currentRange.start;
    date < currentRange.endExclusive;
    date = new Date(date.getTime() + 24 * 60 * 60 * 1000)
  ) {
    const key = date.toISOString().slice(0, 10);
    const point = trendByDate.get(key) ?? { sales: 0, spend: 0 };
    dailyTrend.push({ date: key, ...point });
  }

  return {
    currency,
    orders: matchingCurrencyOrders.length,
    newCustomers: matchingCurrencyOrders.filter((order) => order.customerType === "NEW").length,
    returningCustomers: matchingCurrencyOrders.filter((order) => order.customerType === "RETURNING").length,
    grossSales,
    discounts,
    refunds,
    netSales,
    adSpend,
    performanceSpend,
    monthlyPerformanceSpend,
    monthlyPerformanceBudget: monthlyBudget ? Number(monthlyBudget.amount) : null,
    clicks,
    impressions,
    conversions,
    roas: adSpend ? netSales / adSpend : null,
    performanceRoas: performanceSpend ? netSales / performanceSpend : null,
    aov: matchingCurrencyOrders.length ? netSales / matchingCurrencyOrders.length : null,
    ctr: impressions ? (clicks / impressions) * 100 : null,
    cpc: clicks ? adSpend / clicks : null,
    cpm: impressions ? (adSpend / impressions) * 1000 : null,
    cpa: conversions ? adSpend / conversions : null,
    previousSales,
    previousSpend,
    salesChange: previousSales ? ((netSales - previousSales) / previousSales) * 100 : null,
    spendChange: previousSpend ? ((adSpend - previousSpend) / previousSpend) * 100 : null,
    mismatchedCurrencyOrderCount: currentOrders.length - matchingCurrencyOrders.length,
    mismatchedCurrencyInsightCount: currentInsights.length - matchingCurrencyInsights.length,
    platformSpend: [...platformSpend.entries()].map(([platform, spend]) => ({ platform, spend })),
    categorySpend: [...categorySpend.entries()].map(([category, spend]) => ({ category, spend })),
    dailyTrend,
    campaigns: campaigns.map((campaign) => ({
      id: campaign.id,
      name: campaign.name,
      platform: campaign.platform,
      category: campaign.classifications[0]?.category ?? CampaignCategory.UNCLASSIFIED,
    })),
    availableChannels: channels.flatMap((item) => item.salesChannel ? [item.salesChannel] : []),
    metrics,
  };
}
