"use server";

import type { AudienceDef, Prisma } from "@prisma/client";
import { z } from "zod";
import * as meta from "@/connectors/meta/studio";
import type { CustomerListRow, MetaAudienceKind, MetaAudienceListItem } from "@/lib/studio/meta-contract";
import { logAudit } from "../audit";
import { db } from "./db";
import { attempt, fail, guard, ok } from "./context";
import { ensureDemoStudio } from "./demo-seed";
import { fakeExternalId, simLookalikeReady, simLookalikeSize } from "./sim";
import { buildSegmentWhere, countUsable, describeSegment, SCHEMA_KEYS } from "./segments";
import type { AudienceRow, AudienceStatus, Res, SegmentFilters } from "./types";

const json = (v: unknown) => v as Prisma.InputJsonValue;
const name100 = z.string().trim().min(2, "Give the audience a name (at least 2 letters).").max(100, "Keep the name under 100 characters.");
const days = z.number().int().min(1, "Choose at least 1 day.").max(180, "Meta keeps people for 180 days at most.");
const MATCH_RATE = 0.58;

function defStatus(d: AudienceDef): AudienceStatus {
  if (d.status === "READY") return d.sizeEstimate != null && d.sizeEstimate < 1000 ? "TOO_SMALL" : "READY";
  if (d.status === "NEEDS_TERMS") return "NEEDS_TERMS";
  if (d.status === "FAILED") return "FAILED";
  if (d.status === "TOO_SMALL") return "TOO_SMALL";
  return "BUILDING";
}
const STATUS_TEXT: Record<AudienceStatus, string> = {
  READY: "Ready to use",
  BUILDING: "Meta is still building this. It can take a few hours.",
  TOO_SMALL: "Too small to show ads. Meta needs at least 1,000 people.",
  NEEDS_TERMS: "Accept Meta's customer list terms in Ads Manager, then retry.",
  FAILED: "Something went wrong creating this.",
};

function defToRow(d: AudienceDef, nameById?: Map<string, string>): AudienceRow {
  const spec = (d.spec ?? {}) as { retentionDays?: number };
  const status = defStatus(d);
  return {
    key: d.id, defId: d.id, externalId: d.externalId ?? "", name: d.name, kind: d.kind as MetaAudienceKind,
    sizeLower: d.sizeEstimate ?? undefined, sizeUpper: d.sizeEstimate ?? undefined, status,
    statusText: d.statusDetail || STATUS_TEXT[status], simulated: d.simulated, updatedAt: d.updatedAt.toISOString(),
    retentionDays: spec.retentionDays, sourceName: d.sourceAudienceId ? nameById?.get(d.sourceAudienceId) : undefined,
  };
}

function itemToStatus(i: MetaAudienceListItem): AudienceStatus {
  if (/terms/i.test(i.statusText)) return "NEEDS_TERMS";
  if (/error|fail/i.test(i.statusText)) return "FAILED";
  if (i.ready) return i.sizeUpper !== undefined && i.sizeUpper < 1000 ? "TOO_SMALL" : "READY";
  return "BUILDING";
}

/** In demo, lookalikes and uploads "finish" a short while after creation so refresh feels real. */
async function settleSimulated(orgId: string, connectionId: string) {
  const pending = await db.audienceDef.findMany({ where: { orgId, connectionId, simulated: true, status: "BUILDING" } });
  for (const d of pending) {
    if (!simLookalikeReady(d.createdAt)) continue;
    const spec = (d.spec ?? {}) as { ratioPct?: number };
    await db.audienceDef.update({ where: { id: d.id }, data: { status: "READY", sizeEstimate: d.sizeEstimate ?? (spec.ratioPct ? simLookalikeSize(spec.ratioPct) : 12_000) } });
  }
}

