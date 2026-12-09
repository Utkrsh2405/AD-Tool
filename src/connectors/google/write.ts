import { appOriginNoRequest } from "@/server/url";
/**
 * Google Ads writer: publishes a campaign draft (PMax / Shopping / Search) in ONE atomic
 * GoogleAdsService.Mutate request (all-or-nothing, so a failure creates nothing).
 * Everything is PAUSED when startPaused. Budgets are sent in micros (see toMicros).
 */
import type { GoogleCampaignSpec, PublishResult, UtmTemplateSpec } from "@/lib/campaigns/types";
import { resolveUtm } from "@/lib/campaigns/utm";
import { db } from "@/server/db";
import { env } from "@/server/env";
import { getSignedReadUrl } from "@/server/storage";
import { digits, googleAdsMutateBatch, pick, str } from "./client";
import {
  buildPmaxMutateOperations, buildSearchMutateOperations, buildShoppingMutateOperations,
  imageFieldType, type BuildResult, type ImageInput,
} from "./write-builders";
import { friendlyGoogleError, UnsupportedError } from "./write-errors";

export { applyGoogleChange, duplicateGoogleCampaign, removeGoogleObjects } from "./write-manage";
export { UnsupportedError } from "./write-errors";
export { buildPmaxMutateOperations, buildSearchMutateOperations, buildShoppingMutateOperations } from "./write-builders";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // Google Ads image asset limit
type AssetIn = { id: string; kind: "IMAGE" | "VIDEO"; url: string; width?: number; height?: number; googleAssetResource?: string | null };

export interface PublishGoogleArgs {
  orgId: string; draftId: string; name: string; spec: GoogleCampaignSpec; utm: UtmTemplateSpec; startPaused: boolean;
  connectionId: string; customerId: string; loginCustomerId?: string; assets: AssetIn[]; resume?: PublishResult["created"];
}

async function fetchBase64(url: string): Promise<string> {
  let target = url;
  const marker = "/api/assets/";
  const at = url.indexOf(marker);
  if (at >= 0) target = await getSignedReadUrl(decodeURIComponent(url.slice(at + marker.length).split("?")[0]));
  if (target.startsWith("/")) target = `${await appOriginNoRequest()}${target}`;
  const res = await fetch(target);
  if (!res.ok) throw new UnsupportedError("We could not read one of your images from storage.");
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_IMAGE_BYTES) throw new UnsupportedError("An image is larger than 5 MB, which Google Ads does not accept. Use a smaller file.");
  return buf.toString("base64");
}

async function toImageInput(a: AssetIn): Promise<ImageInput> {
  const base = { id: a.id, name: `adpilot-${a.id}`, width: a.width, height: a.height, googleAssetResource: a.googleAssetResource };
  return a.googleAssetResource ? base : { ...base, dataBase64: await fetchBase64(a.url) };
}

const emptyCreated = (): PublishResult["created"] => ({ adSetIds: [], adIds: [] });

export async function publishGoogle(args: PublishGoogleArgs): Promise<PublishResult> {
  const { spec } = args;
  const cid = digits(args.customerId);
  if (args.resume?.campaignId) return { platform: "GOOGLE", ok: true, created: args.resume }; // atomic: already complete
  try {
    if (!Number.isFinite(spec.budgetDaily) || spec.budgetDaily <= 0) throw new UnsupportedError("Daily budget must be above zero.");
    const u = resolveUtm(args.utm, { platform: "google", campaignName: args.name, date: new Date().toISOString().slice(0, 10) });
    const finalUrlSuffix = [["utm_source", u.source], ["utm_medium", u.medium], ["utm_campaign", u.campaign], ["utm_content", u.content], ["utm_term", u.term]]
      .filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v as string)}`).join("&");
    const common = { customerId: cid, draftId: args.draftId, name: args.name, spec, startPaused: args.startPaused, finalUrlSuffix };

    let built: BuildResult;
    if (spec.kind === "PMAX") {
      const p = spec.pmax;
      if (!p) throw new UnsupportedError("Performance Max details are missing.");
      const byId = new Map(args.assets.map((a) => [a.id, a]));
      const imgs = p.imageAssetIds.map((id) => byId.get(id)).filter((a): a is AssetIn => !!a && a.kind === "IMAGE");
      const kinds = new Set(imgs.map((i) => imageFieldType(i.width, i.height)));
      if (!kinds.has("MARKETING_IMAGE") || !kinds.has("SQUARE_MARKETING_IMAGE")) throw new UnsupportedError("Performance Max needs at least one landscape (1.91:1) and one square (1:1) image.");
      if (kinds.has(null)) throw new UnsupportedError("Performance Max images must be 1.91:1, square (1:1) or portrait (4:5).");
      const logo = p.logoAssetId ? byId.get(p.logoAssetId) : undefined;
      if (logo?.width && logo.height) {
        const r = logo.width / logo.height;
        if (Math.abs(r - 1) > 0.05 && Math.abs(r - 4) > 0.2) throw new UnsupportedError("Your logo must be square (1:1) or wide (4:1). Pick a different logo image in the Creatives step.");
      }
      built = buildPmaxMutateOperations({ ...common, images: await Promise.all(imgs.map(toImageInput)), logo: logo ? await toImageInput(logo) : undefined });
    } else if (spec.kind === "SHOPPING") built = buildShoppingMutateOperations(common);
    else built = buildSearchMutateOperations(common);

    const res = await googleAdsMutateBatch(args.connectionId, cid, built.operations, { loginCustomerId: args.loginCustomerId });
    const rnAt = (i: number | undefined, key: string) => (i === undefined ? undefined : str(pick(res[i] ?? {}, `${key}.resourceName`)));
    const campaignRn = rnAt(built.index.campaign, "campaignResult");
    const budgetRn = rnAt(built.index.budget, "campaignBudgetResult");
    const groupRn = rnAt(built.index.assetGroup, "assetGroupResult") ?? rnAt(built.index.adGroup, "adGroupResult");
    if (!campaignRn) throw new UnsupportedError("Google did not confirm the new campaign. Check Google Ads before retrying.");

    // Remember uploaded images so they are never re-uploaded.
    await Promise.all(built.index.imageAssets.map(async ({ assetId, index }) => {
      const r = rnAt(index, "assetResult");
      if (r) await db.creativeAsset.updateMany({ where: { id: assetId, orgId: args.orgId }, data: { googleAssetResource: r } });
    }));
    const last = (r?: string) => (r ? r.split("/").pop() ?? r : undefined);
    return {
      platform: "GOOGLE", ok: true,
      created: {
        campaignId: last(campaignRn), adSetIds: groupRn ? [last(groupRn) as string] : [], adIds: [],
        other: { campaignResource: [campaignRn], budgetResource: budgetRn ? [budgetRn] : [], ...(groupRn ? { groupResource: [groupRn] } : {}) },
      },
    };
  } catch (e) {
    const f = friendlyGoogleError(e);
    return { platform: "GOOGLE", ok: false, created: emptyCreated(), error: f.details ? `${f.message} | details: ${f.details}` : f.message };
  }
}
