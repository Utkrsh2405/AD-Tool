import { db } from "@/server/db";
import { getQueue } from "@/server/queues";
import { getOrgSettings } from "@/server/org-settings";
import { logAudit } from "@/server/audit";
import { isAiConfigured, modelId, resolveAnthropicKey } from "@/server/ai/client";
import { runStructured, type AiDeps } from "@/server/ai/core";
import { monthStartIst } from "@/lib/ai/cost";
import { isImageDerivable } from "@/lib/ai-hooks/dimensions";
import { estimateTagging } from "@/lib/ai-hooks/cost";
import { allDimensions } from "./data";
import { saveTaggingState, getAiHooksConfig, claimTagging, TAGGING_QUEUED_STALE_MS, TAGGING_STALE_MS } from "./config";
import { fetchImageSafe } from "./image-fetch";
import { failureSentinelRows, hasUsableContent, selectToTag, tagCreative, visionTransport, type CreativeInput, type TagDeps } from "./tagger";

export const TAGGING_QUEUE = "ai-hook-tagging";
export const DEFAULT_BATCH = 200;
const PLAN_SCAN_LIMIT = 3000;

export interface TaggingPlan {
  configured: boolean;
  dimensions: number;
  pendingCreatives: number;
  totalCreatives: number;
  videoCreatives: number;
  estimatedCostInr: number;
  capInr: number;
  spentInr: number;
  model: string;
}

function hooksModel(): string {
  return process.env.AI_HOOKS_MODEL?.trim() || modelId();
}

async function pendingWork(orgId: string) {
  const dims = (await allDimensions(orgId)).filter(isImageDerivable);
  const accounts = await db.adAccount.findMany({ where: { orgId }, select: { id: true } });
  const creatives = await db.adCreative.findMany({
    where: { adAccountId: { in: accounts.map((a) => a.id) }, ads: { some: {} } },
    select: { id: true, kind: true, thumbnailUrl: true, primaryText: true, headline: true, cta: true },
    take: PLAN_SCAN_LIMIT,
    orderBy: { firstSeenAt: "desc" },
  });
  const existing = await db.aiHookTag.findMany({ where: { orgId, creativeId: { in: creatives.map((c) => c.id) } }, select: { creativeId: true, dimension: true } });
  const usable = creatives.filter(hasUsableContent);
  return { dims, usable, total: creatives.length, todo: selectToTag(usable, existing, dims) };
}

/** What Run tagging would do and roughly what it costs. Cached tags are never counted. */
export async function planTagging(orgId: string): Promise<TaggingPlan> {
  const [w, configured, settings, spent] = await Promise.all([
    pendingWork(orgId),
    isAiConfigured(),
    getOrgSettings(orgId),
    db.aiUsage.aggregate({ where: { orgId, createdAt: { gte: monthStartIst() }, isSample: false }, _sum: { costInr: true } }),
  ]);
  const withImage = w.todo.filter((t) => t.creative.thumbnailUrl).length;
  const est = estimateTagging({
    model: hooksModel(),
    creatives: w.todo.length,
    dimensions: w.todo.length ? Math.round(w.todo.reduce((n, t) => n + t.missing.length, 0) / w.todo.length) : w.dims.length,
    withImageShare: w.todo.length ? withImage / w.todo.length : 1,
  });
  return {
    configured,
    dimensions: w.dims.length,
    pendingCreatives: w.todo.length,
    totalCreatives: w.total,
    videoCreatives: w.usable.filter((c) => c.kind === "VIDEO").length,
    estimatedCostInr: est.costInr,
    capInr: settings.ai.monthlyCapInr,
    spentInr: Number(spent._sum.costInr ?? 0),
    model: hooksModel(),
  };
}

async function liveDeps(): Promise<TagDeps | null> {
  const key = await resolveAnthropicKey();
  if (!key) return null;
  const model = hooksModel();
  return {
    model,
    fetchImage: fetchImageSafe,
    generate: async (input, image) => {
      let tokensIn = 0;
      let tokensOut = 0;
      const base = visionTransport(key, image);
      const deps: AiDeps = {
        transport: async (req) => {
          const r = await base(req);
          tokensIn += r.usage.inputTokens;
          tokensOut += r.usage.outputTokens;
          return r;
        },
        model,
        getCapInr: async (orgId) => (await getOrgSettings(orgId)).ai.monthlyCapInr,
        getSpentInr: async (orgId) => {
          const r = await db.aiUsage.aggregate({ where: { orgId, createdAt: { gte: monthStartIst() }, isSample: false }, _sum: { costInr: true } });
          return Number(r._sum.costInr ?? 0);
        },
        record: async (row) => {
          await db.aiUsage.create({
            data: { orgId: row.orgId, feature: row.feature, model: row.model, inputTokens: row.usage.inputTokens, outputTokens: row.usage.outputTokens, costInr: row.costInr, isSample: row.isSample },
          });
        },
      };
      const result = await runStructured(deps, input);
      return { result, tokensIn, tokensOut };
    },
  };
}

