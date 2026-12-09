"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/components/ui/toast";

type R = { ok: boolean; message: string };

/** Runs a server action, shows its message as a toast, refreshes server data. */
export function useRun() {
  const [pending, start] = useTransition();
  const router = useRouter();
  const run = (fn: () => Promise<R>, after?: (r: R) => void) =>
    start(async () => {
      const r = await fn();
      if (r.ok) toast.success(r.message || "Saved."); else toast.error(r.message || "Something went wrong.");
      if (r.ok) { after?.(r); router.refresh(); }
    });
  return { pending, run, start };
}
