import type { Prisma } from "@prisma/client";
import { hashPii } from "@/server/crypto/vault";
import { cityTier, stateFromPincode } from "@/lib/india/pincode";
import type { ExcludableOrder } from "@/server/exclusions";

type Money = { shopMoney?: { amount?: string | null } | null } | null | undefined;
type Conn<T> = { edges?: { node: T }[]; nodes?: T[] } | null | undefined;

export interface GqlLineItem {
  id: string;
  title: string;
  quantity: number;
  sku?: string | null;
  product?: { id: string } | null;
  variant?: { id: string; inventoryItem?: { unitCost?: { amount?: string | null } | null } | null } | null;
  originalUnitPriceSet?: Money;
  totalDiscountSet?: Money;
}
export interface GqlOrder {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  cancelledAt?: string | null;
  closedAt?: string | null;
  currencyCode?: string | null;
  test?: boolean;
  sourceName?: string | null;
  app?: { name?: string | null } | null;
  note?: string | null;
  tags?: string[];
  discountCodes?: string[];
  displayFinancialStatus?: string | null;
  displayFulfillmentStatus?: string | null;
  paymentGatewayNames?: string[];
  totalPriceSet?: Money;
  totalDiscountsSet?: Money;
  totalShippingPriceSet?: Money;
  totalTaxSet?: Money;
  totalRefundedSet?: Money;
  shippingAddress?: { zip?: string | null; city?: string | null; province?: string | null } | null;
  customer?: {
    id: string;
    tags?: string[];
    numberOfOrders?: string | number | null;
    email?: string | null;
    phone?: string | null;
    amountSpent?: { amount?: string | null } | null;
  } | null;
  customerJourneySummary?: {
    firstVisit?: {
      landingPage?: string | null;
      utmParameters?: { source?: string | null; medium?: string | null; campaign?: string | null; content?: string | null } | null;
    } | null;
  } | null;
  shippingLines?: Conn<{ title?: string | null; originalPriceSet?: Money }>;
  lineItems?: Conn<GqlLineItem>;
  refunds?: { id: string; createdAt: string; note?: string | null; totalRefundedSet?: Money }[];
}

/** Order selection set. Bulk operations reject `first:` args, so they get bare connections. */
export function orderFields(bulk: boolean, journey: boolean): string {
  const li = bulk ? "lineItems" : "lineItems(first: 25)";
  const sl = bulk ? "shippingLines" : "shippingLines(first: 3)";
  return `id name createdAt updatedAt cancelledAt closedAt currencyCode test sourceName app { name } note tags discountCodes
    displayFinancialStatus displayFulfillmentStatus paymentGatewayNames
    totalPriceSet { shopMoney { amount } } totalDiscountsSet { shopMoney { amount } }
    totalShippingPriceSet { shopMoney { amount } } totalTaxSet { shopMoney { amount } } totalRefundedSet { shopMoney { amount } }
    shippingAddress { zip city province }
    customer { id tags numberOfOrders email phone amountSpent { amount } }
    ${journey ? "customerJourneySummary { firstVisit { landingPage utmParameters { source medium campaign content } } }" : ""}
    ${sl} { edges { node { title originalPriceSet { shopMoney { amount } } } } }
    ${li} { edges { node { id title quantity sku product { id } variant { id inventoryItem { unitCost { amount } } }
      originalUnitPriceSet { shopMoney { amount } } totalDiscountSet { shopMoney { amount } } } } }
    refunds { id createdAt note totalRefundedSet { shopMoney { amount } } }`;
}

// ───────────────────────── helpers ─────────────────────────
export const gidToId = (gid: string) => gid.split("?")[0].split("/").pop() ?? gid;
const list = <T>(c: Conn<T>): T[] => c?.nodes ?? c?.edges?.map((e) => e.node) ?? [];
const cents = (m: Money) => Math.round(parseFloat(m?.shopMoney?.amount ?? "0") * 100) || 0;
const dec = (c: number) => (c / 100).toFixed(2);

/** Calendar day in `tz`, as the UTC-midnight Date of that day. */
export function dayInTz(d: Date, tz: string): Date {
  const s = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  return new Date(`${s}T00:00:00Z`);
}

const COD_RE = /(^|[^a-z])cod([^a-z]|$)|cash.?on.?delivery/i;
const COD_FEE_RE = /(^|[^a-z])cod([^a-z]|$)|cash.?on.?delivery|cod.?(fee|charge)/i;

export function derivePayment(gateways: string[]) {
  const cod = gateways.filter((g) => COD_RE.test(g));
  const other = gateways.filter((g) => !COD_RE.test(g) && g.trim() !== "");
  const paymentMode =
    cod.length && other.length ? "PARTIAL_COD" : cod.length ? "COD" : other.length ? "PREPAID" : "UNKNOWN";
  const paymentGateway = (other[0] ?? (cod.length ? "cod" : gateways[0]) ?? null)?.toLowerCase() ?? null;
  return { paymentMode, paymentGateway } as const;
}

