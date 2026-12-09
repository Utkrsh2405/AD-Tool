import { TargetingLibrary } from "@/components/meta-studio/targeting-library";
import { getShell } from "@/server/meta-studio/loaders";

export const dynamic = "force-dynamic";

export default async function TargetingPage() {
  const shell = await getShell();
  if (!shell.acct) return null;
  return <TargetingLibrary accountId={shell.acct.id} canEdit={shell.canEdit} />;
}
