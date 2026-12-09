"use client";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return <EmptyState title="We could not load your media" description="Nothing was changed. Please try again." actions={<Button onClick={reset}>Try again</Button>} />;
}
