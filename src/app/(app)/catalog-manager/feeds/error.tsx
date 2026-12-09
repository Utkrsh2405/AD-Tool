"use client";
import { Button } from "@/components/ui/button";

export default function FeedsError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div role="alert" className="space-y-3">
      <p className="font-medium">We could not load this page.</p>
      <p className="text-sm text-muted">Please try again. If it keeps happening, check that your feed link or file is still available.</p>
      <Button type="button" onClick={reset}>Try again</Button>
    </div>
  );
}
