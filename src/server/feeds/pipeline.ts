import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { parseFeed, type ParseResult } from "@/lib/feeds/parse";
import { applyAttributeRules, applyFilters, validateCondition, type AttrRule, type FeedFilterConfig } from "@/lib/feeds/rules";
import { buildChannelRow, checkCompleteness, CHANNEL_FIELDS, defaultChannelMap, mapSourceRow, suggestColumnMap, type Channel } from "@/lib/feeds/schema";
import type { FeedConfig, PipelineResult } from "@/lib/feeds/types";
import { safeFetchFeed } from "./fetch";
import { loadOverrides } from "@/server/catalog-manager/overrides/store";
import { applyOverrides, isExcludedOn } from "@/lib/catalog-manager/overrides/apply";

export const CSV_PREFIX = "csv:";
export const MAX_CSV_UPLOAD = 5 * 1024 * 1024;

export async function writeLog(feedId: string, orgId: string, step: "FETCH" | "FILTER" | "MAP" | "PUBLISH", level: "INFO" | "WARN" | "ERROR", message: string, detail?: Prisma.InputJsonValue) {
  try {
    await db.feedLog.create({ data: { feedId, orgId, step, level, message: message.slice(0, 500), detail } });
  } catch (e) {
    console.error("[feeds] log failed", e instanceof Error ? e.message : e);
  }
}

/** Shopify products already synced into AdPilot become one feed row per variant. */
async function loadShopify(orgId: string, storeId: string | null): Promise<ParseResult> {
  const products = await db.product.findMany({
    where: { status: "ACTIVE", store: { orgId, ...(storeId ? { id: storeId } : {}) } },
    take: 20000,
    orderBy: { title: "asc" },
    include: { variants: true, store: { select: { shopDomain: true, currency: true } } },
  });
  const rows: Record<string, string>[] = [];
  const ovs = await loadOverrides(orgId, products.map((p) => p.id));
  for (const p of products) {
    const vs = p.variants.length ? p.variants : [null];
    for (const v of vs) {
      const qty = v ? v.inventoryQty : p.totalInventory;
      rows.push({
        id: v?.sku || v?.shopifyId || p.shopifyId,
        item_group_id: p.shopifyId,
        title: p.title,
        description: "",
        link: `https://${p.store.shopDomain}/products/${p.handle}`,
        image_link: p.imageUrl ?? "",
        price: String(v ? v.price : p.minPrice),
        sale_price: v?.compareAtPrice && Number(v.compareAtPrice) > Number(v.price) ? String(v.price) : "",
        availability: qty > 0 ? "in stock" : "out of stock",
        quantity: String(qty),
        brand: p.vendor ?? "",
        product_type: p.productType ?? "",
        tags: p.tags.join(", "),
        gtin: v?.barcode ?? "",
        variant_title: v?.title ?? "",
        status: p.status,
      });
      // price semantics: when a compare-at price exists the regular price is the compare-at price.
      if (v?.compareAtPrice && Number(v.compareAtPrice) > Number(v.price)) {
        const last = rows[rows.length - 1]!;
        last.price = String(v.compareAtPrice);
        last.sale_price = String(v.price);
      }
      // Catalog Manager overrides (never written back to Shopify). Price override only when all variants share one price.
      const ov = ovs.get(p.id);
      if (ov?.length) {
        const last = rows[rows.length - 1]!;
        const single = new Set(p.variants.map((x) => Number(x.price))).size <= 1;
        const r = applyOverrides({ title: last.title!, description: last.description, price: Number(last.price) || 0, imageUrl: last.image_link, brand: last.brand, availability: last.availability === "in stock" ? "in stock" : "out of stock", customLabels: [] }, single ? ov : ov.filter((x) => x.field !== "PRICE_OVERRIDE"));
        last.title = r.product.title; last.description = r.product.description ?? ""; last.image_link = r.product.imageUrl ?? ""; last.brand = r.product.brand ?? ""; last.availability = r.product.availability;
        if (r.applied.includes("PRICE_OVERRIDE")) { last.price = String(r.product.price); last.sale_price = ""; }
        const ex = (["META", "GOOGLE"] as const).filter((pl) => isExcludedOn(r, pl));
        if (ex.length) last._excluded = ex.join(",");
      }
    }
  }
  const columns = rows[0] ? Object.keys(rows[0]).filter((k) => !k.startsWith("_")) : [];
  return { format: "json", columns, rows, errors: rows.length ? [] : ["No Shopify products have been synced yet. Connect your store and run a sync first."], warnings: [], truncated: false };
}

export interface FeedRow { id: string; orgId: string; sourceKind: string; sourceRef: string | null }

