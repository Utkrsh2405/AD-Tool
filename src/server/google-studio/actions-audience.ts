"use server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { createUserList, createWebsiteVisitorsList, listUserLists, startCustomerMatchJob, addCustomerMatchRows, runCustomerMatchJob } from "@/connectors/google/studio";
import type { GoogleUserListItem } from "@/lib/studio/google-contract";
import { logAudit } from "../audit";
import { db } from "../db";
import { demoUserLists } from "./demo-data";
import { friendly, NEED_EDITOR, resolveGoogle } from "./context";
import { hashCustomerRows } from "./hash";
import type { ActionResult, AudienceView } from "./types";

const toView = (a: { id: string; name: string; kind: string; status: string; statusDetail: string | null; sizeEstimate: number | null; simulated: boolean; createdAt: Date }): AudienceView => ({
  id: a.id, name: a.name, kind: a.kind, status: a.status, statusDetail: a.statusDetail, sizeEstimate: a.sizeEstimate, simulated: a.simulated, createdAt: a.createdAt.toISOString(),
});

export async function listAudiencesAction(): Promise<{ audiences: AudienceView[]; remote: GoogleUserListItem[]; error?: string }> {
  const g = await resolveGoogle();
  const rows = await db.audienceDef.findMany({ where: { orgId: g.org.orgId, platform: "GOOGLE" }, orderBy: { createdAt: "desc" }, take: 100 });
  let remote: GoogleUserListItem[] = [];
  let error: string | undefined;
  if (g.state.connected && g.ctx) {
    if (g.state.demo) remote = demoUserLists();
    else try { remote = await listUserLists(g.ctx); } catch (e) { error = friendly(e); }
  }
  return { audiences: rows.map(toView), remote, error };
}

const visitors = z.object({
  name: z.string().trim().min(1, "Give the audience a name").max(80),
  rule: z.discriminatedUnion("type", [z.object({ type: z.literal("URL_CONTAINS"), value: z.string().trim().min(1).max(200) }), z.object({ type: z.literal("EVENT"), eventName: z.string().trim().min(1).max(80) })]),
  membershipDays: z.number().int().min(1).max(540),
});

export async function createVisitorsAudienceAction(raw: unknown): Promise<ActionResult<{ audience: AudienceView }>> {
  const g = await resolveGoogle();
  if (!g.state.canWrite) return { ok: false, error: NEED_EDITOR };
  if (!g.state.connected || !g.ctx || !g.state.adAccountId) return { ok: false, error: "Connect your Google Ads account first." };
  const p = visitors.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the details." };
  try {
    const made = g.state.demo ? { userListId: `demo-ul-${Date.now().toString(36)}` } : await createWebsiteVisitorsList(g.ctx, p.data);
    const row = await db.audienceDef.create({
      data: { orgId: g.org.orgId, platform: "GOOGLE", connectionId: g.ctx.connectionId, adAccountId: g.state.adAccountId, externalId: made.userListId, name: p.data.name, kind: "WEBSITE_VISITORS", spec: p.data as unknown as Prisma.InputJsonValue, status: "POPULATING", statusDetail: "Google fills this list as people visit. It needs about 1,000 people before it can be used.", simulated: g.state.demo, createdByUserId: g.org.userId },
    });
    await logAudit({ orgId: g.org.orgId, userId: g.org.userId, action: "google.audience.create", entity: "AudienceDef", entityId: row.id, after: { kind: "WEBSITE_VISITORS", simulated: g.state.demo } });
    return { ok: true, audience: toView(row) };
  } catch (e) { return { ok: false, error: friendly(e) }; }
}

/** Step 1 of Customer Match: creates the (empty) list. Consent is required and recorded. No PII is stored. */
export async function startCustomerMatchAction(raw: { name: string; consent: boolean; totalRows: number; invalidRows: number }): Promise<ActionResult<{ audienceId: string; simulated: boolean }>> {
  const g = await resolveGoogle();
  if (!g.state.canWrite) return { ok: false, error: NEED_EDITOR };
  if (!g.state.connected || !g.ctx || !g.state.adAccountId) return { ok: false, error: "Connect your Google Ads account first." };
  if (!raw.consent) return { ok: false, error: "Please confirm that your customers agreed to receive marketing before uploading." };
  const name = (raw.name ?? "").trim().slice(0, 80);
  if (!name) return { ok: false, error: "Give the audience a name." };
  if (!(raw.totalRows > 0)) return { ok: false, error: "Add a customer file first." };
  try {
    const made = g.state.demo ? { userListId: `demo-cm-${Date.now().toString(36)}` } : await createUserList(g.ctx, { name, description: "Customer list uploaded from AdPilot", membershipDays: 540 });
    // One Google upload job for the whole file; chunks are added to it and it is run once at the end.
    const jobName = g.state.demo ? undefined : await startCustomerMatchJob(g.ctx, made.userListId);
    const row = await db.audienceDef.create({
      data: { orgId: g.org.orgId, platform: "GOOGLE", connectionId: g.ctx.connectionId, adAccountId: g.state.adAccountId, externalId: made.userListId, name, kind: "CUSTOMER_MATCH", spec: { consent: true, source: "CSV" }, status: "UPLOADING", statusDetail: "Uploading your customers in hashed form...", simulated: g.state.demo, createdByUserId: g.org.userId },
    });
    await db.studioUpload.create({ data: { orgId: g.org.orgId, audienceDefId: row.id, rowsTotal: Math.min(raw.totalRows, 2_000_000), rowsInvalid: raw.invalidRows, status: "SENDING", result: { sent: 0, invalid: 0, ...(jobName ? { jobName } : {}) } } });
    await logAudit({ orgId: g.org.orgId, userId: g.org.userId, action: "google.customer_match.start", entity: "AudienceDef", entityId: row.id, after: { rows: raw.totalRows, simulated: g.state.demo } });
    return { ok: true, audienceId: row.id, simulated: g.state.demo };
  } catch (e) { return { ok: false, error: friendly(e) }; }
}

