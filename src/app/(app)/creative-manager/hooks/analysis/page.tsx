import Link from "next/link";
import { Tags } from "lucide-react";
import { requireOrgContext } from "@/server/session";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { buttonClass } from "@/components/ui/button";
import { parseDateRange } from "@/lib/data/date-range";
import { listSlots } from "@/server/hooks/store";
import { ensureDemoHooks } from "@/server/hooks/demo";
import { hookAnalysis, sortRows, SORTS, type SortKey } from "@/server/hooks/analysis";
import { formatInr as inr } from "@/lib/format";
import { AnalysisTable } from "@/components/creative-manager/hooks/analysis-view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Hook analysis | Creative Manager" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function Page({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const ctx = await requireOrgContext();
  await ensureDemoHooks(ctx.orgId);
  const range = parseDateRange({ get: (k) => one(sp[k]) ?? null });
  const slots = await listSlots(ctx.orgId);
  const slot = Number(one(sp.slot)) || 0;
  const by = one(sp.by) === "value" ? "value" : "slot";
  const sortRaw = one(sp.sort);
  const sort: SortKey = (SORTS as readonly string[]).includes(sortRaw ?? "") ? (sortRaw as SortKey) : "spend";
  const data = await hookAnalysis(ctx.orgId, range.from, range.to, { slot: slot || undefined, groupBy: by });
  const header = <PageHeader title="Hook analysis" description="See which offers, angles and formats earn clicks at a fair cost." />;
  if (slots.length === 0 || (data.rows.length === 0 && data.totalAds > 0 && !slot)) {
    return (
      <div>{header}
        <EmptyState icon={Tags} title={slots.length === 0 ? "Set up your first hook" : "We could not find hooks in your ad names"}
          description={slots.length === 0 ? "Hooks are labels read from your ad names, like the offer or the format. Create a rule to start comparing." : "Your ad names may not follow a pattern yet, or no ads had spend in this date range. Check your rules against real names, or try a wider range."}
          actions={<Link href="/creative-manager/hooks/rule-based" className={buttonClass("primary")}>Open hook rules</Link>} />
      </div>
    );
  }
  return (
    <div>{header}
      <AnalysisTable rows={sortRows(data.rows, sort)} clickBasis={data.clickBasis} slots={slots.map((s) => ({ slot: s.slot, name: s.name }))} slot={slot} by={by} sort={sort} />
      <p className="mt-3 text-xs text-muted">Based on {data.adsWithData} of {data.totalAds} ads with spend in this range. Figures come from synced platform data in INR. Total ad spend in this range is {inr(data.totalSpend)}. Each ad counts once per hook, so rows can add up to more than that, and ads without a value for a hook are left out of it.</p>
    </div>
  );
}
