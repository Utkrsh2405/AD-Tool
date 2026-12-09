import type { Prisma } from "@prisma/client";
import { publishMeta, deleteMetaObjects } from "@/connectors/meta/write";
import { publishGoogle, removeGoogleObjects } from "@/connectors/google/write";
import { parseDraftSpec } from "@/lib/campaigns/spec";
import type { CampaignDraftSpec, PublishResult } from "@/lib/campaigns/types";
import { logAudit } from "../audit";
import { db } from "../db";
import { env } from "../env";
import { hasRole } from "../rbac";
import { keyFromUrl, signedAppUrl } from "../storage";
import { emptyCreated, friendlyError, lastId, readResults, upsertLocalRows } from "./publish-support";
import { worstCaseAmount } from "./validate";
import { isDemoConnection } from "../demo/guard";
import { simulatePublish } from "../demo/simulate";

type Outcome = { ok: boolean; results: PublishResult[]; error?: string };
const fail = (error: string, results: PublishResult[] = []): Outcome => ({ ok: false, results, error });
const asJson = (v: unknown) => v as Prisma.InputJsonValue;

/** Worst-case confirmation must match what the user saw (time drift only ever lowers it a little). */
export function confirmationMatches(confirmed: number, expected: number): boolean {
  return Number.isFinite(confirmed) && confirmed >= expected - 1 && confirmed <= expected * 1.1 + 100;
}

async function fetchableUrl(url: string): Promise<string> {
  const key = keyFromUrl(url);
  return key ? await signedAppUrl(key, 3600) : url;
}

async function loadAssets(orgId: string, ids: string[]) {
  const rows = await db.creativeAsset.findMany({ where: { orgId, id: { in: [...new Set(ids)] } } });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const missing = ids.filter((i) => !byId.has(i));
  if (missing.length) throw new Error("One of the images or videos you picked no longer exists. Pick it again in the Creatives step.");
  return byId;
}

async function resolveAccount(orgId: string, adAccountId: string, platform: "META" | "GOOGLE") {
  const acc = await db.adAccount.findFirst({
    where: { id: adAccountId, orgId, platform, isEnabled: true },
    include: { connection: true },
  });
  if (!acc || acc.connection.orgId !== orgId) throw new Error(`The ${platform === "META" ? "Meta" : "Google"} ad account you chose is not available.`);
  if (acc.connection.status !== "ACTIVE") {
    throw new Error(`The ${platform === "META" ? "Meta" : "Google"} connection needs to be reconnected (permission expired).`);
  }
  return acc;
}

async function runMeta(orgId: string, draftId: string, spec: CampaignDraftSpec, resume?: PublishResult["created"], onProgress?: (c: PublishResult["created"]) => Promise<void>): Promise<PublishResult> {
  const m = spec.meta!;
  const acc = await resolveAccount(orgId, m.adAccountId, "META");
  const pageId = m.pageId ?? acc.pageId ?? undefined;
  if (!pageId) throw new Error("No Facebook Page is linked to this ad account. Choose a Page first.");
  const assets = await loadAssets(orgId, m.creatives.map((c) => c.assetId));
  let productSetExternalId: string | undefined;
  let catalogExternalId: string | undefined;
  if (m.productSetId) {
    const sync = await db.productSetSync.findFirst({
      where: { productSetId: m.productSetId, productSet: { orgId }, catalog: { platform: "META", connection: { orgId } } },
      include: { catalog: true },
    });
    if (!sync?.externalSetId) throw new Error("That product set has not been sent to your Meta catalog yet. Push it from Product sets first.");
    productSetExternalId = sync.externalSetId;
    catalogExternalId = sync.catalog.externalId;
  }
  const creatives = await Promise.all(
    m.creatives.map(async (c) => {
      const a = assets.get(c.assetId)!;
      return {
        spec: c,
        asset: { id: a.id, kind: a.kind, url: await fetchableUrl(a.url), metaImageHash: a.metaImageHash, metaVideoId: a.metaVideoId },
      };
    }),
  );
  return publishMeta({
    orgId, draftId, name: spec.name, spec: { ...m, pageId, pixelId: m.pixelId ?? acc.pixelId ?? undefined },
    utm: spec.utm, startPaused: spec.startPaused, connectionId: acc.connectionId, adAccountExternalId: acc.externalId,
    creatives, productSetExternalId, catalogExternalId, resume, onProgress,
  });
}

