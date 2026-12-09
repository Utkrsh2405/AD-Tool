import type { ReportTable } from "@/server/reports/data";
import { formatCell } from "./preview-table";

/** Compact peek at the first table: the first few columns and rows. */
export function MiniPreview({ table, rows = 4, cols = 5 }: { table: ReportTable; rows?: number; cols?: number }) {
  const columns = table.columns.slice(0, cols);
  if (table.rows.length === 0) return <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted">No data for this period yet.</p>;
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full min-w-max text-xs" aria-label={`${table.title} (preview)`}>
        <thead className="bg-surface2">
          <tr>{columns.map((c, i) => <th key={c.key} scope="col" className={`whitespace-nowrap px-3 py-1.5 font-medium text-muted ${i === 0 ? "text-left" : "text-right"}`}>{c.label}</th>)}</tr>
        </thead>
        <tbody>
          {table.rows.slice(0, rows).map((r, ri) => (
            <tr key={ri} className="border-t border-border/60">
              {columns.map((c, i) => <td key={c.key} className={`whitespace-nowrap px-3 py-1.5 tabular-nums ${i === 0 ? "text-left" : "text-right"}`}>{formatCell(r[c.key] ?? null, c.type)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
