"use server";
import { randomInt } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { db } from "@/server/db";
import { logAudit } from "@/server/audit";
import { fieldCoverage, parseFeed } from "@/lib/feeds/parse";
import type { ActionResult, ParseSummary } from "@/lib/feeds/types";
import { checkFeedUrl, safeFetchFeed } from "./fetch";

const RATE_LIMIT = 6; // runs per org per minute
const SAMPLE_ROWS = 20;
const MAX_IN_FLIGHT = 2; // concurrent outbound debug runs per org (per process)
const slots = new Map<string, { starts: number[]; inFlight: number }>();

/** Synchronous reservation (no await between check and increment), so concurrent calls cannot all pass. */
function reserve(orgId: string): (() => void) | null {
  const now = Date.now();
  const e = slots.get(orgId) ?? { starts: [], inFlight: 0 };
  e.starts = e.starts.filter((t) => now - t < 60_000);
  if (e.starts.length >= RATE_LIMIT || e.inFlight >= MAX_IN_FLIGHT) { slots.set(orgId, e); return null; }
  e.starts.push(now); e.inFlight++; slots.set(orgId, e);
  return () => { e.inFlight = Math.max(0, e.inFlight - 1); };
}
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

function newParseId(): string {
  let s = "";
  for (let i = 0; i < 8; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return `PRS-${s.slice(0, 4)}-${s.slice(4)}`;
}

const clip = (r: Record<string, string>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.length > 200 ? v.slice(0, 200) + "..." : v]));

async function store(orgId: string, inputUrl: string, status: string, summary: Omit<ParseSummary, "parseId" | "createdAt">): Promise<ParseSummary> {
  for (let i = 0; i < 5; i++) {
    const parseId = newParseId();
    try {
      const row = await db.feedParseRun.create({ data: { orgId, parseId, inputUrl: inputUrl.slice(0, 500), status, summary: summary as unknown as Prisma.InputJsonValue } });
      return { ...summary, parseId, createdAt: row.createdAt.toISOString() };
    } catch (e) {
      if (i === 4) throw e; // parseId collision is retried; anything else on the last try is thrown
    }
  }
  throw new Error("unreachable");
}

const emptySummary = (inputUrl: string, errors: string[]): Omit<ParseSummary, "parseId" | "createdAt"> => ({
  inputUrl, fetchedUrl: "", format: "unknown", rowCount: 0, bytes: 0, columns: [], coverage: [], sample: [], errors, warnings: [], truncated: false, usedStoreFallback: false,
});

/** Parse a store URL or feed URL. SSRF-guarded, rate limited, keeps only a 20-row sample (never the response body). */
export async function debugUrl(input: string): Promise<ActionResult<{ summary: ParseSummary }>> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: "You do not have permission to do this." };
  const release = reserve(ctx.orgId);
  if (!release) return { ok: false, error: "You are checking feeds very quickly. Wait a minute and try again." };
  try { return await debugUrlInner(ctx, input); } finally { release(); }
}

async function debugUrlInner(ctx: Awaited<ReturnType<typeof requireOrgContext>>, input: string): Promise<ActionResult<{ summary: ParseSummary }>> {
  const recent = await db.feedParseRun.count({ where: { orgId: ctx.orgId, createdAt: { gte: new Date(Date.now() - 60_000) } } });
  if (recent >= RATE_LIMIT) return { ok: false, error: "You are checking feeds very quickly. Wait a minute and try again." };

  const raw = String(input ?? "").trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : raw ? `https://${raw}` : "";
  const chk = checkFeedUrl(withScheme);
  if (!chk.ok) {
    const s = await store(ctx.orgId, raw.slice(0, 200), "BLOCKED", emptySummary(raw.slice(0, 200), [chk.error]));
    await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "feed.debug", entity: "FeedParseRun", entityId: s.parseId, after: { status: "BLOCKED" } });
    return { ok: true, summary: s };
  }

  let usedStoreFallback = false;
  let fetched = await safeFetchFeed(chk.url.toString(), { allowHtml: true });
  let parsed = fetched.ok ? parseFeed(fetched.text, fetched.contentType, { origin: chk.url.origin }) : null;
  if (fetched.ok && parsed && parsed.format === "unknown") {
    // A web page: try the public Shopify product list of the same store.
    const alt = await safeFetchFeed(`${chk.url.origin}/products.json?limit=250`);
    if (alt.ok) {
      const p2 = parseFeed(alt.text, alt.contentType, { origin: chk.url.origin });
      if (p2.rows.length) { fetched = alt; parsed = p2; usedStoreFallback = true; }
    }
  }

  let summary: Omit<ParseSummary, "parseId" | "createdAt">;
  let status = "OK";
  if (!fetched.ok || !parsed) {
    status = "FAILED";
    summary = emptySummary(chk.url.toString(), [fetched.ok ? "No products found." : fetched.error]);
  } else {
    const errors = [...parsed.errors];
    if (parsed.format === "unknown") errors.push("This looks like a web page, not a product feed, and it does not look like a Shopify store. Paste a link to a CSV, XML or JSON feed.");
    if (errors.length && parsed.rows.length === 0) status = "FAILED";
    else if (errors.length || parsed.warnings.length) status = "WARN";
    summary = {
      inputUrl: chk.url.toString(), fetchedUrl: fetched.finalUrl, format: parsed.format, rowCount: parsed.rows.length, bytes: fetched.bytes,
      columns: parsed.columns, coverage: fieldCoverage(parsed.columns, parsed.rows), sample: parsed.rows.slice(0, SAMPLE_ROWS).map(clip),
      errors, warnings: parsed.warnings, truncated: parsed.truncated, usedStoreFallback,
    };
    if (usedStoreFallback) summary.warnings.unshift("That address is a web page, so we read the store's public product list instead (limited to 250 products).");
  }
  const saved = await store(ctx.orgId, chk.url.toString(), status, summary);
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "feed.debug", entity: "FeedParseRun", entityId: saved.parseId, after: { status, rows: saved.rowCount } });
  return { ok: true, summary: saved };
}

export async function lookupParse(parseId: string): Promise<ActionResult<{ summary: ParseSummary }>> {
  const ctx = await requireOrgContext();
  const id = String(parseId ?? "").trim().toUpperCase();
  if (!/^PRS-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(id)) return { ok: false, error: "That Parse ID does not look right. It looks like PRS-ABCD-2345." };
  const row = await db.feedParseRun.findFirst({ where: { parseId: id, orgId: ctx.orgId } });
  if (!row) return { ok: false, error: "No parse result was found with that ID in your workspace." };
  return { ok: true, summary: { ...(row.summary as unknown as Omit<ParseSummary, "parseId" | "createdAt">), parseId: row.parseId, createdAt: row.createdAt.toISOString() } };
}
