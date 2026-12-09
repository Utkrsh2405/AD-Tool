import Link from "next/link";
import { Layers } from "lucide-react";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { db } from "@/server/db";
import { parseDateRange } from "@/lib/data/date-range";
import { loadFacts, type FactRow } from "@/server/analytics/product-insights";
import { sumT } from "@/server/product-intel/query";
import { describeTree, validateTree } from "@/lib/productsets";
import { formatInr, formatNumberIndian } from "@/lib/format";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { buttonClass } from "@/components/ui/button";

export const dynamic = "force-dynamic";
type SP = Record<string, string | string[] | undefined>;

export default async function GroupsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requireOrgContext();
  const sp = await searchParams;
  const range = parseDateRange({ get: (k) => (typeof sp[k] === "string" ? (sp[k] as string) : null) });
  const canEdit = hasRole(ctx.role, "MARKETER");
  const groups = await db.productSet.findMany({
    where: { orgId: ctx.orgId, purpose: "GROUP" }, orderBy: { createdAt: "desc" },
    select: { id: true, name: true, description: true, memberCount: true, ruleTree: true, members: { select: { productId: true } } },
  });
  const facts = groups.length ? await loadFacts(ctx.orgId, range) : [];
  const byProduct = new Map<string, FactRow[]>();
  for (const f of facts) {
    const list = byProduct.get(f.productId) ?? [];
    list.push(f);
    byProduct.set(f.productId, list);
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Product groups"
        description="Your own groupings, such as festive range or high-margin items, used only to compare performance inside AdPilot. Nothing here is sent to Meta or Google."
        actions={canEdit && <Link href="/product-intelligence/groups/new" className={buttonClass("primary")}>New group</Link>}
      />
      <p className="text-sm text-muted">Need products to show up in your ads? Those are <Link href="/catalog" className="text-accent underline">product sets</Link>, which sync to Meta and Google.</p>
      {groups.length === 0 ? (
        <EmptyState icon={Layers} title="No product groups yet" description="Make a group with a few simple rules, like a collection or a price band, and see how it performs against the rest."
          actions={canEdit ? <Link href="/product-intelligence/groups/new" className={buttonClass("primary")}>Create your first group</Link> : undefined} />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Product groups">
          {groups.map((g) => {
            const t = sumT(g.members.flatMap((m) => byProduct.get(m.productId) ?? []));
            const v = validateTree(g.ruleTree);
            return (
              <li key={g.id}>
                <Link href={`/product-intelligence/groups/${g.id}`} className="block h-full">
                  <Card className="h-full space-y-2 transition-colors hover:bg-surface2">
                    <div className="flex items-baseline justify-between gap-2">
                      <h2 className="truncate font-medium">{g.name}</h2>
                      <span className="shrink-0 text-xs text-muted">{formatNumberIndian(g.memberCount)} products</span>
                    </div>
                    <p className="line-clamp-2 text-xs text-muted">{g.description || (v.ok ? describeTree(v.tree) : "Rules need fixing.")}</p>
                    <dl className="grid grid-cols-3 gap-2 text-sm">
                      <div><dt className="text-xs text-muted">Spend</dt><dd className="font-medium">{formatInr(t.spend, { compact: true })}</dd></div>
                      <div><dt className="text-xs text-muted">Revenue</dt><dd className="font-medium">{formatInr(t.revenue, { compact: true })}</dd></div>
                      <div><dt className="text-xs text-muted">ROAS</dt><dd className="font-medium">{t.roas === null ? "—" : `${formatNumberIndian(t.roas, 2)}x`}</dd></div>
                    </dl>
                  </Card>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
