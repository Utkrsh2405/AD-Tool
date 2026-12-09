"use client";
import { Button } from "@/components/ui/button";

export default function AiHooksError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div role="alert" className="space-y-3">
      <p className="font-medium">We could not load AI Hooks.</p>
      <p className="text-sm text-muted">Please try again. If it keeps happening, check that your ad accounts are connected.</p>
      <Button type="button" onClick={reset}>Try again</Button>
    </div>
  );
}