export async function listAudiences(accountId?: string): Promise<Res<{ rows: AudienceRow[]; warning?: string }>> {
  const g = await guard(accountId, null);
  if (!g.ok) return fail(g.error);
  const { org, acct } = g;
  const where = { orgId: org.orgId, platform: "META" as const, connectionId: acct.connectionId, kind: { not: "SAVED" } };
  if (acct.demo) {
    await ensureDemoStudio(org, acct);
    await settleSimulated(org.orgId, acct.connectionId);
  }
  const defs = await db.audienceDef.findMany({ where, orderBy: { createdAt: "desc" } });
  const nameById = new Map(defs.map((d) => [d.id, d.name]));
  if (acct.demo) return ok({ rows: defs.map((d) => defToRow(d, nameById)) });

  const live = await attempt(() => meta.listAudiences(g.ctx));
  if (!live.ok) return ok({ rows: defs.map((d) => defToRow(d, nameById)), warning: `${live.error} Showing what we have saved in AdPilot.` });
  const byExt = new Map(defs.filter((d) => d.externalId).map((d) => [d.externalId as string, d]));
  const rows: AudienceRow[] = live.data.map((i) => {
    const d = byExt.get(i.externalId);
    const status = itemToStatus(i);
    return {
      key: i.externalId, defId: d?.id, externalId: i.externalId, name: i.name, kind: i.kind, subtype: i.subtype,
      sizeLower: i.sizeLower, sizeUpper: i.sizeUpper, status, statusText: status === "READY" ? STATUS_TEXT.READY : i.statusText || STATUS_TEXT[status],
      simulated: false, updatedAt: i.createdTime ?? d?.updatedAt.toISOString() ?? null, retentionDays: i.retentionDays,
      sourceName: d?.sourceAudienceId ? nameById.get(d.sourceAudienceId) : undefined,
    };
  });
  return ok({ rows });
}

export async function refreshAudience(accountId: string | undefined, externalId: string): Promise<Res<{ row: Pick<AudienceRow, "status" | "statusText" | "sizeLower" | "sizeUpper"> }>> {
  const g = await guard(accountId, null);
  if (!g.ok) return fail(g.error);
  const def = await db.audienceDef.findFirst({ where: { orgId: g.org.orgId, connectionId: g.acct.connectionId, externalId } });
  if (g.acct.demo) {
    if (!def) return fail("We could not find that audience.");
    await settleSimulated(g.org.orgId, g.acct.connectionId);
    const d = await db.audienceDef.findUniqueOrThrow({ where: { id: def.id } });
    const r = defToRow(d);
    return ok({ row: { status: r.status, statusText: r.statusText, sizeLower: r.sizeLower, sizeUpper: r.sizeUpper } });
  }
  const s = await attempt(() => meta.getAudienceStatus(g.ctx, externalId));
  if (!s.ok) return fail(s.error);
  const status = itemToStatus({ externalId, name: "", kind: "OTHER", statusText: s.data.statusText, ready: s.data.ready, sizeUpper: s.data.sizeUpper });
  if (def) await db.audienceDef.update({ where: { id: def.id }, data: { status, sizeEstimate: s.data.sizeUpper ?? def.sizeEstimate } });
  return ok({ row: { status, statusText: status === "READY" ? STATUS_TEXT.READY : s.data.statusText || STATUS_TEXT[status], sizeLower: s.data.sizeLower, sizeUpper: s.data.sizeUpper } });
}

// ---------------------------------------------------------------- customer lists
export interface SegmentPreview { count: number; withEmail: number; withPhone: number; hint: string; sendable: boolean; description: string[] }

export async function previewSegment(accountId: string | undefined, filters: SegmentFilters): Promise<Res<SegmentPreview>> {
  const g = await guard(accountId, "MARKETER");
  if (!g.ok) return fail(g.error);
  const f = z.object({
    repeatBuyers: z.boolean().optional(), minSpentInr: z.number().min(0).max(1e8).optional(), payment: z.enum(["ANY", "COD", "PREPAID"]).optional(),
    states: z.array(z.string().max(60)).max(40).optional(), lastOrderDays: z.number().int().min(1).max(1095).optional(),
  }).safeParse(filters);
  if (!f.success) return fail("Those filters do not look right. Please check them.");
  const where = buildSegmentWhere(g.org.orgId, f.data);
  const [count, withEmail, withPhone] = await Promise.all([
    db.customer.count({ where }),
    db.customer.count({ where: { AND: [where, { emailHash: { not: null } }] } }),
    db.customer.count({ where: { AND: [where, { phoneHash: { not: null } }] } }),
  ]);
  const usable = Math.max(withEmail, withPhone);
  const pct = count ? Math.round((usable / count) * 100) : 0;
  const hint = count === 0
    ? "No customers match. Try fewer filters."
    : pct >= 80 ? "Great: most of these customers have an email or phone, so Meta should match many of them."
    : pct >= 50 ? "Good: about half have contact details. Meta usually matches 4 to 7 in 10 of those."
    : "Many customers have no email or phone saved, so fewer will match on Meta.";
  return ok({
    count, withEmail, withPhone, hint, description: describeSegment(f.data),
    sendable: g.acct.demo,
  });
}