function salesChannel(o: GqlOrder): string | null {
  const s = o.sourceName;
  if (s === "web") return "online_store";
  if (s === "shopify_draft_order") return "draft_orders";
  if (s === "pos") return "pos";
  return (o.app?.name ?? s ?? null)?.toLowerCase().replace(/\s+/g, "_") ?? null;
}

function utm(o: GqlOrder) {
  const fv = o.customerJourneySummary?.firstVisit;
  let q: URLSearchParams | null = null;
  try {
    if (fv?.landingPage) q = new URL(fv.landingPage, "https://x.invalid").searchParams;
  } catch {
    q = null;
  }
  const pick = (k: "source" | "medium" | "campaign" | "content") =>
    fv?.utmParameters?.[k] ?? q?.get(`utm_${k}`) ?? null;
  return { source: pick("source"), medium: pick("medium"), campaign: pick("campaign"), content: pick("content") };
}

// ───────────────────────── order mapping ─────────────────────────
export type OrderData = Omit<
  Prisma.OrderUncheckedCreateInput,
  "id" | "storeId" | "customerId" | "lineItems" | "refundRows"
>;
export interface MappedOrder {
  shopifyId: string;
  data: OrderData;
  customer: null | {
    shopifyId: string;
    emailHash: string | null;
    phoneHash: string | null;
    tags: string[];
    ordersCount: number;
    totalSpent: string;
    state: string | null;
    city: string | null;
    pincode: string | null;
    orderCreatedAt: Date;
  };
  lineItems: Omit<Prisma.OrderLineItemUncheckedCreateInput, "id" | "orderId">[];
  refunds: { shopifyId: string; createdAt: Date; amount: string; note: string | null }[];
}
export interface MapCtx {
  tz: string;
  evaluate: (o: ExcludableOrder) => { excluded: boolean; reason?: string };
}

export function mapOrder(o: GqlOrder, ctx: MapCtx): MappedOrder {
  const created = new Date(o.createdAt);
  const items = list(o.lineItems);
  let codFee = 0;
  let gross = 0;
  const lineItems: MappedOrder["lineItems"] = [];
  for (const li of items) {
    const unit = cents(li.originalUnitPriceSet);
    if (/cod.?(fee|charge)/i.test(li.title)) {
      codFee += unit * li.quantity; // fee added as a product line by COD apps; not real sales
      continue;
    }
    gross += unit * li.quantity;
    const unitCost = li.variant?.inventoryItem?.unitCost?.amount;
    lineItems.push({
      shopifyId: gidToId(li.id),
      productId: li.product ? gidToId(li.product.id) : null,
      variantId: li.variant ? gidToId(li.variant.id) : null,
      sku: li.sku || null,
      title: li.title,
      quantity: li.quantity,
      price: dec(unit),
      discount: dec(cents(li.totalDiscountSet)),
      // line COGS = unit cost x quantity
      cogs: unitCost != null ? dec(Math.round(parseFloat(unitCost) * 100) * li.quantity) : null,
    });
  }
  for (const s of list(o.shippingLines)) if (s.title && COD_FEE_RE.test(s.title)) codFee += cents(s.originalPriceSet);

  const discounts = cents(o.totalDiscountsSet);
  const refunds = cents(o.totalRefundedSet);
  const total = cents(o.totalPriceSet);
  const pay = derivePayment(o.paymentGatewayNames ?? []);
  const pin = o.shippingAddress?.zip?.replace(/\s/g, "") || null;
  const state = o.shippingAddress?.province || stateFromPincode(pin);
  const tags = o.tags ?? [];
  const isDraftOrigin = o.sourceName === "shopify_draft_order";
  const cust = o.customer;
  const u = utm(o);

  const refundedFully = o.displayFinancialStatus === "REFUNDED";
  const fulfilled = o.displayFulfillmentStatus === "FULFILLED" || o.displayFulfillmentStatus === "PARTIALLY_FULFILLED";
  const rtoStatus = tags.some((t) => /^rto/i.test(t.trim()))
    ? "RTO_DELIVERED"
    : refundedFully && fulfilled
      ? "CUSTOMER_RETURN"
      : "NONE";

  const channel = salesChannel(o);
  const ex = ctx.evaluate({
    note: o.note, tags, salesChannel: channel, discountCodes: o.discountCodes ?? [],
    paymentGateway: pay.paymentGateway, paymentMode: pay.paymentMode, isTest: !!o.test, isDraftOrigin,
    cancelledAt: o.cancelledAt ? new Date(o.cancelledAt) : null,
    skus: lineItems.map((l) => l.sku).filter((s): s is string => !!s), customerTags: cust?.tags ?? [],
  });

  return {
    shopifyId: gidToId(o.id),
    data: {
      shopifyId: gidToId(o.id),
      name: o.name,
      createdAt: created,
      orderDateIst: dayInTz(created, ctx.tz),
      updatedAtShop: new Date(o.updatedAt),
      cancelledAt: o.cancelledAt ? new Date(o.cancelledAt) : null,
      closedAt: o.closedAt ? new Date(o.closedAt) : null,
      isNewCustomer: cust ? Number(cust.numberOfOrders ?? 1) <= 1 : false,
      currency: o.currencyCode ?? "INR",
      grossSales: dec(gross),
      discounts: dec(discounts),
      refunds: dec(refunds),
      shipping: dec(cents(o.totalShippingPriceSet)),
      taxAmount: dec(cents(o.totalTaxSet)),
      totalPrice: dec(total),
      netSales: dec(gross - discounts - refunds),
      paymentMode: pay.paymentMode,
      paymentGateway: pay.paymentGateway,
      codFee: dec(codFee),
      rtoStatus,
      rtoMarkedAt: rtoStatus === "NONE" ? null : new Date(o.updatedAt),
      shipPincode: pin,
      shipState: state,
      shipCity: o.shippingAddress?.city ?? null,
      cityTier: cityTier(pin),
      financialStatus: o.displayFinancialStatus ?? null,
      fulfillmentStatus: o.displayFulfillmentStatus ?? null,
      note: o.note ?? null,
      tags,
      discountCodes: o.discountCodes ?? [],
      salesChannel: channel,
      isTest: !!o.test,
      isDraftOrigin,
      landingUtmSource: u.source,
      landingUtmMedium: u.medium,
      landingUtmCampaign: u.campaign,
      landingUtmContent: u.content,
      isExcluded: ex.excluded,
      excludedReason: ex.reason ?? null,
    },
    customer: cust
      ? {
          shopifyId: gidToId(cust.id),
          emailHash: hashPii(cust.email),
          phoneHash: hashPii(cust.phone),
          tags: cust.tags ?? [],
          ordersCount: Number(cust.numberOfOrders ?? 0),
          totalSpent: dec(Math.round(parseFloat(cust.amountSpent?.amount ?? "0") * 100) || 0),
          state,
          city: o.shippingAddress?.city ?? null,
          pincode: pin,
          orderCreatedAt: created,
        }
      : null,
    lineItems,
    refunds: (o.refunds ?? []).map((r) => ({
      shopifyId: gidToId(r.id),
      createdAt: new Date(r.createdAt),
      amount: dec(cents(r.totalRefundedSet)),
      note: r.note ?? null,
    })),
  };
}

