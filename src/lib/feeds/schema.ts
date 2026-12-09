/** Internal attribute names, channel field lists, auto-suggest and completeness checks. Pure. */

export type Channel = "GOOGLE" | "META";
export type Requirement = "required" | "recommended" | "optional";

export interface AttributeDef { key: string; label: string; hint: string; synonyms: string[] }

/** The names we use inside AdPilot for every product detail, whatever the source file calls them. */
export const INTERNAL_ATTRIBUTES: AttributeDef[] = [
  { key: "id", label: "Product ID", hint: "A unique code for each product or variant", synonyms: ["id", "sku", "item_id", "product_id", "variant_id", "retailer_id", "offer_id", "handle"] },
  { key: "title", label: "Title", hint: "Product name shown in ads", synonyms: ["title", "name", "product_name", "product_title", "item_title"] },
  { key: "description", label: "Description", hint: "A short description of the product", synonyms: ["description", "body_html", "body", "desc", "product_description", "summary", "content"] },
  { key: "link", label: "Product page link", hint: "Where shoppers land when they click", synonyms: ["link", "url", "product_url", "product_link", "page_url", "permalink", "canonical_link"] },
  { key: "image_link", label: "Main image", hint: "Public image address", synonyms: ["image_link", "image", "image_url", "image_src", "main_image", "picture", "photo", "images", "image.src"] },
  { key: "additional_image_link", label: "Extra images", hint: "More image addresses", synonyms: ["additional_image_link", "additional_images", "extra_images", "gallery"] },
  { key: "price", label: "Price", hint: "Regular price in rupees", synonyms: ["price", "mrp", "regular_price", "list_price", "amount"] },
  { key: "sale_price", label: "Sale price", hint: "Price after discount", synonyms: ["sale_price", "special_price", "discounted_price", "offer_price", "selling_price"] },
  { key: "availability", label: "Availability", hint: "In stock or out of stock", synonyms: ["availability", "stock_status", "in_stock", "stock", "available", "inventory_status"] },
  { key: "quantity", label: "Stock quantity", hint: "Units available", synonyms: ["quantity", "inventory", "inventory_quantity", "qty", "stock_quantity"] },
  { key: "brand", label: "Brand", hint: "Brand or maker", synonyms: ["brand", "vendor", "manufacturer", "maker"] },
  { key: "condition", label: "Condition", hint: "new, refurbished or used", synonyms: ["condition", "item_condition"] },
  { key: "gtin", label: "Barcode (GTIN)", hint: "EAN / UPC barcode", synonyms: ["gtin", "barcode", "ean", "upc", "isbn"] },
  { key: "mpn", label: "Manufacturer part number", hint: "Part number from the maker", synonyms: ["mpn", "part_number", "manufacturer_part_number"] },
  { key: "product_type", label: "Product type", hint: "Your own category", synonyms: ["product_type", "type", "category", "categories", "department"] },
  { key: "google_product_category", label: "Google category", hint: "Google's category number or path", synonyms: ["google_product_category", "google_category", "gpc"] },
  { key: "item_group_id", label: "Group ID", hint: "Shared by all variants of one product", synonyms: ["item_group_id", "group_id", "parent_id", "parent_sku", "product_group"] },
  { key: "gender", label: "Gender", hint: "male, female or unisex", synonyms: ["gender", "sex", "department_gender"] },
  { key: "age_group", label: "Age group", hint: "adult, kids, toddler...", synonyms: ["age_group", "age"] },
  { key: "color", label: "Colour", hint: "Main colour", synonyms: ["color", "colour", "variant_color"] },
  { key: "size", label: "Size", hint: "Size of the variant", synonyms: ["size", "variant_size"] },
  { key: "material", label: "Material", hint: "Fabric or material", synonyms: ["material", "fabric"] },
  { key: "custom_label_0", label: "Custom label 0", hint: "Your own grouping for campaigns", synonyms: ["custom_label_0"] },
  { key: "custom_label_1", label: "Custom label 1", hint: "Your own grouping for campaigns", synonyms: ["custom_label_1"] },
];

export const ATTRIBUTE_KEYS = INTERNAL_ATTRIBUTES.map((a) => a.key);
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

/** Best internal attribute for a raw column name, or null. */
export function suggestAttribute(column: string): string | null {
  const n = norm(column.replace(/^g:/i, ""));
  for (const a of INTERNAL_ATTRIBUTES) if (a.key === n) return a.key;
  for (const a of INTERNAL_ATTRIBUTES) if (a.synonyms.some((s) => norm(s) === n)) return a.key;
  return null;
}

