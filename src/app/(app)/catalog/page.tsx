import Link from "next/link";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { db } from "@/server/db";
import { describeTree, validateTree } from "@/lib/productsets";
import { templateOptions } from "@/server/productsets/load";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Layers } from "lucide-react";
import { TemplateCards } from "@/components/catalog/template-cards";
import { PushButton, SyncChips } from "@/components/catalog/sync-chips";
import type { SyncView } from "@/components/catalog/types";

export const dynamic = "force-dynamic";

export default async function CatalogPage() {
  const ctx = await requireOrgContext();
  const canEdit = hasRole(ctx.role, "MARKETER");
  const sets = await db.productSet.findMany({
    where: { orgId: ctx.orgId, purpose: "SET" },
    orderBy: { createdAt: "desc" },
    include: { syncs: { include: { catalog: { select: { platform: true, name: true } } } } },
  });

  const [productCount, catalogCount] = await Promise.all([
    db.product.count({ where: { store: { orgId: ctx.orgId } } }),
    db.catalog.count({ where: { connection: { orgId: ctx.orgId }, platform: { in: ["META", "GOOGLE"] } } }),
  ]);
  const ready = productCount > 0 && catalogCount > 0;

  return (
    <div className="space-y-5">
      {!ready && (
        <Card className="space-y-1 text-sm">
          <h2 className="font-medium">Before you start</h2>
          <p>{productCount > 0 ? "✓" : "○"} Shopify products synced{productCount > 0 ? ` (${productCount})` : ""}</p>
          <p>{catalogCount > 0 ? "✓" : "○"} A Meta catalog or Google Merchant Center account connected</p>
          {(productCount === 0 || catalogCount === 0) && (
            <Link href="/settings/connections" className="text-accent underline">Go to connections</Link>
          )}
        </Card>
      )}
      <PageHeader title="Product sets" description="Groups of products that update themselves. Send them to Meta and Google in one click."
        actions={canEdit && <Link href="/catalog/new" className={buttonClass("primary")}>New product set</Link>} />

      {sets.length === 0 ? (
        <div className="space-y-3">
          <div className="flex items-center gap-3 rounded-xl border border-dashed border-border bg-card p-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent/10 text-accent"><Layers size={18} /></div>
            <div><h2 className="font-medium">Start with a template</h2><p className="text-sm text-muted">Pick one of these, tweak it if you like, and send it to your ad accounts.</p></div>
          </div>
          {canEdit ? <TemplateCards templates={templateOptions()} limit={6} /> : <p className="text-sm text-muted">Ask a teammate with edit access to create product sets.</p>}
        </div>
      ) : (
        <ul className="space-y-3">
          {sets.map((s) => {
            const v = validateTree(s.ruleTree);
            const syncs: SyncView[] = s.syncs.map((x) => ({
              id: x.id, platform: x.catalog.platform as "META" | "GOOGLE", catalogName: x.catalog.name, status: x.lastStatus,
              lastPushedAt: x.lastPushedAt?.toISOString() ?? null, lastError: x.lastError, pushedCount: x.pushedCount,
              googleCustomLabel: x.googleCustomLabel, googleLabelValue: x.googleLabelValue,
            }));
            return (
              <li key={s.id}>
                <Card className="space-y-3 transition-shadow duration-150 hover:shadow-md">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <Link href={`/catalog/${s.id}`} className="font-medium hover:text-accent hover:underline">{s.name}</Link>
                      <p className="text-sm text-muted">{v.ok ? describeTree(v.tree) : "This rule needs to be fixed."}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge>{s.memberCount} products</Badge>
                      {s.status === "PAUSED" && <Badge tone="warning">Paused</Badge>}
                      {s.autoRefresh && <Badge tone="success">Auto-updates</Badge>}
                      {canEdit && s.status !== "PAUSED" && syncs.length > 0 && <PushButton setId={s.id} />}
                    </div>
                  </div>
                  <SyncChips setId={s.id} syncs={syncs} canEdit={canEdit} />
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
