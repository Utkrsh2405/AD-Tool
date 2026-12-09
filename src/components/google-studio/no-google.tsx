"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { Button, buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { toast } from "@/components/ui/toast";
import { loadDemoData } from "@/server/demo/actions";

/** Shown in every Google Ads page when no Google account is connected yet. */
export function NoGoogle() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState(false);
  return (
    <EmptyState
      icon={Search}
      title="Connect Google Ads to get started"
      description="Plan keywords, build Search campaigns and push products to Google Shopping. Nothing is created until you confirm, and everything starts paused."
      actions={
        <>
          <Link href="/settings/connections?connect=google" className={buttonClass("primary")}>Connect Google Ads</Link>
          <Button variant="secondary" disabled={pending || busy} onClick={() => {
            setBusy(true);
            start(async () => {
              const r = await loadDemoData();
              setBusy(false);
              if (r.needsConfirm) { const r2 = confirm(r.message) ? await loadDemoData({ force: true }) : null; if (!r2) return; toast.success(r2.message); }
              else if (r.ok) toast.success("Sample data is ready. Everything here is simulated.");
              else { toast.error(r.message); return; }
              router.refresh();
            });
          }}>
            {pending || busy ? "Loading sample data..." : "Try sample data"}
          </Button>
        </>
      }
    />
  );
}
