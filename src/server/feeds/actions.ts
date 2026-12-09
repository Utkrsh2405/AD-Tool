"use server";
import { revalidatePath } from "next/cache";
import type { Prisma, Role } from "@prisma/client";
import { requireOrgContext, type OrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { db } from "@/server/db";
import { logAudit } from "@/server/audit";
import { sendEmail } from "@/server/notify";
import { validateCondition, type AttrRule, type FeedFilterConfig } from "@/lib/feeds/rules";
import { ATTRIBUTE_KEYS, CHANNEL_FIELDS, type Channel } from "@/lib/feeds/schema";
import type { ActionResult, FeedLogRow, PipelineResult } from "@/lib/feeds/types";
import { checkFeedUrl } from "./fetch";
import { CSV_PREFIX, MAX_CSV_UPLOAD, loadConfig, loadSource, runPipeline, writeLog } from "./pipeline";
import { buildChannelCsv } from "./queries";

const MAX_FEEDS = 25;
const MAX_FILTERS = 10;
const MAX_RULES = 50;

async function guard(min: Role): Promise<{ ctx: OrgContext } | { error: string }> {
  const ctx = await requireOrgContext();
  return hasRole(ctx.role, min) ? { ctx } : { error: "You do not have permission to do this." };
}

async function ownFeed(orgId: string, id: string) {
  return db.feed.findFirst({ where: { id, orgId }, select: { id: true, orgId: true, name: true, sourceKind: true, sourceRef: true, status: true } });
}

const bust = (id?: string) => {
  revalidatePath("/catalog-manager/feeds");
  if (id) revalidatePath(`/catalog-manager/feeds/${id}`);
  revalidatePath("/catalog-manager/mapping");
};

export async function createFeed(input: { name: string; sourceKind: "SHOPIFY" | "URL" | "CSV"; sourceRef?: string; csvText?: string }): Promise<ActionResult<{ id: string }>> {
  const g = await guard("MARKETER");
  if ("error" in g) return { ok: false, error: g.error };
  const { ctx } = g;
  const name = String(input.name ?? "").trim();
  if (!name || name.length > 80) return { ok: false, error: "Give your feed a name (up to 80 characters)." };
  if ((await db.feed.count({ where: { orgId: ctx.orgId } })) >= MAX_FEEDS) return { ok: false, error: `You can have up to ${MAX_FEEDS} feeds.` };
  let sourceRef: string | null = null;
  if (input.sourceKind === "URL") {
    const u = checkFeedUrl(String(input.sourceRef ?? ""));
    if (!u.ok) return { ok: false, error: u.error };
    sourceRef = u.url.toString();
  } else if (input.sourceKind === "CSV") {
    const t = String(input.csvText ?? "");
    if (!t.trim()) return { ok: false, error: "Choose a file to upload." };
    if (Buffer.byteLength(t) > MAX_CSV_UPLOAD) return { ok: false, error: "That file is bigger than 5 MB." };
    sourceRef = CSV_PREFIX + t;
  } else if (input.sourceKind === "SHOPIFY") {
    const storeId = input.sourceRef?.trim();
    if (storeId) {
      const s = await db.store.findFirst({ where: { id: storeId, orgId: ctx.orgId }, select: { id: true } });
      if (!s) return { ok: false, error: "That store was not found." };
      sourceRef = s.id;
    }
  } else return { ok: false, error: "Pick where the products come from." };
  const feed = await db.feed.create({ data: { orgId: ctx.orgId, name, sourceKind: input.sourceKind, sourceRef } });
  await writeLog(feed.id, ctx.orgId, "FETCH", "INFO", `Feed created from ${input.sourceKind === "SHOPIFY" ? "your Shopify store" : input.sourceKind === "URL" ? "a feed link" : "an uploaded file"}.`);
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "feed.create", entity: "Feed", entityId: feed.id, after: { name, sourceKind: input.sourceKind } });
  bust();
  return { ok: true, id: feed.id };
}

export async function deleteFeed(id: string): Promise<ActionResult> {
  const g = await guard("ADMIN");
  if ("error" in g) return { ok: false, error: g.error };
  const f = await ownFeed(g.ctx.orgId, id);
  if (!f) return { ok: false, error: "Feed not found." };
  await db.feed.delete({ where: { id } });
  await logAudit({ orgId: g.ctx.orgId, userId: g.ctx.userId, action: "feed.delete", entity: "Feed", entityId: id, before: { name: f.name } });
  bust();
  return { ok: true };
}

export async function renameFeed(id: string, name: string): Promise<ActionResult> {
  const g = await guard("MARKETER");
  if ("error" in g) return { ok: false, error: g.error };
  const n = name.trim();
  if (!n || n.length > 80) return { ok: false, error: "Give your feed a name (up to 80 characters)." };
  const r = await db.feed.updateMany({ where: { id, orgId: g.ctx.orgId }, data: { name: n } });
  if (!r.count) return { ok: false, error: "Feed not found." };
  await logAudit({ orgId: g.ctx.orgId, userId: g.ctx.userId, action: "feed.update", entity: "Feed", entityId: id, after: { name: n } });
  bust(id);
  return { ok: true };
}

