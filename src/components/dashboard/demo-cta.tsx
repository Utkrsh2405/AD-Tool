"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { loadDemoData } from "@/server/demo/actions";

/** One click to fill every screen with sample Indian D2C data. */
export function DemoCta({ variant = "primary" }: { variant?: "primary" | "secondary" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = () =>
    start(async () => {
      try {
        const r = await loadDemoData({ force: true });
        if (r.ok) { toast.success(r.message); router.refresh(); } else toast.error(r.message);
      } catch {
        toast.error("Could not load the sample data. Please try again.");
      }
    });
  return (
    <Button variant={variant} onClick={go} disabled={pending}>
      {pending ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Sparkles size={16} aria-hidden />}
      {pending ? "Loading sample data..." : "Try with sample data"}
    </Button>
  );
}