export async function loadSource(feed: FeedRow): Promise<{ parsed: ParseResult; note: string }> {
  if (feed.sourceKind === "SHOPIFY") {
    const parsed = await loadShopify(feed.orgId, feed.sourceRef || null);
    return { parsed, note: `Read ${parsed.rows.length.toLocaleString("en-IN")} product rows from your synced Shopify data.` };
  }
  if (feed.sourceKind === "CSV") {
    const text = feed.sourceRef?.startsWith(CSV_PREFIX) ? feed.sourceRef.slice(CSV_PREFIX.length) : "";
    if (!text) return { parsed: { format: "csv", columns: [], rows: [], errors: ["No file was uploaded for this feed."], warnings: [], truncated: false }, note: "No uploaded file." };
    const parsed = parseFeed(text, "text/csv");
    return { parsed, note: `Read the uploaded file (${parsed.format.toUpperCase()}).` };
  }
  const f = await safeFetchFeed(feed.sourceRef ?? "");
  if (!f.ok) return { parsed: { format: "unknown", columns: [], rows: [], errors: [f.error], warnings: [], truncated: false }, note: "Could not fetch the feed." };
  const origin = (() => { try { return new URL(f.finalUrl).origin; } catch { return undefined; } })();
  const parsed = parseFeed(f.text, f.contentType, { origin });
  return { parsed, note: `Fetched ${(f.bytes / 1024).toFixed(0)} KB (${parsed.format.toUpperCase()}).` };
}

/** Loads saved filters, mappings and rules for a feed. */
export async function loadConfig(orgId: string, feedId: string): Promise<FeedConfig> {
  const [filters, mappings, rules] = await Promise.all([
    db.feedFilter.findMany({ where: { orgId, feedId }, orderBy: { id: "asc" } }),
    db.feedMapping.findMany({ where: { orgId, feedId } }),
    db.attributeRule.findMany({ where: { orgId, feedId }, orderBy: [{ priority: "asc" }, { id: "asc" }] }),
  ]);
  const fcs: FeedFilterConfig[] = [];
  for (const f of filters) {
    const c = f.config as { mode?: string; tree?: unknown } | null;
    const v = validateCondition(c?.tree);
    if (v.ok && (c?.mode === "include" || c?.mode === "exclude")) fcs.push({ mode: c.mode, tree: v.tree });
  }
  const map = (ch: string) => {
    const m = mappings.find((x) => x.channel === ch)?.mapping as Record<string, unknown> | undefined;
    const inner = (m && typeof m === "object" ? (m.columns ?? m.fields ?? {}) : {}) as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(inner)) if (typeof v === "string") out[k] = v;
    return out;
  };
  const rs: AttrRule[] = [];
  for (const r of rules) {
    const v = validateCondition(r.condition);
    if (!v.ok) continue;
    rs.push({ id: r.id, name: r.name, priority: r.priority, condition: v.tree, setAttribute: r.setAttribute, setValue: typeof r.setValue === "string" ? r.setValue : String(r.setValue ?? ""), isEnabled: r.isEnabled });
  }
  return { filters: fcs, sourceMap: map("SOURCE"), googleMap: map("GOOGLE"), metaMap: map("META"), rules: rs };
}

/** Effective column map: saved mapping, or auto-suggested from the file's columns when none is saved yet. */
export function effectiveSourceMap(cfg: FeedConfig, columns: string[]): Record<string, string> {
  return Object.keys(cfg.sourceMap).length ? cfg.sourceMap : suggestColumnMap(columns);
}

export function runPipeline(parsed: ParseResult, cfg: FeedConfig, channel?: Channel, opts: { sampleSize?: number; full?: boolean; currency?: string } = {}): PipelineResult & { channelRows?: Record<string, string>[] } {
  const sampleSize = opts.sampleSize ?? 10;
  const { kept, steps } = applyFilters(parsed.rows, cfg.filters);
  const sourceMap = effectiveSourceMap(cfg, parsed.columns);
  let appliedRules = 0;
  const attrRows = kept.map((r) => {
    // Rules see both the raw columns and the mapped attributes (attributes win on a name clash).
    const attrs = { ...r, ...mapSourceRow(r, sourceMap) };
    const out = applyAttributeRules(cfg.rules, attrs);
    if (out.applied.length) appliedRules++;
    return out.row;
  });
  const res: PipelineResult & { channelRows?: Record<string, string>[] } = {
    total: parsed.rows.length,
    kept: kept.length,
    columns: parsed.columns,
    rawSample: parsed.rows.slice(0, sampleSize),
    filterSteps: steps,
    attrSample: attrRows.slice(0, sampleSize),
    appliedRules,
    warnings: parsed.warnings,
    errors: parsed.errors,
  };
  if (channel) {
    const fieldMap = { ...defaultChannelMap(channel), ...(channel === "GOOGLE" ? cfg.googleMap : cfg.metaMap) };
    const chRows = attrRows.map((a) => buildChannelRow(a, channel, fieldMap, opts.currency ?? "INR"));
    const avail = new Set<string>();
    for (const a of attrRows.slice(0, 500)) for (const [k, v] of Object.entries(a)) if (v !== undefined) avail.add(k);
    res.channel = channel;
    res.channelColumns = CHANNEL_FIELDS[channel].map((f) => f.key);
    res.channelSample = chRows.slice(0, sampleSize);
    res.completeness = checkCompleteness(channel, chRows, fieldMap, avail);
    if (opts.full) res.channelRows = chRows;
  }
  return res;
}
