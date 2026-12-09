"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Facebook } from "lucide-react";
import { buttonClass, Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { toast } from "@/components/ui/toast";
import { loadDemoData } from "@/server/demo/actions";

/** Shown when no Meta ad account is connected. */
export function ConnectEmpty({ canDemo }: { canDemo: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState<string | null>(null);
  function load(force: boolean) {
    start(async () => {
      const r = await loadDemoData({ force });
      if (r.needsConfirm) { setConfirm(r.message); return; }
      if (!r.ok) { toast.error(r.message); return; }
      toast.success("Sample data is ready. Everything you try here stays inside AdPilot.");
      setConfirm(null);
      router.refresh();
    });
  }
  return (
    <EmptyState
      icon={Facebook}
      title="Connect Meta to get started"
      description={<>Link your Facebook and Instagram ad account to build audiences, upload customer lists and publish catalog products. Want to look around first? Try sample data, which never touches a real ad account.</>}
      actions={
        <div className="flex flex-col items-stretch gap-2 sm:flex-row">
          <Link href="/settings/connections?connect=meta" className={buttonClass("primary")}>Connect Meta</Link>
          {canDemo && <Button variant="secondary" disabled={pending} onClick={() => load(false)}>{pending ? "Loading sample data..." : "Try sample data"}</Button>}
          {confirm && (
            <div role="alert" className="rounded-lg border border-border bg-card p-3 text-left text-sm sm:max-w-sm">
              <p>{confirm}</p>
              <Button className="mt-2" variant="secondary" disabled={pending} onClick={() => load(true)}>Yes, add sample data</Button>
            </div>
          )}
        </div>
      }
    />
  );
}