/** Step 1: pull the products and report what was found. */
export async function pullFeed(feedId: string): Promise<ActionResult<{ result: PipelineResult }>> {
  const g = await guard("MARKETER");
  if ("error" in g) return { ok: false, error: g.error };
  const { ctx } = g;
  const feed = await ownFeed(ctx.orgId, feedId);
  if (!feed) return { ok: false, error: "Feed not found." };
  const { parsed, note } = await loadSource(feed);
  if (parsed.errors.length && parsed.rows.length === 0) {
    for (const e of parsed.errors) await writeLog(feedId, ctx.orgId, "FETCH", "ERROR", e);
    await db.feed.update({ where: { id: feedId }, data: { status: "ERROR", lastFetchAt: new Date() } });
    bust(feedId);
    return { ok: false, error: parsed.errors[0]! };
  }
  await writeLog(feedId, ctx.orgId, "FETCH", "INFO", `${note} Found ${parsed.rows.length.toLocaleString("en-IN")} rows and ${parsed.columns.length} columns.`);
  for (const w of parsed.warnings.slice(0, 10)) await writeLog(feedId, ctx.orgId, "FETCH", "WARN", w);
  for (const e of parsed.errors.slice(0, 5)) await writeLog(feedId, ctx.orgId, "FETCH", "ERROR", e);
  await db.feed.update({ where: { id: feedId }, data: { lastFetchAt: new Date(), lastRowCount: parsed.rows.length, status: "ACTIVE" } });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "feed.pull", entity: "Feed", entityId: feedId, after: { rows: parsed.rows.length } });
  const cfg = await loadConfig(ctx.orgId, feedId);
  const result = runPipeline(parsed, { ...cfg, filters: [] });
  bust(feedId);
  return { ok: true, result };
}

export async function saveFilters(feedId: string, filters: FeedFilterConfig[]): Promise<ActionResult> {
  const g = await guard("MARKETER");
  if ("error" in g) return { ok: false, error: g.error };
  const { ctx } = g;
  if (!(await ownFeed(ctx.orgId, feedId))) return { ok: false, error: "Feed not found." };
  if (!Array.isArray(filters) || filters.length > MAX_FILTERS) return { ok: false, error: `Use up to ${MAX_FILTERS} filters.` };
  const clean: { mode: string; tree: unknown }[] = [];
  for (const f of filters) {
    if (f.mode !== "include" && f.mode !== "exclude") return { ok: false, error: "Each filter must keep or remove products." };
    const v = validateCondition(f.tree);
    if (!v.ok) return { ok: false, error: v.error };
    if (v.tree.rules.length === 0) continue;
    clean.push({ mode: f.mode, tree: v.tree });
  }
  await db.$transaction([
    db.feedFilter.deleteMany({ where: { feedId, orgId: ctx.orgId } }),
    ...clean.map((c) => db.feedFilter.create({ data: { feedId, orgId: ctx.orgId, config: c as unknown as Prisma.InputJsonValue } })),
  ]);
  await writeLog(feedId, ctx.orgId, "FILTER", "INFO", clean.length ? `Saved ${clean.length} filter${clean.length === 1 ? "" : "s"}.` : "Removed all filters. Every product is included.");
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "feed.filters.save", entity: "Feed", entityId: feedId, after: { count: clean.length } });
  bust(feedId);
  return { ok: true };
}

export async function saveMapping(feedId: string, channel: "SOURCE" | Channel, mapping: Record<string, string>): Promise<ActionResult> {
  const g = await guard("MARKETER");
  if ("error" in g) return { ok: false, error: g.error };
  const { ctx } = g;
  if (!(await ownFeed(ctx.orgId, feedId))) return { ok: false, error: "Feed not found." };
  if (channel !== "SOURCE" && channel !== "GOOGLE" && channel !== "META") return { ok: false, error: "Unknown channel." };
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(mapping ?? {})) {
    if (typeof v !== "string" || !v || v.length > 120) continue;
    if (channel === "SOURCE") { if (ATTRIBUTE_KEYS.includes(k)) clean[k] = v; }
    else if (CHANNEL_FIELDS[channel].some((f) => f.key === k) && /^[a-z0-9_]{1,60}$/.test(v)) clean[k] = v;
  }
  const data = (channel === "SOURCE" ? { columns: clean } : { fields: clean }) as unknown as Prisma.InputJsonValue;
  const existing = await db.feedMapping.findFirst({ where: { feedId, orgId: ctx.orgId, channel } });
  if (existing) await db.feedMapping.update({ where: { id: existing.id }, data: { mapping: data } });
  else await db.feedMapping.create({ data: { feedId, orgId: ctx.orgId, channel, mapping: data } });
  await writeLog(feedId, ctx.orgId, "MAP", "INFO", channel === "SOURCE" ? `Saved column mapping (${Object.keys(clean).length} attributes).` : `Saved ${channel === "GOOGLE" ? "Google" : "Meta"} field mapping.`);
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "feed.mapping.save", entity: "Feed", entityId: feedId, after: { channel, fields: Object.keys(clean).length } });
  bust(feedId);
  return { ok: true };
}

