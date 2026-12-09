"use server";
import type { CampaignDraftSpec, CreativeSpec, PublishResult } from "@/lib/campaigns/types";
import { estimateWorstCase } from "@/server/campaigns/validate";
import { db } from "@/server/db";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { publishDraft, cleanupDraft } from "@/server/campaigns/publish";
import { getMetaPreviews } from "@/connectors/meta/preview";

export interface PublishOutcome { ok: boolean; results: PublishResult[]; error?: string }

async function ownedDraft(draftId: string, orgId: string) {
  return db.campaignDraft.findFirst({ where: { id: draftId, orgId }, select: { id: true, status: true } });
}

/** Publishes (or retries) a draft. The server re-checks status, worst-case and confirmation. */
export async function publishAction(draftId: string, confirmedWorstCase: number, confirmLive?: string): Promise<PublishOutcome> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, results: [], error: "You don't have permission to launch campaigns. Ask a marketer or admin." };
  if (!(await ownedDraft(draftId, ctx.orgId))) return { ok: false, results: [], error: "We couldn't find that draft." };
  try {
    const r = await publishDraft(draftId, { confirmedWorstCase, actingUserId: ctx.userId, confirmLive });
    return { ok: r.ok, results: r.results, error: r.error };
  } catch {
    return { ok: false, results: [], error: "Something went wrong while launching. Nothing further was changed. Check the results below or try again." };
  }
}

export async function cleanupAction(draftId: string): Promise<{ ok: boolean; error?: string }> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: "You don't have permission to clean up." };
  if (!(await ownedDraft(draftId, ctx.orgId))) return { ok: false, error: "We couldn't find that draft." };
  try {
    const r = await cleanupDraft(draftId, ctx.userId);
    return r.ok ? { ok: true } : { ok: false, error: "Some items couldn't be removed. Check Meta or Google Ads directly." };
  } catch {
    return { ok: false, error: "Clean-up didn't finish. Please try again." };
  }
}

const FB_HOST = /^https:\/\/([a-z0-9-]+\.)*(facebook|fbsbx|instagram)\.com\//i;

/** Meta's official preview. Only returns iframe URLs on Meta domains, never raw HTML. */
export async function officialPreviewAction(creative: CreativeSpec, adAccountId: string): Promise<{ ok: boolean; previews: { format: string; src: string }[]; error?: string }> {
  const ctx = await requireOrgContext();
  const acc = await db.adAccount.findFirst({ where: { id: adAccountId, orgId: ctx.orgId, platform: "META" } });
  const asset = await db.creativeAsset.findFirst({ where: { id: creative.assetId, orgId: ctx.orgId } });
  if (!acc || !asset) return { ok: false, previews: [], error: "We couldn't find that ad account or file." };
  if (!acc.pageId) return { ok: false, previews: [], error: "Pick a Facebook Page in Settings first, then try again." };
  try {
    const raw = await getMetaPreviews({
      connectionId: acc.connectionId, adAccountExternalId: acc.externalId, pageId: acc.pageId,
      creative: { ...creative, imageHash: asset.metaImageHash ?? undefined, videoId: asset.metaVideoId ?? undefined },
    });
    const previews = raw.flatMap((p) => {
      const m = /src=["']([^"']+)["']/.exec(p.html);
      const src = (m?.[1] ?? p.html).replace(/&amp;/g, "&");
      return FB_HOST.test(src) ? [{ format: p.format, src }] : [];
    });
    return previews.length ? { ok: true, previews } : { ok: false, previews: [], error: "Meta didn't return a preview for this ad." };
  } catch {
    return { ok: false, previews: [], error: "The official preview isn't available right now. The mock previews above still show your ad." };
  }
}

/** Thin wrapper so the client never imports server modules for the worst-case maths. */
export async function estimateAction(spec: CampaignDraftSpec): Promise<{ perDay: number; total: number | null; days: number | null; note: string }> {
  await requireOrgContext();
  return estimateWorstCase(spec);
}
