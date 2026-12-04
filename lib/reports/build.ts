import { Prisma } from "@prisma/client";
import {
  getDashboardData,
  type DashboardFilters,
  type DateRange,
} from "@/lib/analytics/dashboard";
import { evaluateFormula, FormulaError } from "@/lib/metrics/formula";
import { prisma } from "@/lib/prisma";
import type { CsvCell } from "@/lib/reports/csv";

export const reportTypes = {
  summary: "Performance summary",
  daily: "Daily revenue & spend",
  campaigns: "Campaign performance",
  orders: "Orders",
} as const;

export type ReportType = keyof typeof reportTypes;

export function isReportType(value: string | undefined): value is ReportType {
  return value !== undefined && Object.hasOwn(reportTypes, value);
}

export type BuiltReport = { header: string[]; rows: CsvCell[][] };

const ratio = (numerator: number, denominator: number) =>
  denominator ? Number((numerator / denominator).toFixed(4)) : null;
const round = (value: number | null) => (value === null ? null : Number(value.toFixed(4)));

const maxOrderRows = 50_000;

export async function buildReport(
  type: ReportType,
  workspace: { id: string; currency: string },
  currentRange: DateRange,
  previousRange: DateRange,
  filters: DashboardFilters,
): Promise<BuiltReport> {
  if (type === "campaigns") return buildCampaignReport(workspace, currentRange);
  if (type === "orders") return buildOrdersReport(workspace, currentRange, filters);

  const data = await getDashboardData(workspace.id, workspace.currency, currentRange, previousRange, filters);
  if (type === "daily") {
    return {
      header: ["date", `net_sales_${workspace.currency}`, `ad_spend_${workspace.currency}`, "roas"],
      rows: data.dailyTrend.map((point) => [
        point.date,
        round(point.sales),
        round(point.spend),
        ratio(point.sales, point.spend),
      ]),
    };
  }

  const metricValues = {
    grossSales: data.grossSales,
    netSales: data.netSales,
    discounts: data.discounts,
    refunds: data.refunds,
    orders: data.orders,
    adSpend: data.adSpend,
    performanceSpend: data.performanceSpend,
    conversions: data.conversions,
    clicks: data.clicks,
    impressions: data.impressions,
  };
  const rows: CsvCell[][] = [
    ["Gross sales", round(data.grossSales), workspace.currency],
    ["Discounts", round(data.discounts), workspace.currency],
    ["Refunds", round(data.refunds), workspace.currency],
    ["Net sales", round(data.netSales), workspace.currency],
    ["Previous-period net sales", round(data.previousSales), workspace.currency],
    ["Net sales change", round(data.salesChange), "%"],
    ["Orders", data.orders, ""],
    ["New-customer orders", data.newCustomers, ""],
    ["Returning-customer orders", data.returningCustomers, ""],
    ["Average order value", round(data.aov), workspace.currency],
    ["Ad spend", round(data.adSpend), workspace.currency],
    ["Previous-period ad spend", round(data.previousSpend), workspace.currency],
    ["Ad spend change", round(data.spendChange), "%"],
    ["Performance spend", round(data.performanceSpend), workspace.currency],
    ["Blended ROAS", round(data.roas), "x"],
    ["Performance ROAS", round(data.performanceRoas), "x"],
    ["Impressions", data.impressions, ""],
    ["Clicks", data.clicks, ""],
    ["Conversions", round(data.conversions), ""],
    ["CTR", round(data.ctr), "%"],
    ["CPC", round(data.cpc), workspace.currency],
    ["CPM", round(data.cpm), workspace.currency],
    ["CPA", round(data.cpa), workspace.currency],
    ...data.platformSpend.map((item): CsvCell[] => [`Ad spend · ${item.platform}`, round(item.spend), workspace.currency]),
    ...data.categorySpend.map((item): CsvCell[] => [`Ad spend · ${item.category}`, round(item.spend), workspace.currency]),
  ];
  for (const metric of data.metrics) {
    let value: number | null = null;
    try {
      value = evaluateFormula(metric.formula, metricValues);
    } catch (error) {
      if (!(error instanceof FormulaError)) throw error;
    }
    rows.push([`Custom · ${metric.name}`, round(value), metric.format === "currency" ? workspace.currency : ""]);
  }
  return { header: ["metric", "value", "unit"], rows };
}

