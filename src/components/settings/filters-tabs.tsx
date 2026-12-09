"use client";
import { useEffect, useState, type ReactNode } from "react";
import { Tabs } from "@/components/ui/tabs";

/** Switches between the two server-rendered sections of the data-filters page; remembers the tab in the URL hash. */
export function FiltersTabs({ orders, buckets, orderCount, bucketCount }: { orders: ReactNode; buckets: ReactNode; orderCount: number; bucketCount: number }) {
  const [tab, setTab] = useState("orders");
  useEffect(() => { if (window.location.hash === "#buckets") setTab("buckets"); }, []);
  const change = (t: string) => { setTab(t); history.replaceState(null, "", `#${t}`); };
  return (
    <div className="space-y-6">
      <Tabs label="Clean up sections" value={tab} onChange={change} items={[
        { id: "orders", label: `Orders to leave out (${orderCount})` },
        { id: "buckets", label: `Ad spend buckets (${bucketCount})` },
      ]} />
      <div role="tabpanel" aria-labelledby={`tab-${tab}`} className="animate-fade-in">{tab === "orders" ? orders : buckets}</div>
    </div>
  );
}