const beginSchema = z.object({
  name: name100,
  description: z.string().max(300).optional(),
  source: z.enum(["CSV", "SEGMENT"]),
  rowsTotal: z.number().int().min(1, "There is nothing to upload yet.").max(2_000_000),
  replace: z.boolean(),
  existingDefId: z.string().optional(),
  consent: z.literal(true, { message: "Please confirm you have permission to use these customers' details." }),
  filters: z.any().optional(),
});

/** Step 1 of an upload: creates (or reuses) the audience and an upload record. No customer data is sent here. */
export async function beginCustomerUpload(accountId: string | undefined, input: z.input<typeof beginSchema>): Promise<Res<{ uploadId: string; defId: string; simulated: boolean }>> {
  const g = await guard(accountId, "MARKETER");
  if (!g.ok) return fail(g.error);
  const p = beginSchema.safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Please check the form.");
  const v = p.data;
  if (v.source === "SEGMENT" && !g.acct.demo) {
    return fail("Shopify does not give us customers' emails or phones in a form Meta can match. Export your customers from Shopify as a CSV and upload that file instead.");
  }
  let def: AudienceDef | null = null;
  if (v.existingDefId) {
    def = await db.audienceDef.findFirst({ where: { id: v.existingDefId, orgId: g.org.orgId, connectionId: g.acct.connectionId, kind: "CUSTOMER_LIST" } });
    if (!def) return fail("We could not find the audience you picked.");
  } else {
    let externalId: string;
    if (g.acct.demo) externalId = fakeExternalId("aud");
    else {
      const c = await attempt(() => meta.createCustomerListAudience(g.ctx, { name: v.name, description: v.description }));
      if (!c.ok) return fail(c.error);
      externalId = c.data.externalId;
    }
    def = await db.audienceDef.create({
      data: {
        orgId: g.org.orgId, platform: "META", connectionId: g.acct.connectionId, adAccountId: g.acct.externalId, externalId, name: v.name, kind: "CUSTOMER_LIST",
        spec: json({ source: v.source, ...(v.source === "SEGMENT" ? { filters: v.filters ?? {} } : {}) }), status: "BUILDING", simulated: g.acct.demo, createdByUserId: g.org.userId,
      },
    });
  }
  const up = await db.studioUpload.create({
    data: { orgId: g.org.orgId, audienceDefId: def.id, rowsTotal: v.rowsTotal, status: "PENDING", result: json({ replace: v.replace, source: v.source, chunks: 0, sent: 0, invalid: 0, usable: 0 }) },
  });
  await logAudit({ orgId: g.org.orgId, userId: g.org.userId, action: "meta.audience.upload.begin", entity: "AudienceDef", entityId: def.id, after: { name: def.name, rows: v.rowsTotal, replace: v.replace, source: v.source, simulated: g.acct.demo } });
  return ok({ uploadId: up.id, defId: def.id, simulated: g.acct.demo });
}

const rowSchema = z.record(z.string(), z.string().max(200)).transform((r) => {
  const out: CustomerListRow = {};
  for (const k of SCHEMA_KEYS) if (r[k]) out[k] = r[k];
  return out;
});
const chunkSchema = z.object({ uploadId: z.string(), rows: z.array(rowSchema).min(1).max(5000), last: z.boolean(), chunkIndex: z.number().int().min(0).optional() });
type UpResult = { replace: boolean; source: string; chunks: number; sent: number; invalid: number; usable: number; nextSeq?: number };

