import Link from "next/link";
import { ArrowRight, Boxes, ListChecks, Search, ShoppingBag, Users } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { NoGoogle } from "@/components/google-studio/no-google";
import { SimulatedBadge } from "@/components/studio";
import { overviewAction } from "@/server/google-studio/actions-overview";
import { formatInr, formatNumberIndian } from "@/lib/format";

export const dynamic = "force-dynamic";

const QUICK = [
  { href: "/google-ads/search", title: "Build a Search campaign", text: "Show up when people search for what you sell.", icon: Search },
  { href: "/google-ads/shopping", title: "Shopping & Performance Max", text: "Show your products with photos and prices.", icon: ShoppingBag },
  { href: "/google-ads/keywords", title: "Keyword lists", text: "Save keywords and words to block.", icon: ListChecks },
  { href: "/google-ads/audiences", title: "Audiences", text: "Reach past visitors and customers.", icon: Users },
  { href: "/google-ads/merchant", title: "Merchant products", text: "Send products to Google Merchant Center.", icon: Boxes },
];

export default async function Page() {
  const d = await overviewAction();
  if (!d.state.connected) return (<><PageHeader title="Google Ads" description="Plan keywords, build search campaigns and push products to Google Shopping." /><NoGoogle /></>);
  const m = d.merchant;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Google Ads"
        description={<>Account: {d.state.accountName} {d.state.demo && <SimulatedBadge />}</>}
        actions={<Link href="/google-ads/search" className={buttonClass("primary")}>New Search campaign</Link>}
      />
      <section aria-label="Quick actions" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {QUICK.map((q) => (
          <Link key={q.href} href={q.href} className="group rounded-xl border border-border bg-card p-4 shadow-sm transition-colors hover:bg-surface2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
            <q.icon size={18} aria-hidden className="text-accent" />
            <p className="mt-2 text-sm font-semibold">{q.title}</p>
            <p className="mt-0.5 text-xs text-muted">{q.text}</p>
          </Link>
        ))}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <h2 className="text-sm font-semibold">Your campaigns by type</h2>
          {d.campaignsByType.length === 0 ? (
            <p className="mt-3 text-sm text-muted">No campaigns yet. Build your first one above.</p>
          ) : (
            <ul className="mt-3 divide-y divide-border">
              {d.campaignsByType.map((c) => (
                <li key={c.type} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span>{c.type}</span>
                  <span className="flex items-center gap-2 text-muted"><Badge tone="success">{c.active} on</Badge><Badge>{c.paused} paused</Badge><span className="tabular-nums">{c.count} total</span></span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-4">
          <h2 className="text-sm font-semibold">Product status in Merchant Center</h2>
          {!m ? (
            <p className="mt-3 text-sm text-muted">No Merchant Center linked yet. <Link className="text-accent underline" href="/google-ads/merchant">See how to set it up</Link>.</p>
          ) : m.error ? (
            <p role="alert" className="mt-3 text-sm text-warning">{m.error}</p>
          ) : (
            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-success/10 p-3"><p className="text-xl font-semibold text-success tabular-nums">{formatNumberIndian(m.approved)}</p><p className="text-xs text-muted">Approved</p></div>
              <div className="rounded-lg bg-warning/10 p-3"><p className="text-xl font-semibold text-warning tabular-nums">{formatNumberIndian(m.pending)}</p><p className="text-xs text-muted">Waiting</p></div>
              <div className="rounded-lg bg-danger/10 p-3"><p className="text-xl font-semibold text-danger tabular-nums">{formatNumberIndian(m.disapproved)}</p><p className="text-xs text-muted">Rejected</p></div>
            </div>
          )}
          {m && <Link href="/google-ads/merchant" className="mt-3 inline-flex items-center gap-1 text-sm text-accent">Manage products <ArrowRight size={14} aria-hidden /></Link>}
        </Card>

        <Card className="p-4">
          <h2 className="text-sm font-semibold">Search terms worth a look</h2>
          <p className="text-xs text-muted">Search terms are the exact words people typed before seeing your ad.</p>
          {d.searchTerms.length === 0 ? (
            <p className="mt-3 text-sm text-muted">Once your Search campaigns have run for a few days, the best and worst terms show up here.</p>
          ) : (
            <ul className="mt-3 divide-y divide-border">
              {d.searchTerms.map((t) => (
                <li key={t.term} className="py-2 text-sm">
                  <div className="flex items-center justify-between gap-2"><span className="font-medium">{t.term}</span><Badge tone={t.kind === "winner" ? "success" : "warning"}>{t.kind === "winner" ? "Working" : "Wasting"}</Badge></div>
                  <p className="text-xs text-muted">{t.clicks} clicks, {formatInr(t.spendInr)} spent. {t.note}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-4">
          <h2 className="text-sm font-semibold">Audiences and drafts</h2>
          <p className="mt-2 text-sm text-muted">{d.lists.length} audience list(s) ready to use.</p>
          {d.drafts.length > 0 && (
            <ul className="mt-2 space-y-1 text-sm">
              {d.drafts.map((x) => <li key={x.id} className="flex items-center justify-between"><span className="truncate">{x.name}</span><Badge>{x.status.toLowerCase()}</Badge></li>)}
            </ul>
          )}
          <Link href="/campaigns" className="mt-3 inline-flex items-center gap-1 text-sm text-accent">All campaigns <ArrowRight size={14} aria-hidden /></Link>
        </Card>
      </div>
    </div>
  );
}
