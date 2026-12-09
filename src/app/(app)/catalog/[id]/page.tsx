import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { db } from "@/server/db";
import { describeTree, evaluateTree, validateTree, type Group, type Rule } from "@/lib/productsets";
import { loadFacts } from "@/server/productsets/members";
import { loadCatalogOptions, loadSuggestions, templateOptions } from "@/server/productsets/load";
import { timeAgo } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { SetWizard } from "@/components/catalog/set-wizard";
import { SyncChips } from "@/components/catalog/sync-chips";
import { SetActions } from "@/components/catalog/set-actions";
import { MembersTable, type MemberRow } from "@/components/catalog/members-table";
import { GoogleHowTo, MetaHowTo } from "@/components/catalog/howto";
import { friendlySyncError } from "@/components/catalog/friendly";
import type { SyncView } from "@/components/catalog/types";

export const dynamic = "force-dynamic";
const ROW_CAP = 500;

function leaves(g: Group): Rule[] {
  return g.rules.flatMap((r) => ("op" in r ? leaves(r) : [r]));
}

export default async function SetDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireOrgContext();
  const { id } = await params;
  const set = await db.productSet.findFirst({
    where: { id, orgId: ctx.orgId, purpose: "SET" },
    include: { syncs: { include: { catalog: { select: { id: true, platform: true, name: true } } } } },
  });
  if (!set) notFound();
  const canEdit = hasRole(ctx.role, "MARKETER");
  const v = validateTree(set.ruleTree);

  const members = await db.productSetMember.findMany({
    where: { productSetId: id, productSet: { orgId: ctx.orgId } },
    take: ROW_CAP,
    select: { productId: true },
  });
  const facts = await loadFacts(ctx.orgId, members.map((m) => m.productId));
  const rows: MemberRow[] = facts.map((f) => ({
    id: f.id, title: f.title, price: f.minPrice, stockPct: f.inStockPct,
    why: v.ok
      ? leaves(v.tree).filter((r) => evaluateTree({ op: "AND", rules: [r] }, f)).slice(0, 3).map((r) => describeTree({ op: "AND", rules: [r] }).replace(/^Products that /, ""))
      : [],
  }));

  const catalogIds = set.syncs.map((s) => s.catalogId);
  const unmatched = catalogIds.length
    ? await db.catalogItemMap.count({ where: { catalogId: { in: catalogIds }, productId: null, catalog: { connection: { orgId: ctx.orgId } } } })
    : 0;

  const syncs: SyncView[] = set.syncs.map((x) => ({
    id: x.id, platform: x.catalog.platform as "META" | "GOOGLE", catalogName: x.catalog.name, status: x.lastStatus,
    lastPushedAt: x.lastPushedAt?.toISOString() ?? null, lastError: x.lastError, pushedCount: x.pushedCount,
    googleCustomLabel: x.googleCustomLabel, googleLabelValue: x.googleLabelValue,
  }));
  const google = syncs.find((s) => s.platform === "GOOGLE" && s.googleCustomLabel && s.googleLabelValue);
  const hasMeta = syncs.some((s) => s.platform === "META");
  const [catalogs, suggestions] = canEdit ? await Promise.all([loadCatalogOptions(ctx.orgId, id), loadSuggestions(ctx.orgId)]) : [[], null];

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link href="/catalog" className="text-sm text-muted hover:text-fg">← Product sets</Link>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold">{set.name}</h1>
          <Badge>{set.memberCount} products</Badge>
          {set.status === "PAUSED" && <Badge tone="warning">Paused</Badge>}
          {set.autoRefresh && <Badge tone="success">Auto-updates</Badge>}
        </div>
        <p className="text-sm text-muted">{v.ok ? describeTree(v.tree) : "This rule needs to be fixed."}</p>
        <SetActions id={id} paused={set.status === "PAUSED"} canEdit={canEdit} canDelete={hasRole(ctx.role, "ADMIN")} memberCount={set.memberCount} platforms={[...new Set(set.syncs.map((x) => (x.catalog.platform === "META" ? "Meta" : "Google")))]} />
      </div>

      <section className="space-y-2">
        <h2 className="font-medium">Where it is sent</h2>
        <SyncChips setId={id} syncs={syncs} canEdit={canEdit} />
        {unmatched > 0 && (
          <Card className="text-sm">
            <p><strong>{unmatched} items in your ad catalog could not be matched to a Shopify product</strong>, so they will not be included.</p>
            <details className="mt-1 text-muted">
              <summary className="cursor-pointer">Why?</summary>
              <p className="mt-1">This usually happens when the catalog has old products, or when item IDs in Meta or Google do not follow Shopify's format. Check that your Shopify channel feed is up to date, then push again.</p>
            </details>
          </Card>
        )}
      </section>

      {syncs.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-medium">Sync history</h2>
          <ul className="divide-y divide-border rounded-xl border border-border text-sm">
            {syncs.map((s) => (
              <li key={s.id} className="flex flex-wrap justify-between gap-2 px-3 py-2">
                <span>{s.platform === "META" ? "Meta" : "Google"} · {s.catalogName}</span>
                <span className="text-muted">
                  {s.lastPushedAt ? `${s.pushedCount} products, ${timeAgo(s.lastPushedAt)}` : "Not sent yet"}
                  {s.status === "FAILED" && ` · ${friendlySyncError(s.lastError, s.platform).message}`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        {google && <GoogleHowTo slot={google.googleCustomLabel!} value={google.googleLabelValue!} />}
        {hasMeta && <MetaHowTo setName={set.name} />}
      </div>

      <section className="space-y-2">
        <h2 className="font-medium">Products in this set</h2>
        {members.length === ROW_CAP && <p className="text-xs text-muted">Showing the first {ROW_CAP} products.</p>}
        <MembersTable rows={rows} />
      </section>

      {canEdit && v.ok && suggestions && (
        <section className="space-y-2">
          <h2 className="font-medium">Edit this set</h2>
          <SetWizard
            templates={templateOptions()} catalogs={catalogs} suggestions={suggestions}
            initial={{
              id, name: set.name, tree: v.tree, autoRefresh: set.autoRefresh,
              targets: set.syncs.map((s) => ({ catalogId: s.catalogId, googleCustomLabel: s.googleCustomLabel ?? undefined, googleLabelValue: s.googleLabelValue ?? undefined })),
            }}
          />
        </section>
      )}
    </div>
  );
}
