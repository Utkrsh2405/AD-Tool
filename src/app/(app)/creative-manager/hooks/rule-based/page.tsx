import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { PageHeader } from "@/components/ui/page-header";
import { listSlots, sampleAds, adCount, slotMatchCounts } from "@/server/hooks/store";
import { ensureDemoHooks } from "@/server/hooks/demo";
import { RuleEditor, type DraftSlot } from "@/components/creative-manager/hooks/rule-editor";
import type { HookRule } from "@/lib/hooks/parse";

export const dynamic = "force-dynamic";
export const metadata = { title: "Rule-based hooks | Creative Manager" };

export default async function Page() {
  const ctx = await requireOrgContext();
  await ensureDemoHooks(ctx.orgId);
  const [slots, samples, total, counts] = await Promise.all([listSlots(ctx.orgId), sampleAds(ctx.orgId, 10), adCount(ctx.orgId), slotMatchCounts(ctx.orgId)]);
  const initial: DraftSlot[] = slots.map((s) => ({
    slot: s.slot, name: s.name, isEnabled: s.isEnabled, saved: true,
    rule: s.rule ?? ({ kind: "delimiter", delimiter: "|", index: 1 } as HookRule),
  }));
  return (
    <div>
      <PageHeader title="Rule-based hooks" description="Turn your ad names into labels you can compare, like offer, angle or format. Up to 20 hooks." />
      <RuleEditor initial={initial} samples={samples} totalAds={total} counts={counts} canEdit={hasRole(ctx.role, "MARKETER")} />
    </div>
  );
}
