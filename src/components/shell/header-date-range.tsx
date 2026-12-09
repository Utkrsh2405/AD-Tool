"use client";
import { usePathname } from "next/navigation";
import { DateRangePicker } from "@/components/dashboard/date-range-picker";
import { useDateRange } from "./use-date-range";
import { usesGlobalRange } from "./global-range-paths";

export { usesGlobalRange };

export function HeaderDateRange() {
  const pathname = usePathname();
  const r = useDateRange();
  if (!usesGlobalRange(pathname)) return null;
  return <DateRangePicker from={r.from} to={r.to} tz={r.tz} today={r.today} onChange={r.setRange} />;
}
