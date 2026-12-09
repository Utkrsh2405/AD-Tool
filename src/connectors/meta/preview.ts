import type { CreativeSpec } from "@/lib/campaigns/types";
import { metaGet } from "./client";
import { buildObjectStorySpec } from "./payloads";
import { friendlyMetaError } from "./write";

const DEFAULT_FORMATS = ["MOBILE_FEED_STANDARD", "INSTAGRAM_STANDARD", "INSTAGRAM_STORY", "INSTAGRAM_REELS"];

/** Extracts only the iframe src and accepts only https facebook hosts; we rebuild the iframe ourselves. */
export function safePreviewSrc(body: string): string | null {
  const m = body.match(/src="([^"]+)"/);
  if (!m) return null;
  try {
    const u = new URL(m[1].replace(/&amp;/g, "&"));
    if (u.protocol !== "https:" || !/(^|\.)facebook\.com$/.test(u.hostname)) return null;
    return u.toString();
  } catch {
    return null;
  }
}

export async function getMetaPreviews(args: {
  connectionId: string;
  adAccountExternalId: string;
  pageId: string;
  creative: CreativeSpec & { imageHash?: string; videoId?: string; thumbnailUrl?: string };
  formats?: string[];
}): Promise<{ format: string; html: string }[]> {
  const act = args.adAccountExternalId.startsWith("act_") ? args.adAccountExternalId : `act_${args.adAccountExternalId}`;
  const creative = JSON.stringify({
    object_story_spec: buildObjectStorySpec({
      name: "preview",
      pageId: args.pageId,
      creative: args.creative,
      imageHash: args.creative.imageHash,
      videoId: args.creative.videoId,
      thumbnailUrl: args.creative.thumbnailUrl,
    }),
  });
  const formats = args.formats ?? DEFAULT_FORMATS;
  const out: { format: string; html: string }[] = [];
  for (const format of formats) {
    try {
      const r = await metaGet<{ data?: { body: string }[] }>(args.connectionId, `/${act}/generatepreviews`, { ad_format: format, creative });
      const src = safePreviewSrc(r.data?.[0]?.body ?? "");
      if (src)
        out.push({
          format,
          html: `<iframe src="${src.replace(/"/g, "&quot;")}" width="340" height="600" scrolling="no" style="border:0" sandbox="allow-scripts allow-same-origin" loading="lazy"></iframe>`,
        });
    } catch (e) {
      if (format === formats[0]) throw friendlyMetaError(e);
    }
  }
  return out;
}
