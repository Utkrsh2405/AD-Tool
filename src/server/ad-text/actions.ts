"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { logAudit } from "@/server/audit";
import { generateStructured } from "@/server/ai/client";
import { dbSafe } from "@/server/agent/phrase";
import { TEST_DAYS_MAX, TEST_DAYS_MIN, filterSuggestions, normalise, validateSet, LIMITS, type RotationDef, type Variant } from "@/lib/ad-text/core";
import { deleteRotation, listCampaigns, saveRotation } from "./store";

const variant = z.object({ headline: z.string().max(300), body: z.string().max(2500) });
const rotation = z.object({
  platform: z.enum(["META", "GOOGLE"]),
  campaignExtId: z.string().min(1).max(100),
  variants: z.array(variant).max(10),
  strategy: z.enum(["EVEN", "WEIGHTED", "TEST_THEN_PICK"]),
  frequency: z.enum(["DAILY", "WEEKLY", "FORTNIGHTLY"]),
  testDays: z.number().int().min(TEST_DAYS_MIN).max(TEST_DAYS_MAX),
  weights: z.array(z.number().min(0).max(1000)).max(6),
});
const PATH = "/campaign-manager/ad-text";

export async function saveRotationAction(raw: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: "You need Marketer access to save ad text." };
  const p = rotation.safeParse(raw);
  if (!p.success) return { ok: false, error: "Check the settings and try again." };
  const campaigns = await listCampaigns(ctx.orgId);
  const camp = campaigns.find((c) => c.platform === p.data.platform && c.externalId === p.data.campaignExtId);
  if (!camp) return { ok: false, error: "That campaign was not found in your account." };
  const variants = p.data.variants.map((v) => ({ headline: normalise(v.headline), body: normalise(v.body) }));
  const check = validateSet(p.data.platform, variants);
  if (!check.ok) return { ok: false, error: check.errors[0] };
  if (p.data.strategy === "WEIGHTED" && p.data.weights.length !== variants.length) return { ok: false, error: "Give each version a weight." };
  const def: RotationDef = { ...p.data, variants, campaignName: camp.name, weights: p.data.strategy === "WEIGHTED" ? p.data.weights : [] };
  const r = await saveRotation(ctx.orgId, ctx.userId, def);
  if (!r.ok) return r;
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "adtext.rotation.saved", entity: "AdTextRotation", entityId: r.rotation.id, after: { versions: variants.length, strategy: def.strategy } });
  revalidatePath(PATH);
  return { ok: true };
}

export async function deleteRotationAction(id: string): Promise<{ ok: boolean; error?: string }> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: "You need Marketer access." };
  const ok = await deleteRotation(ctx.orgId, String(id).slice(0, 200));
  if (ok) { await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "adtext.rotation.deleted", entity: "AdTextRotation", entityId: id }); revalidatePath(PATH); }
  return ok ? { ok } : { ok, error: "That rotation was already removed." };
}

const aiOut = z.object({ variants: z.array(variant).min(1).max(10) });

export async function suggestAdTextAction(raw: unknown): Promise<{ ok: true; variants: Variant[]; isSample: boolean; note?: string } | { ok: false; error: string }> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: "You need Marketer access." };
  const p = z.object({ platform: z.enum(["META", "GOOGLE"]), campaignName: z.string().max(200), count: z.number().int().min(2).max(6).default(3) }).safeParse(raw);
  if (!p.success) return { ok: false, error: "Pick a campaign first." };
  const { platform, count } = p.data;
  const name = dbSafe(p.data.campaignName).slice(0, 80) || "your products";
  const L = LIMITS[platform];
  const sample = (): { variants: Variant[] } => ({
    variants: [
      { headline: "Shop the new range", body: `Fresh picks from ${name}. Free delivery on prepaid orders.` },
      { headline: "Loved by customers", body: "See why shoppers keep coming back. Order today and get it fast." },
      { headline: "Limited time offer", body: "Grab your favourites before they sell out." },
      { headline: "New arrivals are here", body: "Discover styles made for you. Easy returns on every order." },
      { headline: "Your style, your price", body: "Great quality at prices that make sense. Shop now." },
      { headline: "Order today", body: "Quality you can trust, delivered across India." },
    ].slice(0, count),
  });
  const r = await generateStructured({
    orgId: ctx.orgId, feature: "adtext.suggest",
    system: `You write short ad copy for Indian online shops. Return JSON {"variants":[{"headline":string,"body":string}]}. Headline at most ${L.headline} characters. Body at most ${L.body} characters. Plain English, no emojis, no invented discounts or prices, no all caps.${platform === "GOOGLE" ? " No exclamation marks." : ""}`,
    user: JSON.stringify({ platform, campaign: name, count }),
    schema: aiOut, maxTokens: 700, sampleFactory: sample,
  });
  const data = r.ok ? r.data : r.sample;
  const clean = filterSuggestions(platform, data.variants, count);
  if (!clean.length) return { ok: false, error: "The suggestions did not fit the length limits. Try again or write your own." };
  return { ok: true, variants: clean, isSample: r.ok ? r.isSample : true, note: r.ok ? r.note : r.message };
}
