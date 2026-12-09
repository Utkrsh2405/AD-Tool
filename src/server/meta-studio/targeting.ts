"use server";

import type { Prisma } from "@prisma/client";
import { z } from "zod";
import * as meta from "@/connectors/meta/studio";
import type { ReachEstimate, TargetingOption } from "@/lib/studio/meta-contract";
import { logAudit } from "../audit";
import { db } from "./db";
import { attempt, fail, guard, ok } from "./context";
import { ensureDemoStudio } from "./demo-seed";
import { fakeExternalId, simReach, simSearch } from "./sim";
import { buildTargeting } from "./targeting-spec";
import type { Res, SavedAudienceForm, SavedAudienceRow } from "./types";

const json = (v: unknown) => v as Prisma.InputJsonValue;

export async function searchTargetingAction(accountId: string | undefined, type: "interest" | "geo" | "language" | "behavior" | "demographic", q: string): Promise<Res<TargetingOption[]>> {
  const g = await guard(accountId, null);
  if (!g.ok) return fail(g.error);
  const query = String(q ?? "").trim().slice(0, 80);
  if (!["interest", "geo", "language", "behavior", "demographic"].includes(type)) return fail("Choose what to search for.");
  if (g.acct.demo) return ok(simSearch(type, query, 30));
  if (query.length < 2) return ok([]);
  return attempt(() => meta.searchTargeting(g.ctx, { type, q: query, limit: 30 }));
}

const optId = z.object({ id: z.string().min(1).max(40), name: z.string().min(1).max(120) });
const formSchema = z.object({
  ageMin: z.number().int().min(18).max(65), ageMax: z.number().int().min(18).max(65), genders: z.enum(["all", "male", "female"]),
  regions: z.array(z.object({ key: z.string().min(1).max(30), name: z.string().max(120) })).max(40),
  cities: z.array(z.object({ key: z.string().min(1).max(30), name: z.string().max(120), radiusKm: z.number().min(1).max(80).optional() })).max(40),
  interests: z.array(optId).max(40), behaviors: z.array(optId).max(40),
  languages: z.array(z.object({ id: z.number().int(), name: z.string().max(80) })).max(20),
}).refine((f) => f.ageMin <= f.ageMax, { message: "The oldest age must be at least the youngest age." });

export async function estimateReachAction(accountId: string | undefined, form: SavedAudienceForm, ids?: { includeIds?: string[]; excludeIds?: string[] }): Promise<Res<ReachEstimate>> {
  const g = await guard(accountId, null);
  if (!g.ok) return fail(g.error);
  const f = formSchema.safeParse(form);
  if (!f.success) return fail(f.error.issues[0]?.message ?? "Check the audience details.");
  const targeting = buildTargeting(f.data, ids);
  if (g.acct.demo) return ok(simReach(targeting));
  return attempt(() => meta.estimateReach(g.ctx, targeting));
}

export async function listSavedAudiencesAction(accountId: string | undefined): Promise<Res<SavedAudienceRow[]>> {
  const g = await guard(accountId, null);
  if (!g.ok) return fail(g.error);
  if (g.acct.demo) await ensureDemoStudio(g.org, g.acct);
  const defs = await db.audienceDef.findMany({ where: { orgId: g.org.orgId, platform: "META", connectionId: g.acct.connectionId, kind: "SAVED" }, orderBy: { createdAt: "desc" } });
  const rows: SavedAudienceRow[] = defs.map((d) => ({
    key: d.id, defId: d.id, externalId: d.externalId ?? "", name: d.name, simulated: d.simulated, sizeLower: d.sizeEstimate ?? undefined, sizeUpper: d.sizeEstimate ?? undefined,
    form: ((d.spec ?? {}) as { form?: SavedAudienceForm }).form ?? null,
  }));
  if (!g.acct.demo) {
    const live = await attempt(() => meta.listSavedAudiences(g.ctx));
    if (live.ok) {
      const known = new Set(rows.map((r) => r.externalId));
      for (const s of live.data) if (!known.has(s.externalId)) rows.push({ key: s.externalId, externalId: s.externalId, name: s.name, form: null, sizeLower: s.sizeLower, sizeUpper: s.sizeUpper, simulated: false });
    }
  }
  return ok(rows);
}

export async function createSavedAudienceAction(accountId: string | undefined, name: string, form: SavedAudienceForm): Promise<Res<{ defId: string; simulated: boolean }>> {
  const g = await guard(accountId);
  if (!g.ok) return fail(g.error);
  const n = z.string().trim().min(2, "Give this audience a name.").max(100).safeParse(name);
  if (!n.success) return fail(n.error.issues[0]?.message ?? "Give this audience a name.");
  const f = formSchema.safeParse(form);
  if (!f.success) return fail(f.error.issues[0]?.message ?? "Check the audience details.");
  const targeting = buildTargeting(f.data);
  // Meta's Marketing API only lets apps read saved audiences (they are made in Ads Manager), so ours live in AdPilot
  // only: we keep the choices and use them when building a campaign. Nothing is sent to Meta here.
  const externalId = fakeExternalId("sav");
  const size = g.acct.demo ? simReach(targeting).usersUpper : undefined;
  const d = await db.audienceDef.create({
    data: { orgId: g.org.orgId, platform: "META", connectionId: g.acct.connectionId, adAccountId: g.acct.externalId, externalId, name: n.data, kind: "SAVED", spec: json({ form: f.data, targeting }), sizeEstimate: size ?? null, status: "READY", simulated: g.acct.demo, createdByUserId: g.org.userId },
  });
  await logAudit({ orgId: g.org.orgId, userId: g.org.userId, action: "meta.savedaudience.create", entity: "AudienceDef", entityId: d.id, after: { name: n.data, simulated: g.acct.demo } });
  return ok({ defId: d.id, simulated: g.acct.demo });
}
