import Link from "next/link";
import { Hammer, Info } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { buttonClass } from "@/components/ui/button";

/** Quiet explainer under a table or header. */
export function Note({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "warning" }) {
  return (
    <p role="note" className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${tone === "warning" ? "border-warning/40 bg-warning/10" : "border-border bg-surface2"} text-muted`}>
      <Info aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

export function SoonPage({ title, description, need, children }: { title: string; description: string; need: string[]; children?: ReactNode }) {
  return (
    <div className="space-y-6">
      <PageHeader title={title} description={description} actions={<Badge tone="soon">Coming soon</Badge>} />
      <EmptyState
        icon={Hammer}
        title="This view is not available yet"
        description="We do not store this data yet, so we will not show made-up numbers. Your campaign and ad analysis keeps working as usual."
        actions={<Link href="/campaign-manager/google/campaigns" className={buttonClass("secondary")}>See Google campaigns</Link>}
      />
      <section aria-label="What is needed" className="rounded-xl border border-border bg-card p-4">
        <h2 className="text-sm font-semibold">What we need to build this</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">{need.map((n) => <li key={n}>{n}</li>)}</ul>
      </section>
      {children}
    </div>
  );
}

export function NoAdsConnected({ platform }: { platform: string }) {
  return (
    <EmptyState
      title={`No ${platform} ad data yet`}
      description={`Connect your ${platform} ad account in Settings and let it finish syncing, then your numbers show up here.`}
      actions={<Link href="/settings/connections" className={buttonClass("secondary")}>Open connections</Link>}
    />
  );
}
