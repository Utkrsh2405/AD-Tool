"use client";
import { AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

export default function GoogleAdsError({ reset }: { error: Error; reset: () => void }) {
  return (
    <EmptyState icon={AlertCircle} title="Something went wrong" description="We could not load this part of Google Ads. Your data is safe. Try again." actions={<Button onClick={reset}>Try again</Button>} />
  );
}
