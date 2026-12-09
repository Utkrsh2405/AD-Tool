"use client";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { Button, buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div role="alert" className="py-8">
      <EmptyState
        icon={AlertTriangle}
        title="This page hit a snag"
        description={`We could not load this page just now. Your data is safe. Try again, or go back to the overview.${error.digest ? ` (Ref: ${error.digest})` : ""}`}
        actions={
          <>
            <Button onClick={reset}>Try again</Button>
            <Link href="/overview" className={buttonClass("secondary")}>Go to overview</Link>
          </>
        }
      />
    </div>
  );
}
