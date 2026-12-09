"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { logAudit } from "@/server/audit";
import { fail, guard, NO_PERMISSION, type ActionResult } from "@/server/settings/common";
import { saveCmConfig } from "./settings";
import { campaignManagerConfigSchema } from "@/lib/campaign-manager/config";

const S = campaignManagerConfigSchema.shape;
const sections = {
  logo: z.object({ logoUrl: S.logoUrl }),
  targeting: z.object({ defaultTargeting: S.defaultTargeting }).refine((v) => Object.values(v.defaultTargeting).every((t) => t.ageMin <= t.ageMax), { message: "Minimum age cannot be above maximum age." }),
  attribution: z.object({ attributionWindow: S.attributionWindow }),
  rotation: z.object({ textRotation: S.textRotation }),
  filters: z.object({ defaultFilters: S.defaultFilters }),
  audiences: z.object({ excludedAudienceIds: S.excludedAudienceIds }),
  orders: z.object({ excludedSalesChannels: S.excludedSalesChannels }),
};
export type CmSection = keyof typeof sections;

/** One audited, validated save per section. ADMIN only. */
export async function saveCmSectionAction(section: CmSection, input: unknown): Promise<ActionResult> {
  const ctx = await guard("ADMIN");
  if (!ctx) return fail(NO_PERMISSION);
  const schema = sections[section];
  if (!schema) return fail("Unknown setting.");
  const p = schema.safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Check the values.");
  const data = p.data as Record<string, unknown>;
  if ("excludedAudienceIds" in data) {
    const ids = data.excludedAudienceIds as string[];
    const n = await db.audienceDef.count({ where: { orgId: ctx.orgId, id: { in: ids } } });
    if (n !== ids.length) return fail("One of those audiences no longer exists. Refresh and try again.");
  }
  const { before, after } = await saveCmConfig(ctx.orgId, data);
  const pick = (c: object) => Object.fromEntries(Object.keys(data).map((k) => [k, (c as Record<string, unknown>)[k]])) as Record<string, never>;
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: `campaign_manager.config.${section}`, entity: "OrgSettings", before: pick(before), after: pick(after) });
  revalidatePath("/campaign-manager/config");
  return { ok: true, message: section === "orders" ? "Saved. Revenue and order reports will leave these channels out once reports use this setting." : "Saved." };
}
