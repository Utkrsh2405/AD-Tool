import Link from "next/link";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { loadCatalogOptions, loadSuggestions, templateOptions } from "@/server/productsets/load";
import { SetWizard } from "@/components/catalog/set-wizard";

export const dynamic = "force-dynamic";

export default async function NewSetPage({ searchParams }: { searchParams: Promise<{ template?: string }> }) {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER"))
    return <p className="text-sm text-muted">Only marketers and admins can create product sets. <Link href="/catalog" className="text-accent underline">Back</Link></p>;
  const { template } = await searchParams;
  const [catalogs, suggestions] = await Promise.all([loadCatalogOptions(ctx.orgId), loadSuggestions(ctx.orgId)]);
  return (
    <div className="space-y-5">
      <div>
        <Link href="/catalog" className="text-sm text-muted hover:text-fg">← Product sets</Link>
        <h1 className="text-xl font-semibold">New product set</h1>
      </div>
      <SetWizard templates={templateOptions()} catalogs={catalogs} suggestions={suggestions} templateKey={template} />
    </div>
  );
}