export async function saveAttributeRules(feedId: string, rules: Omit<AttrRule, "id">[]): Promise<ActionResult> {
  const g = await guard("MARKETER");
  if ("error" in g) return { ok: false, error: g.error };
  const { ctx } = g;
  if (!(await ownFeed(ctx.orgId, feedId))) return { ok: false, error: "Feed not found." };
  if (!Array.isArray(rules) || rules.length > MAX_RULES) return { ok: false, error: `Use up to ${MAX_RULES} rules.` };
  const rows: Prisma.AttributeRuleCreateManyInput[] = [];
  for (const [i, r] of rules.entries()) {
    const name = String(r.name ?? "").trim().slice(0, 80) || `Rule ${i + 1}`;
    const attr = String(r.setAttribute ?? "").trim();
    if (!/^[a-z][a-z0-9_]{0,59}$/.test(attr)) return { ok: false, error: `Rule "${name}": pick which attribute to set.` };
    const v = validateCondition(r.condition);
    if (!v.ok) return { ok: false, error: `Rule "${name}": ${v.error}` };
    const value = String(r.setValue ?? "");
    if (value.length > 500) return { ok: false, error: `Rule "${name}": the value is too long.` };
    rows.push({ orgId: ctx.orgId, feedId, name, priority: i * 10, condition: v.tree as unknown as Prisma.InputJsonValue, setAttribute: attr, setValue: value, isEnabled: r.isEnabled !== false });
  }
  await db.$transaction([db.attributeRule.deleteMany({ where: { feedId, orgId: ctx.orgId } }), db.attributeRule.createMany({ data: rows })]);
  await writeLog(feedId, ctx.orgId, "MAP", "INFO", `Saved ${rows.length} attribute rule${rows.length === 1 ? "" : "s"}.`);
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "feed.rules.save", entity: "Feed", entityId: feedId, after: { count: rows.length } });
  bust(feedId);
  return { ok: true };
}

/** Preview the whole pipeline on the first rows. Does not write anything except a read. */
export async function previewFeed(feedId: string, channel?: Channel): Promise<ActionResult<{ result: PipelineResult }>> {
  const g = await guard("ANALYST");
  if ("error" in g) return { ok: false, error: g.error };
  const feed = await ownFeed(g.ctx.orgId, feedId);
  if (!feed) return { ok: false, error: "Feed not found." };
  const [{ parsed }, cfg] = await Promise.all([loadSource(feed), loadConfig(g.ctx.orgId, feedId)]);
  if (parsed.errors.length && parsed.rows.length === 0) return { ok: false, error: parsed.errors[0]! };
  const result = runPipeline(parsed, cfg, channel === "GOOGLE" || channel === "META" ? channel : undefined);
  return { ok: true, result };
}

export async function getFeedLogs(feedId: string, step?: string): Promise<ActionResult<{ logs: FeedLogRow[] }>> {
  const g = await guard("VIEWER");
  if ("error" in g) return { ok: false, error: g.error };
  const logs = await db.feedLog.findMany({
    where: { feedId, orgId: g.ctx.orgId, ...(step ? { step } : {}) },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return { ok: true, logs: logs.map((l) => ({ id: l.id, step: l.step, level: l.level, message: l.message, createdAt: l.createdAt.toISOString() })) };
}

/** Emails the mapped CSV to the signed-in user only. */
export async function emailFeedCsv(feedId: string, channel: Channel): Promise<ActionResult<{ to: string }>> {
  const g = await guard("MARKETER");
  if ("error" in g) return { ok: false, error: g.error };
  if (channel !== "GOOGLE" && channel !== "META") return { ok: false, error: "Unknown channel." };
  const user = await db.user.findUnique({ where: { id: g.ctx.userId }, select: { email: true } });
  if (!user?.email) return { ok: false, error: "Your account has no email address." };
  const built = await buildChannelCsv(g.ctx.orgId, feedId, channel);
  if (!built.ok) return { ok: false, error: built.error };
  const sent = await sendEmail({
    to: [user.email],
    subject: `Your ${channel === "GOOGLE" ? "Google" : "Meta"} product feed (${built.rows} products)`,
    html: `<p>Your mapped product feed is attached (${built.rows} products).</p>`,
    attachments: [{ filename: built.filename, content: Buffer.from("﻿" + built.csv, "utf8") }],
  });
  await logAudit({ orgId: g.ctx.orgId, userId: g.ctx.userId, action: "feed.email", entity: "Feed", entityId: feedId, after: { channel, rows: built.rows, sent: sent.ok } });
  if (!sent.ok) return { ok: false, error: sent.error === "Email is not set up yet" ? "Email is not set up yet. Download the file instead." : "We could not send the email. Download the file instead." };
  return { ok: true, to: user.email };
}