/** Step 2 (CSV): send up to 5,000 rows. Rows are hashed by the connector in memory, never saved or logged here. */
export async function sendCustomerChunk(accountId: string | undefined, input: z.input<typeof chunkSchema>): Promise<Res<{ done: boolean; sent: number; invalid: number; message?: string }>> {
  const g = await guard(accountId, "MARKETER");
  if (!g.ok) return fail(g.error);
  const p = chunkSchema.safeParse(input);
  if (!p.success) return fail("That batch of rows could not be read. Try a smaller file or check the columns.");
  const up = await db.studioUpload.findFirst({ where: { id: p.data.uploadId, orgId: g.org.orgId }, include: { audienceDef: true } });
  if (!up || up.audienceDef.connectionId !== g.acct.connectionId) return fail("We could not find this upload. Please start again.");
  if (up.status === "DONE" || up.status === "FAILED") return fail("This upload is already finished. Start a new one.");
  const prev = up.result as unknown as UpResult;
  if (p.data.chunkIndex != null) {
    // Idempotent: a retried chunk that was already accepted is acknowledged without sending or counting it again.
    if (p.data.chunkIndex < prev.chunks) return ok({ done: false, sent: prev.sent, invalid: prev.invalid });
    if (p.data.chunkIndex > prev.chunks) return fail("A batch was missed. Please start the upload again.");
  }
  // Compare-and-set claim: only one request may process this chunk (updatedAt changes on every write).
  const claim = await db.studioUpload.updateMany({ where: { id: up.id, orgId: g.org.orgId, updatedAt: up.updatedAt, status: { in: ["PENDING", "SENDING"] } }, data: { status: "SENDING" } });
  if (claim.count === 0) return fail("This batch is already being sent. Wait a moment and check the progress.");
  const rows = p.data.rows;
  const c = countUsable(rows);
  const next: UpResult = { ...prev, chunks: prev.chunks + 1, sent: prev.sent + c.usable, invalid: prev.invalid + (c.total - c.usable), usable: prev.usable + c.usable };
  let sessionId = up.sessionId ?? undefined;
  let message: string | undefined;

  if (!g.acct.demo) {
    const r = await attempt(() => meta.uploadCustomerList(g.ctx, up.audienceDef.externalId ?? "", rows, { replace: prev.replace, sessionId, startSeq: prev.nextSeq ?? 1, last: p.data.last }));
    if (!r.ok) {
      await db.studioUpload.update({ where: { id: up.id }, data: { status: "FAILED", result: json({ ...prev, error: r.error }) } });
      await db.audienceDef.update({ where: { id: up.audienceDefId }, data: { status: "FAILED", statusDetail: r.error } });
      return fail(r.error);
    }
    if (r.data.termsNotAccepted) {
      const msg = r.data.message || "Meta needs you to accept its Custom Audience terms in Ads Manager first (Audiences, then Create audience, then Customer list). Then try again.";
      await db.studioUpload.update({ where: { id: up.id }, data: { status: "FAILED", result: json({ ...prev, error: "terms" }) } });
      await db.audienceDef.update({ where: { id: up.audienceDefId }, data: { status: "NEEDS_TERMS", statusDetail: msg } });
      return fail(msg);
    }
    if (r.data.failed) {
      const msg = r.data.message || "Meta could not accept this upload. Please try again.";
      await db.studioUpload.update({ where: { id: up.id }, data: { status: "FAILED", result: json({ ...prev, error: msg }) } });
      await db.audienceDef.update({ where: { id: up.audienceDefId }, data: { status: "FAILED", statusDetail: msg } });
      return fail(msg);
    }
    sessionId = r.data.sessionId;
    message = r.data.message;
    next.nextSeq = r.data.nextSeq ?? (prev.nextSeq ?? 1) + 1;
  }

  const status = p.data.last ? "DONE" : "SENDING";
  await db.studioUpload.update({ where: { id: up.id }, data: { status, sessionId: sessionId ?? null, rowsInvalid: next.invalid, result: json(next) } });
  if (p.data.last) {
    const est = Math.round(next.usable * MATCH_RATE);
    if (g.acct.demo) {
      const prevSize = up.audienceDef.sizeEstimate ?? 0;
      await db.audienceDef.update({ where: { id: up.audienceDefId }, data: { status: "READY", sizeEstimate: prev.replace ? est : prevSize + est, statusDetail: null } });
    } else {
      await db.audienceDef.update({ where: { id: up.audienceDefId }, data: { status: "BUILDING", statusDetail: null } });
    }
    await logAudit({ orgId: g.org.orgId, userId: g.org.userId, action: "meta.audience.upload", entity: "AudienceDef", entityId: up.audienceDefId, after: { rowsTotal: up.rowsTotal, rowsSent: next.sent, rowsInvalid: next.invalid, replace: prev.replace, simulated: g.acct.demo } });
  }
  return ok({ done: p.data.last, sent: next.sent, invalid: next.invalid, message });
}