/** Runs tagging for one org (called by the worker job, or inline as a fallback). Safe to call twice: cached tags are skipped. */
export async function runTaggingForOrg(orgId: string, opts: { maxCreatives?: number; userId?: string | null } = {}): Promise<{ tagged: number; failed: number; skipped: number; stoppedBy: "DONE" | "CAP" | "NOT_CONFIGURED" }> {
  const now = () => new Date().toISOString();
  // Consent can be withdrawn while a job waits in the queue.
  if (!(await getAiHooksConfig(orgId)).enabled) {
    await saveTaggingState(orgId, { status: "STOPPED", message: "AI Hooks is turned off, so nothing was tagged.", finishedAt: now() });
    return { tagged: 0, failed: 0, skipped: 0, stoppedBy: "NOT_CONFIGURED" };
  }
  const deps = await liveDeps();
  if (!deps) {
    await saveTaggingState(orgId, { status: "STOPPED", message: "AI is not set up, so nothing was tagged.", finishedAt: now() });
    return { tagged: 0, failed: 0, skipped: 0, stoppedBy: "NOT_CONFIGURED" };
  }
  const w = await pendingWork(orgId);
  const batch = w.todo.slice(0, opts.maxCreatives ?? DEFAULT_BATCH);
  let tagged = 0, failed = 0, skipped = 0, cost = 0;
  let stoppedBy: "DONE" | "CAP" = "DONE";
  let message: string | null = null;
  await saveTaggingState(orgId, { status: "RUNNING", total: batch.length, done: 0, failed: 0, skipped: 0, costInr: 0, startedAt: now(), finishedAt: null, message: null });
  for (const [i, item] of batch.entries()) {
    try {
      // Re-check right before the paid call: another run may have tagged this creative since the plan was made.
      const have = await db.aiHookTag.findMany({ where: { orgId, creativeId: item.creative.id, dimension: { in: item.missing.map((m) => m.key) } }, select: { dimension: true } });
      const haveSet = new Set(have.map((h) => h.dimension));
      const missing = item.missing.filter((m) => !haveSet.has(m.key));
      if (!missing.length) { skipped++; continue; }
      const r = await tagCreative(deps, orgId, item.creative as CreativeInput, missing);
      if (r.status === "TAGGED") {
        await db.aiHookTag.createMany({ data: r.rows.map((x) => ({ ...x, orgId })), skipDuplicates: true });
        tagged++;
        cost += r.costInr;
      } else if (r.status === "SKIPPED") skipped++;
      else if (r.status === "CAP_REACHED") {
        stoppedBy = "CAP";
        message = "Stopped because your monthly AI budget is used up. Raise it in settings to continue; nothing is lost.";
        break;
      } else {
        failed++;
        if (r.status === "FAILED" && r.permanent) {
          await db.aiHookTag.createMany({ data: failureSentinelRows(item.creative.id, missing, deps.model).map((x) => ({ ...x, orgId })), skipDuplicates: true });
        }
      }
    } catch {
      failed++;
    }
    if ((i + 1) % 5 === 0) await saveTaggingState(orgId, { done: tagged + failed + skipped, failed, skipped, costInr: Math.round(cost * 100) / 100 });
  }
  await saveTaggingState(orgId, {
    status: stoppedBy === "CAP" ? "STOPPED" : "DONE",
    done: tagged + failed + skipped,
    failed,
    skipped,
    costInr: Math.round(cost * 100) / 100,
    finishedAt: now(),
    message: message ?? (failed ? `${failed} creative(s) could not be tagged. Run again to retry them.` : null),
  });
  await logAudit({ orgId, userId: opts.userId ?? null, action: "ai-hooks.tagging.finished", entity: "AiHookTag", after: { tagged, failed, skipped, costInr: cost, stoppedBy } });
  return { tagged, failed, skipped, stoppedBy };
}

/** Queues the job. Returns false when the queue (Redis) is not reachable so the caller can fall back. */
export async function enqueueTagging(orgId: string, userId: string): Promise<boolean> {
  try {
    const add = getQueue(TAGGING_QUEUE).add("tag", { orgId, userId }, { attempts: 1, removeOnComplete: true, removeOnFail: true, jobId: `tag-${orgId}` });
    await Promise.race([add, new Promise((_, rej) => setTimeout(() => rej(new Error("queue timeout")), 3000))]);
    return true;
  } catch {
    return false;
  }
}

export async function isTaggingBusy(orgId: string): Promise<boolean> {
  const s = (await getAiHooksConfig(orgId)).tagging;
  if (s.status !== "RUNNING" && s.status !== "QUEUED") return false;
  // A run that never reported back for 30 minutes is treated as dead so the button is never stuck.
  const ref = s.startedAt ? Date.parse(s.startedAt) : 0;
  return !ref || Date.now() - ref < (s.status === "QUEUED" ? TAGGING_QUEUED_STALE_MS : TAGGING_STALE_MS);
}
