/** Shared helpers for the /api/agent routes. */
import { NextResponse } from "next/server";
import { getOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { db } from "@/server/db";
import { reconcileApprovals } from "./apply";
import { reapStale } from "./run";
import { runInline } from "./enqueue";
import type { Card, Evidence } from "./types";

export const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });

export async function authed(min: "VIEWER" | "MARKETER" | "ADMIN" = "VIEWER") {
  const ctx = await getOrgContext();
  if (!ctx) return { err: json({ error: "Please sign in again." }, 401) } as const;
  if (!hasRole(ctx.role, min)) return { err: json({ error: min === "ADMIN" ? "Only an Admin can do this." : "You need Marketer access to do this." }, 403) } as const;
  return { ctx } as const;
}

export interface RecDto {
  id: string;
  kind: string;
  status: "PENDING" | "APPLIED" | "DISMISSED";
  entity: Card["entity"];
  change: Card["change"];
  title: string;
  explanation: string;
  phrasedBy: "TEMPLATE" | "AI";
  savings: number;
  evidence: Evidence;
  approval: { state: "WAITING" | "APPLIED" | "FAILED"; message: string | null } | null;
}

export interface RunDto {
  id: string;
  status: "QUEUED" | "RUNNING" | "DONE" | "FAILED";
  forDate: string;
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
  meta: Record<string, unknown>;
  recommendations: RecDto[];
  totalSavings: number;
}

const QUEUED_TAKEOVER_MS = 15_000;

export async function loadRunDto(orgId: string, where: { id: string } | { latest: true }): Promise<RunDto | null> {
  await reapStale(orgId);
  const run = await db.agentRun.findFirst({
    where: { orgId, kind: "BLEED", ...("id" in where ? { id: where.id } : { status: { in: ["DONE", "RUNNING", "QUEUED"] } }) },
    orderBy: [{ forDate: "desc" }, { startedAt: { sort: "desc", nulls: "first" } }],
    include: { recommendations: { orderBy: { projectedSavings: "desc" } } },
  });
  if (!run) return null;
  // No worker picked it up (worker not registered / Redis hiccup): start it here. The claim is atomic, so it can never double-run.
  if (run.status === "QUEUED") {
    const queuedAt = Number((run.result as { queuedAt?: number } | null)?.queuedAt) || 0;
    if (Date.now() - queuedAt > QUEUED_TAKEOVER_MS) runInline(run.id);
  }
  const approvals = await reconcileApprovals(orgId, run.recommendations);
  const recs: RecDto[] = run.recommendations.map((r) => {
    const ref = r.entityRef as unknown as Card["entity"] & { change: Card["change"]; title: string; explanation: string; phrasedBy: "TEMPLATE" | "AI" };
    const ap = approvals.get(r.id) ?? null;
    return {
      id: r.id, kind: r.kind, status: ap?.state === "APPLIED" ? "APPLIED" : r.status,
      entity: { type: ref.type, platform: ref.platform, externalId: ref.externalId, name: ref.name }, change: ref.change, title: ref.title, explanation: ref.explanation,
      phrasedBy: ref.phrasedBy, savings: Number(r.projectedSavings), evidence: r.evidence as unknown as Evidence, approval: ap,
    };
  });
  return {
    id: run.id, status: run.status, forDate: run.forDate.toISOString().slice(0, 10), startedAt: run.startedAt?.toISOString() ?? null, finishedAt: run.finishedAt?.toISOString() ?? null,
    error: run.error, meta: (run.result && typeof run.result === "object" ? run.result : {}) as Record<string, unknown>, recommendations: recs,
    totalSavings: Math.round(recs.filter((r) => r.status !== "DISMISSED").reduce((a, r) => a + r.savings, 0) * 100) / 100,
  };
}