/** Step 2 (Shopify segment). Demo only: finishes the simulated upload using our own customer counts. */
export async function sendSegmentUpload(accountId: string | undefined, input: { uploadId: string; filters: SegmentFilters }): Promise<Res<{ matched: number; sent: number }>> {
  const g = await guard(accountId, "MARKETER");
  if (!g.ok) return fail(g.error);
  if (!g.acct.demo) return fail("Segments can only be previewed for now. Upload a CSV exported from Shopify to send customers to Meta.");
  const up = await db.studioUpload.findFirst({ where: { id: input.uploadId, orgId: g.org.orgId }, include: { audienceDef: true } });
  if (!up || up.audienceDef.connectionId !== g.acct.connectionId) return fail("We could not find this upload. Please start again.");
  const prev = up.result as unknown as UpResult;
  const count = await db.customer.count({ where: buildSegmentWhere(g.org.orgId, input.filters ?? {}) });
  const sent = Math.max(count, up.rowsTotal);
  const est = Math.round(sent * MATCH_RATE);
  const prevSize = up.audienceDef.sizeEstimate ?? 0;
  await db.studioUpload.update({ where: { id: up.id }, data: { status: "DONE", rowsInvalid: 0, result: json({ ...prev, chunks: 1, sent, usable: sent }) } });
  await db.audienceDef.update({ where: { id: up.audienceDefId }, data: { status: "READY", sizeEstimate: prev.replace ? est : prevSize + est } });
  await logAudit({ orgId: g.org.orgId, userId: g.org.userId, action: "meta.audience.upload", entity: "AudienceDef", entityId: up.audienceDefId, after: { rowsSent: sent, source: "SEGMENT", replace: prev.replace, simulated: true } });
  return ok({ matched: est, sent });
}

// ---------------------------------------------------------------- rule-based audiences
async function persist(g: Extract<Awaited<ReturnType<typeof guard>>, { ok: true }>, p: { name: string; kind: MetaAudienceKind; spec: unknown; externalId: string; status: string; size?: number; sourceAudienceId?: string }) {
  const d = await db.audienceDef.create({
    data: {
      orgId: g.org.orgId, platform: "META", connectionId: g.acct.connectionId, adAccountId: g.acct.externalId, externalId: p.externalId, name: p.name, kind: p.kind,
      spec: json(p.spec), sizeEstimate: p.size ?? null, status: p.status, sourceAudienceId: p.sourceAudienceId, simulated: g.acct.demo, createdByUserId: g.org.userId,
    },
  });
  await logAudit({ orgId: g.org.orgId, userId: g.org.userId, action: `meta.audience.create.${p.kind.toLowerCase()}`, entity: "AudienceDef", entityId: d.id, after: { name: p.name, kind: p.kind, simulated: g.acct.demo } });
  return d;
}

const websiteSchema = z.object({
  name: name100,
  rule: z.discriminatedUnion("type", [
    z.object({ type: z.literal("ALL_VISITORS") }),
    z.object({ type: z.literal("URL_CONTAINS"), value: z.string().trim().min(1, "Type part of the page address, like /products/").max(200) }),
    z.object({ type: z.literal("EVENT"), eventName: z.string().trim().min(1).max(60), urlContains: z.string().trim().max(200).optional() }),
  ]),
  excludeEvent: z.object({ eventName: z.string().trim().min(1).max(60) }).optional(),
  retentionDays: days,
});

export async function createWebsiteAudienceAction(accountId: string | undefined, input: z.input<typeof websiteSchema>): Promise<Res<{ defId: string; simulated: boolean }>> {
  const g = await guard(accountId);
  if (!g.ok) return fail(g.error);
  const p = websiteSchema.safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Please check the form.");
  if (!g.acct.pixelId) return fail("No Meta Pixel is linked to this ad account yet. Link one in Settings, then come back.");
  let externalId = "", status = "READY";
  if (g.acct.demo) externalId = fakeExternalId("aud");
  else {
    const r = await attempt(() => meta.createWebsiteAudience(g.ctx, { ...p.data, pixelId: g.acct.pixelId as string }));
    if (!r.ok) return fail(r.error);
    externalId = r.data.externalId; status = "BUILDING";
  }
  const d = await persist(g, { name: p.data.name, kind: "WEBSITE", spec: { rule: p.data.rule, excludeEvent: p.data.excludeEvent, retentionDays: p.data.retentionDays }, externalId, status, size: g.acct.demo ? 12_000 + p.data.retentionDays * 310 : undefined });
  return ok({ defId: d.id, simulated: g.acct.demo });
}

