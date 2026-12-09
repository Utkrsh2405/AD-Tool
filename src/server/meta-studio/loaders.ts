import { cache } from "react";
import { db } from "./db";
import { hasRole } from "../rbac";
import { requireOrgContext } from "../session";
import { maxDailyBudgetInr } from "../campaigns/guards";
import { ensureDemoStudio } from "./demo-seed";
import { loadStudioAccounts } from "./context";
import type { StudioAccount } from "./types";
import type { BuilderForm } from "@/components/meta-studio/build-spec";
import type { CampaignDraftSpec } from "@/lib/campaigns/types";

export interface StudioShell { accounts: StudioAccount[]; acct: StudioAccount | null; canEdit: boolean; canAdmin: boolean; hasStore: boolean }

/** Shared by every /meta-ads page (server components). Redirects to /login when signed out. */
export async function loadShell(): Promise<StudioShell> {
  const org = await requireOrgContext();
  const accounts = await loadStudioAccounts(org.orgId);
  const acct = accounts[0] ?? null;
  if (acct?.demo) await ensureDemoStudio(org, acct);
  const stores = await db.store.count({ where: { orgId: org.orgId } });
  return { accounts, acct, canEdit: hasRole(org.role, "MARKETER"), canAdmin: hasRole(org.role, "ADMIN"), hasStore: stores > 0 };
}

export interface OverviewData {
  connectionStatus: string; connectionName: string | null; connectionError: string | null;
  campaigns: { active: number; paused: number; other: number; recent: { id: string; name: string; status: string; budget: number | null; budgetType: string | null }[] };
  audiences: { total: number; ready: number; building: number; lookalikes: number; saved: number };
  catalogs: { count: number; names: string[]; lastSyncAt: string | null };
  pushes: { last: { status: string; at: string; total: number; failed: number } | null };
  drafts: { id: string; name: string; status: string; updatedAt: string }[];
}

export async function loadOverview(acct: StudioAccount, orgId: string): Promise<OverviewData> {
  const [conn, campaigns, audiences, catalogs, lastPush, drafts] = await Promise.all([
    db.connection.findUnique({ where: { id: acct.connectionId }, select: { status: true, displayName: true, lastError: true } }),
    db.campaign.findMany({ where: { adAccountId: acct.id, status: { notIn: ["DELETED", "ARCHIVED"] } }, orderBy: { updatedAtPlatform: "desc" }, take: 200, select: { id: true, name: true, status: true, budget: true, budgetType: true } }),
    db.audienceDef.findMany({ where: { orgId, platform: "META", connectionId: acct.connectionId }, select: { kind: true, status: true } }),
    db.catalog.findMany({ where: { connectionId: acct.connectionId, platform: "META" }, select: { name: true, lastItemSyncAt: true } }),
    db.productPushRun.findFirst({ where: { orgId, platform: "META", connectionId: acct.connectionId, status: { not: "PREVIEW" } }, orderBy: { createdAt: "desc" } }),
    db.campaignDraft.findMany({ where: { orgId, platforms: { has: "META" }, status: { in: ["DRAFT", "READY", "FAILED"] } }, orderBy: { createdAt: "desc" }, take: 5 }),
  ]);
  const audOnly = audiences.filter((a) => a.kind !== "SAVED");
  const lr = (lastPush?.result ?? {}) as { total?: number; failed?: number };
  const syncs = catalogs.map((c) => c.lastItemSyncAt).filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime());
  return {
    connectionStatus: conn?.status ?? "UNKNOWN", connectionName: conn?.displayName ?? null, connectionError: conn?.lastError ?? null,
    campaigns: {
      active: campaigns.filter((c) => c.status === "ACTIVE").length, paused: campaigns.filter((c) => c.status === "PAUSED").length,
      other: campaigns.filter((c) => c.status !== "ACTIVE" && c.status !== "PAUSED").length,
      recent: campaigns.slice(0, 5).map((c) => ({ id: c.id, name: c.name, status: c.status, budget: c.budget ? Number(c.budget) : null, budgetType: c.budgetType })),
    },
    audiences: { total: audOnly.length, ready: audOnly.filter((a) => a.status === "READY").length, building: audOnly.filter((a) => a.status === "BUILDING").length, lookalikes: audOnly.filter((a) => a.kind === "LOOKALIKE").length, saved: audiences.length - audOnly.length },
    catalogs: { count: catalogs.length, names: catalogs.map((c) => c.name), lastSyncAt: syncs[0]?.toISOString() ?? null },
    pushes: { last: lastPush ? { status: lastPush.status, at: lastPush.createdAt.toISOString(), total: lr.total ?? 0, failed: lr.failed ?? 0 } : null },
    drafts: drafts.map((d) => ({ id: d.id, name: d.name, status: d.status, updatedAt: d.createdAt.toISOString() })),
  };
}

