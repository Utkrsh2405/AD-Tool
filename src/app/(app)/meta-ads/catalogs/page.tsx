import { db } from "@/server/meta-studio/db";
import { CatalogsHub } from "@/components/meta-studio/catalogs-hub";
import { getShell } from "@/server/meta-studio/loaders";
import { loadSuggestions } from "@/server/productsets/load";
import { requireOrgContext } from "@/server/session";

export const dynamic = "force-dynamic";

export default async function CatalogsPage() {
  const shell = await getShell();
  const org = await requireOrgContext();
  if (!shell.acct) return null;
  const [sets, suggestions] = await Promise.all([
    db.productSet.findMany({ where: { orgId: org.orgId, purpose: "SET" }, select: { id: true, name: true, memberCount: true }, orderBy: { name: "asc" }, take: 100 }),
    loadSuggestions(org.orgId),
  ]);
  return <CatalogsHub accountId={shell.acct.id} simulated={shell.acct.demo} canEdit={shell.canEdit} canAdmin={shell.canAdmin} sets={sets} suggestions={suggestions} />;
}
