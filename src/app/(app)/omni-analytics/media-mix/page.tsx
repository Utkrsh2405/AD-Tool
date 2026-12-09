import { requireOrgContext } from "@/server/session";
import { PageHeader } from "@/components/ui/page-header";
import { getMediaMix } from "@/server/omni/queries";
import { resolveRange } from "@/server/omni/range";
import { RangeLinks } from "@/components/omni/range-links";
import { MixView } from "@/components/omni/mix-view";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireOrgContext();
  const r = await resolveRange(ctx.orgId, await searchParams);
  const { rows, isDemo } = await getMediaMix(ctx.orgId, r.from, r.to);
  return (
    <div>
      <PageHeader title="Media Mix" description="How your ad budget splits across Meta and Google, and what each platform reports back." />
      <RangeLinks base="/omni-analytics/media-mix" {...r} />
      <MixView rows={rows} isDemo={isDemo} />
    </div>
  );
}
