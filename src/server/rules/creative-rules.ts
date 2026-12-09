/**
 * Creative / ad rules: "pause underperforming creatives or ads" and "pause ads whose product is out of stock".
 * Pausing is status-only (no budget change). Demo connections only simulate; Meta goes through the connector with an audit log.
 */
import type { AutomationRule, Prisma, RuleRun } from "@prisma/client";
import { db } from "@/server/db";
import { logAudit } from "@/server/audit";
import { emitNotification } from "@/server/notifications/emit";
import { applyMetaChange } from "@/connectors/meta/write";
import { friendlyError } from "@/server/campaigns/manage";
import { isDemoConnectionId } from "@/server/demo/guard";
import { describeCondition, type Condition, type RuleEntityType } from "@/lib/rules/catalogues";
import { addDays } from "./conditions";
import { evaluateCatalogueConditions, longestWindow, parseCatalogueConditions, type GDay } from "./catalogue-eval";
import { istDay } from "./product-rules";

export const CREATIVE_APPROVAL_MAX_AGE_HOURS = 48;

export interface CreativeRunItem { entityId: string; name: string; why: string; adCount: number; blockedReason?: string }
export interface CreativeRunResult { dryRun: boolean; note: string; items: CreativeRunItem[]; evaluated: number; created: number; applied: number; pending: number }

export interface CreativeScope { minSpend: number; runEveryHours: number; preset?: string }
export function parseCreativeScope(raw: unknown): CreativeScope {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    minSpend: typeof o.minSpend === "number" && o.minSpend >= 0 ? o.minSpend : 0,
    runEveryHours: typeof o.runEveryHours === "number" && o.runEveryHours >= 1 && o.runEveryHours <= 720 ? Math.floor(o.runEveryHours) : 24,
    preset: typeof o.preset === "string" ? o.preset : undefined,
  };
}

