"use client";
import { Button } from "@/components/ui/button";

export default function IntegrationsError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto max-w-md rounded-xl border border-border bg-card p-6 text-center" role="alert">
      <p className="font-medium">We could not load your integrations.</p>
      <p className="mt-1 text-sm text-muted">Please try again in a moment.</p>
      <Button className="mt-4" onClick={reset}>Try again</Button>
    </div>
  );
}
