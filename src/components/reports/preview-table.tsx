import type { Cell, ColType, ReportTable } from "@/server/reports/data";
import { formatInr, formatNumberIndian } from "@/lib/format";

export function formatCell(v: Cell, type: ColType): string {
  if (v == null) return "-";
  if (typeof v === "string") return v;
  if (!Number.isFinite(v)) return "-";
  switch (type) {
    case "inr": return formatInr(v, { compact: Math.abs(v) >= 1e5 });
    case "int": return formatNumberIndian(v);
    case "pct": return `${(v * 100).toFixed(1)}%`;
    case "x": return `${v.toFixed(2)}x`;
    case "dec": return v.toFixed(2);
    default: return String(v);
  }
}

export function PreviewTable({ table }: { table: ReportTable }) {
  return (
    <section className="space-y-2">
      <h4 className="text-sm font-medium">{table.title}</h4>
      {table.rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted">Nothing to show for this period.</p>
      ) : (
        <div className="max-h-96 overflow-auto rounded-lg border border-border" tabIndex={0} aria-label={table.title}>
          <table className="w-full min-w-max text-xs">
            <thead className="sticky top-0 bg-card">
              <tr className="border-b border-border">
                {table.columns.map((c, i) => (
                  <th key={c.key} scope="col" className={`whitespace-nowrap px-3 py-2 font-medium text-muted ${i === 0 ? "text-left" : "text-right"}`}>{c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((r, ri) => (
                <tr key={ri} className={`border-b border-border/60 last:border-0 ${r[table.columns[0].key] === "Total" ? "font-semibold" : ""}`}>
                  {table.columns.map((c, i) => (
                    <td key={c.key} className={`whitespace-nowrap px-3 py-1.5 tabular-nums ${i === 0 ? "text-left" : "text-right"}`}>{formatCell(r[c.key] ?? null, c.type)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {table.note && <p className="text-xs text-muted">{table.note}</p>}
    </section>
  );
}
