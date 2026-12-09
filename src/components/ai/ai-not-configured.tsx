import { Sparkles } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/** Shown where an AI feature would run when no Anthropic key is set. */
export function AiNotConfigured({ className }: { className?: string }) {
  return (
    <Card className={cn("flex items-start gap-3", className)} role="note" aria-label="AI is not set up">
      <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent/10 text-accent">
        <Sparkles size={16} aria-hidden />
      </div>
      <div className="text-sm">
        <p className="font-medium text-fg">AI is not set up yet</p>
        <p className="mt-1 text-muted">
          What you see here is sample output, not a real AI answer. To turn on real AI, ask whoever manages your account to add an
          Anthropic API key (ANTHROPIC_API_KEY) to the app settings. You can also cap monthly AI spending in rupees.
        </p>
      </div>
    </Card>
  );
}
