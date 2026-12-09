"use server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import type { PmaxAdvancedSpec, ShoppingAdvancedSpec } from "@/lib/studio/google-contract";
import { DEFAULT_UTM } from "@/lib/campaigns/utm";
import { parseDraftSpec } from "@/lib/campaigns/spec";
import type { CampaignDraftSpec } from "@/lib/campaigns/types";
import { validateGoogleAdvanced } from "@/lib/studio/validate-google";
import { logAudit } from "../audit";
import { db } from "../db";
import { publishDraft } from "../campaigns/publish";
import { worstCaseAmount } from "../campaigns/validate";
import { NEED_EDITOR, NOT_CONNECTED, resolveGoogle } from "./context";
import type { ActionResult } from "./types";

const filter = z.object({
  dimension: z.enum(["BRAND", "CATEGORY", "PRODUCT_TYPE", "CUSTOM_LABEL_0", "CUSTOM_LABEL_1", "CUSTOM_LABEL_2", "CUSTOM_LABEL_3", "CUSTOM_LABEL_4", "ITEM_ID"]),
  value: z.string().trim().min(1).max(200), include: z.boolean(),
});
const common = z.object({
  name: z.string().trim().min(1).max(100), budgetDailyInr: z.number().positive(),
  bidding: z.enum(["MAXIMIZE_CONVERSION_VALUE", "TARGET_ROAS", "MAXIMIZE_CONVERSIONS", "TARGET_CPA"]),
  targetRoas: z.number().positive().max(100).optional(), targetCpaInr: z.number().positive().optional(),
  geoTargetIds: z.array(z.string().regex(/^\d+$/)).min(1).default(["2356"]), languageIds: z.array(z.string().regex(/^\d+$/)).min(1).default(["1000", "1023"]),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  listingGroupFilters: z.array(filter).max(100).optional(),
});
const input = z.discriminatedUnion("kind", [
  common.extend({
    kind: z.literal("PMAX"),
    pmax: z.object({ assetGroupName: z.string().trim().min(1).max(100), businessName: z.string().trim().min(1).max(25), finalUrl: z.string().url(), headlines: z.array(z.string().trim().min(1).max(30)).min(3).max(15), longHeadlines: z.array(z.string().trim().min(1).max(90)).min(1).max(5), descriptions: z.array(z.string().trim().min(1).max(90)).min(2).max(5), imageAssetIds: z.array(z.string()).min(1).max(20), logoAssetId: z.string().optional() }),
    advanced: z.object({
      searchThemes: z.array(z.string().trim().min(1).max(80)).max(25).optional(),
      audienceSignals: z.object({ userListIds: z.array(z.string()).optional(), interests: z.array(z.string()).optional(), ageRanges: z.array(z.string()).optional(), genders: z.array(z.enum(["MALE", "FEMALE"])).optional() }).optional(),
      brandExclusions: z.array(z.string().trim().min(1).max(80)).max(100).optional(), finalUrlExpansion: z.boolean().optional(),
    }),
  }),
  common.extend({
    kind: z.literal("SHOPPING"),
    priority: z.union([z.literal(0), z.literal(1), z.literal(2)]).default(0), enableLocal: z.boolean().optional(),
    negatives: z.array(z.object({ text: z.string().min(1).max(80), matchType: z.enum(["BROAD", "PHRASE", "EXACT"]) })).max(1000).optional(),
  }),
]);

export async function listImageAssetsAction(): Promise<{ id: string; name: string; url: string; width: number | null; height: number | null }[]> {
  const g = await resolveGoogle();
  const rows = await db.creativeAsset.findMany({ where: { orgId: g.org.orgId, kind: "IMAGE" }, orderBy: { createdAt: "desc" }, take: 60 });
  return rows.map((a) => ({ id: a.id, name: a.name, url: a.url, width: a.width, height: a.height }));
}

function build(p: z.infer<typeof input>, adAccountId: string, merchantId: string | undefined, live: boolean): CampaignDraftSpec {
  const base = {
    adAccountId, merchantCenterId: merchantId, budgetDaily: p.budgetDailyInr, bidding: p.bidding, targetRoas: p.targetRoas, targetCpa: p.targetCpaInr,
    startDate: p.startDate, endDate: p.endDate, geoTargetIds: p.geoTargetIds, languageIds: p.languageIds,
  };
  if (p.kind === "PMAX") {
    const adv: PmaxAdvancedSpec = { ...p.advanced, listingGroupFilters: p.listingGroupFilters };
    return { name: p.name, utm: DEFAULT_UTM, startPaused: !live, google: { kind: "PMAX", ...base, pmax: p.pmax, pmaxAdvanced: adv } };
  }
  const adv: ShoppingAdvancedSpec = { listingGroupFilters: p.listingGroupFilters, priority: p.priority, enableLocal: p.enableLocal, negatives: p.negatives };
  return { name: p.name, utm: DEFAULT_UTM, startPaused: !live, google: { kind: "SHOPPING", ...base, shoppingPriority: p.priority, shoppingAdvanced: adv } };
}

