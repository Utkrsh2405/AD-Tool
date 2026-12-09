import Link from "next/link";
import { redirect } from "next/navigation";
import { BarChart3, Layers, Package, Ruler, Sparkles, Target, type LucideIcon } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";

export const dynamic = "force-dynamic";

interface Tile { href: string; title: string; blurb: string; icon: LucideIcon; badge?: string }
const TILES: Tile[] = [
  { href: "/product-intelligence/analytics", title: "Product analytics", blurb: "Spend, sales and ROAS for every product, category and collection, on Meta and Google.", icon: BarChart3 },
  { href: "/product-intelligence/groups", title: "Product groups", blurb: "Your own groupings for comparing performance. Used inside AdPilot only.", icon: Layers },
  { href: "/catalog", title: "Product sets", blurb: "Groups of products that sync to your Meta and Google catalogs.", icon: Package },
  { href: "/product-intelligence/stoploss", title: "Product stoploss", blurb: "Stop ads for products that spend without selling.", icon: Target },
  { href: "/product-intelligence/sizes", title: "Core size availability", blurb: "Spot products whose best-selling sizes are sold out.", icon: Ruler },
  { href: "/product-intelligence/ppm-agent", title: "PPM Agent", blurb: "An assistant that reviews product performance for you.", icon: Sparkles },
];

export default async function ProductIntelligencePage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { view } = await searchParams;
  if (view === "stop-loss") redirect("/product-intelligence/stoploss");
  if (view === "analytics") redirect("/product-intelligence/analytics");
  return (
    <div className="space-y-5">
      <PageHeader title="Product Intelligence" description="See which products make you money and which only burn ad spend." />
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Product Intelligence sections">
        {TILES.map((t) => (
          <li key={t.href}>
            <Link href={t.href} className="group block h-full rounded-xl border border-border bg-card p-4 transition-colors hover:bg-surface2">
              <div className="flex items-start justify-between gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent"><t.icon aria-hidden size={18} /></span>
                {t.badge && <Badge tone="soon">{t.badge}</Badge>}
              </div>
              <h2 className="mt-3 text-sm font-semibold">{t.title}</h2>
              <p className="mt-1 text-sm text-muted">{t.blurb}</p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
