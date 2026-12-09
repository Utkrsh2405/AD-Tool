import Link from "next/link";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { loadSuggestions } from "@/server/productsets/load";
import { GroupEditor } from "@/components/product-intel/group-editor";

export const dynamic = "force-dynamic";

export default async function NewGroupPage() {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER"))
    return <p className="text-sm text-muted">Only marketers and admins can create product groups. <Link href="/product-intelligence/groups" className="text-accent underline">Back</Link></p>;
  const suggestions = await loadSuggestions(ctx.orgId);
  return (
    <div className="space-y-5">
      <div>
        <Link href="/product-intelligence/groups" className="text-sm text-muted hover:text-fg">← Product groups</Link>
        <h1 className="text-xl font-semibold">New product group</h1>
      </div>
      <GroupEditor suggestions={suggestions} />
    </div>
  );
}
