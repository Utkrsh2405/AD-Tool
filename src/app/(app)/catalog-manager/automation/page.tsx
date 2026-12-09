import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { loadFacts, loadOverlayState } from "@/server/overlays/store";
import { templateById } from "@/lib/overlays/core";
import { PageHeader } from "@/components/ui/page-header";
import { OverlayStudio } from "@/components/overlays/overlay-studio";

export const dynamic = "force-dynamic";
export const metadata = { title: "Catalog automation | Catalog Manager" };

export default async function CatalogAutomationPage() {
  const ctx = await requireOrgContext();
  const [facts, state] = await Promise.all([loadFacts(ctx.orgId, 300), loadOverlayState(ctx.orgId)]);
  const withImage = facts.filter((f) => f.imageUrl).slice(0, 40);
  const runs = state.runs.map((r) => ({ id: r.id, at: r.at, label: templateById(r.spec.template)?.label ?? r.spec.template, count: r.items.length, credits: r.credits }));
  return (
    <div>
      <PageHeader title="Catalog automation" description="Add offer badges to your product images. Design it, preview it on your own products, and get a plan for every image." />
      <OverlayStudio products={withImage} ledger={state.ledger} runs={runs} canRun={hasRole(ctx.role, "MARKETER")} />
    </div>
  );
}
