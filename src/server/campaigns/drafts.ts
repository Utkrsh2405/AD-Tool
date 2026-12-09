"use server";

import type { Prisma } from "@prisma/client";
import { getMetaPreviews } from "@/connectors/meta/preview";
import { parseDraftSpec } from "@/lib/campaigns/spec";
import type { CreativeSpec, PublishResult, UtmTemplateSpec } from "@/lib/campaigns/types";
import { DEFAULT_UTM } from "@/lib/campaigns/utm";
import { logAudit } from "../audit";
import { db } from "../db";
import { hasRole } from "../rbac";
import { requireOrgContext } from "../session";
import { cleanupDraft as cleanupCore, publishDraft as publishCore, recoverStalePublish } from "./publish";
import { readResults } from "./publish-support";

type FieldError = { path: string; message: string };
const MAX_SPEC_BYTES = 200_000;

export interface DraftView {
  id: string;
  name: string;
  status: "DRAFT" | "READY" | "PUBLISHING" | "PUBLISHED" | "FAILED";
  platforms: ("META" | "GOOGLE")[];
  spec: unknown;
  results: PublishResult[];
  publishedAt: string | null;
  createdAt: string;
}

const toView = (d: Awaited<ReturnType<typeof db.campaignDraft.findFirstOrThrow>>): DraftView => ({
  id: d.id,
  name: d.name,
  status: d.status,
  platforms: d.platforms as ("META" | "GOOGLE")[],
  spec: d.spec,
  results: readResults(d.results),
  publishedAt: d.publishedAt?.toISOString() ?? null,
  createdAt: d.createdAt.toISOString(),
});

/**
 * Saves a draft. With `partial: true` (wizard autosave) incomplete specs are accepted and the draft stays
 * DRAFT; otherwise the spec must pass full validation and becomes READY. Published/publishing drafts are
 * read-only. A FAILED draft stays FAILED so "retry missing" keeps its recorded results.
 */
export async function saveDraft(input: {
  id?: string;
  spec: unknown;
  name: string;
  partial?: boolean;
}): Promise<{ ok: true; id: string } | { ok: false; errors: FieldError[] }> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, errors: [{ path: "", message: "You need Marketer access to save campaigns." }] };
  const name = (input.name || "").trim().slice(0, 100) || "Untitled campaign";
  if (typeof input.spec !== "object" || input.spec === null || JSON.stringify(input.spec).length > MAX_SPEC_BYTES) {
    return { ok: false, errors: [{ path: "", message: "This campaign is too large or malformed to save." }] };
  }
  const parsed = parseDraftSpec(input.spec);
  if (!input.partial && !parsed.ok) return { ok: false, errors: parsed.errors };
  const raw = input.spec as { meta?: unknown; google?: unknown };
  const platforms = [raw.meta ? "META" : null, raw.google ? "GOOGLE" : null].filter((p): p is "META" | "GOOGLE" => !!p);
  const specJson = (parsed.ok ? parsed.spec : input.spec) as Prisma.InputJsonValue;

  if (input.id) {
    const cur = await db.campaignDraft.findFirst({ where: { id: input.id, orgId: ctx.orgId } });
    if (!cur) return { ok: false, errors: [{ path: "", message: "That draft was not found." }] };
    if (cur.status === "PUBLISHING" || cur.status === "PUBLISHED") {
      return { ok: false, errors: [{ path: "", message: "This campaign is already published. Duplicate it to make changes." }] };
    }
    if (cur.status === "FAILED" && readResults(cur.results).some((r) => r.created.campaignId)) {
      return { ok: false, errors: [{ path: "", message: "Some items from the first attempt already exist on the ad platform. Use 'Clean up' first if you want to change the budget, dates, platforms or paused setting." }] };
    }
    const status = cur.status === "FAILED" ? "FAILED" : parsed.ok && !input.partial ? "READY" : "DRAFT";
    const r = await db.campaignDraft.updateMany({
      where: { id: cur.id, orgId: ctx.orgId, status: { in: ["DRAFT", "READY", "FAILED"] } },
      data: { name, spec: specJson, platforms, template: parsed.ok ? parsed.spec.template ?? null : null, status },
    });
    if (r.count === 0) return { ok: false, errors: [{ path: "", message: "This campaign changed while you were editing. Reload and try again." }] };
    return { ok: true, id: cur.id };
  }
  const row = await db.campaignDraft.create({
    data: {
      orgId: ctx.orgId, name, spec: specJson, platforms, createdById: ctx.userId,
      template: parsed.ok ? parsed.spec.template ?? null : null,
      status: parsed.ok && !input.partial ? "READY" : "DRAFT",
    },
  });
  return { ok: true, id: row.id };
}

