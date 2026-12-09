import { db } from "@/server/db";
import { orgHasDemoData } from "@/server/demo/guard";
import { toSafeCsv, safeFilename } from "@/lib/feeds/export";
import type { Channel } from "@/lib/feeds/schema";
import type { FeedSummary, FeedLogRow, SourceKind } from "@/lib/feeds/types";
import { loadConfig, loadSource, runPipeline, writeLog } from "./pipeline";
import { ensureDemoFeed } from "./demo";

/** Safe label for the UI: never exposes uploaded file contents or URL query strings. */
function sourceLabel(kind: string, ref: string | null, storeName?: string): string {
  if (kind === "SHOPIFY") return storeName ?? "All connected Shopify stores";
  if (kind === "CSV") return "Uploaded file";
  try { const u = new URL(ref ?? ""); return `${u.host}${u.pathname.length > 30 ? u.pathname.slice(0, 30) + "..." : u.pathname}`; } catch { return "Feed link"; }
}

export async function listFeedsForOrg(orgId: string): Promise<FeedSummary[]> {
  if (await orgHasDemoData(orgId)) await ensureDemoFeed(orgId).catch((e) => console.error("[feeds] demo seed failed", e instanceof Error ? e.message : e));
  const feeds = await db.feed.findMany({
    where: { orgId },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, sourceKind: true, status: true, lastFetchAt: true, lastRowCount: true, createdAt: true, sourceRef: true },
  });
  return feeds.map((f) => ({
    id: f.id, name: f.name, sourceKind: f.sourceKind as SourceKind,
    sourceLabel: sourceLabel(f.sourceKind, f.sourceKind === "URL" ? f.sourceRef : null),
    status: f.status, lastFetchAt: f.lastFetchAt?.toISOString() ?? null, lastRowCount: f.lastRowCount, createdAt: f.createdAt.toISOString(),
  }));
}

export async function getFeedDetail(orgId: string, id: string) {
  const f = await db.feed.findFirst({ where: { id, orgId }, select: { id: true, name: true, sourceKind: true, sourceRef: true, status: true, lastFetchAt: true, lastRowCount: true, createdAt: true } });
  if (!f) return null;
  let storeName: string | undefined;
  if (f.sourceKind === "SHOPIFY" && f.sourceRef) {
    const s = await db.store.findFirst({ where: { id: f.sourceRef, orgId }, select: { shopName: true, shopDomain: true } });
    storeName = s?.shopName ?? s?.shopDomain;
  }
  const [cfg, logs] = await Promise.all([
    loadConfig(orgId, id),
    db.feedLog.findMany({ where: { feedId: id, orgId }, orderBy: { createdAt: "desc" }, take: 100 }),
  ]);
  const summary: FeedSummary = {
    id: f.id, name: f.name, sourceKind: f.sourceKind as SourceKind, sourceLabel: sourceLabel(f.sourceKind, f.sourceKind === "URL" ? f.sourceRef : null, storeName),
    status: f.status, lastFetchAt: f.lastFetchAt?.toISOString() ?? null, lastRowCount: f.lastRowCount, createdAt: f.createdAt.toISOString(),
  };
  const logRows: FeedLogRow[] = logs.map((l) => ({ id: l.id, step: l.step, level: l.level, message: l.message, createdAt: l.createdAt.toISOString() }));
  return { feed: summary, cfg, logs: logRows };
}

/** Builds the mapped CSV for a channel. Org id comes from the server session, never from the client. */
export async function buildChannelCsv(orgId: string, feedId: string, channel: Channel): Promise<{ ok: true; csv: string; filename: string; rows: number; warnings: string[] } | { ok: false; error: string }> {
  const feed = await db.feed.findFirst({ where: { id: feedId, orgId }, select: { id: true, orgId: true, name: true, sourceKind: true, sourceRef: true } });
  if (!feed) return { ok: false, error: "Feed not found." };
  const [{ parsed }, cfg] = await Promise.all([loadSource(feed), loadConfig(orgId, feedId)]);
  if (parsed.errors.length && parsed.rows.length === 0) return { ok: false, error: parsed.errors[0]! };
  const src = { ...parsed, rows: parsed.rows.filter((r) => !(r._excluded ?? "").split(",").includes(channel)) };
  const res = runPipeline(src, cfg, channel, { full: true, sampleSize: 0 });
  const rows = res.channelRows ?? [];
  const csv = toSafeCsv(res.channelColumns ?? [], rows);
  await writeLog(feedId, orgId, "PUBLISH", "INFO", `Prepared ${channel === "GOOGLE" ? "Google" : "Meta"} CSV with ${rows.length.toLocaleString("en-IN")} products.`);
  return { ok: true, csv, rows: rows.length, filename: safeFilename(`${feed.name}-${channel.toLowerCase()}`), warnings: res.completeness?.warnings ?? [] };
}