export async function previewShoppingAction(raw: unknown): Promise<ActionResult<{ summary: string[]; worstCaseInr: number; simulated: boolean; problems: string[] }>> {
  const g = await resolveGoogle();
  if (!g.state.connected || !g.state.adAccountId) return { ok: false, error: NOT_CONNECTED };
  const p = input.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the details." };
  if (p.data.budgetDailyInr > g.state.maxDailyBudgetInr) return { ok: false, error: `Daily budget cannot be more than Rs ${g.state.maxDailyBudgetInr.toLocaleString("en-IN")} (safety limit).` };
  if (p.data.kind === "SHOPPING" && !g.state.merchantId) return { ok: false, error: "Shopping needs a Merchant Center account linked to Google Ads. Set it up in Merchant products." };
  const draft = build(p.data, g.state.adAccountId, g.state.merchantId, false);
  const parsed = parseDraftSpec(draft);
  if (!parsed.ok) return { ok: false, error: parsed.errors.slice(0, 3).map((e) => e.message).join("; ") };
  const nf = p.data.listingGroupFilters?.length ?? 0;
  const summary = [
    p.data.kind === "PMAX" ? `A Performance Max campaign "${p.data.name}" with one asset group.` : `A Shopping campaign "${p.data.name}" (priority ${["low", "medium", "high"][p.data.priority] ?? p.data.priority}).`,
    `Daily budget Rs ${p.data.budgetDailyInr.toLocaleString("en-IN")}.`,
    nf ? `${nf} product filter(s) decide which products are shown.` : "All products in your Merchant Center feed are included.",
  ];
  const adv = (p.data.kind === "PMAX" ? p.data.advanced : undefined) as { searchThemes?: string[]; brandExclusions?: string[]; finalUrlExpansion?: boolean } | undefined;
  if (p.data.kind === "PMAX" && adv) summary.push(`${adv.searchThemes?.length ?? 0} search theme(s), ${adv.brandExclusions?.length ?? 0} brand exclusion(s); final URL expansion ${adv.finalUrlExpansion === false ? "off" : "on"}.`);
  if (p.data.kind === "SHOPPING" && p.data.negatives?.length) summary.push(`${p.data.negatives.length} word(s) blocked (negative keywords).`);
  return { ok: true, summary, worstCaseInr: worstCaseAmount(parsed.spec), simulated: g.state.demo, problems: validateGoogleAdvanced(draft.google!) };
}

export async function createShoppingAction(input2: { spec: unknown; live: boolean; confirmedWorstCaseInr: number; confirmLive?: string }): Promise<ActionResult<{ draftId: string; paused: boolean; simulated: boolean }>> {
  const g = await resolveGoogle();
  if (!g.state.canWrite) return { ok: false, error: NEED_EDITOR };
  if (!g.state.connected || !g.state.adAccountId) return { ok: false, error: NOT_CONNECTED };
  const p = input.safeParse(input2.spec);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the details." };
  if (input2.live && input2.confirmLive !== "LAUNCH") return { ok: false, error: "To start spending right away, type LAUNCH to confirm." };
  const draft = build(p.data, g.state.adAccountId, g.state.merchantId, !!input2.live);
  const parsed = parseDraftSpec(draft);
  if (!parsed.ok) return { ok: false, error: parsed.errors.slice(0, 3).map((e) => e.message).join("; ") };
  const row = await db.campaignDraft.create({ data: { orgId: g.org.orgId, name: draft.name.slice(0, 100), spec: draft as unknown as Prisma.InputJsonValue, platforms: ["GOOGLE"], createdById: g.org.userId, status: "READY" } });
  const out = await publishDraft(row.id, { confirmedWorstCase: input2.confirmedWorstCaseInr, actingUserId: g.org.userId, confirmLive: input2.confirmLive });
  await logAudit({ orgId: g.org.orgId, userId: g.org.userId, action: "google.studio.shopping_pmax", entity: "CampaignDraft", entityId: row.id, after: { ok: out.ok, kind: p.data.kind, live: !!input2.live, simulated: g.state.demo } });
  if (!out.ok) return { ok: false, error: out.results.find((x) => !x.ok)?.error ?? "The campaign could not be created. Your draft is saved." };
  return { ok: true, draftId: row.id, paused: !input2.live, simulated: g.state.demo };
}
