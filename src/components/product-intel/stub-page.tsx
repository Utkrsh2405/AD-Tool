import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { buttonClass } from "@/components/ui/button";

/** Honest placeholder for a Product Intelligence page that is not built yet. Server-safe. */
export function StubPage({ title, description, badge, icon, headline, body, points }: {
  title: string; description: string; badge: string; icon: LucideIcon; headline: string; body: string; points?: string[];
}) {
  return (
    <div className="space-y-5">
      <div>
        <Link href="/product-intelligence" className="text-sm text-muted hover:text-fg">← Product Intelligence</Link>
      </div>
      <PageHeader title={title} description={description} actions={<Badge tone="soon">{badge}</Badge>} />
      <EmptyState
        icon={icon} title={headline} description={body}
        actions={<Link href="/product-intelligence/analytics" className={buttonClass("secondary")}>Open product analytics</Link>}
      />
      {points && points.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2" aria-label="What to expect">
          {points.map((p) => <li key={p} className="rounded-xl border border-border bg-card p-4 text-sm text-muted">{p}</li>)}
        </ul>
      )}
    </div>
  );
}
