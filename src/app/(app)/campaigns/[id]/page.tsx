import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/server/db";
import { requireOrgContext } from "@/server/session";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { TrendChart, type TrendPoint } from "@/components/campaigns/trend-chart";
import { formatInr } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function CampaignDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireOrgContext();
  const c = await db.campaign.findFirst({
    where: { id, adAccount: { orgId: ctx.orgId } },
    include: { adSets: { include: { ads: true }, orderBy: { name: "asc" } } },
  });
  if (!c) notFound();

  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  since.setUTCDate(since.getUTCDate() - 13);
  const ins = await db.insightDaily.findMany({
    where: { orgId: ctx.orgId, platform: c.platform, level: "CAMPAIGN", entityExtId: c.externalId, date: { gte: since } },
    orderBy: { date: "asc" },
  });
  const trend: TrendPoint[] = ins.map((i) => ({
    date: i.date.toISOString().slice(0, 10),
    spend: Number(i.spend),
    roas: Number(i.spend) > 0 ? Number(i.purchaseValue) / Number(i.spend) : null,
  }));
  const spend = ins.reduce((s, i) => s + Number(i.spend), 0);
  const value = ins.reduce((s, i) => s + Number(i.purchaseValue), 0);
  const purchases = ins.reduce((s, i) => s + Number(i.purchases), 0);

  return (
    <div className="space-y-5">
      <div>
        <Link href="/campaigns" className="text-sm text-muted hover:text-fg">← All campaigns</Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{c.name}</h1>
        <div className="mt-1 flex flex-wrap gap-2">
          <Badge>{c.platform === "META" ? "Meta" : "Google"}</Badge>
          <Badge tone={c.status === "ACTIVE" ? "success" : "neutral"}>{c.status === "ACTIVE" ? "On" : c.status === "PAUSED" ? "Paused" : "Unknown"}</Badge>
          {c.budget && <Badge>{formatInr(Number(c.budget))} {c.budgetType === "LIFETIME" ? "total" : "per day"}</Badge>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Spend (14d)", formatInr(spend, { compact: true })],
          ["Purchases", String(Math.round(purchases))],
          ["ROAS", spend > 0 ? `${(value / spend).toFixed(2)}x` : "-"],
          ["CPA", purchases > 0 ? formatInr(spend / purchases) : "-"],
        ].map(([k, v]) => (
          <Card key={k} className="p-4">
            <div className="text-xs text-muted">{k}</div>
            <div className="mt-1 text-lg font-semibold tabular-nums">{v}</div>
          </Card>
        ))}
      </div>

      <Card>
        <h2 className="mb-2 text-sm font-medium">Last 14 days</h2>
        {trend.length ? <TrendChart data={trend} /> : <p className="py-8 text-center text-sm text-muted">No data for this campaign yet.</p>}
      </Card>

      <Card className="p-0">
        <h2 className="border-b border-border px-4 py-3 text-sm font-medium">
          {c.platform === "META" ? "Ad sets and ads" : "Ad groups and ads"}
        </h2>
        {c.adSets.length === 0 && <p className="p-4 text-sm text-muted">Nothing synced yet.</p>}
        <ul className="divide-y divide-border/60">
          {c.adSets.map((s) => (
            <li key={s.id} className="px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{s.name}</span>
                <span className="text-xs text-muted">
                  {s.status === "ACTIVE" ? "On" : "Paused"}
                  {s.budget ? ` · ${formatInr(Number(s.budget))}/day` : ""}
                  {s.bidAmount ? ` · bid ${formatInr(Number(s.bidAmount))}` : ""}
                </span>
              </div>
              {s.ads.length > 0 && (
                <ul className="mt-1.5 space-y-0.5 pl-3 text-sm text-muted">
                  {s.ads.map((a) => (
                    <li key={a.id}>{a.name} <span className="text-xs">({a.status === "ACTIVE" ? "on" : "paused"})</span></li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
