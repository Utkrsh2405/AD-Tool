"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/server/db";
import { logAudit } from "@/server/audit";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { DEMO_NOTE, isDemoConnection } from "@/server/demo/guard";
import { adEditSchema, adIdSchema, adStatusSchema, bulkIdsSchema, bulkOpSchema, withUtm, type BulkOp } from "./ads-model";

/**
 * Ad-level writes. The shared guarded path (src/server/campaigns/manage.ts changeEntity) only supports
 * campaigns and ad sets, so single-ad edits are applied ONLY for demo connections (simulated, audited,
 * no ad platform called). Real ad accounts are refused with a plain explanation.
 */
const DENIED = "You need marketer access to change ads.";
const REAL = "Changing single ads on a live ad account is not connected yet. To stop spend now, pause the ad set or campaign in Campaign Manager.";
export interface AdWriteResult { ok: boolean; error?: string; note?: string }

async function loadAd(orgId: string, id: string) {
  const ad = await db.ad.findFirst({
    where: { id, adSet: { campaign: { adAccount: { orgId } } } },
    include: { creative: { include: { _count: { select: { ads: true } } } }, adSet: { include: { campaign: { include: { adAccount: { include: { connection: { select: { config: true } } } } } } } } },
  });
  if (!ad) return null;
  const c = ad.adSet.campaign;
  return { ad, platform: c.platform, demo: isDemoConnection(c.adAccount.connection) };
}

const clean = (s: string | undefined, max: number) => (s === undefined ? undefined : s.trim().slice(0, max));
const validUrl = (s: string) => { try { const u = new URL(s); return u.protocol === "http:" || u.protocol === "https:"; } catch { return false; } };

export interface AdEdit { name?: string; primaryText?: string; headline?: string; cta?: string; landingUrl?: string }

async function applyEdit(ctx: { orgId: string; userId: string }, adId: string, edit: AdEdit, action: string): Promise<AdWriteResult> {
  const l = await loadAd(ctx.orgId, adId);
  if (!l) return { ok: false, error: "We could not find that ad. Refresh the page and try again." };
  if (!l.demo) return { ok: false, error: REAL };
  const name = clean(edit.name, 200);
  if (name !== undefined && !name) return { ok: false, error: "Give the ad a name." };
  const url = clean(edit.landingUrl, 2000);
  if (url && !validUrl(url)) return { ok: false, error: "Enter a full web link starting with https://" };
  const before = { name: l.ad.name, primaryText: l.ad.creative?.primaryText, headline: l.ad.creative?.headline, cta: l.ad.creative?.cta, landingUrl: l.ad.creative?.landingUrl };
  const cr = { primaryText: clean(edit.primaryText, 2000), headline: clean(edit.headline, 200), cta: clean(edit.cta, 60), landingUrl: url };
  const touchesCreative = Object.values(cr).some((v) => v !== undefined);
  if (name !== undefined) await db.ad.update({ where: { id: adId }, data: { name } });
  let shared = 0;
  if (touchesCreative && l.ad.creativeId) {
    await db.adCreative.update({ where: { id: l.ad.creativeId }, data: Object.fromEntries(Object.entries(cr).filter(([, v]) => v !== undefined)) });
    shared = Math.max(0, (l.ad.creative?._count.ads ?? 1) - 1);
  } else if (touchesCreative) return { ok: false, error: "This ad has no creative saved to edit." };
  await logAudit({
    orgId: ctx.orgId, userId: ctx.userId, action: `${l.platform.toLowerCase()}.ad.${action}`, entity: "AD", entityId: l.ad.externalId,
    before, after: { change: { ...edit }, simulated: true, note: DEMO_NOTE },
  });
  return { ok: true, note: shared ? `Also used by ${shared} other ad${shared === 1 ? "" : "s"}.` : undefined };
}

const BAD = "That request was not valid. Refresh the page and try again.";

