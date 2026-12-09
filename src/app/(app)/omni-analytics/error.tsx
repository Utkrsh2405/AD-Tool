"use client";
import { Button } from "@/components/ui/button";

export default function OmniError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div role="alert" className="rounded-xl border border-danger/40 bg-danger/10 p-5 text-sm">
      <p className="font-medium text-danger">We could not load this page.</p>
      <p className="mt-1 text-muted">Please try again in a moment.</p>
      <Button variant="secondary" className="mt-3" onClick={reset}>Try again</Button>
    </div>
  );
}
