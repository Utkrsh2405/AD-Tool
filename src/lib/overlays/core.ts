/** Pure overlay logic: templates, per-product text, credit maths, manifest CSV. No db / network imports. */

export type TemplateId = "SALE_BADGE" | "PRICE_DROP" | "FREE_SHIPPING" | "LOW_STOCK" | "CUSTOM";
export type Position = "TOP_LEFT" | "TOP_RIGHT" | "BOTTOM_LEFT" | "BOTTOM_RIGHT" | "BOTTOM_BAR";
export type Tone = "ACCENT" | "DANGER" | "SUCCESS" | "WARNING";

/** Every new workspace starts with this many free credits. One credit = one product image in a run. */
export const FREE_STARTING_CREDITS = 100;
export const CREDITS_PER_IMAGE = 1;
/** Most products one run may include (keeps the saved record small). */
export const MAX_RUN_PRODUCTS = 300;
export const LOW_STOCK_THRESHOLD = 10;
export const CUSTOM_TEXT_MAX = 24;

export interface TemplateDef { id: TemplateId; label: string; blurb: string; tone: Tone; position: Position }
export const TEMPLATES: TemplateDef[] = [
  { id: "SALE_BADGE", label: "Sale badge", blurb: "A bold SALE tag on products that have a discount.", tone: "DANGER", position: "TOP_LEFT" },
  { id: "PRICE_DROP", label: "Price drop", blurb: "Shows how much cheaper it is now, like 25% OFF.", tone: "SUCCESS", position: "TOP_RIGHT" },
  { id: "FREE_SHIPPING", label: "Free shipping", blurb: "A Free shipping strip on every product.", tone: "ACCENT", position: "BOTTOM_BAR" },
  { id: "LOW_STOCK", label: "Low stock", blurb: `Only a few left. For products with ${LOW_STOCK_THRESHOLD} or fewer in stock.`, tone: "WARNING", position: "TOP_RIGHT" },
  { id: "CUSTOM", label: "Custom text", blurb: "Your own short line on every product.", tone: "ACCENT", position: "BOTTOM_LEFT" },
];
export const templateById = (id: string): TemplateDef | undefined => TEMPLATES.find((t) => t.id === id);

export interface OverlaySpec { template: TemplateId; text: string; position: Position; tone: Tone; customText?: string }
export interface ProductFacts { id: string; title: string; imageUrl: string | null; minPrice: number; compareAtMax: number | null; totalInventory: number }

const clean = (s: string) => s.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
export function validateCustomText(s: string): { ok: true; text: string } | { ok: false; error: string } {
  const t = clean(s);
  if (!t) return { ok: false, error: "Type the text for the overlay." };
  if (t.length > CUSTOM_TEXT_MAX) return { ok: false, error: `Keep it to ${CUSTOM_TEXT_MAX} characters so it fits on the image.` };
  return { ok: true, text: t };
}

/** Discount percent when the compare-at price is above the selling price, else null. */
export function discountPct(p: Pick<ProductFacts, "minPrice" | "compareAtMax">): number | null {
  if (p.compareAtMax == null || !(p.compareAtMax > p.minPrice) || !(p.minPrice >= 0)) return null;
  const pct = Math.round(((p.compareAtMax - p.minPrice) / p.compareAtMax) * 100);
  return pct >= 1 ? Math.min(pct, 99) : null;
}

/** The text this template would print on this product, or null when the product does not qualify. */
export function textFor(spec: Pick<OverlaySpec, "template" | "customText">, p: ProductFacts): string | null {
  switch (spec.template) {
    case "SALE_BADGE": return discountPct(p) != null ? "SALE" : null;
    case "PRICE_DROP": { const d = discountPct(p); return d != null ? `${d}% OFF` : null; }
    case "FREE_SHIPPING": return "Free shipping";
    case "LOW_STOCK": return p.totalInventory > 0 && p.totalInventory <= LOW_STOCK_THRESHOLD ? `Only ${p.totalInventory} left` : null;
    case "CUSTOM": { const v = validateCustomText(spec.customText ?? ""); return v.ok ? v.text : null; }
  }
}

