import type { AdAccount, AdLevel, EntityStatus, Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { loadCategoryClassifier } from "@/server/spend-category";
import { GoogleApiError, googleAdsSearch, microsToCurrency, num, pick, str, type GoogleRow } from "./client";

const status = (s?: string): EntityStatus =>
  s === "ENABLED" ? "ACTIVE" : s === "PAUSED" ? "PAUSED" : s === "REMOVED" ? "DELETED" : "UNKNOWN";

const round2 = (n: number) => Math.round(n * 100) / 100;
const utcDay = (d: string) => new Date(`${d}T00:00:00.000Z`);
const search = (a: AdAccount, gaql: string) =>
  googleAdsSearch(a.connectionId, a.externalId, gaql, { loginCustomerId: a.parentMccId ?? undefined });

/** Only a 400 (asset_group unsupported for this account) is skipped; 5xx etc. must fail the run. */
function isNoAssetGroups(e: unknown): boolean {
  if (e instanceof GoogleApiError && e.status === 400) {
    console.warn(`[google] asset_group query skipped: ${e.message.slice(0, 200)}`);
    return true;
  }
  return false;
}

/** Calendar day (YYYY-MM-DD) of `d` in `timeZone`. */
export const dayInTz = (d: Date, timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(d);

/** Inclusive [since, until] covering the last `days` calendar days in `timeZone`. */
export function dateRange(days: number, timeZone: string): { since: string; until: string } {
  const until = dayInTz(new Date(), timeZone);
  const s = utcDay(until);
  s.setUTCDate(s.getUTCDate() - (days - 1));
  return { since: s.toISOString().slice(0, 10), until };
}

/** Campaigns + ad groups + PMax asset groups. Returns rows upserted. */
export async function syncStructure(a: AdAccount): Promise<number> {
  const classify = await loadCategoryClassifier(a.orgId);
  const existing = await db.campaign.findMany({
    where: { adAccountId: a.id },
    select: { externalId: true, categorySource: true },
  });
  const manual = new Set(existing.filter((c) => c.categorySource === "MANUAL").map((c) => c.externalId));

  const camps = await search(
    a,
    `SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, campaign.bidding_strategy_type,
      campaign.maximize_conversion_value.target_roas, campaign.target_roas.target_roas, campaign.start_date, campaign.end_date,
      campaign_budget.amount_micros FROM campaign WHERE campaign.status != 'REMOVED'`,
  );

  const idMap = new Map<string, string>(); // campaign ext id -> db id
  let n = 0;
  for (const r of camps) {
    const extId = str(pick(r, "campaign.id"));
    if (!extId) continue;
    const name = str(pick(r, "campaign.name")) ?? extId;
    const channel = str(pick(r, "campaign.advertisingChannelType"));
    const roasRaw =
      pick(r, "campaign.maximizeConversionValue.targetRoas") ?? pick(r, "campaign.targetRoas.targetRoas");
    const end = str(pick(r, "campaign.endDate"));
    const start = str(pick(r, "campaign.startDate"));
    const budgetMicros = pick(r, "campaignBudget.amountMicros");
    const data = {
      name,
      objective: channel ?? null,
      channelType: channel ?? null,
      status: status(str(pick(r, "campaign.status"))),
      budgetType: "DAILY",
      budget: budgetMicros === undefined ? null : round2(microsToCurrency(budgetMicros)).toString(),
      budgetLevel: "CAMPAIGN",
      bidStrategy: str(pick(r, "campaign.biddingStrategyType")) ?? null,
      targetRoas: roasRaw === undefined ? null : round2(num(roasRaw)).toString(),
      startTime: start ? utcDay(start) : null,
      // Google uses 2037-12-30 as "no end date"
      endTime: end && !end.startsWith("2037") ? utcDay(end) : null,
    };
    const auto = manual.has(extId) ? {} : { spendCategory: classify(name, "GOOGLE"), categorySource: "AUTO_NAME_RULE" as const };
    const c = await db.campaign.upsert({
      where: { adAccountId_externalId: { adAccountId: a.id, externalId: extId } },
      create: { adAccountId: a.id, platform: "GOOGLE", externalId: extId, ...data, ...auto },
      update: { ...data, ...auto },
    });
    idMap.set(extId, c.id);
    n++;
  }

  const groups = await search(
    a,
    "SELECT ad_group.id, ad_group.name, ad_group.status, ad_group.type, ad_group.cpc_bid_micros, campaign.id FROM ad_group WHERE ad_group.status != 'REMOVED'",
  );
  const assetGroups = await search(
    a,
    "SELECT asset_group.id, asset_group.name, asset_group.status, campaign.id FROM asset_group WHERE asset_group.status != 'REMOVED'",
  ).catch((e) => {
    if (isNoAssetGroups(e)) return [] as GoogleRow[]; // account without PMax / unsupported
    throw e;
  });

  const sets: Array<{ campaignExt?: string; extId?: string; name?: string; st?: string; goal: string; bid?: unknown }> = [
    ...groups.map((r) => ({
      campaignExt: str(pick(r, "campaign.id")),
      extId: str(pick(r, "adGroup.id")),
      name: str(pick(r, "adGroup.name")),
      st: str(pick(r, "adGroup.status")),
      goal: str(pick(r, "adGroup.type")) ?? "AD_GROUP",
      bid: pick(r, "adGroup.cpcBidMicros"),
    })),
    ...assetGroups.map((r) => ({
      campaignExt: str(pick(r, "campaign.id")),
      // prefix keeps asset-group ids distinct from ad-group ids (separate id spaces in Google)
      extId: str(pick(r, "assetGroup.id")),
      name: str(pick(r, "assetGroup.name")),
      st: str(pick(r, "assetGroup.status")),
      goal: "ASSET_GROUP",
    })),
  ];
  for (const s of sets) {
    const campaignId = s.campaignExt ? idMap.get(s.campaignExt) : undefined;
    if (!campaignId || !s.extId) continue;
    const externalId = s.goal === "ASSET_GROUP" ? `ag:${s.extId}` : s.extId;
    const data = {
      name: s.name ?? externalId,
      status: status(s.st),
      optimizationGoal: s.goal,
      bidAmount: s.bid === undefined ? null : round2(microsToCurrency(s.bid)).toString(),
    };
    await db.adSet.upsert({
      where: { campaignId_externalId: { campaignId, externalId } },
      create: { campaignId, externalId, ...data },
      update: data,
    });
    n++;
  }
  return n;
}

interface Acc {
  level: AdLevel;
  entityExtId: string;
  campaignExtId: string;
  productExtId?: string;
  date: string;
  micros: number;
  impressions: number;
  clicks: number;
  conversions: number;
  value: number;
}

/** Collapse rows by natural key so one upsert per unique (level, entity, date) is issued. */
function accumulate(into: Map<string, Acc>, rows: GoogleRow[], level: AdLevel, entityOf: (r: GoogleRow) => { id: string; product?: string } | null) {
  for (const r of rows) {
    const e = entityOf(r);
    const date = str(pick(r, "segments.date"));
    if (!e || !date) continue;
    const key = `${level}|${e.id}|${date}`;
    const acc =
      into.get(key) ??
      ({ level, entityExtId: e.id, campaignExtId: str(pick(r, "campaign.id")) ?? "", productExtId: e.product, date, micros: 0, impressions: 0, clicks: 0, conversions: 0, value: 0 } as Acc);
    acc.micros += num(pick(r, "metrics.costMicros"));
    acc.impressions += num(pick(r, "metrics.impressions"));
    acc.clicks += num(pick(r, "metrics.clicks"));
    acc.conversions += num(pick(r, "metrics.conversions"));
    acc.value += num(pick(r, "metrics.conversionsValue"));
    into.set(key, acc);
  }
}

const METRICS = "metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions, metrics.conversions_value";

/**
 * Upsert InsightDaily for [since, until] (YYYY-MM-DD, inclusive). `products` adds the
 * Shopping/PMax product pass (level AD, entityExtId 'prod:<campaignId>:<itemId>').
 */
export async function syncInsights(
  a: AdAccount,
  since: string,
  until: string,
  o: { products?: boolean } = {},
): Promise<number> {
  const org = await db.organization.findUniqueOrThrow({ where: { id: a.orgId }, select: { gstRatePct: true } });
  const gstMult = a.currency === "INR" ? 1 + Number(org.gstRatePct) / 100 : 1;
  const between = `segments.date BETWEEN '${since}' AND '${until}'`;
  const acc = new Map<string, Acc>();

  accumulate(acc, await search(a, `SELECT segments.date, campaign.id, ${METRICS} FROM campaign WHERE ${between}`), "CAMPAIGN", (r) => {
    const id = str(pick(r, "campaign.id"));
    return id ? { id } : null;
  });
  accumulate(acc, await search(a, `SELECT segments.date, campaign.id, ad_group.id, ${METRICS} FROM ad_group WHERE ${between}`), "ADSET", (r) => {
    const id = str(pick(r, "adGroup.id"));
    return id ? { id } : null;
  });
  const ag = await search(a, `SELECT segments.date, campaign.id, asset_group.id, ${METRICS} FROM asset_group WHERE ${between}`).catch((e) => {
    if (isNoAssetGroups(e)) return [] as GoogleRow[];
    throw e;
  });
  accumulate(acc, ag, "ADSET", (r) => {
    const id = str(pick(r, "assetGroup.id"));
    return id ? { id: `ag:${id}` } : null;
  });
  if (o.products) {
    const prod = await search(
      a,
      `SELECT segments.date, segments.product_item_id, campaign.id, ${METRICS} FROM shopping_performance_view
       WHERE ${between} AND campaign.advertising_channel_type IN ('SHOPPING', 'PERFORMANCE_MAX')`,
    );
    accumulate(acc, prod, "AD", (r) => {
      const item = str(pick(r, "segments.productItemId"));
      const camp = str(pick(r, "campaign.id"));
      return item && camp ? { id: `prod:${camp}:${item}`, product: item } : null;
    });
  }

  const list = [...acc.values()];
  for (let i = 0; i < list.length; i += 200) {
    await db.$transaction(
      list.slice(i, i + 200).map((x) => {
        const spend = round2(x.micros / 1e6);
        const data: Prisma.InsightDailyUncheckedCreateInput = {
          orgId: a.orgId,
          platform: "GOOGLE",
          adAccountId: a.id,
          level: x.level,
          entityExtId: x.entityExtId,
          campaignExtId: x.campaignExtId || null,
          productExtId: x.productExtId ?? null,
          date: utcDay(x.date),
          spend: spend.toFixed(2),
          spendInrGst: round2(spend * gstMult).toFixed(2),
          impressions: BigInt(Math.round(x.impressions)),
          clicks: BigInt(Math.round(x.clicks)),
          linkClicks: BigInt(Math.round(x.clicks)),
          purchases: round2(x.conversions).toFixed(2),
          purchaseValue: round2(x.value).toFixed(2),
          syncedAt: new Date(),
        };
        const { orgId: _o, platform: _p, adAccountId: _a, level: _l, entityExtId: _e, date: _d, ...rest } = data;
        void _o, _p, _a, _l, _e, _d;
        return db.insightDaily.upsert({
          where: { adAccountId_level_entityExtId_date: { adAccountId: a.id, level: x.level, entityExtId: x.entityExtId, date: data.date as Date } },
          create: data,
          update: rest,
        });
      }),
    );
  }
  return list.length;
}