export async function updateAdAction(adIdIn: string, editIn: AdEdit): Promise<AdWriteResult> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: DENIED };
  const pa = adIdSchema.safeParse(adIdIn), pe = adEditSchema.safeParse(editIn);
  if (!pa.success || !pe.success) return { ok: false, error: BAD };
  const adId = pa.data, edit: AdEdit = pe.data;
  const r = await applyEdit(ctx, adId, edit, "update");
  if (r.ok) revalidatePath("/creative-manager/ads");
  return r;
}

export async function setAdStatusAction(adIdIn: string, statusIn: "ACTIVE" | "PAUSED"): Promise<AdWriteResult> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: DENIED };
  const pa = adIdSchema.safeParse(adIdIn), ps = adStatusSchema.safeParse(statusIn);
  if (!pa.success || !ps.success) return { ok: false, error: "Ads can only be switched to active or paused." };
  const adId = pa.data, status = ps.data;
  const l = await loadAd(ctx.orgId, adId);
  if (!l) return { ok: false, error: "We could not find that ad. Refresh the page and try again." };
  if (!l.demo) return { ok: false, error: REAL };
  if (l.ad.status !== "ACTIVE" && l.ad.status !== "PAUSED") return { ok: false, error: "Only active or paused ads can be switched." };
  await db.ad.update({ where: { id: adId }, data: { status } });
  await logAudit({
    orgId: ctx.orgId, userId: ctx.userId, action: `${l.platform.toLowerCase()}.ad.update`, entity: "AD", entityId: l.ad.externalId,
    before: { status: l.ad.status }, after: { change: { status }, simulated: true, note: DEMO_NOTE },
  });
  revalidatePath("/creative-manager/ads");
  return { ok: true, note: DEMO_NOTE };
}

export async function bulkEditAdsAction(idsIn: string[], opIn: BulkOp): Promise<{ results: { id: string; ok: boolean; error?: string }[] }> {
  const ctx = await requireOrgContext();
  const pi = bulkIdsSchema.safeParse(idsIn), po = bulkOpSchema.safeParse(opIn);
  if (!pi.success || !po.success) return { results: [{ id: "", ok: false, error: BAD }] };
  const ids = pi.data, op: BulkOp = po.data;
  if (!hasRole(ctx.role, "MARKETER")) return { results: ids.map((id) => ({ id, ok: false, error: DENIED })) };
  const results: { id: string; ok: boolean; error?: string }[] = [];
  for (const id of ids.slice(0, 50)) {
    let r: AdWriteResult;
    if (op.type === "status") r = await setAdStatusInner(ctx, id, op.status);
    else {
      const l = await loadAd(ctx.orgId, id);
      if (!l) { results.push({ id, ok: false, error: "Ad not found." }); continue; }
      if (op.type === "prefix") {
        const p = op.prefix.trim();
        r = !p || l.ad.name.startsWith(p) ? { ok: true } : await applyEdit(ctx, id, { name: `${p} ${l.ad.name}`.slice(0, 200) }, "update");
      } else {
        const next = withUtm(l.ad.creative?.landingUrl ?? null, op);
        r = next ? await applyEdit(ctx, id, { landingUrl: next }, "update") : { ok: false, error: "No valid landing link to tag." };
      }
    }
    results.push({ id, ok: r.ok, error: r.error });
  }
  revalidatePath("/creative-manager/ads");
  return { results };
}

async function setAdStatusInner(ctx: { orgId: string; userId: string }, id: string, status: "ACTIVE" | "PAUSED"): Promise<AdWriteResult> {
  const l = await loadAd(ctx.orgId, id);
  if (!l) return { ok: false, error: "Ad not found." };
  if (!l.demo) return { ok: false, error: REAL };
  if (l.ad.status === status) return { ok: true };
  if (l.ad.status !== "ACTIVE" && l.ad.status !== "PAUSED") return { ok: false, error: "Only active or paused ads can be switched." };
  await db.ad.update({ where: { id }, data: { status } });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: `${l.platform.toLowerCase()}.ad.update`, entity: "AD", entityId: l.ad.externalId, before: { status: l.ad.status }, after: { change: { status }, simulated: true, note: DEMO_NOTE } });
  return { ok: true };
}
