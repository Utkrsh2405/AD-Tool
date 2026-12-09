import { db } from "@/server/meta-studio/db";
import { AudiencesHub } from "@/components/meta-studio/audiences-hub";
import { getShell } from "@/server/meta-studio/loaders";

export const dynamic = "force-dynamic";

export default async function AudiencesPage() {
  const shell = await getShell();
  if (!shell.acct) return null;
  const cats = await db.catalog.findMany({ where: { connectionId: shell.acct.connectionId, platform: "META" }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  return (
    <AudiencesHub accountId={shell.acct.id} simulated={shell.acct.demo} canEdit={shell.canEdit} canAdmin={shell.canAdmin}
      pixelId={shell.acct.pixelId ?? ""} pageId={shell.acct.pageId ?? ""} catalogs={cats} />
  );
}
