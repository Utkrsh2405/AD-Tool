import Link from "next/link";
import { ArrowRight, Megaphone, PackageSearch, Users, BookOpen, CheckCircle2, AlertTriangle } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge, statusBadge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { formatInr, formatNumberIndian, timeAgo } from "@/lib/format";
import { getShell, loadOverview } from "@/server/meta-studio/loaders";
import { requireOrgContext } from "@/server/session";

export const dynamic = "force-dynamic";

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </Card>
  );
}

export default async function MetaOverviewPage() {
  const shell = await getShell();
  const org = await requireOrgContext();
  if (!shell.acct) return null;
  const o = await loadOverview(shell.acct, org.orgId);
  const conn = statusBadge(o.connectionStatus);
  const healthy = o.connectionStatus === "ACTIVE";
  const quick = [
    { href: "/meta-ads/audiences", label: "Upload your customers", desc: "Find more people like your best buyers.", icon: Users },
    { href: "/meta-ads/catalogs", label: "Push products to Meta", desc: "Send products, prices and stock to your catalog.", icon: PackageSearch },
    { href: "/meta-ads/campaign", label: "Build a campaign", desc: "Created paused. Nothing spends until you say so.", icon: Megaphone },
    { href: "/meta-ads/targeting", label: "Explore targeting", desc: "See how big an interest or city audience is.", icon: BookOpen },
  ];
  return (
    <div className="space-y-6">
      <Card className="flex flex-wrap items-center gap-3 p-4">
        {healthy ? <CheckCircle2 className="text-success" size={20} aria-hidden /> : <AlertTriangle className="text-warning" size={20} aria-hidden />}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Account health <Badge tone={conn.tone} className="ml-1">{conn.label}</Badge></p>
          <p className="text-sm text-muted">
            {healthy ? `${o.connectionName ?? shell.acct.name} is connected and ready.` : o.connectionError ? "Meta reported a problem with this connection. Reconnect to keep publishing." : "This connection needs attention."}
          </p>
        </div>
        {!healthy && <Link href="/settings/connections?connect=meta" className={buttonClass("secondary")}>Reconnect Meta</Link>}
      </Card>

      <section aria-labelledby="ov-numbers" className="space-y-3">
        <h2 id="ov-numbers" className="sr-only">Numbers at a glance</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Campaigns running" value={formatNumberIndian(o.campaigns.active)} hint={`${formatNumberIndian(o.campaigns.paused)} paused`} />
          <Stat label="Audiences" value={formatNumberIndian(o.audiences.total)} hint={`${o.audiences.ready} ready, ${o.audiences.building} building`} />
          <Stat label="Lookalikes" value={formatNumberIndian(o.audiences.lookalikes)} hint="People similar to your best customers" />
          <Stat label="Catalogs" value={formatNumberIndian(o.catalogs.count)} hint={o.catalogs.lastSyncAt ? `Synced ${timeAgo(o.catalogs.lastSyncAt)}` : "Not synced yet"} />
        </div>
      </section>

      <section aria-labelledby="ov-quick" className="space-y-3">
        <h2 id="ov-quick" className="text-sm font-semibold">What would you like to do?</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {quick.map((q) => (
            <Link key={q.href} href={q.href} className="group flex items-start gap-3 rounded-xl border border-border bg-card p-4 shadow-sm transition-colors hover:bg-surface2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
              <span className="mt-0.5 rounded-lg bg-accent/10 p-2 text-accent" aria-hidden><q.icon size={16} /></span>
              <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{q.label}</span><span className="block text-xs text-muted">{q.desc}</span></span>
              <ArrowRight size={16} className="mt-1 text-muted transition-transform group-hover:translate-x-0.5" aria-hidden />
            </Link>
          ))}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <h2 className="text-sm font-semibold">Recent campaigns</h2>
          {o.campaigns.recent.length === 0 ? (
            <EmptyState icon={Megaphone} title="No campaigns yet" description="Build your first one in the campaign builder. It is created paused, so nothing spends." actions={<Link href="/meta-ads/campaign" className={buttonClass("primary")}>Build a campaign</Link>} />
          ) : (
            <ul className="mt-3 divide-y divide-border">
              {o.campaigns.recent.map((c) => (
                <li key={c.id} className="flex items-center gap-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                  {c.budget != null && <span className="shrink-0 text-xs text-muted">{formatInr(c.budget)} {c.budgetType === "LIFETIME" ? "total" : "a day"}</span>}
                  <Badge tone={c.status === "ACTIVE" ? "success" : c.status === "PAUSED" ? "neutral" : "warning"}>{c.status === "ACTIVE" ? "Running" : c.status === "PAUSED" ? "Paused" : "Check"}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="p-4">
          <h2 className="text-sm font-semibold">Catalog and drafts</h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-muted">Catalog</dt><dd className="truncate text-right">{o.catalogs.names.join(", ") || "None connected"}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">Last product push</dt><dd className="text-right">{o.pushes.last ? `${timeAgo(o.pushes.last.at)}, ${o.pushes.last.total - o.pushes.last.failed} of ${o.pushes.last.total} sent` : "No pushes yet"}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">Saved audiences</dt><dd>{o.audiences.saved}</dd></div>
          </dl>
          {o.drafts.length > 0 && (
            <div className="mt-4">
              <p className="text-xs font-medium text-muted">Unfinished campaigns</p>
              <ul className="mt-1 space-y-1">
                {o.drafts.map((d) => <li key={d.id}><Link className="text-sm text-accent hover:underline" href={`/meta-ads/campaign?draft=${d.id}`}>{d.name}</Link> <span className="text-xs text-muted">{timeAgo(d.updatedAt)}</span></li>)}
              </ul>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
