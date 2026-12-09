import type { Prisma } from "@prisma/client";
import { db } from "../db";
import type { CampaignDraftSpec, PublishResult } from "@/lib/campaigns/types";

/** Removes anything that looks like a credential, then truncates. */
export function sanitise(msg: string): string {
  return msg
    .replace(/(access_token|refresh_token|client_secret|developer[-_]token|authorization)["'=:\s]+[^\s"'&,}]+/gi, "$1=[redacted]")
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/g, "Bearer [redacted]")
    .replace(/\b(EA[A-Za-z0-9]{40,}|ya29\.[A-Za-z0-9._\-]+)/g, "[redacted]")
    .slice(0, 400);
}

export const DETAILS_SEP = "\n\nDetails: ";

/** Friendly sentence plus a sanitised "Details:" tail the UI can fold away. */
export function friendlyError(e: unknown, platform: "META" | "GOOGLE"): string {
  const name = platform === "META" ? "Meta" : "Google";
  const raw = e instanceof Error ? e.message : String(e);
  const kind = e instanceof Error ? e.name : "";
  let friendly = `We could not finish creating this on ${name}.`;
  if (kind === "AuthError" || /token|permission|reauth|unauthori[sz]ed|OAuth/i.test(raw)) {
    friendly = `${name} is not letting us in. Reconnect ${name} in Settings and try again.`;
  } else if (kind === "RateLimitError" || /rate limit|too many/i.test(raw)) {
    friendly = `${name} asked us to slow down. Wait a few minutes and retry.`;
  } else if (/budget/i.test(raw)) {
    friendly = `${name} did not accept the budget. Check the amount and try again.`;
  }
  return `${friendly}${DETAILS_SEP}${sanitise(raw)}`;
}

/** Stored value in CampaignDraft.results. */
export function readResults(v: Prisma.JsonValue | null): PublishResult[] {
  return Array.isArray(v) ? (v as unknown as PublishResult[]) : [];
}

export function emptyCreated(): PublishResult["created"] {
  return { adSetIds: [], adIds: [] };
}

/** Google returns resource names ("customers/1/campaigns/2"); our tables use the numeric id. */
export function lastId(s: string): string {
  const seg = s.split("/").pop() ?? s;
  return seg.includes("~") ? (seg.split("~").pop() ?? seg) : seg;
}

/** Upserts what we just created so /campaigns shows it before the next sync. Best effort. */
export async function upsertLocalRows(args: {
  platform: "META" | "GOOGLE";
  adAccountId: string;
  spec: CampaignDraftSpec;
  created: PublishResult["created"];
  paused: boolean;
}): Promise<void> {
  const { platform, spec, created } = args;
  if (!created.campaignId) return;
  const status = args.paused ? "PAUSED" : "ACTIVE";
  const m = spec.meta;
  const g = spec.google;
  const isMeta = platform === "META";
  const budget = isMeta ? m?.budget.amount : g?.budgetDaily;
  const camp = await db.campaign.upsert({
    where: { adAccountId_externalId: { adAccountId: args.adAccountId, externalId: lastId(created.campaignId) } },
    create: {
      adAccountId: args.adAccountId,
      platform,
      externalId: lastId(created.campaignId),
      name: spec.name,
      objective: isMeta ? "OUTCOME_SALES" : g?.kind,
      channelType: isMeta ? undefined : g?.kind === "PMAX" ? "PERFORMANCE_MAX" : g?.kind,
      status,
      budgetType: isMeta ? m?.budget.type : "DAILY",
      budget,
      budgetLevel: isMeta ? (m?.budget.level === "CBO" ? "CAMPAIGN" : "ADSET") : "CAMPAIGN",
      bidStrategy: isMeta ? m?.bidStrategy : g?.bidding,
      targetRoas: isMeta ? m?.targetRoas : g?.targetRoas,
    },
    update: { name: spec.name, status },
  });
  const isAbo = isMeta && m?.budget.level === "ABO";
  for (const [i, raw] of created.adSetIds.entries()) {
    const externalId = !isMeta && g?.kind === "PMAX" ? `ag:${lastId(raw)}` : lastId(raw);
    const adSet = await db.adSet.upsert({
      where: { campaignId_externalId: { campaignId: camp.id, externalId } },
      create: {
        campaignId: camp.id,
        externalId,
        name: `${spec.name} ${created.adSetIds.length > 1 ? `#${i + 1}` : ""}`.trim(),
        status,
        budget: isAbo ? m?.budget.amount : undefined,
      },
      update: { status },
    });
    // Ad -> ad set mapping is only known when there is a single ad set; otherwise the next sync fills it in.
    if (created.adSetIds.length === 1 && isMeta) {
      for (const ad of created.adIds) {
        await db.ad.upsert({
          where: { adSetId_externalId: { adSetId: adSet.id, externalId: lastId(ad) } },
          create: { adSetId: adSet.id, externalId: lastId(ad), name: spec.name, status },
          update: { status },
        });
      }
    }
  }
}
