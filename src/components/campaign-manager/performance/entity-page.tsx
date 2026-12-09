import { requireOrgContext } from "@/server/session";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { loadEntityRows } from "@/server/campaign-manager/performance/query";
import { readParams, type SP } from "@/server/campaign-manager/performance/params";
import type { Plat } from "@/server/campaign-manager/performance/metrics";
import { formatInr } from "@/lib/format";
import { STAGE_LABEL } from "@/lib/campaign-manager/funnel";
import { MetricTable } from "./metric-table";
import { Note } from "./notes";

const PLATFORM_NAME: Record<Plat, string> = { META: "Meta", GOOGLE: "Google" };
const LEVEL = {
  CAMPAIGN: { noun: "Campaign", plural: "campaigns", desc: "How each campaign is doing on spend, clicks and sales." },
  ADSET: { noun: "Ad set", plural: "ad sets", desc: "Find the audiences and ad sets that earn their budget." },
  AD: { noun: "Ad", plural: "ads", desc: "See which individual ads bring in orders and which only burn spend." },
} as const;

/** Server page for campaign / ad set / ad analysis on one platform. */
export async function EntityPage({ sp, level, fixedPlatform, title, description }: {
  sp: SP; level: "CAMPAIGN" | "ADSET" | "AD"; fixedPlatform?: Plat; title?: string; description?: string;
}) {
  const ctx = await requireOrgContext();
  const { range, platform: toggled } = readParams(sp);
  const platform = fixedPlatform ?? toggled;
  const attribution = level === "CAMPAIGN";
  const data = await loadEntityRows(ctx.orgId, platform, level, range, attribution);
  const L = LEVEL[level];
  return (
    <div className="space-y-4">
      <PageHeader
        title={title ?? `${L.noun} analysis`}
        description={description ?? L.desc}
        actions={<Badge tone="neutral">{PLATFORM_NAME[platform]} ads</Badge>}
      />
      {data.capped && <Note tone="warning">Showing the top {data.rows.length} of {data.count} {L.plural} by spend. The total row covers all {data.count}.</Note>}
      {level === "CAMPAIGN" && data.count > 0 && (
        <section aria-label="Spend by funnel stage" className="rounded-lg border border-border bg-card p-3 text-sm">
          <h2 className="mb-2 font-medium">Spend by funnel stage</h2>
          <dl className="grid gap-2 sm:grid-cols-5">
            {(["TOP", "MID", "BOTTOM", "UNSET"] as const).map((k) => (
              <div key={k}><dt className="text-xs text-muted">{k === "UNSET" ? "Not set" : STAGE_LABEL[k]} ({data.byStage[k].campaigns})</dt><dd className="font-medium">{formatInr(data.byStage[k].spend)}</dd></div>
            ))}
            <div><dt className="text-xs text-muted">Total</dt><dd className="font-medium">{formatInr(data.total.spend)}</dd></div>
          </dl>
          <p className="mt-2 text-xs text-muted">Stages come from your funnel rules in Settings. Campaigns without a stage are shown as Not set so the stages add up to the total.</p>
        </section>
      )}
      <MetricTable
        reportKey={`cm-${platform.toLowerCase()}-${level.toLowerCase()}`}
        caption={`${PLATFORM_NAME[platform]} ${L.plural}, ${range.from} to ${range.to}`}
        rows={data.rows}
        total={data.total}
        nameHeader={L.noun}
        parentLabel={level === "ADSET" ? "Campaign" : level === "AD" ? "Campaign / ad set" : undefined}
        showStatus
        showTag={level === "CAMPAIGN" ? (platform === "GOOGLE" ? "Channel" : "Objective") : undefined}
        attribution={attribution}
        emptyTitle={`No ${PLATFORM_NAME[platform]} ${L.plural} with data in this period`}
      />
      <Note>
        Spend, clicks and platform orders come from {PLATFORM_NAME[platform]}. {attribution
          ? "Store orders, new customers, NCAC and store ROAS are estimates: we match your Shopify orders to a campaign using the UTM tags on the landing page."
          : "Orders (platform) are what the ad platform reports, which can differ from your store."} Totals equal the {PLATFORM_NAME[platform]} spend on the dashboard for the same dates.
      </Note>
    </div>
  );
}