async function buildCampaignReport(workspace: { id: string; currency: string }, range: DateRange): Promise<BuiltReport> {
  const [grouped, campaigns] = await Promise.all([
    prisma.adInsight.groupBy({
      by: ["platform", "entityExternalId", "currency"],
      where: {
        workspaceId: workspace.id,
        entityLevel: "CAMPAIGN",
        date: { gte: range.start, lt: range.endExclusive },
      },
      _sum: { spend: true, impressions: true, clicks: true, conversions: true, conversionValue: true },
      _max: { entityName: true },
    }),
    prisma.adCampaign.findMany({
      where: { workspaceId: workspace.id },
      select: {
        platform: true,
        externalId: true,
        name: true,
        status: true,
        classifications: { select: { category: true } },
      },
    }),
  ]);
  const campaignByKey = new Map(campaigns.map((campaign) => [`${campaign.platform}:${campaign.externalId}`, campaign]));
  const toNumber = (value: Prisma.Decimal | bigint | null) => (value === null ? 0 : Number(value));
  const rows = grouped
    .map((row) => {
      const campaign = campaignByKey.get(`${row.platform}:${row.entityExternalId}`);
      const spend = toNumber(row._sum.spend);
      const impressions = toNumber(row._sum.impressions);
      const clicks = toNumber(row._sum.clicks);
      const conversions = toNumber(row._sum.conversions);
      const conversionValue = toNumber(row._sum.conversionValue);
      return {
        spend,
        cells: [
          row.platform,
          row.entityExternalId,
          campaign?.name ?? row._max.entityName ?? "",
          campaign?.status ?? "",
          campaign?.classifications[0]?.category ?? "UNCLASSIFIED",
          row.currency ?? "",
          round(spend),
          impressions,
          clicks,
          round(conversions),
          round(conversionValue),
          impressions ? Number(((clicks / impressions) * 100).toFixed(4)) : null,
          ratio(spend, clicks),
          ratio(spend, conversions),
          ratio(conversionValue, spend),
        ] satisfies CsvCell[],
      };
    })
    .sort((a, b) => b.spend - a.spend);
  return {
    header: [
      "platform",
      "campaign_id",
      "campaign_name",
      "status",
      "category",
      "currency",
      "spend",
      "impressions",
      "clicks",
      "conversions",
      "conversion_value",
      "ctr_percent",
      "cpc",
      "cpa",
      "platform_roas",
    ],
    rows: rows.map((row) => row.cells),
  };
}

async function buildOrdersReport(
  workspace: { id: string },
  range: DateRange,
  filters: DashboardFilters,
): Promise<BuiltReport> {
  const orders = await prisma.shopifyOrder.findMany({
    where: {
      workspaceId: workspace.id,
      createdAtShopify: { gte: range.start, lt: range.endExclusive },
      ...(filters.includeTest ? {} : { test: false }),
      ...(filters.includeCancelled ? {} : { cancelledAt: null }),
    },
    orderBy: { createdAtShopify: "asc" },
    take: maxOrderRows,
    select: {
      name: true,
      createdAtShopify: true,
      currency: true,
      customerType: true,
      financialStatus: true,
      fulfillmentStatus: true,
      salesChannel: true,
      subtotal: true,
      totalDiscounts: true,
      totalRefunded: true,
      totalTax: true,
      totalShipping: true,
      total: true,
      test: true,
      cancelledAt: true,
      note: true,
    },
  });
  const noteFilter = filters.noteContains.toLowerCase();
  return {
    header: [
      "order",
      "created_at",
      "currency",
      "customer_type",
      "financial_status",
      "fulfillment_status",
      "sales_channel",
      "subtotal",
      "discounts",
      "refunds",
      "net_sales",
      "tax",
      "shipping",
      "total",
      "test",
      "cancelled",
    ],
    rows: orders
      .filter((order) =>
        (!noteFilter || !order.note?.toLowerCase().includes(noteFilter)) &&
        (!filters.excludeChannel || order.salesChannel !== filters.excludeChannel),
      )
      .map((order) => [
        order.name,
        order.createdAtShopify.toISOString(),
        order.currency,
        order.customerType,
        order.financialStatus,
        order.fulfillmentStatus,
        order.salesChannel,
        Number(order.subtotal),
        Number(order.totalDiscounts),
        Number(order.totalRefunded),
        round(Number(order.subtotal) - Number(order.totalDiscounts) - Number(order.totalRefunded)),
        Number(order.totalTax),
        Number(order.totalShipping),
        Number(order.total),
        order.test,
        order.cancelledAt !== null,
      ]),
  };
}