/** Product handle from a landing URL such as https://shop.in/products/blue-kurta?utm=x */
export function handleFromUrl(url: string | null | undefined): string | null {
  const m = url ? /\/products\/([^/?#]+)/i.exec(url) : null;
  return m?.[1] ? decodeURIComponent(m[1]).toLowerCase() : null;
}

interface AdRow {
  id: string; externalId: string; name: string; creativeId: string | null;
  platform: "META" | "GOOGLE"; connectionId: string;
  creative: { externalId: string; name: string | null; landingUrl: string | null; firstSeenAt: Date } | null;
}

interface Snapshot {
  kind: "CREATIVE_AD";
  entity: { level: "AD" | "CREATIVE"; platform?: string };
  conditions: { text: string; actual: number | null }[];
  action: { type: string; adIds: string[] };
}

async function loadAds(rule: AutomationRule): Promise<AdRow[]> {
  const platform = rule.platform === "META" || rule.platform === "GOOGLE" ? rule.platform : { in: ["META", "GOOGLE"] as ("META" | "GOOGLE")[] };
  const ads = await db.ad.findMany({
    where: { status: "ACTIVE", adSet: { campaign: { platform, adAccount: { orgId: rule.orgId, isEnabled: true } } } },
    select: {
      id: true, externalId: true, name: true, creativeId: true,
      creative: { select: { externalId: true, name: true, landingUrl: true, firstSeenAt: true } },
      adSet: { select: { campaign: { select: { platform: true, adAccount: { select: { connectionId: true } } } } } },
    },
  });
  return ads.map((a) => ({
    id: a.id, externalId: a.externalId, name: a.name, creativeId: a.creativeId, creative: a.creative,
    platform: a.adSet.campaign.platform as "META" | "GOOGLE", connectionId: a.adSet.campaign.adAccount.connectionId,
  }));
}

async function loadAdDays(orgId: string, adExtIds: string[], today: string): Promise<Map<string, Map<string, GDay>>> {
  const since = new Date(`${addDays(today, -31)}T00:00:00Z`);
  const rows = await db.insightDaily.findMany({
    where: { orgId, level: "AD", entityExtId: { in: adExtIds }, date: { gte: since } },
    select: { entityExtId: true, date: true, spend: true, impressions: true, clicks: true, purchases: true, purchaseValue: true, videoViews3s: true, frequency: true },
  });
  const out = new Map<string, Map<string, GDay>>();
  for (const r of rows) {
    const date = r.date.toISOString().slice(0, 10);
    const m = out.get(r.entityExtId) ?? new Map<string, GDay>();
    m.set(date, {
      date, spend: Number(r.spend), impressions: Number(r.impressions), clicks: Number(r.clicks), purchases: Number(r.purchases),
      purchaseValue: Number(r.purchaseValue), videoViews3s: Number(r.videoViews3s), frequency: r.frequency == null ? null : Number(r.frequency),
    });
    out.set(r.entityExtId, m);
  }
  return out;
}

/** Merge several ads' days into one series (a creative that runs in many ads is judged as one). */
export function mergeDays(series: GDay[][]): GDay[] {
  const by = new Map<string, GDay>();
  for (const s of series) {
    for (const d of s) {
      const x = by.get(d.date);
      if (!x) { by.set(d.date, { ...d }); continue; }
      const imp = x.impressions + d.impressions;
      x.frequency = imp > 0 ? (((x.frequency ?? 0) * x.impressions) + ((d.frequency ?? 0) * d.impressions)) / imp : null;
      x.spend += d.spend; x.impressions = imp; x.clicks += d.clicks; x.purchases += d.purchases; x.purchaseValue += d.purchaseValue;
      x.videoViews3s = (x.videoViews3s ?? 0) + (d.videoViews3s ?? 0);
    }
  }
  return [...by.values()];
}

async function plan(rule: AutomationRule, now: Date): Promise<{ items: (CreativeRunItem & { snapshot: Snapshot })[]; evaluated: number; note: string }> {
  const entity = rule.entityType as RuleEntityType;
  const level: "AD" | "CREATIVE" = entity === "CREATIVE" ? "CREATIVE" : "AD";
  const conds: Condition[] = parseCatalogueConditions(entity, rule.conditions);
  if (conds.length === 0) return { items: [], evaluated: 0, note: "This rule has no valid conditions yet." };
  const scope = parseCreativeScope(rule.scope);
  const today = istDay(now);
  const ads = await loadAds(rule);
  if (ads.length === 0) return { items: [], evaluated: 0, note: "No live ads to check." };
  const days = await loadAdDays(rule.orgId, ads.map((a) => a.externalId), today);
  const longest = longestWindow(conds);

  const handles = [...new Set(ads.map((a) => handleFromUrl(a.creative?.landingUrl)).filter((h): h is string => !!h))];
  const prods = handles.length ? await db.product.findMany({ where: { store: { orgId: rule.orgId }, handle: { in: handles } }, select: { handle: true, totalInventory: true } }) : [];
  const stockBy = new Map(prods.map((p) => [p.handle.toLowerCase(), p.totalInventory]));

  const since = new Date(now.getTime() - rule.cooldownHours * 3_600_000);
  const recent = await db.ruleRun.findMany({ where: { ruleId: rule.id, status: { in: ["APPLIED", "PENDING_APPROVAL", "FAILED"] }, createdAt: { gte: since } }, select: { entityExtId: true } });
  const cool = new Set(recent.map((r) => r.entityExtId));

  // Group: AD level = one unit per ad; CREATIVE level = one unit per creative.
  const groups = new Map<string, { name: string; ads: AdRow[] }>();
  for (const a of ads) {
    if (level === "CREATIVE") {
      if (!a.creative) continue;
      const g = groups.get(a.creative.externalId) ?? { name: a.creative.name ?? a.name, ads: [] };
      g.ads.push(a); groups.set(a.creative.externalId, g);
    } else groups.set(a.externalId, { name: a.name, ads: [a] });
  }

  const items: (CreativeRunItem & { snapshot: Snapshot })[] = [];
  for (const [key, g] of groups) {
    if (cool.has(key)) continue;
    const series = g.ads.map((a) => [...(days.get(a.externalId)?.values() ?? [])]);
    const merged = mergeDays(series);
    if (longest > 0) {
      // Money guard: every day of the window must have synced data, and the unit must have spent something.
      const have = new Set(merged.filter((d) => d.date >= addDays(today, -longest) && d.date < today).map((d) => d.date)).size;
      if (have < longest) continue;
      const spent = merged.filter((d) => d.date >= addDays(today, -longest) && d.date < today).reduce((s, d) => s + d.spend, 0);
      if (spent < Math.max(scope.minSpend, 1)) continue;
    }
    const first = g.ads[0]!;
    const h = handleFromUrl(first.creative?.landingUrl);
    const stock = h && stockBy.has(h) ? stockBy.get(h)! : null;
    const needsStock = conds.some((c) => c.metric === "linkedStock");
    if (needsStock && stock == null) continue; // unknown stock never triggers a pause
    const ageDays = first.creative ? Math.floor((now.getTime() - first.creative.firstSeenAt.getTime()) / 86_400_000) : null;
    const r = evaluateCatalogueConditions(entity, conds, merged, { stock, ageDays }, today);
    if (!r.pass) continue;
    const triggers = r.results.map((x) => ({ text: describeCondition(entity, x.condition), actual: x.value }));
    items.push({
      entityId: key, name: g.name, adCount: g.ads.length, why: triggers.map((t) => t.text).join(" and "),
      snapshot: { kind: "CREATIVE_AD", entity: { level, platform: first.platform }, conditions: triggers, action: { type: rule.actionType, adIds: g.ads.map((a) => a.id) } },
    });
  }
  return { items, evaluated: groups.size, note: "" };
}

export async function dryRunCreativeRule(rule: AutomationRule, now = new Date()): Promise<CreativeRunResult> {
  const p = await plan(rule, now);
  const n = p.items.length;
  const verb = rule.actionType === "PAUSE" ? "pause" : "flag";
  return {
    dryRun: true, evaluated: p.evaluated, created: 0, applied: 0, pending: 0,
    items: p.items.map(({ snapshot: _s, ...i }) => i),
    note: p.note || (n === 0 ? `Nothing matches right now (${p.evaluated} checked).` : `This rule would ${verb} ${n} ${rule.entityType === "CREATIVE" ? "creative" : "ad"}${n > 1 ? "s" : ""}. Nothing has been changed.`),
  };
}

export async function runCreativeRule(rule: AutomationRule, opts: { now?: Date; userId?: string | null } = {}): Promise<CreativeRunResult> {
  const now = opts.now ?? new Date();
  const p = await plan(rule, now);
  const out: CreativeRunResult = { dryRun: false, evaluated: p.evaluated, created: 0, applied: 0, pending: 0, items: p.items.map(({ snapshot: _s, ...i }) => i), note: p.note };
  if (p.note) return out;
  const immediate = !rule.requireApproval || rule.actionType === "NOTIFY_ONLY";
  for (const it of p.items) {
    const run = await db.ruleRun.create({
      data: { ruleId: rule.id, entityExtId: it.entityId, entityName: it.name, status: "PENDING_APPROVAL", snapshot: it.snapshot as unknown as Prisma.InputJsonValue, message: "Waiting for approval" },
    });
    out.created++;
    if (immediate) { const r = await executeCreativeRun(rule, run, null); if (r.status === "APPLIED") out.applied++; } else out.pending++;
  }
  await db.automationRule.update({ where: { id: rule.id }, data: { lastRunAt: now } });
  out.note = out.created === 0 ? `Nothing matches right now (${p.evaluated} checked).` : out.pending > 0 ? `${out.pending} waiting for your approval.` : `${out.applied} handled.`;
  if (out.pending > 0) {
    await emitNotification({
      orgId: rule.orgId, type: "ALERT", entityType: rule.entityType === "CREATIVE" ? "CREATIVE" : "AD", entityId: rule.id,
      title: `${out.pending} ${rule.entityType === "CREATIVE" ? "creative" : "ad"}${out.pending > 1 ? "s" : ""} waiting for your OK`,
      body: `"${rule.name}" suggests pausing ${out.pending === 1 ? "one" : out.pending}. Review and approve under Rules.`,
      dedupeKey: `creative-rule:pending:${rule.id}:${istDay(now)}`,
    });
  }
  return out;
}

/** Pause one ad. Status only. Demo connections only update the local row. */
export async function pauseAd(args: { orgId: string; userId: string | null; adId: string }): Promise<{ ok: boolean; error?: string; simulated?: boolean }> {
  const ad = await db.ad.findFirst({
    where: { id: args.adId, adSet: { campaign: { adAccount: { orgId: args.orgId } } } },
    select: { id: true, externalId: true, status: true, adSet: { select: { campaign: { select: { platform: true, adAccount: { select: { connectionId: true } } } } } } },
  });
  if (!ad) return { ok: false, error: "That ad no longer exists." };
  if (ad.status !== "ACTIVE") return { ok: true };
  const { platform, adAccount } = ad.adSet.campaign;
  const audit = (action: string, extra: Record<string, unknown>) =>
    logAudit({ orgId: args.orgId, userId: args.userId, action, entity: "AD", entityId: ad.externalId, before: { status: "ACTIVE" }, after: { status: "PAUSED", ...extra } as Prisma.InputJsonValue });
  if (await isDemoConnectionId(adAccount.connectionId)) {
    await db.ad.update({ where: { id: ad.id }, data: { status: "PAUSED" } });
    await audit(`${platform.toLowerCase()}.ad.update`, { demo: true });
    return { ok: true, simulated: true };
  }
  if (platform !== "META") return { ok: false, error: "Pausing Google ads from AdPilot is not available yet. Please pause it in Google Ads." };
  try {
    await applyMetaChange(adAccount.connectionId, "AD", ad.externalId, { status: "PAUSED" });
    await db.ad.update({ where: { id: ad.id }, data: { status: "PAUSED" } }).catch(() => undefined);
    await audit("meta.ad.update", {});
    return { ok: true };
  } catch (e) {
    await logAudit({ orgId: args.orgId, userId: args.userId, action: "meta.ad.update_failed", entity: "AD", entityId: ad.externalId, after: { change: { status: "PAUSED" } } });
    return { ok: false, error: friendlyError(e) };
  }
}

/** Executes a creative/ad RuleRun (auto-apply or approval). Never throws. */
export async function executeCreativeRun(rule: AutomationRule, run: RuleRun, userId: string | null): Promise<{ status: "APPLIED" | "FAILED" | "SKIPPED"; message: string }> {
  const finish = async (status: "APPLIED" | "FAILED" | "SKIPPED", message: string) => {
    await db.ruleRun.update({ where: { id: run.id }, data: { status, message, appliedAt: status === "APPLIED" ? new Date() : null } });
    return { status, message };
  };
  try {
    const snap = run.snapshot as unknown as Snapshot | null;
    if (!snap?.action) return finish("FAILED", "Missing details for this action.");
    if (rule.actionType === "NOTIFY_ONLY") {
      await logAudit({ orgId: rule.orgId, userId, action: "rule.applied", entity: "rule", entityId: rule.id, after: { entityExtId: run.entityExtId, action: "NOTIFY_ONLY" } });
      return finish("APPLIED", "Alert sent. No changes were made on the ad platform.");
    }
    if (userId !== null && Date.now() - run.createdAt.getTime() > CREATIVE_APPROVAL_MAX_AGE_HOURS * 3_600_000) return finish("SKIPPED", "Skipped: this suggestion is more than 48 hours old. It will be re-checked on the next run.");
    if (snap.action.type !== rule.actionType || rule.actionType !== "PAUSE") return finish("SKIPPED", "Skipped: the rule was edited after this suggestion was made.");
    const live = await db.ad.findMany({ where: { id: { in: snap.action.adIds }, status: "ACTIVE", adSet: { campaign: { adAccount: { orgId: rule.orgId } } } }, select: { id: true } });
    if (live.length === 0) return finish("SKIPPED", "Skipped: already paused or removed.");
    let ok = 0; let lastErr = "";
    for (const a of live) {
      const r = await pauseAd({ orgId: rule.orgId, userId, adId: a.id });
      if (r.ok) ok++; else lastErr = r.error ?? "The ad platform did not accept the change.";
    }
    await logAudit({ orgId: rule.orgId, userId, action: "rule.applied", entity: "rule", entityId: rule.id, after: { entityExtId: run.entityExtId, paused: ok, of: live.length } });
    if (ok === live.length) return finish("APPLIED", ok === 1 ? "Paused." : `Paused ${ok} ads.`);
    return finish("FAILED", ok > 0 ? `Paused ${ok} of ${live.length} ads. ${lastErr}` : lastErr);
  } catch (e) {
    console.error("[rules] creative execute failed", e instanceof Error ? e.message : "unknown");
    return finish("FAILED", "Something went wrong. Nothing was changed.");
  }
}
