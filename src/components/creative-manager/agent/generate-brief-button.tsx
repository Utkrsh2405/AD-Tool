"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { generateAgentBriefAction } from "@/server/creative-agent/actions";

export function GenerateBriefButton({ canRun, hasBrief }: { canRun: boolean; hasBrief: boolean }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  return (
    <Button
      type="button" disabled={!canRun || busy} title={canRun ? undefined : "You need Marketer access"}
      onClick={() => start(async () => {
        const r = await generateAgentBriefAction();
        if (!r.ok) return void toast.error(r.error);
        toast.success(r.isSample ? "Direction ready (sample wording: AI is not set up)." : "This week's direction is ready.");
        router.refresh();
      })}
    >
      <Sparkles size={16} aria-hidden /> {busy ? "Writing..." : hasBrief ? "Refresh this week's direction" : "Create this week's direction"}
    </Button>
  );
}