/** Step 2: one chunk (max 5,000 rows). Hashing is in memory only; nothing identifiable is saved, logged or audited. */
const chunkRows = z.array(z.object({ email: z.string().max(320).optional(), phone: z.string().max(40).optional() })).max(5000);

export async function uploadCustomerChunkAction(audienceId: string, rows: { email?: string; phone?: string }[], last: boolean): Promise<ActionResult<{ sent: number; invalid: number }>> {
  const g = await resolveGoogle();
  if (!g.state.canWrite) return { ok: false, error: NEED_EDITOR };
  const parsed = chunkRows.safeParse(rows);
  if (!parsed.success) return { ok: false, error: "Too many rows in one go, or the file has unreadable values." };
  const a = await db.audienceDef.findFirst({ where: { id: audienceId, orgId: g.org.orgId, platform: "GOOGLE", kind: "CUSTOMER_MATCH" }, include: { uploads: { orderBy: { createdAt: "desc" }, take: 1 } } });
  if (!a || !a.externalId || !g.ctx) return { ok: false, error: "That audience was not found." };
  if (a.connectionId !== g.ctx.connectionId || a.simulated !== g.state.demo) {
    return { ok: false, error: "This list was created on a different Google Ads account. Switch back to that account to continue, or start a new upload." };
  }
  const up = a.uploads[0];
  const prev = (up?.result as { sent?: number; invalid?: number; jobName?: string } | null) ?? {};
  if (!g.state.demo && !prev.jobName) return { ok: false, error: "This upload cannot be continued. Please start a new upload." };
  const { hashed, invalid } = hashCustomerRows(parsed.data);
  try {
    let sent = hashed.length;
    if (!g.state.demo && hashed.length) sent = (await addCustomerMatchRows(g.ctx, prev.jobName!, hashed)).rowsSent;
    if (!g.state.demo && last) await runCustomerMatchJob(g.ctx, prev.jobName!);
    const totals = { sent: (prev.sent ?? 0) + sent, invalid: (prev.invalid ?? 0) + invalid, ...(prev.jobName ? { jobName: prev.jobName } : {}) };
    if (up) await db.studioUpload.update({ where: { id: up.id }, data: { rowsInvalid: totals.invalid, result: totals, status: last ? "DONE" : "SENDING" } });
    if (last) {
      await db.audienceDef.update({ where: { id: a.id }, data: { status: "PROCESSING", sizeEstimate: totals.sent, statusDetail: "Google is matching your customers. This usually takes 6 to 48 hours, and Google needs at least 1,000 matched people before the list can be used." } });
      await logAudit({ orgId: g.org.orgId, userId: g.org.userId, action: "google.customer_match.upload", entity: "AudienceDef", entityId: a.id, after: { sent: totals.sent, invalid: totals.invalid, simulated: g.state.demo } });
    }
    return { ok: true, sent, invalid };
  } catch (e) {
    await db.audienceDef.update({ where: { id: a.id }, data: { status: "FAILED", statusDetail: friendly(e) } });
    if (up) await db.studioUpload.update({ where: { id: up.id }, data: { status: "FAILED" } });
    return { ok: false, error: friendly(e) };
  }
}

export async function deleteAudienceAction(id: string): Promise<ActionResult> {
  const g = await resolveGoogle();
  if (!g.state.canWrite) return { ok: false, error: NEED_EDITOR };
  const n = await db.audienceDef.deleteMany({ where: { id, orgId: g.org.orgId, platform: "GOOGLE" } });
  if (!n.count) return { ok: false, error: "That audience was not found." };
  await logAudit({ orgId: g.org.orgId, userId: g.org.userId, action: "google.audience.remove_local", entity: "AudienceDef", entityId: id });
  return { ok: true };
}
