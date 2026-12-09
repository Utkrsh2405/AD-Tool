import Link from "next/link";
import { Card } from "@/components/ui/card";
import { formatInr } from "@/lib/format";
import { formatMetric } from "@/components/dashboard/fmt";
import type { ProductTable } from "@/server/analytics/dashboard-widgets";
import { STOPLOSS_HREF } from "./stop-loss-widget";

interface Props { title: string; blurb: string; empty: string; table: ProductTable; indian: boolean; qs: string; quadrant?: string; href?: string; stopLoss?: boolean }

/** Mini table for Hero Products, High Growth Potential and Zero Revenue products. */
export function ProductMiniTable({ title, blurb, empty, table, indian, qs, quadrant, href, stopLoss }: Props) {
  const inr = (n: number) => formatInr(n, { compact: true, indian });
  return (
    <Card className="flex flex-col gap-3 p-4" aria-label={title}>
      <div>
        <h2 className="text-sm font-medium">{title}</h2>
        <p className="text-xs text-muted">{blurb}</p>
      </div>
      {table.count === 0 ? (
        <p className="text-sm text-muted">{empty}</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 text-xs">
            <div><div className="text-muted">Products</div><div className="text-base font-semibold tabular-nums">{table.count}</div></div>
            <div><div className="text-muted">Ad spend</div><div className="text-base font-semibold tabular-nums">{inr(table.totalSpend)}</div></div>
            <div><div className="text-muted">ROAS</div><div className="text-base font-semibold tabular-nums">{formatMetric(table.roas, "multiplier")}</div></div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">{title}: top {table.rows.length} products</caption>
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th scope="col" className="py-1 pr-2 font-medium">Product</th>
                  <th scope="col" className="px-2 py-1 text-right font-medium">Spend</th>
                  <th scope="col" className="px-2 py-1 text-right font-medium">ROAS</th>
                  {stopLoss && <th scope="col" className="py-1 pl-2 text-right font-medium"><span className="sr-only">Action</span></th>}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((r) => (
                  <tr key={r.id} className="border-t border-border">
                    <td className="max-w-[10rem] py-1.5 pr-2"><span className="block truncate">{r.title}</span><span className="block truncate text-xs text-muted">SKU {r.sku ?? "not set"}</span></td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{inr(r.spend)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{formatMetric(r.roas, "multiplier")}</td>
                    {stopLoss && <td className="py-1.5 pl-2 text-right"><Link href={`${STOPLOSS_HREF}?product=${encodeURIComponent(r.id)}`} className="text-xs font-medium text-accent hover:underline" aria-label={`Set Stop Loss for ${r.title}`}>Set Stop Loss</Link></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <div className="mt-auto flex flex-wrap gap-3 text-xs font-medium">
        {(quadrant || href) && <Link href={href ?? `/product-intelligence/analytics?quadrant=${quadrant}&${qs}`} className="text-accent hover:underline">View Products</Link>}
        {stopLoss && table.count > 0 && <Link href={STOPLOSS_HREF} className="text-accent hover:underline">Set Stop Loss</Link>}
      </div>
    </Card>
  );
}
