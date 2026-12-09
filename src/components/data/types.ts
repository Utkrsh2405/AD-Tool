import type { ReactNode } from "react";

export type CellFormat = "inr" | "number" | "percent" | "multiplier" | "text" | "badge";
export type BadgeTone = "neutral" | "success" | "warning" | "danger";

export interface DataColumn<T> {
  id: string;
  header: string;
  /** Raw value used for display, sort and CSV. */
  accessor: (row: T) => string | number | null | undefined;
  format?: CellFormat;
  align?: "left" | "right";
  sortable?: boolean;
  /** Default true. */
  defaultVisible?: boolean;
  /** Group label shown in the column picker (e.g. "Spend", "Orders"). */
  group?: string;
  /** Percent values: true when the raw value is a 0-1 ratio rather than 0-100. */
  ratio?: boolean;
  compact?: boolean;
  badgeTone?: (value: string | number | null | undefined, row: T) => BadgeTone;
  /** Custom cell; CSV still uses accessor. */
  render?: (row: T) => ReactNode;
  className?: string;
}

export type SortState = { id: string; desc: boolean } | null;

export interface ServerMode {
  page: number; // 0-based
  pageSize: number;
  total: number;
  sort: SortState;
  /** Current server-side search text (from the URL), so the box survives reloads and chip clears. */
  search?: string;
  onChange: (next: { page: number; pageSize: number; sort: SortState; search?: string }) => void;
}

export type Density = "comfortable" | "compact";
