import type { MetricValues, OverviewData } from "@/lib/metrics/types";
import { PALETTE } from "./palette";
import { formatMetric, pick } from "./fmt";

type Split = OverviewData["paymentSplit"];

export function IndiaPanel({ paymentSplit, topStates, current, indian }: { paymentSplit: Split; topStates: OverviewData["topStates"]; current: MetricValues; indian: boolean }) {
  const cod = (paymentSplit.COD?.netSales ?? 0) + (paymentSplit.PARTIAL_COD?.netSales ?? 0);
  const other = Object.entries(paymentSplit).filter(([k]) => k !== "COD" && k !== "PARTIAL_COD").reduce((a, [, v]) => a + v.netSales, 0);
  const total = cod + other;
  const codPct = total ? (cod / total) * 100 : 0;
  const rto = pick(current, "rto_pct", "rto_rate");
  const delivered = pick(current, "delivered_roas");
  const netOfRto = pick(current, "net_of_rto_sales", "net_sales_after_rto");

  return (
    <section className="rounded-xl border border-border bg-card p-4 shadow-sm" aria-label="India view">
      <h2 className="mb-3 text-sm font-medium">India view</h2>
      <div role="img" aria-label={`Cash on delivery ${codPct.toFixed(0)} percent, prepaid ${(100 - codPct).toFixed(0)} percent of sales`} className="flex h-3 w-full overflow-hidden rounded-full bg-border">
        <div style={{ width: `${codPct}%`, background: PALETTE[1] }} />
        <div style={{ width: `${total ? 100 - codPct : 0}%`, background: PALETTE[0] }} />
      </div>
      <div className="mt-2 flex justify-between text-xs tabular-nums text-muted">
        <span><span className="mr-1 inline-block h-2 w-2 rounded-sm" style={{ background: PALETTE[1] }} />Cash on delivery {codPct.toFixed(0)}%</span>
        <span><span className="mr-1 inline-block h-2 w-2 rounded-sm" style={{ background: PALETTE[0] }} />Prepaid {total ? (100 - codPct).toFixed(0) : 0}%</span>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2">
        {[
          { l: "Returned to origin (RTO)", v: formatMetric(rto, "percent") },
          { l: "Sales after RTO", v: formatMetric(netOfRto, "inr", indian) },
          { l: "Delivered ROAS", v: formatMetric(delivered, "multiplier") },
        ].map((x) => (
          <div key={x.l} className="rounded-lg border border-border p-2.5">
            <div className="text-[11px] leading-tight text-muted">{x.l}</div>
            <div className="mt-1 text-base font-semibold tabular-nums">{x.v}</div>
          </div>
        ))}
      </div>
      <h3 className="mb-1 mt-4 text-xs font-medium uppercase tracking-wide text-muted">Top states</h3>
      {topStates.length === 0 ? (
        <p className="text-sm text-muted">State-wise sales will show up once orders carry a delivery state.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[320px] text-sm tabular-nums">
            <thead>
              <tr className="border-b border-border text-xs text-muted">
                <th scope="col" className="py-1.5 text-left font-medium">State</th>
                <th scope="col" className="py-1.5 text-right font-medium">Orders</th>
                <th scope="col" className="py-1.5 text-right font-medium">Net sales</th>
                <th scope="col" className="py-1.5 text-right font-medium">RTO</th>
              </tr>
            </thead>
            <tbody>
              {topStates.slice(0, 8).map((s) => (
                <tr key={s.state} className="border-b border-border/60">
                  <td className="py-1.5">{s.state}</td>
                  <td className="py-1.5 text-right">{formatMetric(s.orders, "number")}</td>
                  <td className="py-1.5 text-right">{formatMetric(s.netSales, "inr", indian)}</td>
                  <td className="py-1.5 text-right">{formatMetric(s.rtoPct, "percent")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