export function buildSpec(template: TemplateId, opts: { customText?: string; position?: Position; tone?: Tone }): OverlaySpec | { error: string } {
  const def = templateById(template);
  if (!def) return { error: "Pick a template." };
  let customText: string | undefined;
  if (template === "CUSTOM") {
    const v = validateCustomText(opts.customText ?? "");
    if (!v.ok) return { error: v.error };
    customText = v.text;
  }
  return { template, text: customText ?? def.label, position: opts.position ?? def.position, tone: opts.tone ?? def.tone, customText };
}

export interface Estimate { eligible: number; included: number; credits: number; balance: number; affordable: boolean; maxAffordable: number; capped: boolean }
/** Credit estimate shown before a run. `included` is what would be processed; never more than the balance pays for. */
export function estimateRun(eligible: number, balance: number): Estimate {
  const bal = Math.max(0, Math.floor(balance));
  const want = Math.min(Math.max(0, eligible), MAX_RUN_PRODUCTS);
  const maxAffordable = Math.floor(bal / CREDITS_PER_IMAGE);
  const included = Math.min(want, maxAffordable);
  return { eligible, included, credits: included * CREDITS_PER_IMAGE, balance: bal, affordable: want > 0 && want <= maxAffordable, maxAffordable, capped: eligible > MAX_RUN_PRODUCTS };
}

export interface LedgerEntry { id: string; at: string; kind: "GRANT" | "DEBIT"; credits: number; note: string; runId?: string }
export interface Ledger { balance: number; entries: LedgerEntry[] }
export const newLedger = (now: string): Ledger => ({ balance: FREE_STARTING_CREDITS, entries: [{ id: "grant-start", at: now, kind: "GRANT", credits: FREE_STARTING_CREDITS, note: "Free starting credits" }] });

/** Debits credits. Refuses (null) when the balance would go below zero. Idempotent on `runId`. */
export function debit(l: Ledger, credits: number, note: string, runId: string, now: string): Ledger | null {
  if (!Number.isInteger(credits) || credits <= 0) return null;
  if (l.entries.some((e) => e.kind === "DEBIT" && e.runId === runId)) return l;
  if (credits > l.balance) return null;
  return { balance: l.balance - credits, entries: [{ id: `debit-${runId}`, at: now, kind: "DEBIT" as const, credits, note, runId }, ...l.entries].slice(0, 100) };
}

/** Text cells starting with = + - @ are prefixed so spreadsheets never run them as formulas. */
export function csvCell(v: string | number | null | undefined): string {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export interface ManifestRow { productId: string; title: string; imageUrl: string; overlayText: string; template: TemplateId; position: Position; tone: Tone }
export const MANIFEST_HEADER = ["product_id", "product_title", "image_url", "overlay_template", "overlay_text", "position", "tone"];
export function manifestCsv(rows: ManifestRow[]): string {
  const lines = [MANIFEST_HEADER.join(",")];
  for (const r of rows) lines.push([r.productId, r.title, r.imageUrl, r.template, r.overlayText, r.position, r.tone].map(csvCell).join(","));
  return lines.join("\r\n") + "\r\n";
}

/** Which products a run covers, with the text each gets. Products without an image, or that do not qualify, are skipped. */
export function planProducts(spec: OverlaySpec, products: ProductFacts[]): { rows: ManifestRow[]; skippedNoImage: number; skippedNotEligible: number } {
  const rows: ManifestRow[] = [];
  let skippedNoImage = 0, skippedNotEligible = 0;
  for (const p of products) {
    if (!p.imageUrl) { skippedNoImage++; continue; }
    const t = textFor(spec, p);
    if (t == null) { skippedNotEligible++; continue; }
    rows.push({ productId: p.id, title: p.title, imageUrl: p.imageUrl, overlayText: t, template: spec.template, position: spec.position, tone: spec.tone });
  }
  return { rows, skippedNoImage, skippedNotEligible };
}
