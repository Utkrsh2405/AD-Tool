import type { SpendCategory } from "@prisma/client";

/** Shared contract for the analytics engine, formula engine and dashboard UI (Phase 3). */

export type CompareMode = "none" | "dod" | "wow" | "mom" | "yoy";
export type Channel = "META" | "GOOGLE";
export type PaymentFilter = "ALL" | "COD" | "PREPAID";

export interface DashboardFilters {
  /** Inclusive calendar days (YYYY-MM-DD) in the ORG timezone. */
  from: string;
  to: string;
  compare: CompareMode;
  /** Apply ExclusionRule results (Order.isExcluded=false only). Default true. */
  excludeFlagged: boolean;
  /** Ad channels included in spend/ROAS. Default both. */
  channels: Channel[];
  /** Spend categories included in "ad_spend". Default all. performance_spend is always PERFORMANCE only. */
  categories: SpendCategory[];
  /** 'incl' multiplies ad spend by (1+GST%) (InsightDaily.spendInrGst) and uses GST-inclusive sales. */
  gstView: "excl" | "incl";
  payment: PaymentFilter;
}

export type MetricFormat = "inr" | "number" | "percent" | "multiplier";

export interface MetricDef {
  /** snake_case; usable as a variable in custom formulas. */
  key: string;
  label: string;
  format: MetricFormat;
  group: "sales" | "spend" | "efficiency" | "customers" | "india";
  description: string;
  /** For green/red delta colouring. */
  higherIsBetter: boolean;
  /** true = computed from other metrics (ratios); false = summed from rows. */
  derived: boolean;
}

/** Metric key -> value. null = undefined (e.g. division by zero). */
export type MetricValues = Record<string, number | null>;

export interface SeriesPoint {
  date: string; // YYYY-MM-DD
  values: MetricValues;
}

export interface PacingRow {
  platform: Channel | "TOTAL";
  monthStart: string;
  spendBudget: number | null;
  spendToDate: number;
  /** Fraction of month elapsed (0-1) in org tz. */
  elapsed: number;
  projectedSpend: number;
  revenueTarget: number | null;
  revenueToDate: number;
  projectedRevenue: number;
  roasTarget: number | null;
  /** 'on_track' | 'over' | 'under' | 'no_target' */
  status: "on_track" | "over" | "under" | "no_target";
}

export interface OverviewData {
  filters: DashboardFilters;
  currency: string;
  range: { from: string; to: string };
  compareRange?: { from: string; to: string };
  current: MetricValues;
  previous?: MetricValues;
  series: SeriesPoint[];
  compareSeries?: SeriesPoint[];
  byChannel: Record<Channel, MetricValues>;
  bySpendCategory: Record<SpendCategory, MetricValues>;
  /** COD / PREPAID / PARTIAL_COD / UNKNOWN -> {orders, netSales} */
  paymentSplit: Record<string, { orders: number; netSales: number }>;
  topStates: { state: string; orders: number; netSales: number; rtoPct: number | null }[];
  excluded: { orders: number; netSales: number };
  pacing: PacingRow[];
  lastSyncedAt: string | null;
}

export interface CustomMetricDef {
  key: string;
  label: string;
  formula: string;
  format: MetricFormat;
  /** User constants, e.g. { gross_margin: 0.55 } */
  variables?: Record<string, number>;
}