/** attribute -> column. Each column is used once; exact key matches win over synonyms. */
export function suggestColumnMap(columns: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  const used = new Set<string>();
  for (const pass of [0, 1]) {
    for (const c of columns) {
      if (used.has(c)) continue;
      const a = suggestAttribute(c);
      if (!a || out[a]) continue;
      const exact = norm(c.replace(/^g:/i, "")) === a;
      if ((pass === 0) === exact) { out[a] = c; used.add(c); }
    }
  }
  return out;
}

export interface ChannelField { key: string; label: string; requirement: Requirement; help: string }

const COMMON: ChannelField[] = [
  { key: "id", label: "id", requirement: "required", help: "Unique product code" },
  { key: "title", label: "title", requirement: "required", help: "Product name" },
  { key: "description", label: "description", requirement: "required", help: "Short description" },
  { key: "link", label: "link", requirement: "required", help: "Product page address" },
  { key: "image_link", label: "image_link", requirement: "required", help: "Main image address" },
  { key: "availability", label: "availability", requirement: "required", help: "in stock / out of stock" },
  { key: "price", label: "price", requirement: "required", help: "Price with currency, for example 499.00 INR" },
];

export const CHANNEL_FIELDS: Record<Channel, ChannelField[]> = {
  GOOGLE: [
    ...COMMON,
    { key: "brand", label: "brand", requirement: "required", help: "Brand name (needed unless the product has a barcode)" },
    { key: "condition", label: "condition", requirement: "recommended", help: "new, refurbished or used" },
    { key: "gtin", label: "gtin", requirement: "recommended", help: "Barcode; improves ad matching" },
    { key: "mpn", label: "mpn", requirement: "optional", help: "Manufacturer part number" },
    { key: "google_product_category", label: "google_product_category", requirement: "recommended", help: "Google category" },
    { key: "item_group_id", label: "item_group_id", requirement: "recommended", help: "Needed when a product has size or colour variants" },
    { key: "sale_price", label: "sale_price", requirement: "optional", help: "Discounted price" },
    { key: "gender", label: "gender", requirement: "optional", help: "Needed for clothing" },
    { key: "age_group", label: "age_group", requirement: "optional", help: "Needed for clothing" },
    { key: "color", label: "color", requirement: "optional", help: "Needed for clothing" },
    { key: "size", label: "size", requirement: "optional", help: "Needed for clothing and shoes" },
    { key: "material", label: "material", requirement: "optional", help: "Fabric or material" },
    { key: "additional_image_link", label: "additional_image_link", requirement: "optional", help: "More images" },
    { key: "product_type", label: "product_type", requirement: "optional", help: "Your own category" },
    { key: "custom_label_0", label: "custom_label_0", requirement: "optional", help: "Your own grouping" },
    { key: "custom_label_1", label: "custom_label_1", requirement: "optional", help: "Your own grouping" },
  ],
  META: [
    ...COMMON,
    { key: "brand", label: "brand", requirement: "required", help: "Brand name" },
    { key: "condition", label: "condition", requirement: "required", help: "new, refurbished or used" },
    { key: "item_group_id", label: "item_group_id", requirement: "recommended", help: "Groups variants of one product" },
    { key: "gtin", label: "gtin", requirement: "optional", help: "Barcode" },
    { key: "sale_price", label: "sale_price", requirement: "optional", help: "Discounted price" },
    { key: "gender", label: "gender", requirement: "optional", help: "Helps clothing ads" },
    { key: "age_group", label: "age_group", requirement: "optional", help: "Helps clothing ads" },
    { key: "color", label: "color", requirement: "optional", help: "Colour" },
    { key: "size", label: "size", requirement: "optional", help: "Size" },
    { key: "material", label: "material", requirement: "optional", help: "Material" },
    { key: "google_product_category", label: "google_product_category", requirement: "optional", help: "Category" },
    { key: "additional_image_link", label: "additional_image_link", requirement: "optional", help: "More images" },
    { key: "product_type", label: "product_type", requirement: "optional", help: "Your own category" },
    { key: "custom_label_0", label: "custom_label_0", requirement: "optional", help: "Your own grouping" },
  ],
};

export const CHANNEL_LABEL: Record<Channel, string> = { GOOGLE: "Google Merchant Center", META: "Meta catalog" };

