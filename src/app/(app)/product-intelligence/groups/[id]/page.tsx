import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { db } from "@/server/db";
import { parseDateRange } from "@/lib/data/date-range";
import { loadFacts, type FactRow } from "@/server/analytics/product-insights";
import { sumT } from "@/server/product-intel/query";
import { loadSuggestions } from "@/server/productsets/load";
import { describeTree, validateTree } from "@/lib/productsets";
import { formatInr, formatNumberIndian } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { GroupEditor } from "@/components/product-intel/group-editor";

export const dynamic = "force-dynamic";
type SP = Record<string, string | string[] | undefined>;
const ROW_CAP = 100;

export default async function GroupDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const ctx = await requireOrgContext();
  const { id } = await params;
  const sp = await searchParams;
  const range = parseDateRange({ get: (k) => (typeof sp[k] === "string" ? (sp[k] as string) : null) });
  const group = await db.productSet.findFirst({
    where: { id, orgId: ctx.orgId, purpose: "GROUP" },
    select: { id: true, name: true, description: true, ruleTree: true, memberCount: true, members: { select: { product: { select: { id: true, title: true, totalInventory: true } } } } },
  });
  if (!group) notFound();
  const canEdit = hasRole(ctx.role, "MARKETER");
  const v = validateTree(group.ruleTree);
  const ids = new Set(group.members.map((m) => m.product.id));
  const facts = (await loadFacts(ctx.orgId, range)).filter((f) => ids.has(f.productId));
  const per = new Map<string, FactRow[]>();
  for (const f of facts) {
    const list = per.get(f.productId) ?? [];
    list.push(f);
    per.set(f.productId, list);
  }
  const total = sumT(facts);
  const meta = sumT(facts.filter((f) => f.platform === "META"));
  const google = sumT(facts.filter((f) => f.platform === "GOOGLE"));
  const rows = group.members
    .map((m) => ({ ...m.product, t: sumT(per.get(m.product.id) ?? []) }))
    .sort((a, b) => b.t.spend - a.t.spend);
  const roas = (x: number | null) => (x === null ? "—" : `${formatNumberIndian(x, 2)}x`);
  const suggestions = canEdit ? await loadSuggestions(ctx.orgId) : null;

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link href="/product-intelligence/groups" className="text-sm text-muted hover:text-fg">← Product groups</Link>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold">{group.name}</h1>
          <Badge>{formatNumberIndian(group.memberCount)} products</Badge>
          <Badge tone="neutral">Analysis only</Badge>
        </div>
        <p className="text-sm text-muted">{v.ok ? describeTree(v.tree) : "These rules need to be fixed."}</p>
      </div>

      <section aria-label="Group performance" className="space-y-2">
        <h2 className="font-medium">Performance <span className="text-sm font-normal text-muted">{range.from} to {range.to}</span></h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            { l: "Spend", v: formatInr(total.spend), s: `Meta ${formatInr(meta.spend, { compact: true })} · Google ${formatInr(google.spend, { compact: true })}` },
            { l: "Revenue", v: formatInr(total.revenue), s: `Meta ${formatInr(meta.revenue, { compact: true })} · Google ${formatInr(google.revenue, { compact: true })}` },
            { l: "ROAS", v: roas(total.roas), s: `Meta ${roas(meta.roas)} · Google ${roas(google.roas)}` },
            { l: "Orders", v: formatNumberIndian(total.orders), s: `${formatNumberIndian(total.clicks)} clicks` },
          ].map((k) => (
            <Card key={k.l} className="space-y-0.5">
              <p className="text-xs text-muted">{k.l}</p>
              <p className="text-xl font-semibold">{k.v}</p>
              <p className="text-xs text-muted">{k.s}</p>
            </Card>
          ))}
        </div>
        {total.isEstimated && <p className="text-xs text-muted">Some Meta figures are estimated: Meta spend is shared across products when it is not reported per product.</p>}
      </section>

      <section aria-label="Members" className="space-y-2">
        <h2 className="font-medium">Products in this group</h2>
        {rows.length === 0 ? (
          <p className="text-sm text-muted">No products match these rules yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-sm">
              <caption className="sr-only">Products in {group.name} with spend and revenue</caption>
              <thead className="bg-surface2 text-left text-xs text-muted">
                <tr>
                  <th scope="col" className="px-3 py-2">Product</th>
                  <th scope="col" className="px-3 py-2 text-right">Spend</th>
                  <th scope="col" className="px-3 py-2 text-right">Revenue</th>
                  <th scope="col" className="px-3 py-2 text-right">ROAS</th>
                  <th scope="col" className="px-3 py-2 text-right">Stock</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.slice(0, ROW_CAP).map((r) => (
                  <tr key={r.id}>
                    <td className="max-w-[16rem] truncate px-3 py-2" title={r.title}>{r.title}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatInr(r.t.spend)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatInr(r.t.revenue)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{roas(r.t.roas)}</td>
                    <td className="px-3 py-2 text-right">{r.totalInventory > 0 ? <Badge tone="success">In stock</Badge> : <Badge tone="danger">Out of stock</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > ROW_CAP && <p className="text-xs text-muted">Showing the top {ROW_CAP} of {formatNumberIndian(rows.length)} by spend. Use Product analytics with Analyze by Product set for the full list.</p>}
      </section>

      {canEdit && suggestions && v.ok && (
        <section aria-label="Edit group" className="space-y-2">
          <h2 className="font-medium">Edit group</h2>
          <GroupEditor initial={{ id, name: group.name, description: group.description ?? "", tree: v.tree }} suggestions={suggestions} canDelete={hasRole(ctx.role, "ADMIN")} />
        </section>
      )}
    </div>
  );
}
