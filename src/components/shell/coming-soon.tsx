import Link from "next/link";
import { Hammer } from "lucide-react";
import type { ReactNode } from "react";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

export interface SoonFeature { slug: string; label: string; blurb: string }

/** Polished placeholder for a section that is still being built. Server-safe. `view` selects the feature highlighted. */
export function ComingSoon({ title, description, features, view, actions }: {
  title: string; description: string; features: SoonFeature[]; view?: string; actions?: ReactNode;
}) {
  const focus = features.find((f) => f.slug === view);
  return (
    <div className="space-y-6">
      <PageHeader title={title} description={description} actions={<Badge tone="soon">Coming soon</Badge>} />
      <EmptyState
        icon={Hammer}
        title={focus ? `${focus.label} is being built` : `${title} is being built`}
        description={focus ? focus.blurb : "We are building this next. Nothing here needs setting up yet, and your existing campaigns and reports keep working as usual."}
        actions={actions ?? <Link href="/overview" className={buttonClass("secondary")}>Back to dashboard</Link>}
      />
      <section aria-label="What is coming" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {features.map((f) => (
          <div key={f.slug} className={`rounded-xl border bg-card p-4 ${f.slug === view ? "border-accent" : "border-border"}`}>
            <h3 className="text-sm font-semibold">{f.label}</h3>
            <p className="mt-1 text-sm text-muted">{f.blurb}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
