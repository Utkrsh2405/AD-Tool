import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { Card } from "@/components/ui/card";
import { buttonClass } from "@/components/ui/button";
import { formatInr } from "@/lib/format";
import type { WidgetData } from "@/server/analytics/dashboard-widgets";

export const STOPLOSS_HREF = "/product-intelligence/stoploss";

export function StopLossWidget({ data, indian, hasSpend = true }: { data: WidgetData["stopLoss"]; indian: boolean; hasSpend?: boolean }) {
  const inr = (n: number) => formatInr(n, { compact: true, indian });
  return (
    <Card className="flex flex-col gap-3" aria-label="Product Stop Loss">
      <div>
        <h2 className="flex items-center gap-1.5 text-sm font-medium"><ShieldAlert size={15} className="text-danger" aria-hidden="true" />Product Stop Loss</h2>
        <p className="text-xs text-muted">Ad money spent on products that got no purchases in this period.</p>
      </div>
      {!hasSpend ? (
        <p className="text-sm text-muted">No product ad spend in this period, so there is nothing to check yet.</p>
      ) : data.total <= 0 ? (
        <p className="text-sm text-muted">Good news: no product spent money without a purchase in this period.</p>
      ) : (
        <>
          <div>
            <div className="text-2xl font-semibold tabular-nums text-danger">{inr(data.total)}</div>
            <div className="text-xs text-muted">potential ad spend saved across {data.productCount} {data.productCount === 1 ? "product" : "products"} (an estimate)</div>
          </div>
          <ol className="space-y-1.5 text-sm" aria-label="Top 3 products that wasted spend">
            {data.top.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2">
                <span className="min-w-0"><span className="block truncate">{p.title}</span><span className="block truncate text-xs text-muted">SKU {p.sku ?? "not set"}</span></span>
                <span className="shrink-0 font-medium tabular-nums">{inr(p.spend)}</span>
              </li>
            ))}
          </ol>
        </>
      )}
      <Link href={STOPLOSS_HREF} className={buttonClass("secondary", "mt-auto w-full")}>Set Stop Loss</Link>
    </Card>
  );
}
