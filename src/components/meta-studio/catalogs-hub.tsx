"use client";
import { useState } from "react";
import { AlertCircle, AlertTriangle, Info, PackageSearch, RefreshCw } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs } from "@/components/ui/tabs";
import { DataTableLite, SimulatedBadge } from "@/components/studio";
import type { Suggestions } from "@/components/catalog/types";
import { formatNumberIndian, timeAgo } from "@/lib/format";
import { diagnosticsAction, loadCatalogsAction, rejectedItemsAction } from "@/server/meta-studio/catalogs";
import { ErrorTable, PushFlow } from "./push-flow";
import { ProductSetPanel, type SetRow } from "./product-set-panel";
import { useLoad } from "./use-load";

const SEV = { ERROR: { icon: AlertCircle, tone: "text-danger" }, WARNING: { icon: AlertTriangle, tone: "text-warning" }, INFO: { icon: Info, tone: "text-muted" } } as const;

export function CatalogsHub({ accountId, simulated, canEdit, canAdmin, sets, suggestions }: {
  accountId: string; simulated: boolean; canEdit: boolean; canAdmin: boolean; sets: SetRow[]; suggestions: Suggestions;
}) {
  const [tab, setTab] = useState("health");
  const [bump, setBump] = useState(0);
  const cats = useLoad(() => loadCatalogsAction(accountId), [accountId, bump]);
  const [sel, setSel] = useState("");
  const catalogs = cats.data?.catalogs ?? [];
  const catId = sel || catalogs.find((c) => c.isPrimary)?.id || catalogs[0]?.id || "";
  const diag = useLoad(() => (catId ? diagnosticsAction(accountId, catId) : Promise.resolve({ ok: true as const, data: [] })), [accountId, catId, bump]);
  const rej = useLoad(() => (catId ? rejectedItemsAction(accountId, catId) : Promise.resolve({ ok: true as const, data: [] })), [accountId, catId, bump]);
  const refresh = () => setBump((n) => n + 1);

  if (cats.loading && !cats.data) return <div className="space-y-3" aria-busy="true" aria-label="Loading catalogs">{[0, 1].map((i) => <Skeleton key={i} className="h-28" />)}</div>;
  if (cats.error && !cats.data) return <Card className="p-4 text-sm" role="alert">{cats.error} <Button variant="secondary" className="ml-2" onClick={() => void cats.reload(false)}>Try again</Button></Card>;
  if (catalogs.length === 0) return <EmptyState icon={PackageSearch} title="No Meta catalog yet" description="Your catalog is where Meta keeps your products. Connect your Shopify Facebook and Instagram channel, or create a catalog in Commerce Manager, and it shows up here." />;

  const cat = catalogs.find((c) => c.id === catId);
  const runs = cats.data?.runs ?? [];
  return (
    <div className="space-y-4">
      <Tabs label="Catalog sections" value={tab} onChange={setTab} items={[{ id: "health", label: "Health" }, { id: "push", label: "Push products" }, { id: "sets", label: "Product sets" }]} />
      <div role="tabpanel" aria-labelledby={`tab-${tab}`} className="space-y-4">
        {tab === "health" && (
          <>
            <Card className="flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2"><h2 className="truncate text-sm font-semibold">{cat?.name}</h2>{simulated && <SimulatedBadge />}</div>
                <p className="text-xs text-muted">Last checked {timeAgo(cat?.lastSyncAt)}</p>
              </div>
              {catalogs.length > 1 && <Select aria-label="Choose catalog" className="w-auto" value={catId} onChange={(e) => setSel(e.target.value)}>{catalogs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}
              <Button variant="secondary" aria-label="Refresh catalog health" onClick={refresh}><RefreshCw size={14} aria-hidden /> Refresh</Button>
            </Card>
            <Card className="p-4">
              <h3 className="text-sm font-semibold">What needs fixing</h3>
              {diag.loading && !diag.data ? <Skeleton className="mt-3 h-20" /> : diag.error ? <p role="alert" className="mt-2 text-sm text-danger">{diag.error}</p> : (diag.data ?? []).length === 0 ? <p className="mt-2 text-sm text-success">All good. Meta found no problems with your products.</p> : (
                <ul className="mt-2 divide-y divide-border">
                  {(diag.data ?? []).map((d) => {
                    const S = SEV[d.severity];
                    return (
                      <li key={d.title} className="flex gap-3 py-3 text-sm">
                        <S.icon size={16} className={`mt-0.5 shrink-0 ${S.tone}`} aria-hidden />
                        <div className="min-w-0 flex-1"><p className="font-medium">{d.title} <span className="font-normal text-muted">({formatNumberIndian(d.affectedCount)} items)</span></p><p className="text-muted">{d.description}</p><p className="mt-1 text-xs">How to fix: {d.howToFix}</p></div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
            <Card className="space-y-2 p-4">
              <h3 className="text-sm font-semibold">Rejected items</h3>
              {rej.loading && !rej.data ? <Skeleton className="h-16" /> : rej.error ? <p role="alert" className="text-sm text-danger">{rej.error}</p> : (rej.data ?? []).length === 0 ? <p className="text-sm text-muted">No rejected items.</p> : (
                <DataTableLite caption="Items Meta rejected and why" rows={(rej.data ?? []).slice(0, 50)} rowKey={(r) => r.retailerId} columns={[
                  { key: "n", header: "Product", render: (r) => <span className="block max-w-[16rem] truncate" title={r.name}>{r.name}</span> },
                  { key: "r", header: "Why", render: (r) => r.reasons.join(" ") },
                ]} />
              )}
            </Card>
            <Card className="space-y-3 p-4">
              <h3 className="text-sm font-semibold">Recent pushes</h3>
              {runs.length === 0 ? <p className="text-sm text-muted">No pushes yet. Use the Push products tab.</p> : (
                <ul className="divide-y divide-border">
                  {runs.map((r) => (
                    <li key={r.id} className="space-y-2 py-2 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{r.mode === "CREATE" ? "Added or refreshed" : r.mode === "UPDATE" ? "Updated" : "Removed"} {formatNumberIndian(r.total)} items</span>
                        <Badge tone={r.status === "DONE" ? (r.failed ? "warning" : "success") : r.status === "FAILED" ? "danger" : "neutral"}>{r.status === "DONE" ? (r.failed ? `${r.failed} failed` : "Done") : r.status === "SENDING" ? "In progress" : r.status}</Badge>
                        {r.simulated && <SimulatedBadge />}
                        <span className="ml-auto text-xs text-muted">{timeAgo(r.createdAt)}</span>
                      </div>
                      {r.errors.length > 0 && <details><summary className="cursor-pointer text-xs text-accent">See what failed</summary><div className="mt-2"><ErrorTable errors={r.errors} /></div></details>}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </>
        )}
        {tab === "push" && (canEdit
          ? <PushFlow accountId={accountId} simulated={simulated} catalogs={catalogs} sets={sets} suggestions={suggestions} canAdmin={canAdmin} onDone={refresh} />
          : <p className="text-sm text-muted">Pushing products needs the Marketer role or higher.</p>)}
        {tab === "sets" && <ProductSetPanel catalogs={catalogs} sets={sets} suggestions={suggestions} canEdit={canEdit} onDone={refresh} />}
      </div>
    </div>
  );
}
