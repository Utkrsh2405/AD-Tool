import Link from "next/link";
import { requireOrgContext } from "@/server/session";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatInr } from "@/lib/format";
import { readyParamCount } from "@/lib/omni/emq";
import { getOverviewNumbers } from "@/server/omni/queries";
import { resolveRange } from "@/server/omni/range";
import { RangeLinks } from "@/components/omni/range-links";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireOrgContext();
  const r = await resolveRange(ctx.orgId, await searchParams);
  const { mix, capi, store } = await getOverviewNumbers(ctx.orgId, r.from, r.to);
  const spend = mix.rows.reduce((a, x) => a + x.spend, 0);
  const top = mix.rows[0];
  const ready = readyParamCount(capi.tips);
  const cards = [
    { href: "/omni-analytics/media-mix", title: "Media Mix", value: spend > 0 ? formatInr(spend) : "No spend", note: top ? `${top.label} gets ${top.spendSharePct}% of it` : "Connect an ad account to see the split" },
    { href: "/omni-analytics/capi", title: "Conversions API", value: `${ready} of 4`, note: "customer details your orders can send to Meta", tag: "Simulated" },
    { href: "/omni-analytics/store-report", title: "Store Report", value: store.length ? `${store.length} locations` : "No offline sales", note: store.length ? "with point-of-sale orders" : "Fills in when POS orders arrive", tag: store.length ? undefined : "Soon" },
    { href: "/omni-analytics/offline-audiences", title: "Offline Audiences", value: "Locked", note: "Premium feature", tag: "Premium" },
  ];
  return (
    <div>
      <PageHeader title="Omni Analytics" description="One place to see where your budget goes and how well your sales are tracked." />
      <RangeLinks base="/omni-analytics/overview" {...r} />
      <div className="grid gap-3 sm:grid-cols-2">
        {cards.map((c) => (
          <Link key={c.href} href={c.href} className="rounded-xl border border-border bg-card p-4 shadow-sm hover:bg-surface2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
            <div className="flex items-center justify-between"><span className="text-sm text-muted">{c.title}</span>{c.tag && <Badge tone="soon">{c.tag}</Badge>}</div>
            <p className="mt-1 text-2xl font-semibold">{c.value}</p>
            <p className="text-xs text-muted">{c.note}</p>
          </Link>
        ))}
      </div>
      <Card className="mt-4 text-sm text-muted">Ad figures are what the platforms report for themselves. Readiness numbers are counted from your own orders. Nothing here is sent to an ad platform.</Card>
    </div>
  );
}