async function runGoogle(orgId: string, draftId: string, spec: CampaignDraftSpec, resume?: PublishResult["created"]): Promise<PublishResult> {
  const g = spec.google!;
  const acc = await resolveAccount(orgId, g.adAccountId, "GOOGLE");
  const cfg = (acc.connection.config ?? {}) as { loginCustomerId?: string };
  const ids = [...(g.pmax?.imageAssetIds ?? []), ...(g.pmax?.logoAssetId ? [g.pmax.logoAssetId] : [])];
  const byId = await loadAssets(orgId, ids);
  const assets = await Promise.all(
    [...byId.values()].map(async (a) => ({
      id: a.id, kind: a.kind, url: await fetchableUrl(a.url),
      width: a.width ?? undefined, height: a.height ?? undefined, googleAssetResource: a.googleAssetResource,
    })),
  );
  return publishGoogle({
    orgId, draftId, name: spec.name, spec: { ...g, merchantCenterId: g.merchantCenterId ?? acc.merchantCenterId ?? undefined },
    utm: spec.utm, startPaused: spec.startPaused, connectionId: acc.connectionId, customerId: acc.externalId.replace(/\D/g, ""),
    loginCustomerId: cfg.loginCustomerId ?? acc.parentMccId ?? env().GOOGLE_ADS_LOGIN_CUSTOMER_ID ?? undefined,
    assets, resume,
  });
}

/**
 * Publishes a draft exactly once. DRAFT/READY/FAILED -> PUBLISHING is an atomic compare-and-set, so two
 * clicks (or two workers) cannot both publish. A platform that already succeeded is never re-created;
 * a failed one resumes from the ids recorded so far.
 */
