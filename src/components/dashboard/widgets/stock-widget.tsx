import Link from "next/link";
import { PackageX } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Donut } from "@/components/dashboard/donut";
import { formatInr, formatNumberIndian } from "@/lib/format";
import type { WidgetData } from "@/server/analytics/dashboard-widgets";

export function StockWidget({ data, indian }: { data: WidgetData["stock"]; indian: boolean }) {
  const slices = [
    { label: "In stock", value: data.inStock, color: "hsl(var(--success))" },
    { label: "Low stock", value: data.low, color: "hsl(var(--warning))" },
    { label: "Out of stock", value: data.outOfStock, color: "hsl(var(--danger))" },
  ];
  const summary = `${data.outPct} percent of products are out of stock. ${slices.map((s) => `${s.label} ${formatNumberIndian(s.value)}`).join(", ")}.`;
  return (
    <Card className="space-y-3" aria-label="Broken sizes and stock">
      <div>
        <h2 className="flex items-center gap-1.5 text-sm font-medium"><PackageX size={15} className="text-warning" aria-hidden="true" />Broken sizes / stock</h2>
        <p className="text-xs text-muted">Live stock right now. Out of stock means nothing left to sell.</p>
      </div>
      {data.total === 0 ? (
        <p className="text-sm text-muted">No products yet. Connect your store to see stock.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-4">
          <Donut slices={slices} centerValue={`${data.outPct}%`} centerLabel="out of stock" ariaLabel={summary} />
          <ul className="space-y-1 text-sm">
            {slices.map((s) => (
              <li key={s.label} className="flex items-center gap-2 tabular-nums"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden="true" />{s.label} <span className="text-muted">{formatNumberIndian(s.value)}</span></li>
            ))}
            {data.unknown > 0 && <li className="text-xs text-muted">{formatNumberIndian(data.unknown)} with unknown stock</li>}
          </ul>
        </div>
      )}
      <div>
        <h3 className="mb-1.5 text-xs font-medium text-muted">Top sellers that are out of stock</h3>
        {data.topOut.length === 0 ? (
          <p className="text-sm text-muted">None of your selling products are out of stock.</p>
        ) : (
          <ul className="space-y-1.5 text-sm">
            {data.topOut.slice(0, 3).map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2">
                <span className="min-w-0"><span className="block truncate">{p.title}</span><span className="block truncate text-xs text-muted">SKU {p.sku ?? "not set"}</span></span>
                <span className="shrink-0 tabular-nums text-muted">{formatInr(p.revenue, { compact: true, indian })} sold</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {data.outOfStock > 0 && <Link href="/product-intelligence/analytics?stock=out" className="text-xs font-medium text-accent hover:underline">View out-of-stock products</Link>}
    </Card>
  );
}
