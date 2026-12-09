import type { AdAccount, AdLevel, EntityStatus, Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { loadCategoryClassifier } from "@/server/spend-category";
import { metaPaginate } from "./client";

const ZERO_DECIMAL = new Set(["JPY", "KRW", "VND", "CLP", "ISK", "HUF", "UGX"]);
/** Meta returns budgets in minor units (paise for INR). */
const budget = (v: string | undefined | null, currency: string): string | null =>
  v ? (Number(v) / (ZERO_DECIMAL.has(currency) ? 1 : 100)).toFixed(2) : null;
const money = (n: number) => n.toFixed(2);

function mapStatus(s?: string): EntityStatus {
  switch (s) {
    case "ACTIVE":
    case "WITH_ISSUES":
      return "ACTIVE";
    case "PAUSED":
    case "CAMPAIGN_PAUSED":
    case "ADSET_PAUSED":
      return "PAUSED";
    case "ARCHIVED":
      return "ARCHIVED";
    case "DELETED":
      return "DELETED";
    case "PENDING_REVIEW":
    case "IN_PROCESS":
    case "PENDING_BILLING_INFO":
      return "PENDING_REVIEW";
    case "DISAPPROVED":
      return "DISAPPROVED";
    default:
      return "UNKNOWN";
  }
}

const date = (v?: string) => (v ? new Date(v) : null);
const STATUS_FILTER = JSON.stringify([
  "ACTIVE", "PAUSED", "ARCHIVED", "CAMPAIGN_PAUSED", "ADSET_PAUSED", "PENDING_REVIEW", "DISAPPROVED", "WITH_ISSUES", "IN_PROCESS",
]);

interface RawCampaign {
  id: string; name: string; objective?: string; effective_status?: string; status?: string;
  daily_budget?: string; lifetime_budget?: string; bid_strategy?: string;
  start_time?: string; stop_time?: string; updated_time?: string;
}
interface RawAdSet {
  id: string; name: string; campaign_id: string; effective_status?: string; status?: string;
  daily_budget?: string; lifetime_budget?: string; bid_amount?: string; optimization_goal?: string;
  promoted_object?: { product_set_id?: string };
}
interface RawCreative {
  id: string; name?: string; thumbnail_url?: string; body?: string; title?: string; call_to_action_type?: string;
  object_type?: string; link_url?: string; product_set_id?: string;
  object_story_spec?: { link_data?: { link?: string; child_attachments?: unknown[] }; video_data?: { call_to_action?: { value?: { link?: string } } } };
}
interface RawAd {
  id: string; name: string; adset_id: string; effective_status?: string; status?: string; creative?: RawCreative;
}

function creativeKind(c: RawCreative): string {
  if (c.product_set_id) return "CATALOG";
  if (c.object_story_spec?.link_data?.child_attachments?.length) return "CAROUSEL";
  return c.object_type === "VIDEO" || c.object_story_spec?.video_data ? "VIDEO" : "IMAGE";
}

/** Upserts campaigns, ad sets, ads and creatives. Returns rows touched. */
export async function syncStructure(adAccount: AdAccount): Promise<number> {
  const cid = adAccount.connectionId;
  const act = adAccount.externalId;
  const cur = adAccount.currency;
  const classify = await loadCategoryClassifier(adAccount.orgId);
  let rows = 0;

  const existing = await db.campaign.findMany({
    where: { adAccountId: adAccount.id },
    select: { externalId: true, categorySource: true },
  });
  const manual = new Set(existing.filter((c) => c.categorySource === "MANUAL").map((c) => c.externalId));

  const campaignIds = new Map<string, string>(); // ext -> internal
  const adsetIds = new Map<string, string>();
  const adsetCampaign = new Map<string, string>(); // adset ext -> campaign internal
  const adsetHasBudget = new Map<string, boolean>();

  const cFields = "id,name,objective,status,effective_status,daily_budget,lifetime_budget,bid_strategy,start_time,stop_time,updated_time";
  // Ad sets first only to know ABO budgets is unnecessary: CBO is decided by the campaign carrying a budget.
  for await (const batch of metaPaginate<RawCampaign>(cid, `/${act}/campaigns`, { fields: cFields, effective_status: STATUS_FILTER })) {
    for (const c of batch) {
      const hasBudget = Boolean(c.daily_budget || c.lifetime_budget);
      const data = {
        name: c.name,
        objective: c.objective ?? null,
        status: mapStatus(c.effective_status ?? c.status),
        budgetType: c.daily_budget ? "DAILY" : c.lifetime_budget ? "LIFETIME" : null,
        budget: budget(c.daily_budget ?? c.lifetime_budget, cur),
        budgetLevel: hasBudget ? "CAMPAIGN" : "ADSET",
        bidStrategy: c.bid_strategy ?? null,
        startTime: date(c.start_time),
        endTime: date(c.stop_time),
        updatedAtPlatform: date(c.updated_time),
      };
      const row = await db.campaign.upsert({
        where: { adAccountId_externalId: { adAccountId: adAccount.id, externalId: c.id } },
        create: { adAccountId: adAccount.id, platform: "META", externalId: c.id, ...data, spendCategory: classify(c.name, "META") },
        update: manual.has(c.id) ? data : { ...data, spendCategory: classify(c.name, "META"), categorySource: "AUTO_NAME_RULE" },
        select: { id: true },
      });
      campaignIds.set(c.id, row.id);
      rows++;
    }
  }

  const sFields = "id,name,campaign_id,status,effective_status,daily_budget,lifetime_budget,bid_amount,optimization_goal,promoted_object";
  for await (const batch of metaPaginate<RawAdSet>(cid, `/${act}/adsets`, { fields: sFields, effective_status: STATUS_FILTER })) {
    for (const s of batch) {
      const campaignId = campaignIds.get(s.campaign_id);
      if (!campaignId) continue;
      const data = {
        name: s.name,
        status: mapStatus(s.effective_status ?? s.status),
        budget: budget(s.daily_budget ?? s.lifetime_budget, cur),
        bidAmount: budget(s.bid_amount, cur),
        optimizationGoal: s.optimization_goal ?? null,
        productSetExternalId: s.promoted_object?.product_set_id ?? null,
      };
      const row = await db.adSet.upsert({
        where: { campaignId_externalId: { campaignId, externalId: s.id } },
        create: { campaignId, externalId: s.id, ...data },
        update: data,
        select: { id: true },
      });
      adsetIds.set(s.id, row.id);
      adsetCampaign.set(s.id, campaignId);
      if (s.daily_budget || s.lifetime_budget) adsetHasBudget.set(campaignId, true);
      rows++;
    }
  }
  // A campaign without its own budget and without any ad-set budget is left as ADSET (ABO) by default.

  const aFields =
    "id,name,adset_id,status,effective_status,creative{id,name,thumbnail_url,body,title,call_to_action_type,object_type,link_url,product_set_id,object_story_spec}";
  for await (const batch of metaPaginate<RawAd>(cid, `/${act}/ads`, { fields: aFields, effective_status: STATUS_FILTER, limit: 50 })) {
    for (const a of batch) {
      const adSetId = adsetIds.get(a.adset_id);
      if (!adSetId) continue;
      let creativeId: string | null = null;
      const c = a.creative;
      if (c?.id) {
        const cd = {
          name: c.name ?? null,
          kind: creativeKind(c),
          thumbnailUrl: c.thumbnail_url ?? null,
          primaryText: c.body ?? null,
          headline: c.title ?? null,
          cta: c.call_to_action_type ?? null,
          landingUrl: c.link_url ?? c.object_story_spec?.link_data?.link ?? c.object_story_spec?.video_data?.call_to_action?.value?.link ?? null,
        };
        const cr = await db.adCreative.upsert({
          where: { adAccountId_externalId: { adAccountId: adAccount.id, externalId: c.id } },
          create: { adAccountId: adAccount.id, externalId: c.id, ...cd },
          update: cd,
          select: { id: true },
        });
        creativeId = cr.id;
      }
      const data = { name: a.name, status: mapStatus(a.effective_status ?? a.status), creativeId };
      await db.ad.upsert({
        where: { adSetId_externalId: { adSetId, externalId: a.id } },
        create: { adSetId, externalId: a.id, ...data },
        update: data,
      });
      rows++;
    }
  }
  return rows;
}

// ───────────────────────── insights ─────────────────────────

interface Action { action_type: string; value: string }
interface RawInsight {
  date_start: string; campaign_id?: string; adset_id?: string; ad_id?: string;
  spend?: string; impressions?: string; reach?: string; clicks?: string; inline_link_clicks?: string; frequency?: string;
  actions?: Action[]; action_values?: Action[];
}

const sumAction = (list: Action[] | undefined, ...types: string[]): number => {
  for (const t of types) {
    const f = list?.find((a) => a.action_type === t);
    if (f) return Number(f.value) || 0;
  }
  return 0;
};
const int = (v?: string) => BigInt(Math.round(Number(v) || 0));
const ymd = (d: Date | string) => (typeof d === "string" ? d : d.toISOString().slice(0, 10));
const addDays = (s: string, n: number) => new Date(Date.parse(`${s}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const LEVELS: { level: "campaign" | "adset" | "ad"; adLevel: AdLevel }[] = [
  { level: "campaign", adLevel: "CAMPAIGN" },
  { level: "adset", adLevel: "ADSET" },
  { level: "ad", adLevel: "AD" },
];
const INSIGHT_FIELDS =
  "campaign_id,adset_id,ad_id,spend,impressions,reach,clicks,inline_link_clicks,frequency,actions,action_values";

/**
 * Daily insights for [since, until] (YYYY-MM-DD account-timezone days, inclusive), 30-day windows x 3 levels.
 * `onProgress(fraction)` is optional. Returns rows upserted.
 */
export async function syncInsights(
  adAccount: AdAccount,
  sinceDate: Date | string,
  untilDate: Date | string,
  onProgress?: (fraction: number, rowsDelta: number) => Promise<void>,
): Promise<number> {
  const since = ymd(sinceDate);
  const until = ymd(untilDate);
  const org = await db.organization.findUniqueOrThrow({ where: { id: adAccount.orgId }, select: { gstRatePct: true } });
  const gstMult = adAccount.currency === "INR" ? 1 + Number(org.gstRatePct) / 100 : 1;

  // ad -> creative external id, for creative-level rollups
  const ads = await db.ad.findMany({
    where: { adSet: { campaign: { adAccountId: adAccount.id } }, creativeId: { not: null } },
    select: { externalId: true, creative: { select: { externalId: true } } },
  });
  const creativeOf = new Map(ads.map((a) => [a.externalId, a.creative?.externalId ?? null]));

  const windows: [string, string][] = [];
  for (let s = since; s <= until; s = addDays(s, 30)) windows.push([s, addDays(s, 29) < until ? addDays(s, 29) : until]);
  const totalSteps = windows.length * LEVELS.length;
  let step = 0;
  let total = 0;

  for (const [ws, we] of windows) {
    for (const { level, adLevel } of LEVELS) {
      const ops: Prisma.PrismaPromise<unknown>[] = [];
      let n = 0;
      const flush = async () => {
        if (ops.length) await db.$transaction(ops.splice(0));
      };
      for await (const batch of metaPaginate<RawInsight>(adAccount.connectionId, `/${adAccount.externalId}/insights`, {
        level,
        time_increment: 1,
        time_range: JSON.stringify({ since: ws, until: we }),
        fields: INSIGHT_FIELDS,
        limit: 500,
      })) {
        for (const r of batch) {
          const entityExtId = level === "campaign" ? r.campaign_id : level === "adset" ? r.adset_id : r.ad_id;
          if (!entityExtId) continue;
          const spend = Number(r.spend) || 0;
          const data = {
            campaignExtId: r.campaign_id ?? null,
            creativeExtId: level === "ad" ? (creativeOf.get(entityExtId) ?? null) : null,
            spend: money(spend),
            spendInrGst: money(spend * gstMult),
            impressions: int(r.impressions),
            reach: int(r.reach),
            clicks: int(r.clicks),
            linkClicks: int(r.inline_link_clicks),
            purchases: money(sumAction(r.actions, "omni_purchase", "purchase")),
            purchaseValue: money(sumAction(r.action_values, "omni_purchase", "purchase")),
            addToCart: money(sumAction(r.actions, "omni_add_to_cart")),
            initiateCheckout: money(sumAction(r.actions, "omni_initiated_checkout")),
            videoViews3s: int(String(sumAction(r.actions, "video_view"))),
            frequency: r.frequency ? Number(r.frequency).toFixed(3) : null,
            syncedAt: new Date(),
          };
          const day = new Date(`${r.date_start}T00:00:00Z`);
          ops.push(
            db.insightDaily.upsert({
              where: { adAccountId_level_entityExtId_date: { adAccountId: adAccount.id, level: adLevel, entityExtId, date: day } },
              create: { orgId: adAccount.orgId, platform: "META", adAccountId: adAccount.id, level: adLevel, entityExtId, date: day, ...data },
              update: data,
            }),
          );
          n++;
          if (ops.length >= 100) await flush();
        }
      }
      await flush();
      total += n;
      step++;
      await onProgress?.(step / totalSteps, n);
    }
  }
  return total;
}