export async function publishDraft(draftId: string, opts: { confirmedWorstCase: number; actingUserId: string; confirmLive?: string }): Promise<Outcome> {
  const draft = await db.campaignDraft.findUnique({ where: { id: draftId } });
  if (!draft) return fail("That draft was not found.");
  const orgId = draft.orgId;
  const member = await db.membership.findFirst({ where: { orgId, userId: opts.actingUserId } });
  if (!member || !hasRole(member.role, "MARKETER")) return fail("You need Marketer access to publish campaigns.");

  const parsed = parseDraftSpec(draft.spec);
  if (!parsed.ok) return fail(`Some details are missing: ${parsed.errors.slice(0, 3).map((e) => e.message).join("; ")}`);
  const spec = parsed.spec;
  if (!confirmationMatches(opts.confirmedWorstCase, worstCaseAmount(spec))) {
    return fail("The spend amount you confirmed does not match the current budget. Review the final screen again.");
  }

  if (!spec.startPaused && opts.confirmLive !== "LAUNCH") {
    return fail("To launch live (not paused) please confirm on the final screen by typing LAUNCH.");
  }

  await logAudit({ orgId, userId: opts.actingUserId, action: "campaign.publish_started", entity: "CampaignDraft", entityId: draftId, after: asJson({ paused: spec.startPaused, live: !spec.startPaused }) });
  const claimed = await db.campaignDraft.updateMany({
    where: { id: draftId, orgId, status: { in: ["DRAFT", "READY", "FAILED"] } },
    data: { status: "PUBLISHING", createdById: draft.createdById ?? opts.actingUserId },
  });
  if (claimed.count === 0) return fail("This campaign is already published or being published. Duplicate it to launch it again.");

  const prev = readResults(draft.results);
  const results: PublishResult[] = prev.filter((r) => r.ok);
  const save = (extra?: Partial<Prisma.CampaignDraftUpdateManyMutationInput>) =>
    db.campaignDraft.updateMany({ where: { id: draftId, orgId }, data: { results: asJson(results), ...extra } });

  const platforms: ("META" | "GOOGLE")[] = [spec.meta ? "META" : null, spec.google ? "GOOGLE" : null].filter((p): p is "META" | "GOOGLE" => !!p);
  for (const platform of platforms) {
    if (results.some((r) => r.platform === platform && r.ok)) continue; // never create twice
    const resume = prev.find((r) => r.platform === platform)?.created;
    let res: PublishResult;
    // Persist created ids after every platform write (also acts as a heartbeat for stale-publish recovery).
    const progress = async (created: PublishResult["created"]) => {
      await db.campaignDraft.updateMany({ where: { id: draftId, orgId }, data: { results: asJson([...results, { platform, ok: false, created }]) } });
      await logAudit({ orgId, userId: opts.actingUserId, action: "campaign.publish_progress", entity: "CampaignDraft", entityId: draftId, after: asJson({ platform, campaignId: created.campaignId ?? null }) });
    };
    const demoAcc = await db.adAccount.findFirst({ where: { id: (platform === "META" ? spec.meta : spec.google)!.adAccountId, orgId }, select: { connection: { select: { config: true } } } });
    try {
      // Demo accounts: create the campaign locally with fake ids; the real ad platform is never called.
      res = demoAcc && isDemoConnection(demoAcc.connection)
        ? simulatePublish(platform, spec)
        : platform === "META" ? await runMeta(orgId, draftId, spec, resume, progress) : await runGoogle(orgId, draftId, spec, resume);
    } catch (e) {
      res = { platform, ok: false, created: resume ?? emptyCreated(), error: friendlyError(e, platform) };
    }
    if (!res.ok && res.error && !res.error.includes("Details:")) res = { ...res, error: friendlyError(new Error(res.error), platform) };
    results.push(res);
    await save(); // persist created ids immediately so a crash cannot orphan platform objects
    await logAudit({
      orgId, userId: opts.actingUserId, action: `${platform.toLowerCase()}.campaign.publish`, entity: "CampaignDraft", entityId: draftId,
      before: asJson({ status: draft.status, startPaused: spec.startPaused }), after: asJson({ ok: res.ok, created: res.created, error: res.error ?? null }),
    });
    if (res.created.campaignId) {
      const acc = await db.adAccount.findFirst({ where: { id: (platform === "META" ? spec.meta : spec.google)!.adAccountId, orgId } });
      if (acc) await upsertLocalRows({ platform, adAccountId: acc.id, spec, created: res.created, paused: spec.startPaused }).catch((e) => console.error("[publish] local upsert failed", e instanceof Error ? e.message : e));
    }
  }

  const ok = platforms.every((p) => results.some((r) => r.platform === p && r.ok));
  await save({ status: ok ? "PUBLISHED" : "FAILED", publishedAt: ok ? new Date() : null });
  await logAudit({ orgId, userId: opts.actingUserId, action: ok ? "campaign.published" : "campaign.publish_failed", entity: "CampaignDraft", entityId: draftId, after: asJson({ platforms, paused: spec.startPaused }) });
  return { ok, results };
}

/**
 * Removes platform objects recorded in CampaignDraft.results, then resets the draft to DRAFT.
 * MARKETER may clean a FAILED draft; a PUBLISHED one needs ADMIN. Local rows are removed too.
 */
