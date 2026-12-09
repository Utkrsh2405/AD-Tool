import { Badge } from "@/components/ui/badge";
import type { DataColumn } from "@/components/data/types";
import type { MetricRow } from "@/server/campaign-manager/performance/metrics";

export type ViewId = "default" | "funnel" | "roas" | "orders";
export const METRIC_VIEWS: { id: ViewId; label: string }[] = [
  { id: "default", label: "Default" }, { id: "funnel", label: "Funnel" }, { id: "roas", label: "ROAS" }, { id: "orders", label: "Orders" },
];

const SHOWN: Record<ViewId, string[]> = {
  default: ["spend", "impressions", "clicks", "ctr", "cpc", "ncac", "roas", "purchases"],
  funnel: ["spend", "impressions", "clicks", "ctr", "addToCart", "cartRate", "initiateCheckout", "checkoutRate", "purchases", "purchaseRate"],
  roas: ["spend", "purchaseValue", "roas", "attrRevenue", "attrRoas", "cpa", "ncac"],
  orders: ["purchases", "attrOrders", "attrNew", "attrReturning", "attrRevenue", "aov", "ncac"],
};

function statusTone(s?: string | null) { return s === "ACTIVE" ? "success" : s === "PAUSED" ? "warning" : "neutral"; }
const STATUS_LABEL: Record<string, string> = { ACTIVE: "Active", PAUSED: "Paused", ARCHIVED: "Archived", DELETED: "Deleted", UNKNOWN: "Unknown" };

export interface ColumnOpts { nameHeader: string; parentLabel?: string; attribution: boolean; view: ViewId; showStatus?: boolean; showTag?: string }

/** Full column set for every metric table; the view only decides which are visible by default. */
export function metricColumns(o: ColumnOpts): DataColumn<MetricRow>[] {
  const on = new Set(SHOWN[o.view]);
  const m = (id: string, header: string, accessor: DataColumn<MetricRow>["accessor"], extra: Partial<DataColumn<MetricRow>> = {}): DataColumn<MetricRow> => ({
    id, header, accessor, sortable: true, defaultVisible: on.has(id), ...extra,
  });
  const cols: DataColumn<MetricRow>[] = [
    {
      id: "name", header: o.nameHeader, accessor: (r) => r.name, sortable: true, align: "left", className: "min-w-[12rem]",
      render: (r) => (
        <div className="min-w-0">
          <div className="truncate font-medium">{r.name}</div>
          {(r.parent || (o.showStatus && r.status)) && (
            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
              {o.showStatus && r.status && <Badge tone={statusTone(r.status)}>{STATUS_LABEL[r.status] ?? r.status}</Badge>}
              {r.parent && <span className="truncate">{o.parentLabel ? `${o.parentLabel}: ` : ""}{r.parent}</span>}
            </div>
          )}
        </div>
      ),
    },
  ];
  if (o.showTag) cols.push({ id: "tag", header: o.showTag, accessor: (r) => r.tag ?? "", sortable: true, align: "left", format: "text", defaultVisible: true });
  cols.push(
    m("spend", "Spend", (r) => r.spend, { format: "inr", group: "Spend" }),
    m("impressions", "Impressions", (r) => r.impressions, { format: "number", group: "Reach", compact: true }),
    m("clicks", "Clicks", (r) => r.clicks, { format: "number", group: "Reach" }),
    m("ctr", "CTR", (r) => r.ctr, { format: "percent", ratio: true, group: "Reach" }),
    m("cpc", "CPC", (r) => r.cpc, { format: "inr", group: "Spend" }),
    m("addToCart", "Add to cart", (r) => r.addToCart, { format: "number", group: "Funnel" }),
    m("cartRate", "Cart rate", (r) => r.cartRate, { format: "percent", ratio: true, group: "Funnel" }),
    m("initiateCheckout", "Checkouts", (r) => r.initiateCheckout, { format: "number", group: "Funnel" }),
    m("checkoutRate", "Checkout rate", (r) => r.checkoutRate, { format: "percent", ratio: true, group: "Funnel" }),
    m("purchases", "Orders (platform)", (r) => r.purchases, { format: "number", group: "Orders" }),
    m("purchaseRate", "Purchase rate", (r) => r.purchaseRate, { format: "percent", ratio: true, group: "Funnel" }),
    m("purchaseValue", "Revenue (platform)", (r) => r.purchaseValue, { format: "inr", group: "Revenue" }),
    m("roas", "ROAS (platform)", (r) => r.roas, { format: "multiplier", group: "Revenue" }),
    m("cpa", "Cost per order", (r) => r.cpa, { format: "inr", group: "Spend" }),
  );
  if (o.attribution) {
    cols.push(
      m("attrOrders", "Orders (store)", (r) => r.attrOrders, { format: "number", group: "Orders" }),
      m("attrNew", "New customers", (r) => r.attrNew, { format: "number", group: "Orders" }),
      m("attrReturning", "Returning", (r) => r.attrReturning, { format: "number", group: "Orders" }),
      m("attrRevenue", "Revenue (store)", (r) => r.attrRevenue, { format: "inr", group: "Revenue" }),
      m("attrRoas", "ROAS (store, est.)", (r) => r.attrRoas, { format: "multiplier", group: "Revenue" }),
      m("aov", "Avg. order value", (r) => r.aov, { format: "inr", group: "Orders" }),
      m("ncac", "NCAC (est.)", (r) => r.ncac, { format: "inr", group: "Spend" }),
    );
  }
  return cols;
}

export function totalsFor(cols: DataColumn<MetricRow>[], t: MetricRow): Record<string, string | number | null> {
  const out: Record<string, string | number | null> = {};
  for (const c of cols) out[c.id] = c.id === "name" || c.id === "tag" ? null : (c.accessor(t) as number | null) ?? null;
  return out;
}
