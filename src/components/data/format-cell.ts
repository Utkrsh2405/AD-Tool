import { formatInr, formatNumberIndian } from "@/lib/format";
import type { CellFormat } from "./types";

export function formatCell(
  value: string | number | null | undefined,
  format: CellFormat = "text",
  opts: { ratio?: boolean; compact?: boolean } = {},
): string {
  if (value === null || value === undefined || value === "") return "—";
  if (format === "text" || format === "badge") return String(value);
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return "—";
  switch (format) {
    case "inr": return formatInr(n, { compact: opts.compact });
    case "number": return formatNumberIndian(n, Number.isInteger(n) ? 0 : 2);
    case "percent": return `${formatNumberIndian(opts.ratio ? n * 100 : n, 1)}%`;
    case "multiplier": return `${formatNumberIndian(n, 2)}x`;
  }
}