export async function getDraft(id: string): Promise<DraftView | null> {
  const ctx = await requireOrgContext();
  const d = await db.campaignDraft.findFirst({ where: { id, orgId: ctx.orgId } });
  return d ? toView(d) : null;
}

export async function listDrafts(): Promise<DraftView[]> {
  const ctx = await requireOrgContext();
  const rows = await db.campaignDraft.findMany({ where: { orgId: ctx.orgId }, orderBy: { createdAt: "desc" }, take: 100 });
  return rows.map(toView);
}

/** MARKETER may delete unpublished drafts; ADMIN may delete any. Platform objects are NOT touched (use cleanup). */
export async function deleteDraft(id: string): Promise<{ ok: boolean; error?: string }> {
  const ctx = await requireOrgContext();
  const d = await db.campaignDraft.findFirst({ where: { id, orgId: ctx.orgId } });
  if (!d) return { ok: false, error: "That draft was not found." };
  if (d.status === "PUBLISHING") return { ok: false, error: "This campaign is being published right now." };
  const hasObjects = readResults(d.results).some((r) => r.created.campaignId);
  const need = d.status === "PUBLISHED" || hasObjects ? "ADMIN" : "MARKETER";
  if (!hasRole(ctx.role, need)) {
    return { ok: false, error: hasObjects ? "This draft created items on an ad platform. Clean it up first, or ask an admin." : "You need Marketer access." };
  }
  await db.campaignDraft.deleteMany({ where: { id, orgId: ctx.orgId } });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "campaign.draft.delete", entity: "CampaignDraft", entityId: id, before: { name: d.name, status: d.status } });
  return { ok: true };
}

/** `confirmedWorstCase` is the rupee figure shown on the review screen (total, or per-day when open-ended). */
export async function publishDraft(draftId: string, opts: { confirmedWorstCase: number; confirmLive?: string }) {
  const ctx = await requireOrgContext();
  return publishCore(draftId, { confirmedWorstCase: opts.confirmedWorstCase, actingUserId: ctx.userId, confirmLive: opts.confirmLive });
}

export async function cleanupDraft(draftId: string): Promise<{ ok: boolean; error?: string }> {
  const ctx = await requireOrgContext();
  return cleanupCore(draftId, ctx.userId);
}

/** The org's saved UTM templates (falls back to DEFAULT_UTM). Default first. */
export async function listUtmTemplates(): Promise<{ id: string; name: string; platform: "META" | "GOOGLE" | null; isDefault: boolean; template: UtmTemplateSpec }[]> {
  const ctx = await requireOrgContext();
  const rows = await db.utmTemplate.findMany({ where: { orgId: ctx.orgId }, orderBy: [{ isDefault: "desc" }, { name: "asc" }] });
  if (rows.length === 0) return [{ id: "default", name: "Standard", platform: null, isDefault: true, template: DEFAULT_UTM }];
  return rows.map((r) => ({
    id: r.id, name: r.name, platform: r.platform === "META" || r.platform === "GOOGLE" ? r.platform : null, isDefault: r.isDefault,
    template: { source: r.source, medium: r.medium, campaign: r.campaign, content: r.content, term: r.term ?? undefined },
  }));
}

/** Official Meta placement previews for one creative (step 5). Returns [] with an error string when unavailable. */
export async function officialMetaPreview(input: { adAccountId: string; creative: CreativeSpec; formats?: string[] }): Promise<{ ok: boolean; previews: { format: string; html: string }[]; error?: string }> {
  const ctx = await requireOrgContext();
  const acc = await db.adAccount.findFirst({ where: { id: input.adAccountId, orgId: ctx.orgId, platform: "META", isEnabled: true } });
  if (!acc?.pageId) return { ok: false, previews: [], error: "Choose a Meta ad account with a linked Facebook Page to see official previews." };
  const asset = await db.creativeAsset.findFirst({ where: { id: input.creative.assetId, orgId: ctx.orgId } });
  if (!asset) return { ok: false, previews: [], error: "That image or video was not found." };
  try {
    const previews = await getMetaPreviews({
      connectionId: acc.connectionId, adAccountExternalId: acc.externalId, pageId: acc.pageId,
      creative: { ...input.creative, imageHash: asset.metaImageHash ?? undefined, videoId: asset.metaVideoId ?? undefined },
      formats: input.formats,
    });
    return { ok: true, previews };
  } catch (e) {
    console.error("[preview] meta preview failed", e instanceof Error ? e.message : e);
    return { ok: false, previews: [], error: "Meta could not generate a preview right now. The sample previews on this page still show your text and image." };
  }
}

/** Frees a draft stuck in "publishing" after a crash so it can be retried or cleaned up. */
export async function recoverDraft(draftId: string): Promise<{ ok: boolean; error?: string }> {
  const ctx = await requireOrgContext();
  return recoverStalePublish(draftId, ctx.userId);
}
