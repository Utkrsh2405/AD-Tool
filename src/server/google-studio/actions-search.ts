"use server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { generateKeywordIdeas, previewSearchCampaign, suggestGeoTargets } from "@/connectors/google/studio";
import type { GeoSuggestion, KeywordIdea, SearchCampaignAdvancedSpec, SearchPreviewResult } from "@/lib/studio/google-contract";
import { DEFAULT_UTM } from "@/lib/campaigns/utm";
import { parseDraftSpec } from "@/lib/campaigns/spec";
import type { CampaignDraftSpec, GoogleCampaignSpec } from "@/lib/campaigns/types";
import { validateGoogleAdvanced } from "@/lib/studio/validate-google";
import { logAudit } from "../audit";
import { db } from "../db";
import { publishDraft } from "../campaigns/publish";
import { worstCaseAmount } from "../campaigns/validate";
import { demoGeo, demoKeywordIdeas, demoPreview } from "./demo-data";
import { friendly, NEED_EDITOR, NOT_CONNECTED, resolveGoogle } from "./context";
import type { ActionResult, StudioState } from "./types";

const match = z.enum(["BROAD", "PHRASE", "EXACT"]);
const url = z.string().trim().url().max(2000);
const keyword = z.object({ text: z.string().trim().min(1).max(80), matchType: match, finalUrl: url.optional(), maxCpcInr: z.number().positive().max(10000).optional() });
const rsa = z.object({
  headlines: z.array(z.string().trim().max(30)).max(15),
  descriptions: z.array(z.string().trim().max(90)).max(4),
  pins: z.object({
    headlines: z.array(z.object({ text: z.string(), position: z.union([z.literal(1), z.literal(2), z.literal(3)]) })).optional(),
    descriptions: z.array(z.object({ text: z.string(), position: z.union([z.literal(1), z.literal(2), z.literal(3)]) })).optional(),
  }).optional(),
  path1: z.string().max(15).optional(), path2: z.string().max(15).optional(), finalUrl: url.optional(),
});
const group = z.object({ name: z.string().trim().min(1).max(100), theme: z.string().max(100).optional(), maxCpcInr: z.number().positive().max(10000).optional(), keywords: z.array(keyword).max(2000), rsa });
const bidding = z.discriminatedUnion("strategy", [
  z.object({ strategy: z.literal("MAXIMIZE_CONVERSIONS"), targetCpaInr: z.number().positive().optional() }),
  z.object({ strategy: z.literal("MAXIMIZE_CONVERSION_VALUE"), targetRoas: z.number().positive().max(100).optional() }),
  z.object({ strategy: z.literal("TARGET_CPA"), targetCpaInr: z.number().positive() }),
  z.object({ strategy: z.literal("TARGET_ROAS"), targetRoas: z.number().positive().max(100) }),
  z.object({ strategy: z.literal("MAXIMIZE_CLICKS"), maxCpcInr: z.number().positive().optional() }),
  // Enhanced CPC is never offered: it is forced off.
  z.object({ strategy: z.literal("MANUAL_CPC"), enhanced: z.literal(false).optional() }),
]);
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const specSchema = z.object({
  name: z.string().trim().min(1).max(100),
  budgetDailyInr: z.number().positive(),
  bidding,
  finalUrl: url,
  trackingTemplate: z.string().max(2000).optional(),
  finalUrlSuffix: z.string().max(1000).optional(),
  groups: z.array(group).min(1, "Add at least one keyword group").max(50),
  negatives: z.object({ campaign: z.array(z.object({ text: z.string().min(1).max(80), matchType: match })).max(5000).optional(), sharedListIds: z.array(z.string()).optional() }).optional(),
  assets: z.any().optional(),
  schedule: z.array(z.object({ day: z.enum(["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"]), startHour: z.number().int().min(0).max(23), endHour: z.number().int().min(1).max(24), bidAdjustmentPct: z.number().min(-90).max(900).optional() })).max(200).optional(),
  devices: z.object({ mobilePct: z.number().min(-100).max(900).optional(), desktopPct: z.number().min(-100).max(900).optional(), tabletPct: z.number().min(-100).max(900).optional() }).optional(),
  locations: z.object({
    includeIds: z.array(z.string().regex(/^\d+$/)).min(1), excludeIds: z.array(z.string().regex(/^\d+$/)).optional(),
    radius: z.array(z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), radiusKm: z.number().min(1).max(800) })).optional(),
    presence: z.enum(["PRESENCE", "PRESENCE_OR_INTEREST"]),
  }),
  languageIds: z.array(z.string().regex(/^\d+$/)).min(1),
  network: z.object({ searchNetwork: z.boolean(), searchPartners: z.boolean(), displayNetwork: z.boolean() }),
  audiences: z.array(z.object({ userListId: z.string(), mode: z.enum(["OBSERVATION", "TARGETING"]) })).optional(),
  startDate: ymd.optional(), endDate: ymd.optional(),
});

