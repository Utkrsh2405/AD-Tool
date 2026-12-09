import { z } from "zod";
/**
 * Pure helpers for the Creative Manager ads list (no DB, unit-tested).
 *
 * Ad.kind mapping (documented, shown in the UI):
 *   Custom  = IMAGE, VIDEO (or unknown): single creatives you made yourself
 *   Smart   = CAROUSEL: multi-card ads the platform arranges
 *   Dynamic = CATALOG: ads built automatically from your product catalogue
 */
export type AdGroup = "custom" | "smart" | "dynamic";
export type StatusTab = "all" | "active" | "paused" | "pending" | "rejected" | "archived";

export const GROUP_LABEL: Record<AdGroup, string> = { custom: "Custom", smart: "Smart", dynamic: "Dynamic" };
export const STATUS_LABEL: Record<StatusTab, string> = {
  all: "All", active: "Active", paused: "Paused", pending: "Pending", rejected: "Rejected", archived: "Archived",
};

export function adGroup(kind: string | null | undefined): AdGroup {
  if (kind === "CATALOG") return "dynamic";
  if (kind === "CAROUSEL") return "smart";
  return "custom";
}

/** UNKNOWN status only appears under "All". */
export function statusTab(status: string): StatusTab | null {
  switch (status) {
    case "ACTIVE": return "active";
    case "PAUSED": return "paused";
    case "PENDING_REVIEW": return "pending";
    case "DISAPPROVED": return "rejected";
    case "ARCHIVED": return "archived";
    default: return null;
  }
}

export interface AdListRow {
  id: string; externalId: string; platform: "META" | "GOOGLE"; name: string; status: string; kind: string | null;
  thumbnailUrl: string | null; primaryText: string | null; headline: string | null; cta: string | null; landingUrl: string | null;
  campaignName: string; firstSeenAt: string | null;
  spend: number; impressions: number; clicks: number; purchaseValue: number;
  /** True when edits are simulated (demo connection). Real ad accounts are read-only here. */
  canWrite: boolean;
}

export type DurationBucket = "" | "new" | "month" | "quarter" | "old";
export interface AdFilters {
  group?: AdGroup; status?: StatusTab; kind?: string; duration?: DurationBucket; platform?: string;
  roas?: "" | "below1" | "1to2" | "above2"; search?: string;
}

export const ctr = (r: Pick<AdListRow, "clicks" | "impressions">) => (r.impressions > 0 ? r.clicks / r.impressions : null);
export const cpc = (r: Pick<AdListRow, "clicks" | "spend">) => (r.clicks > 0 ? r.spend / r.clicks : null);
export const roas = (r: Pick<AdListRow, "spend" | "purchaseValue">) => (r.spend > 0 ? r.purchaseValue / r.spend : null);

export function durationBucket(firstSeen: string | null, now: Date): DurationBucket {
  if (!firstSeen) return "";
  const days = (now.getTime() - new Date(firstSeen).getTime()) / 86_400_000;
  return days < 7 ? "new" : days < 30 ? "month" : days < 90 ? "quarter" : "old";
}

export function matches(r: AdListRow, f: AdFilters, now: Date): boolean {
  if (f.group && adGroup(r.kind) !== f.group) return false;
  if (f.status && f.status !== "all" && statusTab(r.status) !== f.status) return false;
  if (f.kind && (r.kind ?? "IMAGE") !== f.kind) return false;
  if (f.platform && r.platform !== f.platform) return false;
  if (f.duration && durationBucket(r.firstSeenAt, now) !== f.duration) return false;
  if (f.roas) {
    const x = roas(r);
    if (x === null) return false;
    if (f.roas === "below1" && !(x < 1)) return false;
    if (f.roas === "1to2" && !(x >= 1 && x < 2)) return false;
    if (f.roas === "above2" && !(x >= 2)) return false;
  }
  if (f.search) {
    const q = f.search.toLowerCase();
    if (!`${r.name} ${r.headline ?? ""} ${r.campaignName}`.toLowerCase().includes(q)) return false;
  }
  return true;
}

/** Status-tab counts for rows already narrowed by every filter except status. */
export function statusCounts(rows: AdListRow[]): Record<StatusTab, number> {
  const c: Record<StatusTab, number> = { all: rows.length, active: 0, paused: 0, pending: 0, rejected: 0, archived: 0 };
  for (const r of rows) { const t = statusTab(r.status); if (t) c[t]++; }
  return c;
}

export function groupCounts(rows: AdListRow[]): Record<AdGroup, number> {
  const c: Record<AdGroup, number> = { custom: 0, smart: 0, dynamic: 0 };
  for (const r of rows) c[adGroup(r.kind)]++;
  return c;
}

/** Adds UTM parameters to a landing URL, keeping existing query params. Returns null for an invalid URL. */
export function withUtm(url: string | null, utm: { source?: string; medium?: string; campaign?: string; content?: string }): string | null {
  if (!url) return null;
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  for (const [k, v] of Object.entries(utm)) if (v && v.trim()) u.searchParams.set(`utm_${k}`, v.trim());
  return u.toString();
}

export type BulkOp =
  | { type: "status"; status: "ACTIVE" | "PAUSED" }
  | { type: "prefix"; prefix: string }
  | { type: "utm"; source?: string; medium?: string; campaign?: string; content?: string };

const short = z.string().max(200);
export const adStatusSchema = z.enum(["ACTIVE", "PAUSED"]);
export const adIdSchema = z.string().min(1).max(60);
export const bulkIdsSchema = z.array(adIdSchema).max(50);
export const bulkOpSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("status"), status: adStatusSchema }),
  z.object({ type: z.literal("prefix"), prefix: short }),
  z.object({ type: z.literal("utm"), source: short.optional(), medium: short.optional(), campaign: short.optional(), content: short.optional() }),
]);
export const adEditSchema = z.object({ name: short.optional(), primaryText: z.string().max(5000).optional(), headline: short.optional(), cta: z.string().max(100).optional(), landingUrl: z.string().max(2000).optional() });

export interface BulkPreview { id: string; name: string; before: string; after: string; skip?: string }

export function previewBulk(rows: AdListRow[], op: BulkOp): BulkPreview[] {
  return rows.map((r) => {
    if (op.type === "status") {
      const cur = r.status === "ACTIVE" ? "Active" : r.status === "PAUSED" ? "Paused" : r.status;
      const next = op.status === "ACTIVE" ? "Active" : "Paused";
      if (r.status !== "ACTIVE" && r.status !== "PAUSED") return { id: r.id, name: r.name, before: cur, after: cur, skip: "Only active or paused ads can be switched." };
      return { id: r.id, name: r.name, before: cur, after: next, skip: r.status === op.status ? `Already ${next.toLowerCase()}` : undefined };
    }
    if (op.type === "prefix") {
      const p = op.prefix.trim();
      if (!p) return { id: r.id, name: r.name, before: r.name, after: r.name, skip: "Enter a prefix." };
      const has = r.name.startsWith(p);
      return { id: r.id, name: r.name, before: r.name, after: has ? r.name : `${p} ${r.name}`.slice(0, 200), skip: has ? "Already has this prefix" : undefined };
    }
    const next = withUtm(r.landingUrl, op);
    return { id: r.id, name: r.name, before: r.landingUrl ?? "(no link)", after: next ?? r.landingUrl ?? "(no link)", skip: next ? undefined : "No valid landing link to tag." };
  });
}
