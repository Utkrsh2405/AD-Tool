"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { clearDemoData, loadDemoData } from "@/server/demo/actions";
import { DemoBadge } from "./demo-badge";

/** One-click sample data: load it to see every screen working, remove it any time. */
export function DemoDataCardView({ hasDemo, className }: { hasDemo: boolean; className?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirmLoad, setConfirmLoad] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  function load(force: boolean) {
    start(async () => {
      try {
        const r = await loadDemoData({ force });
        if (r.needsConfirm) return setConfirmLoad(r.message);
        setConfirmLoad(null);
        if (r.ok) {
          toast.success(r.message);
          router.push("/overview");
          router.refresh();
        } else toast.error(r.message);
      } catch {
        toast.error("Something went wrong. Please try again.");
      }
    });
  }

  function clear() {
    start(async () => {
      try {
        const r = await clearDemoData();
        setConfirmClear(false);
        if (r.ok) {
          toast.success(r.message);
          router.refresh();
        } else toast.error(r.message);
      } catch {
        toast.error("Something went wrong. Please try again.");
      }
    });
  }

  return (
    <Card className={className}>
      <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="rounded-lg bg-accent/10 p-2 text-accent"><Sparkles className="h-5 w-5" aria-hidden /></div>
          <div>
            <h3 className="flex items-center gap-2 font-semibold text-fg">
              {hasDemo ? "You're viewing demo data" : "Explore with sample data"} {hasDemo && <DemoBadge />}
            </h3>
            <p className="mt-1 text-sm text-muted">
              {hasDemo
                ? "Everything here is sample data for a fictional store. Changes you make stay inside the demo and never touch a real ad account."
                : "See every screen working in one click. We add a sample store with 90 days of orders and ads. You can remove it any time."}
            </p>
          </div>
        </div>
        {hasDemo ? (
          <Button variant="secondary" disabled={pending} onClick={() => setConfirmClear(true)}>
            <Trash2 className="h-4 w-4" aria-hidden /> Remove demo data
          </Button>
        ) : (
          <Button disabled={pending} onClick={() => load(false)}>
            {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Sparkles className="h-4 w-4" aria-hidden />}
            {pending ? "Loading sample data..." : "Load demo data"}
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={confirmClear} onClose={() => setConfirmClear(false)} onConfirm={clear} busy={pending} danger confirmLabel="Remove demo data"
        title="Remove the demo data?" description="Only the sample store, campaigns and orders are removed. Anything you connected for real stays exactly as it is."
      />
      <ConfirmDialog
        open={confirmLoad !== null} onClose={() => setConfirmLoad(null)} onConfirm={() => load(true)} busy={pending} confirmLabel="Add demo data"
        title="Add demo data next to your real store?" description={confirmLoad}
      />
    </Card>
  );
}