/** channel field -> internal attribute. Defaults to the same name. */
export function defaultChannelMap(channel: Channel): Record<string, string> {
  const m: Record<string, string> = {};
  for (const f of CHANNEL_FIELDS[channel]) m[f.key] = f.key;
  return m;
}

// ---------- value normalisation ----------
export function normalisePrice(v: string, currency = "INR"): string {
  const t = v.trim();
  if (!t) return "";
  if (/[A-Za-z]{3}$/.test(t)) return t.toUpperCase().replace(/\s*([A-Z]{3})$/, " $1");
  const m = /-?\d[\d,]*(?:\.\d+)?/.exec(t);
  if (!m) return "";
  const n = Number(m[0].replace(/,/g, ""));
  return Number.isFinite(n) ? `${n.toFixed(2)} ${currency}` : "";
}

export function normaliseAvailability(v: string): string {
  const t = v.trim().toLowerCase();
  if (!t) return "";
  if (["in stock", "in_stock", "instock", "true", "yes", "1", "available", "y"].includes(t)) return "in stock";
  if (["out of stock", "out_of_stock", "outofstock", "false", "no", "0", "unavailable", "sold out", "n"].includes(t)) return "out of stock";
  if (["preorder", "pre-order", "pre_order"].includes(t)) return "preorder";
  if (["backorder", "back-order", "back_order"].includes(t)) return "backorder";
  if (/^\d+$/.test(t)) return Number(t) > 0 ? "in stock" : "out of stock";
  return t;
}

export function normaliseCondition(v: string): string {
  const t = v.trim().toLowerCase();
  return ["new", "refurbished", "used"].includes(t) ? t : v.trim() ? t : "";
}

const GENDERS: Record<string, string> = { women: "female", woman: "female", female: "female", f: "female", men: "male", man: "male", male: "male", m: "male", unisex: "unisex", kids: "unisex" };

/** Applies per-field fix-ups so the output matches what Google and Meta expect. */
export function normaliseField(key: string, v: string, currency = "INR"): string {
  switch (key) {
    case "price":
    case "sale_price": return normalisePrice(v, currency);
    case "availability": return normaliseAvailability(v);
    case "condition": return normaliseCondition(v);
    case "gender": return GENDERS[v.trim().toLowerCase()] ?? v.trim().toLowerCase();
    default: return v.trim();
  }
}

// ---------- pipeline ----------
/** raw row + source map (attribute -> column) -> attributes row. */
export function mapSourceRow(row: Record<string, string>, columnMap: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [attr, col] of Object.entries(columnMap)) if (col) out[attr] = row[col] ?? "";
  return out;
}

export function buildChannelRow(attrs: Record<string, string>, channel: Channel, fieldMap: Record<string, string>, currency = "INR"): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of CHANNEL_FIELDS[channel]) out[f.key] = normaliseField(f.key, attrs[fieldMap[f.key] ?? f.key] ?? "", currency);
  return out;
}

export interface FieldCompleteness { key: string; requirement: Requirement; filled: number; total: number; pct: number; mapped: boolean }
export interface Completeness { total: number; fields: FieldCompleteness[]; missingRequired: string[]; warnings: string[]; ready: boolean }

export function checkCompleteness(channel: Channel, channelRows: Record<string, string>[], fieldMap: Record<string, string>, availableAttrs: Set<string>): Completeness {
  const total = channelRows.length;
  const fields: FieldCompleteness[] = CHANNEL_FIELDS[channel].map((f) => {
    const filled = channelRows.reduce((n, r) => n + ((r[f.key] ?? "").trim() ? 1 : 0), 0);
    return { key: f.key, requirement: f.requirement, filled, total, pct: total ? filled / total : 0, mapped: availableAttrs.has(fieldMap[f.key] ?? f.key) };
  });
  const warnings: string[] = [];
  const missingRequired: string[] = [];
  for (const f of fields) {
    if (f.requirement === "required" && f.pct < 1) {
      missingRequired.push(f.key);
      warnings.push(!f.mapped ? `"${f.key}" is not mapped. ${CHANNEL_LABEL[channel]} needs it on every product.` : `${total - f.filled} of ${total} products are missing "${f.key}", which ${CHANNEL_LABEL[channel]} needs.`);
    } else if (f.requirement === "recommended" && f.pct < 0.5) warnings.push(`"${f.key}" is empty on most products. Filling it usually improves results.`);
  }
  return { total, fields, missingRequired, warnings, ready: total > 0 && missingRequired.length === 0 };
}