const engagementSchema = z.object({
  name: name100,
  retentionDays: days,
  source: z.discriminatedUnion("type", [
    z.object({ type: z.literal("FACEBOOK_PAGE"), pageId: z.string().trim().min(1, "Add your Facebook page."), event: z.enum(["ANYONE", "POST_ENGAGED", "MESSAGED", "SAVED"]) }),
    z.object({ type: z.literal("INSTAGRAM"), instagramId: z.string().trim().min(1, "Add your Instagram account id."), event: z.enum(["ANYONE", "POST_ENGAGED", "MESSAGED", "SAVED", "FOLLOWERS"]) }),
    z.object({ type: z.literal("VIDEO"), videoIds: z.array(z.string().trim().min(1)).min(1, "Add at least one video id.").max(20), event: z.enum(["3S", "10S", "25PCT", "50PCT", "75PCT", "95PCT"]) }),
    z.object({ type: z.literal("LEAD_FORM"), formIds: z.array(z.string().trim().min(1)).min(1, "Add at least one lead form id.").max(20), event: z.enum(["OPENED", "SUBMITTED", "OPENED_NOT_SUBMITTED"]) }),
  ]),
});

export async function createEngagementAudienceAction(accountId: string | undefined, input: z.input<typeof engagementSchema>): Promise<Res<{ defId: string; simulated: boolean }>> {
  const g = await guard(accountId);
  if (!g.ok) return fail(g.error);
  const p = engagementSchema.safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Please check the form.");
  let externalId = "", status = "READY";
  if (g.acct.demo) externalId = fakeExternalId("aud");
  else {
    const r = await attempt(() => meta.createEngagementAudience(g.ctx, p.data));
    if (!r.ok) return fail(r.error);
    externalId = r.data.externalId; status = "BUILDING";
  }
  const d = await persist(g, { name: p.data.name, kind: "ENGAGEMENT", spec: { source: p.data.source, retentionDays: p.data.retentionDays }, externalId, status, size: g.acct.demo ? 8_000 + p.data.retentionDays * 240 : undefined });
  return ok({ defId: d.id, simulated: g.acct.demo });
}

const catalogAudSchema = z.object({
  name: name100, catalogDbId: z.string().min(1, "Pick a catalog."), productSetId: z.string().optional(),
  event: z.enum(["VIEWED", "ADDED_TO_CART", "VIEWED_NOT_PURCHASED", "ADDED_NOT_PURCHASED", "PURCHASED"]), retentionDays: days,
});

export async function createCatalogAudienceAction(accountId: string | undefined, input: z.input<typeof catalogAudSchema>): Promise<Res<{ defId: string; simulated: boolean }>> {
  const g = await guard(accountId);
  if (!g.ok) return fail(g.error);
  const p = catalogAudSchema.safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Please check the form.");
  const cat = await db.catalog.findFirst({ where: { id: p.data.catalogDbId, connectionId: g.acct.connectionId, platform: "META" } });
  if (!cat) return fail("That catalog was not found on this Meta account.");
  let externalId = "", status = "READY";
  if (g.acct.demo) externalId = fakeExternalId("aud");
  else {
    const r = await attempt(() => meta.createCatalogAudience(g.ctx, { name: p.data.name, catalogId: cat.externalId, productSetId: p.data.productSetId, event: p.data.event, retentionDays: p.data.retentionDays }));
    if (!r.ok) return fail(r.error);
    externalId = r.data.externalId; status = "BUILDING";
  }
  const d = await persist(g, { name: p.data.name, kind: "CATALOG", spec: { catalog: cat.name, event: p.data.event, retentionDays: p.data.retentionDays }, externalId, status, size: g.acct.demo ? 5_400 : undefined });
  return ok({ defId: d.id, simulated: g.acct.demo });
}