export async function getStudioStateAction(): Promise<StudioState> {
  return (await resolveGoogle()).state;
}

export async function keywordIdeasAction(input: { seeds: string[]; url?: string; geoTargetIds?: string[] }): Promise<ActionResult<{ ideas: KeywordIdea[]; simulated: boolean }>> {
  const r = await resolveGoogle();
  const seeds = input.seeds.map((s) => s.trim()).filter(Boolean).slice(0, 10);
  if (!seeds.length && !input.url) return { ok: false, error: "Type a product or topic, or paste your website address." };
  if (!r.state.connected || !r.ctx) return { ok: false, error: NOT_CONNECTED };
  if (r.state.demo) return { ok: true, ideas: demoKeywordIdeas({ seeds, url: input.url, limit: 60 }), simulated: true };
  try {
    return { ok: true, ideas: await generateKeywordIdeas(r.ctx, { seeds, url: input.url, geoTargetIds: input.geoTargetIds ?? ["2356"], languageId: "1000", limit: 100 }), simulated: false };
  } catch (e) { return { ok: false, error: friendly(e) }; }
}

export async function geoSuggestAction(q: string): Promise<ActionResult<{ places: GeoSuggestion[] }>> {
  const r = await resolveGoogle();
  const term = q.trim().slice(0, 60);
  if (term.length < 2) return { ok: true, places: [] };
  if (!r.state.connected || !r.ctx) return { ok: false, error: NOT_CONNECTED };
  if (r.state.demo) return { ok: true, places: demoGeo(term) };
  try { return { ok: true, places: await suggestGeoTargets(r.ctx, term) }; } catch (e) { return { ok: false, error: friendly(e) }; }
}

/** Builds the draft spec the existing publish pipeline understands (legacy `search` block + searchAdvanced). */
function toDraftSpec(s: SearchCampaignAdvancedSpec, adAccountId: string, merchantId: string | undefined, live: boolean): CampaignDraftSpec {
  const first = s.groups[0]!;
  const b = s.bidding;
  const legacyBidding: GoogleCampaignSpec["bidding"] =
    b.strategy === "MANUAL_CPC" ? "MANUAL_CPC" : b.strategy === "TARGET_CPA" ? "TARGET_CPA" : b.strategy === "TARGET_ROAS" ? "TARGET_ROAS" : b.strategy === "MAXIMIZE_CONVERSION_VALUE" ? "MAXIMIZE_CONVERSION_VALUE" : "MAXIMIZE_CONVERSIONS";
  const allKw = s.groups.flatMap((g) => g.keywords.map((k) => ({ text: k.text, match: k.matchType })));
  return {
    name: s.name, utm: DEFAULT_UTM, startPaused: !live,
    google: {
      kind: "SEARCH", adAccountId, merchantCenterId: merchantId, budgetDaily: s.budgetDailyInr, bidding: legacyBidding,
      targetCpa: b.strategy === "TARGET_CPA" || (b.strategy === "MAXIMIZE_CONVERSIONS" && b.targetCpaInr) ? (b as { targetCpaInr?: number }).targetCpaInr : undefined,
      targetRoas: b.strategy === "TARGET_ROAS" || b.strategy === "MAXIMIZE_CONVERSION_VALUE" ? (b as { targetRoas?: number }).targetRoas : undefined,
      startDate: s.startDate, endDate: s.endDate, geoTargetIds: s.locations.includeIds, languageIds: s.languageIds,
      search: {
        finalUrl: s.finalUrl, keywords: allKw.slice(0, 500),
        negativeKeywords: (s.negatives?.campaign ?? []).map((n) => n.text),
        headlines: first.rsa.headlines.filter(Boolean), descriptions: first.rsa.descriptions.filter(Boolean),
      },
      searchAdvanced: s,
    },
  };
}

function checkSpec(input: unknown): { ok: true; spec: SearchCampaignAdvancedSpec } | { ok: false; error: string } {
  const p = specSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues.slice(0, 3).map((i) => i.message).join("; ") };
  const spec = p.data as unknown as SearchCampaignAdvancedSpec;
  if (spec.bidding.strategy === "MANUAL_CPC") spec.bidding = { strategy: "MANUAL_CPC" };
  return { ok: true, spec };
}