// ───────────────────────── catalog mapping ─────────────────────────
export const PRODUCT_FIELDS = `id title handle productType vendor tags status updatedAt featuredImage { url }
  variants(first: 50) { nodes { id sku title price compareAtPrice barcode inventoryQuantity
    inventoryItem { id unitCost { amount } } } }
  collections(first: 8) { nodes { id title handle } }`;

export interface GqlProduct {
  id: string;
  title: string;
  handle: string;
  productType?: string | null;
  vendor?: string | null;
  tags?: string[];
  status: string;
  updatedAt: string;
  featuredImage?: { url: string } | null;
  variants: { nodes: {
    id: string; sku?: string | null; title?: string | null; price: string; compareAtPrice?: string | null;
    barcode?: string | null; inventoryQuantity?: number | null;
    inventoryItem?: { id: string; unitCost?: { amount?: string | null } | null } | null;
  }[] };
  collections: { nodes: { id: string; title: string; handle: string }[] };
}

const num = (s: string | null | undefined) => (s == null || s === "" ? null : (Math.round(parseFloat(s) * 100) / 100).toFixed(2));

export function mapProduct(p: GqlProduct) {
  const vs = p.variants.nodes;
  const prices = vs.map((v) => parseFloat(v.price)).filter((n) => !isNaN(n));
  const compare = vs.map((v) => parseFloat(v.compareAtPrice ?? "")).filter((n) => !isNaN(n));
  const qty = (v: (typeof vs)[number]) => Math.max(0, v.inventoryQuantity ?? 0);
  return {
    shopifyId: gidToId(p.id),
    product: {
      title: p.title,
      handle: p.handle,
      productType: p.productType || null,
      vendor: p.vendor || null,
      tags: p.tags ?? [],
      status: p.status,
      imageUrl: p.featuredImage?.url ?? null,
      minPrice: (prices.length ? Math.min(...prices) : 0).toFixed(2),
      maxPrice: (prices.length ? Math.max(...prices) : 0).toFixed(2),
      compareAtMax: compare.length ? Math.max(...compare).toFixed(2) : null,
      totalInventory: vs.reduce((s, v) => s + qty(v), 0),
      inStockVariantPct: (vs.length ? (vs.filter((v) => qty(v) > 0).length / vs.length) * 100 : 0).toFixed(2),
      updatedAtShop: new Date(p.updatedAt),
    },
    variants: vs.map((v) => ({
      shopifyId: gidToId(v.id),
      sku: v.sku || null,
      title: v.title ?? null,
      price: num(v.price) ?? "0.00",
      compareAtPrice: num(v.compareAtPrice),
      cost: num(v.inventoryItem?.unitCost?.amount),
      inventoryQty: v.inventoryQuantity ?? 0,
      inventoryItemId: v.inventoryItem ? gidToId(v.inventoryItem.id) : null,
      barcode: v.barcode || null,
    })),
    collections: p.collections.nodes.map((c) => ({ shopifyId: gidToId(c.id), title: c.title, handle: c.handle })),
  };
}
