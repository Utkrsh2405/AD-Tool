import { db } from "@/server/db";
import { logAudit } from "@/server/audit";
import { getQueue } from "@/server/queues";
import { emitNotification } from "@/server/notifications/emit";
import { modelId } from "@/server/ai/client";
import { generateTitleBatch, type BatchProduct } from "@/server/ai/titles/generate";
import { BATCH_SIZE, MAX_PRODUCTS_PER_RUN } from "@/lib/catalog-manager/titles/cost";
import type { TitleStyle } from "@/lib/catalog-manager/titles/sample";
import { productIdsForGroup } from "./groups";

export const TITLE_QUEUE = "title-optimisation";

export interface TitleRunPayload {
  orgId: string;
  userId: string;
  runId: string;
  groupId: string | null;
  style: TitleStyle;
  maxLen: number;
}

/** Products a run would cover: in the group, active, and without a suggestion already waiting for review. Capped per run. */
export async function runCandidates(orgId: string, groupId: string | null): Promise<{ ids: string[]; capped: boolean; total: number } | null> {
  const g = await productIdsForGroup(orgId, groupId);
  if (!g) return null;
  const pending = await db.generatedTitle.findMany({ where: { orgId, status: "PENDING", productId: { in: g.ids } }, select: { productId: true } });
  const skip = new Set(pending.map((p) => p.productId));
  const todo = g.ids.filter((i) => !skip.has(i));
  return { ids: todo.slice(0, MAX_PRODUCTS_PER_RUN), capped: todo.length > MAX_PRODUCTS_PER_RUN, total: todo.length };
}

/** Runs one batch job end to end. Called by the worker job, or inline when Redis is down. Never publishes anything. */
export async function runTitleJob(p: TitleRunPayload): Promise<{ created: number; flagged: number; stoppedBy: "DONE" | "AI_ERROR" }> {
  const cand = await runCandidates(p.orgId, p.groupId);
  const ids = cand?.ids ?? [];
  let created = 0;
  let flagged = 0;
  let stoppedBy: "DONE" | "AI_ERROR" = "DONE";
  let message: string | null = null;
  let sample = false;
  for (let i = 0; i < ids.length; i += BATCH_SIZE) {
    const rows = await db.product.findMany({
      where: { id: { in: ids.slice(i, i + BATCH_SIZE) }, store: { orgId: p.orgId } },
      select: { id: true, title: true, productType: true, vendor: true, tags: true, variants: { select: { title: true }, take: 12 } },
    });
    const batch: BatchProduct[] = rows.map((r) => ({
      id: r.id, title: r.title, productType: r.productType, vendor: r.vendor, tags: r.tags,
      variantTitles: r.variants.map((v) => v.title ?? "").filter(Boolean),
    }));
    const out = await generateTitleBatch(p.orgId, batch, p.style, p.maxLen);
    if (!out.ok) {
      stoppedBy = "AI_ERROR";
      message = out.error ?? "The AI request failed.";
      break;
    }
    sample = out.isSample;
    const data = out.items
      .filter((it) => it.suggested.toLowerCase() !== it.original.trim().toLowerCase())
      .map((it) => ({
        orgId: p.orgId,
        productId: it.id,
        original: it.original,
        suggested: it.suggested.slice(0, 400),
        // Titles that break a rule are stored as REJECTED so they are visible but can never be approved.
        status: it.problems.length ? "REJECTED" : "PENDING",
        model: out.isSample ? "sample" : modelId(),
        isSample: out.isSample,
        tokens: 0,
      }));
    if (data.length) await db.generatedTitle.createMany({ data });
    created += data.filter((d) => d.status === "PENDING").length;
    flagged += data.filter((d) => d.status === "REJECTED").length;
  }
  await logAudit({
    orgId: p.orgId, userId: p.userId, action: "titles.run.finished", entity: "GeneratedTitle", entityId: p.runId,
    after: { created, flagged, products: ids.length, stoppedBy, sample, message },
  });
  await emitNotification({
    orgId: p.orgId, type: "ACTIVITY", entityType: "CATALOG", entityId: p.runId,
    title: stoppedBy === "DONE" ? "AI titles are ready to review" : "AI title run stopped early",
    body: stoppedBy === "DONE" ? `${created} new title suggestions are waiting for your approval. Nothing is published until you approve it.` : (message ?? "The AI request failed."),
    dedupeKey: `titles-run:${p.runId}`,
  }).catch(() => {});
  return { created, flagged, stoppedBy };
}

/** Queue the run. Returns false when Redis is not reachable so the caller can run inline. */
export async function enqueueTitleRun(payload: TitleRunPayload): Promise<boolean> {
  try {
    const q = getQueue(TITLE_QUEUE);
    const timeout = <T,>(p: Promise<T>) => Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error("queue timeout")), 3000))]);
    // No worker listening means the job would sit forever, so run inline instead.
    const workers = await timeout(q.getWorkers());
    if (workers.length === 0) return false;
    await timeout(q.add("titles", payload, { attempts: 1, removeOnComplete: true, removeOnFail: true, jobId: `titles-${payload.runId}` }));
    return true;
  } catch {
    return false;
  }
}
