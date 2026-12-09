"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { updateSavedAddress } from "@/server/connect/address";

export function UpdateAddressButton() {
  const router = useRouter();
  const [busy, start] = useTransition();
  return (
    <Button
      variant="secondary"
      disabled={busy}
      aria-label="Update saved address to the one you are using now"
      onClick={() =>
        start(async () => {
          const r = await updateSavedAddress();
          if (r.ok) { toast.success("Saved address updated."); router.refresh(); } else toast.error(r.message);
        })
      }
    >
      {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <RefreshCw size={14} aria-hidden />}
      Update saved address
    </Button>
  );
}