export async function previewSearchAction(input: unknown): Promise<ActionResult<{ preview: SearchPreviewResult; worstCaseInr: number; simulated: boolean; problems: string[] }>> {
  const r = await resolveGoogle();
  if (!r.state.connected || !r.ctx || !r.state.adAccountId) return { ok: false, error: NOT_CONNECTED };
  const c = checkSpec(input);
  if (!c.ok) return { ok: false, error: c.error };
  if (c.spec.budgetDailyInr > r.state.maxDailyBudgetInr) return { ok: false, error: `Daily budget cannot be more than Rs ${r.state.maxDailyBudgetInr.toLocaleString("en-IN")} (safety limit).` };
  const draft = toDraftSpec(c.spec, r.state.adAccountId, r.state.merchantId, false);
  const worstCaseInr = worstCaseAmount(draft);
  const problems = validateGoogleAdvanced(draft.google!);
  try {
    const preview = r.state.demo ? demoPreview(c.spec) : await previewSearchCampaign(r.ctx, c.spec);
    return { ok: true, preview, worstCaseInr, simulated: r.state.demo, problems };
  } catch (e) { return { ok: false, error: friendly(e) }; }
}

/** Saves the campaign as a draft and publishes it. Created PAUSED unless the user typed LAUNCH. */
export async function createSearchCampaignAction(input: { spec: unknown; live: boolean; confirmedWorstCaseInr: number; confirmLive?: string }): Promise<ActionResult<{ draftId: string; simulated: boolean; paused: boolean; message: string }>> {
  const r = await resolveGoogle();
  if (!r.state.canWrite) return { ok: false, error: NEED_EDITOR };
  if (!r.state.connected || !r.state.adAccountId) return { ok: false, error: NOT_CONNECTED };
  const c = checkSpec(input.spec);
  if (!c.ok) return { ok: false, error: c.error };
  if (c.spec.budgetDailyInr > r.state.maxDailyBudgetInr) return { ok: false, error: `Daily budget cannot be more than Rs ${r.state.maxDailyBudgetInr.toLocaleString("en-IN")} (safety limit).` };
  if (input.live && input.confirmLive !== "LAUNCH") return { ok: false, error: "To start spending right away, type LAUNCH to confirm." };
  const draft = toDraftSpec(c.spec, r.state.adAccountId, r.state.merchantId, !!input.live);
  const parsed = parseDraftSpec(draft);
  if (!parsed.ok) return { ok: false, error: `Some details are missing: ${parsed.errors.slice(0, 3).map((e) => e.message).join("; ")}` };
  const problems = validateGoogleAdvanced(draft.google!);
  if (problems.length) return { ok: false, error: problems.slice(0, 3).join("; ") };
  const row = await db.campaignDraft.create({
    data: { orgId: r.org.orgId, name: draft.name.slice(0, 100), spec: draft as unknown as Prisma.InputJsonValue, platforms: ["GOOGLE"], createdById: r.org.userId, status: "READY" },
  });
  const out = await publishDraft(row.id, { confirmedWorstCase: input.confirmedWorstCaseInr, actingUserId: r.org.userId, confirmLive: input.confirmLive });
  await logAudit({ orgId: r.org.orgId, userId: r.org.userId, action: "google.studio.search_campaign", entity: "CampaignDraft", entityId: row.id, after: { ok: out.ok, live: !!input.live, simulated: r.state.demo } });
  if (!out.ok) return { ok: false, error: out.results.find((x) => !x.ok)?.error ?? "The campaign could not be created. Your draft is saved; you can retry from Campaigns." };
  return { ok: true, draftId: row.id, simulated: r.state.demo, paused: !input.live, message: input.live ? "Campaign created and live." : "Campaign created paused. Switch it on from Campaigns when you are ready." };
}

/** Save the form as a reusable draft or template (never published). Stored in KeywordList with an object payload. */
export async function saveSearchDraftAction(input: { spec: unknown; template?: boolean }): Promise<ActionResult<{ id: string }>> {
  const r = await resolveGoogle();
  if (!r.state.canWrite) return { ok: false, error: NEED_EDITOR };
  const raw = input.spec as { name?: string };
  if (!raw || typeof raw !== "object" || JSON.stringify(raw).length > 400_000) return { ok: false, error: "This campaign is too large to save." };
  const name = `${input.template ? "Template" : "Draft"}: ${String(raw.name || "Untitled").slice(0, 80)}`;
  const row = await db.keywordList.create({ data: { orgId: r.org.orgId, name, kind: "GROUPS", platform: "GOOGLE", items: { studioSearch: raw, template: !!input.template } as unknown as Prisma.InputJsonValue, simulated: r.state.demo } });
  return { ok: true, id: row.id };
}

export async function listSearchDraftsAction(): Promise<{ id: string; name: string; template: boolean; spec: unknown }[]> {
  const r = await resolveGoogle();
  const rows = await db.keywordList.findMany({ where: { orgId: r.org.orgId, kind: "GROUPS", platform: "GOOGLE" }, orderBy: { createdAt: "desc" }, take: 60 });
  return rows
    .filter((d) => d.items && !Array.isArray(d.items) && typeof d.items === "object" && "studioSearch" in (d.items as object))
    .map((d) => { const it = d.items as { studioSearch: unknown; template?: boolean }; return { id: d.id, name: d.name, template: !!it.template, spec: it.studioSearch }; });
}
