import Link from "next/link";
import { formatInr, formatNumberIndian } from "@/lib/format";
import { loadOverview } from "./load";

/** Streams in next to the "leave out flagged orders" toggle: "Left out 12 orders · ₹48.2k". */
export async function ExcludedNote({ orgId, tz, qs, indian }: { orgId: string; tz: string; qs: string; indian: boolean }) {
  try {
    const { excluded } = await loadOverview(orgId, tz, qs);
    const money = excluded.netSales >= 1000 && excluded.netSales < 1e5 ? `₹${(excluded.netSales / 1000).toFixed(1).replace(/\.0$/, "")}k` : formatInr(excluded.netSales, { compact: true, indian });
    return (
      <Link href="/settings/data-filters" className="text-xs text-accent hover:underline">
        Left out {formatNumberIndian(excluded.orders)} {excluded.orders === 1 ? "order" : "orders"} · {money}
      </Link>
    );
  } catch {
    return null;
  }
}
