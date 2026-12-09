import { cn } from "@/lib/utils";

/** Small preview table (first rows). Horizontal scroll on narrow screens. */
export function SampleTable({ columns, rows, caption, className }: { columns: string[]; rows: Record<string, string>[]; caption: string; className?: string }) {
  if (rows.length === 0 || columns.length === 0) return <p className="text-sm text-muted">No rows to show.</p>;
  return (
    <div className={cn("overflow-x-auto rounded-lg border border-border", className)}>
      <table className="w-full min-w-max text-left text-xs">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-surface2 text-muted">
          <tr>{columns.map((c) => <th key={c} scope="col" className="whitespace-nowrap px-2.5 py-1.5 font-medium">{c}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-border">
              {columns.map((c) => <td key={c} className="max-w-[16rem] truncate px-2.5 py-1.5" title={r[c]}>{r[c] || <span className="text-muted">-</span>}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
