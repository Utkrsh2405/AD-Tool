import type { CreativeSpec, EntityChange, MetaCampaignSpec, PublishResult, UtmTemplateSpec } from "@/lib/campaigns/types";
import { toMetaMinor } from "@/lib/campaigns/money";
import { metaUrlTags, resolveUtm } from "@/lib/campaigns/utm";
import { db } from "@/server/db";
import { logAudit } from "@/server/audit";
import { RateLimitError } from "@/lib/rate-limit";
import { AuthError, MetaApiError, metaGet, metaPost } from "./client";
import { buildAdPayload, buildAdSetPayload, buildCampaignPayload, buildCreativePayload, buildDynamicCreativePayload } from "./payloads";

export { buildAdSetPayload, buildCampaignPayload, buildCreativePayload } from "./payloads";

export class MetaFriendlyError extends Error {
  constructor(
    message: string,
    public readonly details?: string,
  ) {
    super(message);
    this.name = "MetaFriendlyError";
  }
}

const sanitize = (s: string) => s.replace(/(access_token|appsecret_proof)=[^&\s]+/gi, "$1=***").slice(0, 400);

/** Maps raw API failures to plain English; the sanitised original goes in `details`. */
export function friendlyMetaError(e: unknown): MetaFriendlyError {
  if (e instanceof MetaFriendlyError) return e;
  if (e instanceof AuthError)
    return new MetaFriendlyError("Your Meta connection has expired. Please reconnect Meta in Settings.", sanitize(e.message));
  if (e instanceof RateLimitError)
    return new MetaFriendlyError("Meta is asking us to slow down. Please try again in a few minutes.", sanitize(e.message));
  const msg = e instanceof Error ? e.message : String(e);
  const code = e instanceof MetaApiError ? e.code : undefined;
  if (code === 100 && /budget/i.test(msg))
    return new MetaFriendlyError("Meta rejected the budget. Check it meets Meta's minimum for your account.", sanitize(msg));
  if (code === 200 || code === 10 || code === 294)
    return new MetaFriendlyError("Your Meta connection is missing a permission needed to do this.", sanitize(msg));
  return new MetaFriendlyError("Meta could not complete this step. Open details for more information.", sanitize(msg));
}

const actId = (id: string) => (id.startsWith("act_") ? id : `act_${id}`);

async function audit(orgId: string, action: string, entityId: string, after: Record<string, unknown>) {
  await logAudit({ orgId, action, entity: "meta", entityId, after: after as never });
}

/* ------------------------------ media upload ------------------------------ */