export async function cleanupDraft(draftId: string, userId: string): Promise<{ ok: boolean; error?: string }> {
  const draft = await db.campaignDraft.findUnique({ where: { id: draftId } });
  if (!draft) return { ok: false, error: "That draft was not found." };
  const member = await db.membership.findFirst({ where: { orgId: draft.orgId, userId } });
  const need = draft.status === "PUBLISHED" ? "ADMIN" : "MARKETER";
  if (!member || !hasRole(member.role, need)) return { ok: false, error: `You need ${need === "ADMIN" ? "Admin" : "Marketer"} access to clean this up.` };
  if (draft.status === "PUBLISHING") return { ok: false, error: "This campaign is still being published." };
  const spec = parseDraftSpec(draft.spec);
  const results = readResults(draft.results);
  let allOk = true;
  for (const r of results) {
    const c = r.created;
    if (!c.campaignId && c.adSetIds.length === 0 && c.adIds.length === 0) continue;
    const accId = spec.ok ? (r.platform === "META" ? spec.spec.meta?.adAccountId : spec.spec.google?.adAccountId) : undefined;
    const acc = accId ? await db.adAccount.findFirst({ where: { id: accId, orgId: draft.orgId } }) : null;
    if (!acc) { allOk = false; continue; }
    try {
      if (r.platform === "META") {
        const creatives = c.other?.creativeIds ?? [];
        await deleteMetaObjects(acc.connectionId, [...(c.campaignId ? [c.campaignId] : []), ...c.adSetIds, ...c.adIds, ...creatives]);
      } else {
        const cfg = (await db.connection.findUnique({ where: { id: acc.connectionId } }))?.config as { loginCustomerId?: string } | null;
        const budgets = Object.entries(c.other ?? {}).filter(([k]) => /budget/i.test(k)).flatMap(([, v]) => v);
        await removeGoogleObjects(acc.connectionId, acc.externalId.replace(/\D/g, ""), cfg?.loginCustomerId ?? acc.parentMccId ?? undefined, [...(c.campaignId ? [c.campaignId] : []), ...budgets]);
      }
      if (c.campaignId) await db.campaign.deleteMany({ where: { adAccountId: acc.id, externalId: lastId(c.campaignId) } });
      await logAudit({ orgId: draft.orgId, userId, action: `${r.platform.toLowerCase()}.campaign.cleanup`, entity: "CampaignDraft", entityId: draftId, before: asJson(r.created) });
    } catch (e) {
      allOk = false;
      console.error("[publish] cleanup failed", e instanceof Error ? e.message : e);
    }
  }
  if (allOk) await db.campaignDraft.updateMany({ where: { id: draftId, orgId: draft.orgId }, data: { status: "DRAFT", results: asJson([]), publishedAt: null } });
  return allOk ? { ok: true } : { ok: false, error: "Some items could not be removed automatically. Remove them in the ad platform." };
}

const STALE_PUBLISH_MINUTES = 15;

/** A draft stuck in PUBLISHING (server restart / timeout) with no activity for 15 min becomes FAILED, so it can be retried or cleaned up. */
export async function recoverStalePublish(draftId: string, userId: string): Promise<{ ok: boolean; error?: string }> {
  const draft = await db.campaignDraft.findUnique({ where: { id: draftId } });
  if (!draft) return { ok: false, error: "That draft was not found." };
  const member = await db.membership.findFirst({ where: { orgId: draft.orgId, userId } });
  if (!member || !hasRole(member.role, "MARKETER")) return { ok: false, error: "You need Marketer access." };
  if (draft.status !== "PUBLISHING") return { ok: true };
  const last = await db.auditLog.findFirst({ where: { orgId: draft.orgId, entity: "CampaignDraft", entityId: draftId }, orderBy: { createdAt: "desc" } });
  const lastAt = (last?.createdAt ?? draft.createdAt).getTime();
  if (Date.now() - lastAt < STALE_PUBLISH_MINUTES * 60_000) return { ok: false, error: "This campaign is still being published. Try again in a few minutes." };
  await db.campaignDraft.updateMany({ where: { id: draftId, orgId: draft.orgId, status: "PUBLISHING" }, data: { status: "FAILED" } });
  await logAudit({ orgId: draft.orgId, userId, action: "campaign.publish_recovered", entity: "CampaignDraft", entityId: draftId });
  return { ok: true };
}
