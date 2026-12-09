import Link from "next/link";
import { BarChart3, Globe2, Layers, LineChart, MapPin, Megaphone, Search, Settings, Tag, Zap } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";

export const dynamic = "force-dynamic";

const CARDS = [
  { href: "/campaign-manager/reports", icon: BarChart3, title: "Reports", blurb: "Results by day or campaign with funnel, ROAS and orders views.", soon: false },
  { href: "/campaign-manager/performance/platform", icon: Layers, title: "Platform analysis", blurb: "Meta and Google side by side.", soon: false },
  { href: "/campaign-manager/performance/campaign", icon: Megaphone, title: "Campaign, ad set and ad analysis", blurb: "Find what earns its budget.", soon: false },
  { href: "/campaign-manager/performance/creative", icon: LineChart, title: "Creative analysis", blurb: "Carousel, video and newsfeed compared.", soon: false },
  { href: "/campaign-manager/performance/region", icon: MapPin, title: "Region analysis", blurb: "Orders and sales by state.", soon: false },
  { href: "/campaign-manager/performance/organic-vs-paid", icon: Globe2, title: "Organic vs paid", blurb: "How much of your sales come from ads.", soon: false },
  { href: "/campaign-manager/tags", icon: Tag, title: "Tags", blurb: "Label campaigns and tag them automatically by name.", soon: false },
  { href: "/campaign-manager/automation", icon: Zap, title: "Budget and ad automation", blurb: "Raise or trim budgets by ROAS. Asks before changing anything.", soon: false },
  { href: "/campaign-manager/config", icon: Settings, title: "Campaign settings", blurb: "Funnel stages, order filters and default targeting.", soon: false },
  { href: "/campaign-manager/google/keywords", icon: Search, title: "Keywords and search terms", blurb: "Not available yet.", soon: true },
];

export default function Page() {
  return (
    <div className="space-y-6">
      <PageHeader title="Campaign Manager" description="Run, analyse and automate all your campaigns from one place. Pick Meta or Google on any report page." />
      <section aria-label="Campaign Manager sections" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {CARDS.map((c) => (
          <Link key={c.href} href={c.href} className="rounded-xl border border-border bg-card p-4 transition-colors hover:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
            <div className="flex items-center gap-2">
              <c.icon aria-hidden className="h-4 w-4 text-accent" />
              <h2 className="text-sm font-semibold">{c.title}</h2>
              {c.soon && <Badge tone="soon">Soon</Badge>}
            </div>
            <p className="mt-1 text-sm text-muted">{c.blurb}</p>
          </Link>
        ))}
      </section>
      <div className="flex flex-wrap gap-3 text-sm">
        <Link href="/campaigns" className="text-accent hover:underline">Open campaigns</Link>
        <Link href="/rules" className="text-accent hover:underline">Rules</Link>
      </div>
    </div>
  );
}
