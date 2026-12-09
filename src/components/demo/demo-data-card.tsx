import { getOrgContext } from "@/server/session";
import { orgHasDemoData } from "@/server/demo/guard";
import { DemoDataCardView } from "./demo-data-card-client";

export { DemoBadge } from "./demo-badge";

/** Server wrapper: figures out whether demo data exists, so pages can just render <DemoDataCard />. */
export async function DemoDataCard({ className }: { className?: string }) {
  const ctx = await getOrgContext();
  if (!ctx) return null;
  return <DemoDataCardView hasDemo={await orgHasDemoData(ctx.orgId)} className={className} />;
}