export interface BuilderData {
  accountId: string; simulated: boolean; maxDaily: number;
  assets: { id: string; kind: "IMAGE" | "VIDEO"; name: string; url: string }[];
  productSets: { id: string; name: string; memberCount: number }[];
  audiences: { externalId: string; name: string; kind: string; size: number | null; simulated: boolean }[];
  pixelId: string; pageId: string;
  initial: { draftId: string; form: BuilderForm } | null;
  draftLocked: boolean;
}

/** Rebuilds the form from a saved draft spec (best effort; unknown bits fall back to defaults). */
export function formFromSpec(spec: CampaignDraftSpec, base: BuilderForm): BuilderForm {
  const m = spec.meta;
  if (!m) return { ...base, name: spec.name };
  const a = m.advanced ?? {};
  const placements = a.placements ?? {};
  return {
    ...base, name: spec.name, utm: spec.utm,
    objective: a.optimizationGoal === "REACH" ? "AWARENESS" : a.optimizationGoal === "LANDING_PAGE_VIEWS" || a.optimizationGoal === "LINK_CLICKS" ? "TRAFFIC" : a.conversionEvent === "LEAD" ? "LEADS" : "SALES",
    salesType: m.kind === "CATALOG_SALES" ? "CATALOG" : m.kind === "ADVANTAGE_PLUS_SHOPPING" ? "ADVANTAGE_PLUS" : "MANUAL",
    productSetId: m.productSetId ?? "", budgetType: m.budget.type, budgetLevel: m.budget.level, budgetInr: m.budget.amount,
    bidStrategy: a.bid?.strategy ?? m.bidStrategy, bidCapInr: a.bid?.capInr ?? m.bidAmount ?? null, roasFloor: a.bid?.roasFloor ?? m.targetRoas ?? null,
    startDate: m.startTime?.slice(0, 10) ?? "", endDate: m.endTime?.slice(0, 10) ?? "", daypart: a.schedule ?? [],
    attrClick: a.attributionWindow?.click ?? 7, attrView: a.attributionWindow?.view ?? 1,
    placementsAuto: m.placements === "AUTOMATIC" || !a.placements, placements,
    ageMin: m.audience.ageMin, ageMax: m.audience.ageMax, genders: m.audience.genders, advantagePlus: m.audience.advantagePlusAudience,
    regions: a.regions ?? [], cities: a.cities ?? [], interests: a.interests ?? [], behaviors: a.behaviors ?? [], languages: a.languages ?? [],
    includeIds: a.includeAudienceIds ?? [], excludeIds: a.excludeAudienceIds ?? [], creatives: m.creatives ?? [], dynamicCreative: !!a.dynamicCreative,
    pixelId: m.pixelId ?? base.pixelId, pageId: m.pageId ?? base.pageId, conversionEvent: a.conversionEvent ?? "PURCHASE", frequencyCap: a.frequencyCap ?? null,
  };
}

export async function loadBuilderData(acct: StudioAccount, orgId: string, draftId: string | undefined, emptyForm: BuilderForm): Promise<BuilderData> {
  const [assets, sets, auds, draft] = await Promise.all([
    db.creativeAsset.findMany({ where: { orgId }, orderBy: { createdAt: "desc" }, take: 200 }),
    db.productSet.findMany({ where: { orgId, purpose: "SET", status: { not: "PAUSED" } }, select: { id: true, name: true, memberCount: true }, orderBy: { name: "asc" }, take: 100 }),
    db.audienceDef.findMany({ where: { orgId, platform: "META", connectionId: acct.connectionId, externalId: { not: null }, status: "READY" }, orderBy: { name: "asc" } }),
    draftId ? db.campaignDraft.findFirst({ where: { id: draftId, orgId } }) : null,
  ]);
  const locked = !!draft && ["PUBLISHING", "PUBLISHED"].includes(draft.status);
  return {
    accountId: acct.id, simulated: acct.demo, maxDaily: maxDailyBudgetInr(),
    assets: assets.map((a) => ({ id: a.id, kind: a.kind as "IMAGE" | "VIDEO", name: a.name, url: a.url })),
    productSets: sets,
    audiences: auds.map((d) => ({ externalId: d.externalId as string, name: d.name, kind: d.kind, size: d.sizeEstimate, simulated: d.simulated })),
    pixelId: acct.pixelId ?? "", pageId: acct.pageId ?? "",
    initial: draft && !locked ? { draftId: draft.id, form: formFromSpec(draft.spec as unknown as CampaignDraftSpec, emptyForm) } : null,
    draftLocked: locked,
  };
}

export const getShell = cache(loadShell);