// ---------------------------------------------------------------- lookalikes
export async function checkLookalikeSeed(accountId: string | undefined, seedExternalId: string): Promise<Res<{ ok: boolean; seedSize?: number; minRequired: number; message: string }>> {
  const g = await guard(accountId, null);
  if (!g.ok) return fail(g.error);
  if (g.acct.demo) {
    const d = await db.audienceDef.findFirst({ where: { orgId: g.org.orgId, connectionId: g.acct.connectionId, externalId: seedExternalId } });
    if (!d) return fail("We could not find that audience.");
    const size = d.sizeEstimate ?? 0;
    const good = size >= 100;
    return ok({ ok: good, seedSize: size, minRequired: 100, message: good ? (size < 1000 ? "This works, but a bigger seed (1,000+ people) gives better results." : "Good seed. Meta has plenty of people to learn from.") : "This audience has fewer than 100 people from India. Choose a bigger one." });
  }
  const r = await attempt(() => meta.validateLookalikeSeed(g.ctx, seedExternalId));
  return r.ok ? ok(r.data) : fail(r.error);
}

const lookalikeSchema = z.object({
  seedExternalId: z.string().min(1, "Choose the audience to copy from."),
  ratios: z.array(z.number().int().min(1).max(10)).min(1, "Pick at least one size.").max(10),
  namePattern: z.string().trim().max(120).optional(),
});

export async function createLookalikes(accountId: string | undefined, input: z.input<typeof lookalikeSchema>): Promise<Res<{ created: { name: string; ratio: number }[]; simulated: boolean }>> {
  const g = await guard(accountId);
  if (!g.ok) return fail(g.error);
  const p = lookalikeSchema.safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Please check the form.");
  const ratios = [...new Set(p.data.ratios)].sort((a, b) => a - b);
  const seed = await db.audienceDef.findFirst({ where: { orgId: g.org.orgId, connectionId: g.acct.connectionId, externalId: p.data.seedExternalId } });
  let seedName = seed?.name ?? "Audience";
  if (!seed && !g.acct.demo) {
    const live = await attempt(() => meta.listAudiences(g.ctx));
    seedName = (live.ok ? live.data.find((a) => a.externalId === p.data.seedExternalId)?.name : undefined) ?? seedName;
  }
  if (g.acct.demo && !seed) return fail("We could not find that audience.");
  const pattern = p.data.namePattern || "{name} - Lookalike {pct}%";
  const nameFor = (pct: number) => pattern.replace(/\{name\}/g, seedName).replace(/\{pct\}/g, String(pct)).slice(0, 100);
  const made: { externalId: string; ratio: number; name: string }[] = [];
  if (g.acct.demo) {
    for (const r of ratios) made.push({ externalId: fakeExternalId("aud"), ratio: r, name: nameFor(r) });
  } else {
    const r = await attempt(() => meta.createLookalike(g.ctx, { name: seedName, originAudienceId: p.data.seedExternalId, ratiosPct: ratios, country: "IN", namePattern: pattern }));
    if (!r.ok) return fail(r.error);
    r.data.forEach((a, i) => made.push({ externalId: a.externalId, ratio: ratios[i] ?? 0, name: a.name }));
  }
  for (const m of made) {
    await persist(g, { name: m.name, kind: "LOOKALIKE", spec: { ratioPct: m.ratio, country: "IN" }, externalId: m.externalId, status: "BUILDING", size: g.acct.demo ? simLookalikeSize(m.ratio) : undefined, sourceAudienceId: seed?.id });
  }
  return ok({ created: made.map((m) => ({ name: m.name, ratio: m.ratio })), simulated: g.acct.demo });
}

export async function deleteAudienceAction(accountId: string | undefined, externalId: string): Promise<Res> {
  const g = await guard(accountId, "ADMIN");
  if (!g.ok) return fail(g.error);
  const def = await db.audienceDef.findFirst({ where: { orgId: g.org.orgId, connectionId: g.acct.connectionId, externalId } });
  if (!g.acct.demo) {
    const r = await attempt(() => meta.deleteAudience(g.ctx, externalId));
    if (!r.ok) return fail(r.error);
  } else if (!def) return fail("We could not find that audience.");
  if (def) await db.audienceDef.delete({ where: { id: def.id } });
  await logAudit({ orgId: g.org.orgId, userId: g.org.userId, action: "meta.audience.delete", entity: "AudienceDef", entityId: def?.id ?? externalId, before: { name: def?.name ?? externalId, simulated: g.acct.demo } });
  return ok({});
}
