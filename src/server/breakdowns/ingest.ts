import { db } from "@/server/db";
import type { BreakdownDimension } from "@/lib/breakdowns/analyze";

export interface BreakdownInput {
  orgId: string;
  platform: "META" | "GOOGLE";
  accountRef: string;
  entityType: string; // CAMPAIGN | ADSET | AD_GROUP
  entityId: string;
  dimension: BreakdownDimension | "PLACEMENT" | "DEVICE" | "AGE" | "GENDER";
  key: string;
  label: string;
  /** YYYY-MM-DD in the org timezone. */
  date: string;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  revenue: number;
}

/**
 * Connector-facing entry point. The Meta/Google sync can call this after fetching a breakdown report
 * (Meta: breakdowns=age,gender,country,region; Google: keyword_view / search_term_view via GAQL).
 * Idempotent: re-running with the same rows overwrites them (unique on org, platform, entity, dimension, key, date).
 */
const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? Math.max(0, x) : null);

/** Keep only campaign-level rows (so ad sets are never double-counted) with finite, non-negative numbers. */
export function cleanBreakdownRows(rows: BreakdownInput[]): BreakdownInput[] {
  const out: BreakdownInput[] = [];
  for (const r of rows) {
    if (r.entityType !== "CAMPAIGN") continue;
    const spend = num(r.spend), impressions = num(r.impressions), clicks = num(r.clicks), conversions = num(r.conversions), revenue = num(r.revenue);
    if (spend === null || impressions === null || clicks === null || conversions === null || revenue === null) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) continue;
    out.push({ ...r, spend, impressions, clicks, conversions, revenue });
  }
  return out;
}

export async function upsertBreakdowns(input: BreakdownInput[]): Promise<{ written: number }> {
  const rows = cleanBreakdownRows(input);
  let written = 0;
  for (let i = 0; i < rows.length; i += 100) {
    const chunk = rows.slice(i, i + 100);
    await db.$transaction(
      chunk.map((r) => {
        const date = new Date(`${r.date}T00:00:00.000Z`);
        const data = { accountRef: r.accountRef, entityType: r.entityType, label: r.label.slice(0, 200), spend: r.spend, impressions: BigInt(Math.round(r.impressions)), clicks: BigInt(Math.round(r.clicks)), conversions: r.conversions, revenue: r.revenue };
        return db.insightBreakdown.upsert({
          where: { orgId_platform_entityId_dimension_key_date: { orgId: r.orgId, platform: r.platform, entityId: r.entityId, dimension: r.dimension, key: r.key.slice(0, 200), date } },
          create: { orgId: r.orgId, platform: r.platform, entityId: r.entityId, dimension: r.dimension, key: r.key.slice(0, 200), date, ...data },
          update: data,
        });
      }),
    );
    written += chunk.length;
  }
  return { written };
}