async function ensureImageHash(orgId: string, conn: string, act: string, asset: { id: string; url: string; metaImageHash?: string | null }) {
  if (asset.metaImageHash) return asset.metaImageHash;
  const res = await fetch(asset.url);
  if (!res.ok) throw new MetaFriendlyError("We could not read your image file from storage.", `HTTP ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer()).toString("base64");
  const out = await metaPost<{ images?: Record<string, { hash: string }> }>(conn, `/${act}/adimages`, { bytes });
  const hash = Object.values(out.images ?? {})[0]?.hash;
  if (!hash) throw new MetaFriendlyError("Meta did not accept the image. Try a JPG or PNG under 30MB.");
  await db.creativeAsset.updateMany({ where: { id: asset.id, orgId }, data: { metaImageHash: hash } });
  await audit(orgId, "meta.image.uploaded", hash, { assetId: asset.id });
  return hash;
}

async function ensureVideoId(orgId: string, conn: string, act: string, asset: { id: string; url: string; metaVideoId?: string | null }) {
  if (asset.metaVideoId) return asset.metaVideoId;
  if (!/^https:\/\//.test(asset.url))
    throw new MetaFriendlyError("Meta needs a public link to your video. Configure cloud storage (S3) so videos can be shared with Meta.");
  const out = await metaPost<{ id?: string }>(conn, `/${act}/advideos`, { file_url: asset.url });
  if (!out.id) throw new MetaFriendlyError("Meta did not accept the video.");
  await db.creativeAsset.updateMany({ where: { id: asset.id, orgId }, data: { metaVideoId: out.id } });
  await audit(orgId, "meta.video.uploaded", out.id, { assetId: asset.id });
  return out.id;
}

/** Video ads need a thumbnail; Meta generates them shortly after upload. */
async function videoThumb(conn: string, videoId: string): Promise<string | undefined> {
  for (let i = 0; i < 6; i++) {
    const r = await metaGet<{ picture?: string }>(conn, `/${videoId}`, { fields: "picture" }).catch((): { picture?: string } => ({}));
    if (r.picture) return r.picture;
    await new Promise((res) => setTimeout(res, 5000));
  }
  return undefined;
}

async function resolveRegionKeys(conn: string, regions: string[] | undefined): Promise<string[]> {
  const keys: string[] = [];
  for (const q of regions ?? []) {
    const r = await metaGet<{ data?: { key: string; name: string; country_code: string }[] }>(conn, "/search", {
      type: "adgeolocation",
      location_types: '["region"]',
      country_code: "IN",
      q,
      limit: 5,
    });
    const hit = r.data?.find((d) => d.name.toLowerCase() === q.toLowerCase() && d.country_code === "IN") ?? r.data?.[0];
    if (!hit) throw new MetaFriendlyError(`Meta does not recognise the region "${q}". Check the spelling.`);
    keys.push(hit.key);
  }
  return keys;
}

/* --------------------------------- publish -------------------------------- */

export interface PublishMetaArgs {
  orgId: string;
  draftId: string;
  name: string;
  spec: MetaCampaignSpec;
  utm: UtmTemplateSpec;
  startPaused: boolean;
  connectionId: string;
  adAccountExternalId: string;
  creatives: {
    spec: CreativeSpec;
    asset: { id: string; kind: "IMAGE" | "VIDEO"; url: string; metaImageHash?: string | null; metaVideoId?: string | null };
  }[];
  productSetExternalId?: string;
  catalogExternalId?: string;
  resume?: PublishResult["created"];
  /** Called after each object is created so the caller can persist ids immediately. */
  onProgress?: (created: PublishResult["created"]) => Promise<void>;
}

/** Creates campaign -> ad set -> media -> creatives -> ads, recording each id so partial failures can resume or clean up. */
export async function publishMeta(args: PublishMetaArgs): Promise<PublishResult> {
  const { orgId, connectionId: conn, spec } = args;
  const act = actId(args.adAccountExternalId);
  const creativeIds: string[] = [...(args.resume?.other?.creativeIds ?? [])];
  const created: PublishResult["created"] = {
    campaignId: args.resume?.campaignId,
    adSetIds: [...(args.resume?.adSetIds ?? [])],
    adIds: [...(args.resume?.adIds ?? [])],
    other: { creativeIds },
  };
  try {
    if (!args.startPaused) await audit(orgId, "meta.publish.live_requested", args.draftId, { name: args.name });
    const account = await db.adAccount.findFirst({
      where: { orgId, platform: "META", externalId: { in: [args.adAccountExternalId, act, act.slice(4)] } },
    });
    const pageId = spec.pageId ?? account?.pageId ?? undefined;
    const pixelId = spec.pixelId ?? account?.pixelId ?? undefined;
    const catalog = spec.kind === "CATALOG_SALES";
    if (!pageId) throw new MetaFriendlyError("Pick a Facebook Page for your ads in Settings before launching.");
    if (!pixelId && !catalog) throw new MetaFriendlyError("No Meta pixel is linked to this ad account, so purchases cannot be tracked.");
    if (catalog && !args.productSetExternalId) throw new MetaFriendlyError("Push your product set to Meta first, then launch a catalog campaign.");

    if (!created.campaignId && args.resume) {
      // Retry: adopt a campaign with this exact name whose id we never recorded (lost response).
      const found = await metaGet<{ data?: { id: string }[] }>(conn, `/${act}/campaigns`, {
        fields: "id", limit: "2", filtering: JSON.stringify([{ field: "name", operator: "EQUAL", value: args.name }]),
      }).catch(() => ({ data: [] as { id: string }[] }));
      if (found.data?.length === 1) created.campaignId = found.data[0].id;
    }
    if (!created.campaignId) {
      const r = await metaPost<{ id: string }>(conn, `/${act}/campaigns`, buildCampaignPayload({ name: args.name, spec, startPaused: args.startPaused }));
      created.campaignId = r.id;
      await audit(orgId, "meta.campaign.created", r.id, { name: args.name, paused: args.startPaused, budget: spec.budget });
      await args.onProgress?.(created);
    }
    if (!created.adSetIds.length) {
      const regionKeys = await resolveRegionKeys(conn, spec.audience.regions);
      const r = await metaPost<{ id: string }>(
        conn,
        `/${act}/adsets`,
        buildAdSetPayload({
          name: `${args.name} - Ad set`,
          campaignId: created.campaignId,
          spec,
          startPaused: args.startPaused,
          pixelId,
          productSetExternalId: args.productSetExternalId,
          regionKeys,
        }),
      );
      created.adSetIds.push(r.id);
      await audit(orgId, "meta.adset.created", r.id, { campaignId: created.campaignId });
      await args.onProgress?.(created);
    }
    const adSetId = created.adSetIds[0];
    const urlTags =
      [metaUrlTags(resolveUtm(args.utm, { platform: "meta", campaignName: args.name })), spec.advanced?.urlTags?.replace(/^[?&]+/, "")]
        .filter(Boolean)
        .join("&") || undefined;

    // Dynamic creative: ONE creative with all images/texts, ONE ad (image ads only, not catalog).
    if (spec.advanced?.dynamicCreative && !catalog && args.creatives.length && args.creatives.every((c) => c.asset.kind === "IMAGE")) {
      if (!created.adIds[0]) {
        let creativeId = creativeIds[0];
        if (!creativeId) {
          const hashes: string[] = [];
          for (const c of args.creatives) hashes.push(await ensureImageHash(orgId, conn, act, c.asset));
          const r = await metaPost<{ id: string }>(
            conn,
            `/${act}/adcreatives`,
            buildDynamicCreativePayload({
              name: `${args.name} - Dynamic creative`,
              pageId,
              instagramUserId: spec.instagramActorId,
              creatives: args.creatives.map((c) => c.spec),
              imageHashes: hashes,
              urlTags,
            }),
          );
          creativeId = r.id;
          creativeIds[0] = r.id;
          await audit(orgId, "meta.creative.created", r.id, { dynamic: true, assets: args.creatives.length });
        }
        const ad = await metaPost<{ id: string }>(conn, `/${act}/ads`, buildAdPayload({ name: `${args.name} - Dynamic ad`, adSetId, creativeId, startPaused: args.startPaused }));
        created.adIds[0] = ad.id;
        await audit(orgId, "meta.ad.created", ad.id, { adSetId, dynamic: true });
        await args.onProgress?.(created);
      }
      return { platform: "META", ok: true, created };
    }

    for (let i = 0; i < args.creatives.length; i++) {
      if (created.adIds[i]) continue; // resume: ad already exists
      const { spec: cs, asset } = args.creatives[i];
      const label = cs.name ?? `Ad ${i + 1}`;
      let creativeId = creativeIds[i];
      if (!creativeId) {
        const isVideo = asset.kind === "VIDEO";
        const imageHash = isVideo ? undefined : await ensureImageHash(orgId, conn, act, asset);
        const videoId = isVideo ? await ensureVideoId(orgId, conn, act, asset) : undefined;
        const thumbnailUrl = videoId ? await videoThumb(conn, videoId) : undefined;
        if (videoId && !thumbnailUrl) throw new MetaFriendlyError("Meta is still processing your video. Retry in a minute or two.");
        const r = await metaPost<{ id: string }>(
          conn,
          `/${act}/adcreatives`,
          buildCreativePayload({
            name: label,
            pageId,
            instagramUserId: spec.instagramActorId,
            creative: cs,
            imageHash,
            videoId,
            thumbnailUrl,
            urlTags,
            productSetExternalId: catalog ? args.productSetExternalId : undefined,
          }),
        );
        creativeId = r.id;
        creativeIds[i] = r.id;
        await audit(orgId, "meta.creative.created", r.id, { assetId: asset.id });
      }
      const ad = await metaPost<{ id: string }>(conn, `/${act}/ads`, buildAdPayload({ name: label, adSetId, creativeId, startPaused: args.startPaused }));
      created.adIds[i] = ad.id;
      await audit(orgId, "meta.ad.created", ad.id, { adSetId });
      await args.onProgress?.(created);
    }
    return { platform: "META", ok: true, created };
  } catch (e) {
    const f = friendlyMetaError(e);
    return { platform: "META", ok: false, created, error: f.details ? `${f.message} [details: ${f.details}]` : f.message };
  }
}

/* ------------------------------ live changes ------------------------------ */

interface MetaEntity {
  status?: string;
  daily_budget?: string;
  lifetime_budget?: string;
  bid_amount?: string;
  bid_constraints?: { roas_average_floor?: number };
}
const FIELDS = "name,status,daily_budget,lifetime_budget,bid_amount,bid_constraints";

/** Reads current values first (returned as `before`), then applies the change. Throws MetaFriendlyError. */
export async function applyMetaChange(
  connectionId: string,
  level: "CAMPAIGN" | "ADSET" | "AD",
  externalId: string,
  change: EntityChange,
  /** Pre-flight check on the live values (Meta minor units); throw to abort before any write. */
  guard?: (before: Record<string, unknown>) => void,
): Promise<{ before: Record<string, unknown>; after: Record<string, unknown> }> {
  try {
    const cur = await metaGet<MetaEntity>(connectionId, `/${externalId}`, { fields: FIELDS });
    const before: Record<string, unknown> = {
      status: cur.status,
      daily_budget: cur.daily_budget,
      lifetime_budget: cur.lifetime_budget,
      bid_amount: cur.bid_amount,
      bid_constraints: cur.bid_constraints,
    };
    guard?.(before);
    const body: Record<string, string> = {};
    if (change.dailyBudget !== undefined || change.lifetimeBudget !== undefined) {
      if (!cur.daily_budget && !cur.lifetime_budget)
        throw new MetaFriendlyError(
          level === "ADSET"
            ? "This ad set's budget is managed at the campaign level. Change the campaign budget instead."
            : "This campaign's budget is set on its ad sets. Change the budget on the ad set instead.",
        );
      if (change.dailyBudget !== undefined) {
        if (!cur.daily_budget) throw new MetaFriendlyError("This uses a lifetime budget. Set a lifetime amount instead of a daily one.");
        body.daily_budget = String(toMetaMinor(change.dailyBudget));
      }
      if (change.lifetimeBudget !== undefined) {
        if (!cur.lifetime_budget) throw new MetaFriendlyError("This uses a daily budget. Set a daily amount instead.");
        body.lifetime_budget = String(toMetaMinor(change.lifetimeBudget));
      }
    }
    if (change.bidAmount !== undefined) {
      if (level !== "ADSET") throw new MetaFriendlyError("Bid caps are set on the ad set, not the campaign.");
      body.bid_amount = String(toMetaMinor(change.bidAmount));
    }
    if (change.targetRoas !== undefined) {
      if (level !== "ADSET") throw new MetaFriendlyError("Target ROAS is set on the ad set, not the campaign.");
      body.bid_constraints = JSON.stringify({ roas_average_floor: Math.round(change.targetRoas * 10000) });
    }
    if (change.status) body.status = change.status;
    if (!Object.keys(body).length) return { before, after: before };
    await metaPost(connectionId, `/${externalId}`, body);
    return { before, after: { ...before, ...body } };
  } catch (e) {
    throw friendlyMetaError(e);
  }
}

/** Copies via the /copies edge. Copies land PAUSED unless opts.paused === false. */
export async function duplicateMetaEntity(
  connectionId: string,
  level: "CAMPAIGN" | "ADSET",
  externalId: string,
  opts: { newName?: string; paused?: boolean } = {},
): Promise<{ newId: string }> {
  try {
    const r = await metaPost<{ copied_campaign_id?: string; copied_adset_id?: string; ad_object_ids?: { copied_id?: string }[] }>(
      connectionId,
      `/${externalId}/copies`,
      { deep_copy: true, status_option: opts.paused === false ? "INHERITED_FROM_SOURCE" : "PAUSED" },
    );
    const newId = (level === "CAMPAIGN" ? r.copied_campaign_id : r.copied_adset_id) ?? r.ad_object_ids?.[0]?.copied_id;
    if (!newId) throw new MetaFriendlyError("Meta did not return the copy. Check Ads Manager before retrying.");
    if (opts.newName) await metaPost(connectionId, `/${newId}`, { name: opts.newName });
    return { newId };
  } catch (e) {
    throw friendlyMetaError(e);
  }
}

/** Deletes (status DELETED). Pass children before parents. Continues on errors, then throws a summary. */
export async function deleteMetaObjects(connectionId: string, ids: string[]): Promise<void> {
  const failed: string[] = [];
  for (const id of ids) {
    try {
      await metaPost(connectionId, `/${id}`, { status: "DELETED" });
    } catch (e) {
      failed.push(`${id}: ${friendlyMetaError(e).details ?? "error"}`);
    }
  }
  if (failed.length)
    throw new MetaFriendlyError(`Could not remove ${failed.length} item(s) on Meta. Remove them in Ads Manager.`, failed.join("; "));
}
